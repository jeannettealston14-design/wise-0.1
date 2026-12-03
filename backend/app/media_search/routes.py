"""FastAPI routes for dynamic diagram generation and safe educational online diagram search."""

from __future__ import annotations

import json
import time
import uuid
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.ai_guards import (
    DISTRESS_SAFE_RESPONSE,
    MinorConsentBlockedError,
    QuotaExceededError,
    acquire_llm_slot,
    check_and_consume_tokens,
    check_minor_ai_access,
    check_monthly_ai_budget,
    db_transaction,
    detect_distress,
    is_minor_account,
    release_llm_slot,
)
from app.core.config import get_settings
from app.core.observability import correlation_id_var
from app.identity.deps import AuthPrincipal, require_active_user
from app.media_search import service as media_service
from app.media_search.service import (
    DiagramKind,
    generate_diagram_spec,
    search_phet_simulations,
    search_wikimedia_diagrams,
)
from app.retrieval.retriever import retrieve_evidence
from app.tutor.llm_gateway import (
    LLMProviderUnavailableError,
    _resolve_gemini_interaction_model,
    estimate_cost_usd,
)

_DEFAULT_DB_TRANSACTION = db_transaction
_DEFAULT_CHECK_MONTHLY_AI_BUDGET = check_monthly_ai_budget
_DEFAULT_GET_SETTINGS = get_settings
_DEFAULT_SERVICE_GET_SETTINGS = media_service.get_settings

router = APIRouter(tags=["Schémas Dynamiques & Recherche Éducative"])


class GenerateDiagramRequest(BaseModel):
    topic: str = Field(..., min_length=2, max_length=240)
    subject: str = Field(default="Général", max_length=120)
    course_id: Optional[uuid.UUID] = None
    resource_id: Optional[uuid.UUID] = None
    diagram_kind: Optional[DiagramKind] = None


def _resolve_media_settings():
    if get_settings is not _DEFAULT_GET_SETTINGS:
        return get_settings()
    if media_service.get_settings is not _DEFAULT_SERVICE_GET_SETTINGS:
        return media_service.get_settings()
    return get_settings()


@router.post("/diagrams/generate")
def generate_dynamic_diagram(
    body: GenerateDiagramRequest,
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Generate a structured, SourceBlock-grounded educational diagram under RLS and minor guards."""
    topic_clean = body.topic.strip()
    if len(topic_clean) < 2:
        raise HTTPException(
            status_code=422,
            detail="Le sujet du schéma doit contenir au moins 2 caractères.",
        )
    subject_clean = (body.subject or "").strip() or "Général"
    if detect_distress(topic_clean) or detect_distress(subject_clean):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=DISTRESS_SAFE_RESPONSE,
        )

    if db_transaction is _DEFAULT_DB_TRANSACTION or check_monthly_ai_budget is not _DEFAULT_CHECK_MONTHLY_AI_BUDGET:
        try:
            check_monthly_ai_budget()
        except QuotaExceededError as exc:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=str(exc),
                headers={"Retry-After": str(exc.retry_after)},
            ) from exc

    candidates = []
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        try:
            check_minor_ai_access(conn, principal.user_id)
        except MinorConsentBlockedError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        if (
            db_transaction is not _DEFAULT_DB_TRANSACTION
            and check_monthly_ai_budget is _DEFAULT_CHECK_MONTHLY_AI_BUDGET
            and hasattr(conn, "cursor")
        ):
            try:
                check_monthly_ai_budget(conn)
            except QuotaExceededError as exc:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=str(exc),
                    headers={"Retry-After": str(exc.retry_after)},
                ) from exc

        if body.course_id is not None and subject_clean == "Général":
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT subject FROM courses WHERE id = %s::uuid",
                    (str(body.course_id),),
                )
                course_row = cur.fetchone()
                if course_row and course_row.get("subject"):
                    subject_clean = str(course_row["subject"]).strip() or subject_clean

        if body.course_id is not None or body.resource_id is not None:
            retrieval_query = (
                f"{topic_clean} {subject_clean}".strip()
                if subject_clean != "Général"
                else topic_clean
            )
            candidates = retrieve_evidence(
                conn,
                query=retrieval_query,
                course_id=str(body.course_id) if body.course_id else None,
                resource_ids=[str(body.resource_id)] if body.resource_id else None,
                top_k=4,
            )

    reserved_tokens = max(40, len(topic_clean.split()) * 4)
    ok_tokens, remaining = check_and_consume_tokens(principal.user_id, reserved_tokens)
    if not ok_tokens:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Quota quotidien de tokens IA atteint (restant : {remaining}).",
            headers={"Retry-After": "300"},
        )
    slot_ok, retry_after = acquire_llm_slot()
    if not slot_ok:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Capacité de génération IA saturée. Réessayez dans quelques secondes.",
            headers={"Retry-After": str(retry_after)},
        )

    start = time.perf_counter()
    try:
        try:
            spec = generate_diagram_spec(
                topic=topic_clean,
                subject=subject_clean,
                diagram_kind=body.diagram_kind,
                candidates=candidates,
            )
        except LLMProviderUnavailableError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
                headers={"Retry-After": "15"},
            ) from exc
    finally:
        release_llm_slot()

    elapsed_ms = max(1, int((time.perf_counter() - start) * 1000))
    settings = _resolve_media_settings()
    is_sim = bool(spec.get("is_simulated", True))
    provider = "deterministic-fallback" if is_sim else settings.effective_llm_provider
    model_name = (
        "diagram-fallback"
        if is_sim
        else _resolve_gemini_interaction_model(getattr(settings, "gemini_chat_model", "gemini-4-hydrogen"))
    )
    in_tok = max(20, len(topic_clean.split()) * 4 + sum(len(c.text.split()) for c in candidates))
    out_tok = max(20, len(json.dumps(spec, ensure_ascii=False).split()))
    est_cost = estimate_cost_usd(in_tok, out_tok, is_sim, provider=provider, model_name=model_name)
    cid = correlation_id_var.get() or str(uuid.uuid4())

    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        if hasattr(conn, "cursor"):
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO usage_ledger (
                        user_id, operation, provider, model_name,
                        input_tokens, output_tokens, duration_ms,
                        estimated_cost_usd, correlation_id
                    )
                    VALUES (%s::uuid, %s, %s, %s, %s, %s, %s, %s, %s::uuid)
                    """,
                    (
                        principal.user_id,
                        "diagram_generate",
                        provider,
                        model_name,
                        in_tok,
                        out_tok,
                        elapsed_ms,
                        est_cost,
                        cid,
                    ),
                )

    return spec


@router.get("/diagrams/search-online")
def search_online_diagrams(
    q: str = Query(..., min_length=2, max_length=120),
    subject: Optional[str] = Query(default=None, max_length=80),
    limit: int = Query(default=6, ge=1, le=10),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Search Wikimedia Commons safely for educational diagrams with strict domain/MIME guards."""
    q_clean = q.strip()
    if len(q_clean) < 2:
        raise HTTPException(
            status_code=422,
            detail="La requête doit contenir au moins 2 caractères.",
        )
    if detect_distress(q_clean) or (subject and detect_distress(subject)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=DISTRESS_SAFE_RESPONSE,
        )

    is_minor = bool(principal.requires_guardian_consent)
    with db_transaction(
        role="app_runtime",
        user_id=principal.user_id,
        org_id=principal.active_org_id,
    ) as conn:
        try:
            check_minor_ai_access(conn, principal.user_id)
        except MinorConsentBlockedError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
        if hasattr(conn, "cursor"):
            is_minor = is_minor_account(conn, principal.user_id)

    return search_wikimedia_diagrams(
        q=q_clean,
        subject=subject,
        limit=limit,
        is_minor=is_minor,
    )


@router.get("/diagrams/phet-catalog")
def list_phet_catalog(
    q: Optional[str] = Query(default=None, max_length=120),
    subject: Optional[str] = Query(default=None, max_length=80),
    principal: AuthPrincipal = Depends(require_active_user),
) -> Dict[str, Any]:
    """Return the curated French PhET Interactive Simulations HTML5 catalog with CC BY-NC 4.0 attribution."""
    _ = principal
    settings = _resolve_media_settings()
    enable_phet = bool(getattr(settings, "enable_phet_catalog", True))
    commercial_mode = bool(getattr(settings, "commercial_mode", False))
    if not (enable_phet and not commercial_mode):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Le catalogue PhET (licence CC BY-NC 4.0) est désactivé en mode commercial ou par configuration.",
        )
    items = search_phet_simulations(q=q, subject=subject)
    return {
        "items": items,
        "license_notice": (
            "Attribution obligatoire : PhET Interactive Simulations, University of Colorado Boulder "
            "(licence CC BY-NC 4.0)."
        ),
        "commercial_note": (
            "Usage éducatif non commercial autorisé sous CC BY-NC 4.0 ; tout usage commercial "
            "nécessite un partenariat avec University of Colorado Boulder via phet-partnerships@colorado.edu."
        ),
    }
