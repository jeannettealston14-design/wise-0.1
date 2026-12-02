"""FastAPI modular monolith entrypoint — Agent Pédagogique Multimodal v2.0."""

from __future__ import annotations

import hmac
import ipaddress
import logging
import time
from contextlib import asynccontextmanager
from typing import Optional

import jwt
from fastapi import FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from app.assessment.routes import router as assessment_router
from app.audit.routes import router as admin_router
from app.billing.routes import router as billing_router
from app.core.config import get_settings
from app.core.db import check_db_health, close_pools, db_transaction
from app.core.observability import (
    configure_logging,
    configure_tracing,
    correlation_id_var,
    metrics,
    new_correlation_id,
)
from app.core.rate_limit import get_limiter
from app.core.security import decode_access_token
from app.courses.routes import router as courses_router
from app.extensions import register_lot_b_routers
from app.identity.routes import router as identity_router
from app.live_voice.routes import router as live_voice_router
from app.mastery.routes import router as mastery_router
from app.organizations.routes import router as org_router
from app.resources.routes import router as resources_router
from app.tutor.routes import router as tutor_router

settings = get_settings()
configure_logging(settings.log_level)
_logger = logging.getLogger("apm.api")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.validate_production_security()
    configure_tracing(settings.otel_service_name, settings.otel_exporter_otlp_endpoint)
    try:
        yield
    finally:
        close_pools()


_is_prod = settings.is_production

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Plateforme pédagogique multimodale v2.0 : supports versionnés immuables, "
        "SourceBlocks vérifiables, RAG hybride (FTS français + pgvector), "
        "modes Explique-moi / Guide-moi / Interroge-moi socratique, évaluations anti-triche, "
        "Mastery Engine déterministe et sécurité PostgreSQL RLS."
    ),
    openapi_url=None if _is_prod else "/api/v1/openapi.json",
    docs_url=None if _is_prod else "/docs",
    lifespan=lifespan,
)


def _is_trusted_proxy(ip_str: str, trusted_entries: list[str]) -> bool:
    if not trusted_entries:
        return False
    if "*" in trusted_entries or ip_str in trusted_entries:
        return True
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    for entry in trusted_entries:
        try:
            if "/" in entry and addr in ipaddress.ip_network(entry, strict=False):
                return True
        except ValueError:
            continue
    return False


def _resolve_client_ip(request: Request) -> str:
    peer_ip = request.client.host if request.client else "unknown"
    trusted = settings.trusted_proxy_list
    if not trusted or not _is_trusted_proxy(peer_ip, trusted):
        return peer_ip

    xff = request.headers.get("X-Forwarded-For", "")
    if not xff:
        return peer_ip

    candidates = [part.strip() for part in xff.split(",") if part.strip()]
    for raw_ip in reversed(candidates):
        try:
            ipaddress.ip_address(raw_ip)
        except ValueError:
            continue
        if not _is_trusted_proxy(raw_ip, trusted):
            return raw_ip

    for raw_ip in candidates:
        try:
            ipaddress.ip_address(raw_ip)
            return raw_ip
        except ValueError:
            continue
    return peer_ip


_NO_STORE_PREFIXES = ("/api/v1/auth/", "/api/v1/admin/", "/api/v1/guardians/")
_RATE_LIMIT_SKIP_PATHS = {"/api/v1/health", "/api/v1/ready", "/api/v1/metrics"}


def _apply_security_headers(response: Response, cid: str, path: str = "") -> Response:
    current_settings = get_settings()
    response.headers["X-Correlation-Id"] = cid
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "microphone=(self), camera=(self), geolocation=()"
    response.headers["Content-Security-Policy"] = "default-src 'self'"
    if any(path.startswith(prefix) for prefix in _NO_STORE_PREFIXES):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"
    if current_settings.is_production:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.middleware("http")
async def correlation_rate_limit_and_metrics_middleware(request: Request, call_next):
    current_settings = get_settings()
    raw_cid = (request.headers.get("X-Correlation-Id") or "").strip()
    if raw_cid and len(raw_cid) <= 64 and all(ch.isalnum() or ch in "-_." for ch in raw_cid):
        cid = raw_cid
        correlation_id_var.set(cid)
    else:
        cid = new_correlation_id()
    start = time.perf_counter()
    req_path = request.url.path

    # Rate limit check (skip CORS preflight and infra health/readiness/metrics probes)
    if request.method != "OPTIONS" and req_path not in _RATE_LIMIT_SKIP_PATHS and not req_path.endswith("/health"):
        client_key = _resolve_client_ip(request)
        ok, retry_after = get_limiter().check_rate_limit(client_key)
        if not ok:
            resp = JSONResponse(
                status_code=429,
                content={"detail": "Trop de requêtes : veuillez patienter.", "correlation_id": cid},
                headers={"Retry-After": str(retry_after)},
            )
            return _apply_security_headers(resp, cid, req_path)

    try:
        response = await call_next(request)
    except Exception as exc:
        duration_ms = (time.perf_counter() - start) * 1000.0
        metrics.record_request(req_path, 500, duration_ms)
        _logger.exception("Unhandled exception on %s %s", request.method, req_path)
        detail = (
            "Erreur interne du serveur."
            if current_settings.is_production
            else f"Erreur interne : {type(exc).__name__}"
        )
        resp = JSONResponse(
            status_code=500,
            content={"detail": detail, "correlation_id": cid},
        )
        return _apply_security_headers(resp, cid, req_path)

    duration_ms = (time.perf_counter() - start) * 1000.0
    metrics.record_request(req_path, response.status_code, duration_ms)
    return _apply_security_headers(response, cid, req_path)


@app.get("/api/v1/health", tags=["Santé & Observabilité"])
def health():
    current_settings = get_settings()
    return {
        "status": "ok",
        "service": current_settings.app_name,
        "version": current_settings.app_version,
        "llm_provider": current_settings.effective_llm_provider,
        "is_llm_simulated": current_settings.effective_llm_provider == "mock-pedagogical-v2",
        "embedding_space_id": current_settings.embedding_space_id,
    }


@app.get("/api/v1/ready", tags=["Santé & Observabilité"])
def readiness():
    db_info = check_db_health()
    code = 200 if db_info.get("status") == "ok" else 503
    return JSONResponse(status_code=code, content={"database": db_info})


def _authorize_metrics_access(
    authorization: Optional[str],
    x_metrics_token: Optional[str],
) -> None:
    current_settings = get_settings()
    if x_metrics_token is not None:
        if current_settings.metrics_auth_token and hmac.compare_digest(
            x_metrics_token, current_settings.metrics_auth_token
        ):
            return
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Jeton de métriques invalide.")

    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentification requise.")

    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = decode_access_token(token)
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Jeton invalide.") from exc

    user_id = str(payload.get("sub") or "")
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT u.status, p.platform_role
                FROM users u
                LEFT JOIN user_profiles p ON p.user_id = u.id
                WHERE u.id = %s::uuid
                """,
                (user_id,),
            )
            row = cur.fetchone()
    if not row or row["status"] in ("suspended", "deleted"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Compte inactif ou supprimé.")
    if row["platform_role"] != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès administrateur requis.")


@app.get("/api/v1/metrics", tags=["Santé & Observabilité"])
def operational_metrics(
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
    x_metrics_token: Optional[str] = Header(default=None, alias="X-Metrics-Token"),
):
    _authorize_metrics_access(authorization, x_metrics_token)
    payload, content_type = metrics.render_prometheus()
    return Response(content=payload, media_type=content_type)


API_PREFIX = "/api/v1"
app.include_router(identity_router, prefix=API_PREFIX)
app.include_router(org_router, prefix=API_PREFIX)
app.include_router(courses_router, prefix=API_PREFIX)
app.include_router(resources_router, prefix=API_PREFIX)
app.include_router(tutor_router, prefix=API_PREFIX)
app.include_router(live_voice_router, prefix=API_PREFIX)
app.include_router(assessment_router, prefix=API_PREFIX)
app.include_router(mastery_router, prefix=API_PREFIX)
app.include_router(billing_router, prefix=API_PREFIX)
app.include_router(admin_router, prefix=API_PREFIX)
register_lot_b_routers(app, API_PREFIX)

# Register CORSMiddleware last so it sits outermost and decorates 429/500 responses too.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Org-Id", "X-Correlation-Id"],
)
