"""Technical administration, queue/DLQ monitoring, AI costs/budgets, user management & audit log (app_admin)."""

from __future__ import annotations

import json
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.db import check_db_health, db_transaction
from app.core.observability import metrics
from app.core.rate_limit import get_limiter
from app.identity.deps import AuthPrincipal, require_roles

router = APIRouter(prefix="/admin", tags=["Administration & Audit"])


class UpdateUserStatusRequest(BaseModel):
    status: str


@router.get("/overview")
def admin_overview(principal: AuthPrincipal = Depends(require_roles("admin"))):
    settings = get_settings()
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status='active') AS active FROM users")
            user_stats = cur.fetchone()
            cur.execute("SELECT COUNT(*) AS total FROM organizations")
            org_count = int(cur.fetchone()["total"])
            cur.execute("SELECT COUNT(*) AS total FROM courses")
            course_count = int(cur.fetchone()["total"])
            cur.execute(
                """
                SELECT
                    COUNT(*) FILTER (WHERE status = 'queued') AS queued,
                    COUNT(*) FILTER (WHERE status = 'running') AS running,
                    COUNT(*) FILTER (WHERE status = 'succeeded') AS succeeded,
                    COUNT(*) FILTER (WHERE status = 'failed') AS failed,
                    COUNT(*) FILTER (WHERE dead_lettered_at IS NOT NULL) AS dlq_count
                FROM processing_jobs
                """
            )
            job_stats = cur.fetchone()
            cur.execute(
                """
                SELECT
                    COUNT(*) AS ai_calls,
                    COALESCE(SUM(input_tokens), 0) AS total_input_tokens,
                    COALESCE(SUM(output_tokens), 0) AS total_output_tokens,
                    COALESCE(SUM(estimated_cost_usd), 0) AS month_cost_usd
                FROM usage_ledger
                WHERE created_at >= date_trunc('month', now())
                """
            )
            usage = cur.fetchone()

    month_cost = float(usage["month_cost_usd"] or 0.0)
    budget = settings.monthly_ai_budget_usd
    pct = round(100.0 * month_cost / budget, 2) if budget > 0 else 0.0
    budget_alert = "ok"
    if pct >= 100.0:
        budget_alert = "limit_reached"
    elif pct >= settings.cost_alert_critical_pct:
        budget_alert = "critical_90pct"
    elif pct >= settings.cost_alert_warn_pct:
        budget_alert = "warning_70pct"

    return {
        "db_health": check_db_health(),
        "llm_provider": settings.effective_llm_provider,
        "users": {"total": int(user_stats["total"]), "active": int(user_stats["active"])},
        "organizations": org_count,
        "courses": course_count,
        "jobs": {k: int(v or 0) for k, v in dict(job_stats).items()},
        "ai_budget": {
            "month_cost_usd": round(month_cost, 6),
            "monthly_budget_usd": budget,
            "utilization_pct": pct,
            "alert_state": budget_alert,
            "ai_calls": int(usage["ai_calls"] or 0),
            "total_input_tokens": int(usage["total_input_tokens"] or 0),
            "total_output_tokens": int(usage["total_output_tokens"] or 0),
        },
        "runtime_metrics": metrics.snapshot(),
        "limiter": get_limiter().stats(),
    }


@router.get("/dlq")
def list_dlq_jobs(principal: AuthPrincipal = Depends(require_roles("admin"))):
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, resource_id, resource_version_id, job_type, status,
                       attempt_count, max_attempts, error_message, correlation_id,
                       queued_at, finished_at, dead_lettered_at
                FROM processing_jobs
                WHERE dead_lettered_at IS NOT NULL OR status = 'failed'
                ORDER BY COALESCE(dead_lettered_at, finished_at, queued_at) DESC
                LIMIT 100
                """
            )
            rows = cur.fetchall()
    return {"jobs": [{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(r).items()} for r in rows]}


@router.post("/dlq/{job_id}/retry")
def retry_dlq_job(job_id: str, principal: AuthPrincipal = Depends(require_roles("admin"))):
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE processing_jobs
                SET status = 'queued', attempt_count = 0, dead_lettered_at = NULL,
                    error_message = NULL, updated_at = now()
                WHERE id = %s::uuid
                RETURNING id, status
                """,
                (job_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Job introuvable.")
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'admin.dlq_retry', 'processing_job', %s::uuid, '{}'::jsonb)
                """,
                (principal.user_id, job_id),
            )
    return {"job_id": str(row["id"]), "status": row["status"]}


@router.get("/usage")
def admin_usage_ledger(
    limit: int = Query(default=100, ge=1, le=500),
    principal: AuthPrincipal = Depends(require_roles("admin")),
):
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, user_id, operation, provider, model_name,
                       input_tokens, output_tokens, duration_ms,
                       estimated_cost_usd, correlation_id, created_at
                FROM usage_ledger
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (limit,),
            )
            rows = cur.fetchall()
    return {
        "entries": [
            {
                **{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(r).items()},
                "estimated_cost_usd": float(r["estimated_cost_usd"] or 0.0),
            }
            for r in rows
        ]
    }


@router.get("/audit")
def admin_audit_events(
    limit: int = Query(default=100, ge=1, le=500),
    principal: AuthPrincipal = Depends(require_roles("admin")),
):
    """Audit trail strictly restricted to app_admin (CDC §12.2)."""
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, actor_user_id, action, entity_type, entity_id, metadata, created_at
                FROM audit_events
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (limit,),
            )
            rows = cur.fetchall()
    return {
        "events": [
            {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(r).items()}
            for r in rows
        ]
    }


@router.get("/users")
def admin_list_users(principal: AuthPrincipal = Depends(require_roles("admin"))):
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT u.id, u.email, u.status, u.email_verified_at, u.created_at,
                       p.display_name, p.platform_role, p.country_code, p.requires_guardian_consent
                FROM users u
                LEFT JOIN user_profiles p ON p.user_id = u.id
                ORDER BY u.created_at DESC
                LIMIT 200
                """
            )
            rows = cur.fetchall()
    return {"users": [{k: (str(v) if k == "id" else v) for k, v in dict(r).items()} for r in rows]}


@router.patch("/users/{user_id}/status")
def admin_update_user_status(
    user_id: str,
    payload: UpdateUserStatusRequest,
    principal: AuthPrincipal = Depends(require_roles("admin")),
):
    if payload.status not in ("pending", "active", "suspended", "deleted"):
        raise HTTPException(status_code=400, detail="Statut invalide.")
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE users SET status = %s, updated_at = now() WHERE id = %s::uuid RETURNING id, status",
                (payload.status, user_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Utilisateur introuvable.")
            cur.execute(
                """
                INSERT INTO audit_events (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (%s::uuid, 'admin.user_status_change', 'user', %s::uuid, %s::jsonb)
                """,
                (principal.user_id, user_id, json.dumps({"new_status": payload.status})),
            )
    return {"user_id": str(row["id"]), "status": row["status"]}
