"""FastAPI modular monolith entrypoint — Agent Pédagogique Multimodal v2.0."""

from __future__ import annotations

import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.assessment.routes import router as assessment_router
from app.audit.routes import router as admin_router
from app.billing.routes import router as billing_router
from app.core.config import get_settings
from app.core.db import check_db_health
from app.core.observability import configure_logging, metrics, new_correlation_id
from app.core.rate_limit import get_limiter
from app.courses.routes import router as courses_router
from app.identity.routes import router as identity_router
from app.live_voice.routes import router as live_voice_router
from app.mastery.routes import router as mastery_router
from app.organizations.routes import router as org_router
from app.resources.routes import router as resources_router
from app.tutor.routes import router as tutor_router

settings = get_settings()
configure_logging(settings.log_level)

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Plateforme pédagogique multimodale v2.0 : supports versionnés immuables, "
        "SourceBlocks vérifiables, RAG hybride (FTS français + pgvector), "
        "modes Explique-moi / Guide-moi / Interroge-moi socratique, évaluations anti-triche, "
        "Mastery Engine déterministe et sécurité PostgreSQL RLS."
    ),
    openapi_url="/api/v1/openapi.json",
    docs_url="/docs",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def correlation_rate_limit_and_metrics_middleware(request: Request, call_next):
    cid = request.headers.get("X-Correlation-Id") or new_correlation_id()
    start = time.perf_counter()

    # Rate limit check (skip health checks)
    if not request.url.path.endswith("/health"):
        client_key = request.client.host if request.client else "unknown"
        ok, retry_after = get_limiter().check_rate_limit(client_key)
        if not ok:
            return JSONResponse(
                status_code=429,
                content={"detail": "Trop de requêtes : veuillez patienter.", "correlation_id": cid},
                headers={"Retry-After": str(retry_after), "X-Correlation-Id": cid},
            )

    response = await call_next(request)
    duration_ms = (time.perf_counter() - start) * 1000.0
    metrics.record_request(request.url.path, response.status_code, duration_ms)
    response.headers["X-Correlation-Id"] = cid
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.get("/api/v1/health", tags=["Santé & Observabilité"])
def health():
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "llm_provider": settings.effective_llm_provider,
        "is_llm_simulated": settings.effective_llm_provider != "openai",
        "embedding_space_id": settings.embedding_space_id,
    }


@app.get("/api/v1/ready", tags=["Santé & Observabilité"])
def readiness():
    db_info = check_db_health()
    code = 200 if db_info.get("status") == "ok" else 503
    return JSONResponse(status_code=code, content={"database": db_info})


@app.get("/api/v1/metrics", tags=["Santé & Observabilité"])
def operational_metrics():
    return {
        "api": metrics.snapshot(),
        "limiter": get_limiter().stats(),
    }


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
