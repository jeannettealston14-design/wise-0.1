"""Structured JSON logging, correlation IDs, and lightweight operational metrics."""

from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from collections import defaultdict
from contextvars import ContextVar
from typing import Dict

correlation_id_var: ContextVar[str] = ContextVar("correlation_id", default="")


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


def new_correlation_id() -> str:
    cid = str(uuid.uuid4())
    correlation_id_var.set(cid)
    return cid


class MetricsRegistry:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.request_count: Dict[str, int] = defaultdict(int)
        self.error_count: Dict[str, int] = defaultdict(int)
        self.latencies_ms: list[float] = []
        self.sse_active_streams: int = 0

    def record_request(self, route: str, status_code: int, duration_ms: float) -> None:
        with self._lock:
            self.request_count[route] += 1
            if status_code >= 500:
                self.error_count[route] += 1
            self.latencies_ms.append(duration_ms)
            if len(self.latencies_ms) > 10_000:
                self.latencies_ms = self.latencies_ms[-5_000:]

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
                "sse_active_streams": self.sse_active_streams,
                "latency_ms": {"p50": round(p50, 2), "p95": round(p95, 2), "p99": round(p99, 2)},
                "by_route": dict(self.request_count),
            }


metrics = MetricsRegistry()
