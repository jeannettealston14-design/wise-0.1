"""Structured JSON logging, correlation IDs, OpenTelemetry tracing, and Prometheus metrics."""

from __future__ import annotations

import json
import logging
import re
import threading
import time
import uuid
from collections import defaultdict, deque
from contextvars import ContextVar
from typing import Dict, Optional, Tuple

try:
    from prometheus_client import (
        CONTENT_TYPE_LATEST,
        CollectorRegistry,
        Counter,
        Gauge,
        Histogram,
        generate_latest,
    )

    _HAS_PROMETHEUS = True
except ImportError:  # pragma: no cover - stdlib fallback
    CONTENT_TYPE_LATEST = "text/plain; version=0.0.4; charset=utf-8"
    CollectorRegistry = None  # type: ignore[assignment,misc]
    Counter = None  # type: ignore[assignment,misc]
    Gauge = None  # type: ignore[assignment,misc]
    Histogram = None  # type: ignore[assignment,misc]
    generate_latest = None  # type: ignore[assignment]
    _HAS_PROMETHEUS = False

correlation_id_var: ContextVar[str] = ContextVar("correlation_id", default="")
_logger = logging.getLogger("apm.observability")

_UUID_SEGMENT_RE = re.compile(r"/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
_NUMERIC_SEGMENT_RE = re.compile(r"/\d+(?=/|$)")
_DB_GAUGE_CACHE_TTL_SECONDS = 15.0


def normalize_route_label(path: str) -> str:
    """Collapse high-cardinality UUIDs/numeric IDs from URL paths before recording metrics."""
    clean = _UUID_SEGMENT_RE.sub("/{id}", path or "/")
    clean = _NUMERIC_SEGMENT_RE.sub("/{id}", clean)
    return clean[:120]


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(record.created)),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "correlation_id": correlation_id_var.get() or None,
        }
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(level: str = "INFO") -> None:
    root = logging.getLogger()
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonFormatter())
        root.addHandler(handler)
    root.setLevel(getattr(logging, level.upper(), logging.INFO))


def configure_tracing(service_name: str, otlp_endpoint: str = "") -> None:
    """Configure OpenTelemetry TracerProvider when an OTLP endpoint is provided (no-op otherwise)."""
    endpoint = (otlp_endpoint or "").strip()
    if not endpoint:
        return
    try:
        from opentelemetry import trace
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        resource = Resource.create({"service.name": service_name})
        provider = TracerProvider(resource=resource)
        exporter = None
        try:
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import (  # type: ignore[import-not-found]
                OTLPSpanExporter,
            )

            exporter = OTLPSpanExporter(endpoint=endpoint)
        except ImportError:
            try:
                from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import (  # type: ignore[import-not-found]
                    OTLPSpanExporter as GrpcExporter,
                )

                exporter = GrpcExporter(endpoint=endpoint)
            except ImportError:
                _logger.warning("OTLP exporter package unavailable; TracerProvider initialized without OTLP span processor.")
        if exporter is not None:
            provider.add_span_processor(BatchSpanProcessor(exporter))
        trace.set_tracer_provider(provider)
    except Exception as exc:
        _logger.warning("Failed to configure OpenTelemetry tracing: %s", exc)


def new_correlation_id() -> str:
    cid = str(uuid.uuid4())
    correlation_id_var.set(cid)
    return cid


class MetricsRegistry:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.request_count: Dict[str, int] = defaultdict(int)
        self.error_count: Dict[str, int] = defaultdict(int)
        self.latencies_ms: deque[float] = deque(maxlen=512)
        self._sse_active_streams: int = 0
        self._last_db_refresh: float = 0.0

        self._prom_registry: Optional["CollectorRegistry"] = None
        if _HAS_PROMETHEUS:
            reg = CollectorRegistry()
            self._prom_registry = reg
            self._prom_latency_p95 = Gauge(
                "apm_api_latency_p95_ms",
                "API p95 request latency in milliseconds",
                registry=reg,
            )
            self._prom_latency_hist = Histogram(
                "apm_http_request_duration_ms",
                "HTTP request latency histogram in milliseconds",
                buckets=(10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000),
                registry=reg,
            )
            self._prom_dlq_count = Gauge(
                "apm_ingestion_dlq_count",
                "Number of ingestion jobs in dead-letter queue",
                registry=reg,
            )
            self._prom_budget_pct = Gauge(
                "apm_ai_budget_utilization_pct",
                "Monthly AI budget utilization percentage",
                registry=reg,
            )
            self._prom_http_requests = Counter(
                "apm_http_requests_total",
                "Total HTTP requests handled by the API",
                registry=reg,
            )
            self._prom_http_5xx = Counter(
                "apm_http_5xx_total",
                "Total HTTP 5xx responses recorded",
                registry=reg,
            )
            self._prom_sse_active = Gauge(
                "apm_sse_active_streams",
                "Currently active SSE tutor streams",
                registry=reg,
            )

    @property
    def sse_active_streams(self) -> int:
        with self._lock:
            return self._sse_active_streams

    @sse_active_streams.setter
    def sse_active_streams(self, value: int) -> None:
        with self._lock:
            self._sse_active_streams = max(0, int(value))
            if self._prom_registry is not None:
                self._prom_sse_active.set(self._sse_active_streams)

    def inc_sse(self) -> int:
        with self._lock:
            self._sse_active_streams += 1
            if self._prom_registry is not None:
                self._prom_sse_active.set(self._sse_active_streams)
            return self._sse_active_streams

    def dec_sse(self) -> int:
        with self._lock:
            self._sse_active_streams = max(0, self._sse_active_streams - 1)
            if self._prom_registry is not None:
                self._prom_sse_active.set(self._sse_active_streams)
            return self._sse_active_streams

    def _compute_p95_locked(self) -> float:
        n = len(self.latencies_ms)
        if not n:
            return 0.0
        sorted_lat = sorted(self.latencies_ms)
        return round(sorted_lat[int(0.95 * (n - 1))], 2)

    def record_request(self, route: str, status_code: int, duration_ms: float) -> None:
        norm_route = normalize_route_label(route)
        with self._lock:
            self.request_count[norm_route] += 1
            if status_code >= 500:
                self.error_count[norm_route] += 1
            self.latencies_ms.append(duration_ms)

            if self._prom_registry is not None:
                self._prom_http_requests.inc()
                self._prom_latency_hist.observe(duration_ms)
                if status_code >= 500:
                    self._prom_http_5xx.inc()

    def refresh_db_gauges(self, *, force: bool = False) -> None:
        """Query DLQ count and monthly AI budget utilization safely from PostgreSQL (15s TTL cache)."""
        if self._prom_registry is None:
            return
        with self._lock:
            self._prom_latency_p95.set(self._compute_p95_locked())
            now = time.monotonic()
            if not force and (now - self._last_db_refresh) < _DB_GAUGE_CACHE_TTL_SECONDS:
                return
            self._last_db_refresh = now

        try:
            from app.core.config import get_settings
            from app.core.db import db_transaction

            settings = get_settings()
            with db_transaction(role="app_admin") as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT COUNT(*) AS dlq_count FROM processing_jobs WHERE dead_lettered_at IS NOT NULL"
                    )
                    dlq_row = cur.fetchone() or {}
                    dlq_count = int(dlq_row.get("dlq_count") or 0)

                    cur.execute(
                        """
                        SELECT COALESCE(SUM(estimated_cost_usd), 0) AS month_cost_usd
                        FROM usage_ledger
                        WHERE created_at >= date_trunc('month', now())
                        """
                    )
                    usage_row = cur.fetchone() or {}
                    month_cost = float(usage_row.get("month_cost_usd") or 0.0)

            budget = float(settings.monthly_ai_budget_usd or 0.0)
            pct = round(100.0 * month_cost / budget, 2) if budget > 0 else 0.0
            self._prom_dlq_count.set(dlq_count)
            self._prom_budget_pct.set(pct)
        except Exception as exc:
            _logger.debug("Skipping DB gauge refresh during metrics scrape: %s", exc)

    def render_prometheus(self) -> Tuple[bytes, str]:
        """Return Prometheus exposition payload and content type."""
        self.refresh_db_gauges()
        if self._prom_registry is not None and generate_latest is not None:
            return generate_latest(self._prom_registry), CONTENT_TYPE_LATEST

        snap = self.snapshot()
        lines = [
            f"apm_api_latency_p95_ms {snap['latency_ms']['p95']}",
            f"apm_http_requests_total {snap['total_requests']}",
            f"apm_http_5xx_total {snap['total_5xx_errors']}",
            f"apm_sse_active_streams {snap['sse_active_streams']}",
        ]
        return ("\n".join(lines) + "\n").encode("utf-8"), CONTENT_TYPE_LATEST

    def snapshot(self) -> dict:
        with self._lock:
            sorted_lat = sorted(self.latencies_ms)
            n = len(sorted_lat)
            p50 = sorted_lat[int(0.50 * (n - 1))] if n else 0.0
            p95 = sorted_lat[int(0.95 * (n - 1))] if n else 0.0
            p99 = sorted_lat[int(0.99 * (n - 1))] if n else 0.0
            return {
                "total_requests": sum(self.request_count.values()),
                "total_5xx_errors": sum(self.error_count.values()),
                "sse_active_streams": self._sse_active_streams,
                "latency_ms": {"p50": round(p50, 2), "p95": round(p95, 2), "p99": round(p99, 2)},
                "by_route": dict(self.request_count),
            }


metrics = MetricsRegistry()
