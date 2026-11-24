"""Billing quotas & user notifications endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.core.config import get_settings
from app.core.db import db_transaction
from app.identity.deps import AuthPrincipal, get_current_user

router = APIRouter(tags=["Quotas & Notifications"])


@router.get("/billing/quota")
def get_my_quota(principal: AuthPrincipal = Depends(get_current_user)):
    settings = get_settings()
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS tokens_today,
                       COALESCE(SUM(estimated_cost_usd), 0) AS cost_today_usd
                FROM usage_ledger
                WHERE user_id = %s::uuid AND created_at >= date_trunc('day', now())
                """,
                (principal.user_id,),
            )
            usage = cur.fetchone()
    used = int(usage["tokens_today"] or 0)
    return {
        "daily_token_quota": settings.user_daily_token_quota,
        "tokens_used_today": used,
        "tokens_remaining_today": max(0, settings.user_daily_token_quota - used),
        "estimated_cost_today_usd": round(float(usage["cost_today_usd"] or 0.0), 6),
    }


@router.get("/notifications")
def list_notifications(principal: AuthPrincipal = Depends(get_current_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, category, title, body, payload, read_at, created_at
                FROM notifications
                ORDER BY created_at DESC
                LIMIT 50
                """
            )
            rows = cur.fetchall()
    return {"notifications": [{k: (str(v) if k == "id" else v) for k, v in dict(r).items()} for r in rows]}


@router.post("/notifications/{notification_id}/read")
def mark_notification_read(notification_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE notifications SET read_at = now() WHERE id = %s::uuid RETURNING id, read_at",
                (notification_id,),
            )
            row = cur.fetchone()
    return {"id": str(row["id"]) if row else notification_id, "read": row is not None}
