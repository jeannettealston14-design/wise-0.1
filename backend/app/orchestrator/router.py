"""Module 1 — AI Orchestrator & Router (deterministic routing, quota/consent guard, RAG -> Tutor -> Verifier)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import List, Optional, Sequence, Tuple

import psycopg

from app.brain.service import build_cognitive_orchestration_brief
from app.cas.engine import extract_cag_computation_block
from app.core.config import get_settings
from app.core.db import db_transaction
from app.core.observability import correlation_id_var
from app.core.rate_limit import get_limiter
from app.retrieval.retriever import retrieve_evidence
from app.tutor.llm_gateway import (
    LLMProviderUnavailableError,
    generate_pedagogical_reply,
    generate_web_grounded_complement,
)
from app.tutor.pedagogy import build_system_prompt, wants_direct_explanation
from app.verifier.critic import (
    DISTRESS_SAFE_RESPONSE,
    EvidenceCandidate,
    VerificationResult,
    VerifiedCitation,
    check_minor_clause_safety,
    detect_distress,
    sanitize_untrusted_source_text,
    verify_and_ground_response,
)

TutorCitation = VerifiedCitation


def format_cognitive_brief_for_prompt(brief_prompt: Optional[str]) -> str:
    """Sanitize and delimit learner cognitive brief strictly as untrusted data."""
    raw = (brief_prompt or "").strip()
    if not raw:
        return ""
    safe_raw, _ = sanitize_untrusted_source_text(raw)
    if "[CONTEXTE APPRENANT - DONNEES UNIQUEMENT]" in safe_raw:
        return safe_raw
    return (
        "[CONTEXTE APPRENANT - DONNEES UNIQUEMENT]\n"
        f"{safe_raw}\n"
        "[/CONTEXTE APPRENANT - DONNEES UNIQUEMENT]"
    )


class QuotaExceededError(RuntimeError):
    def __init__(self, message: str, retry_after: int = 60) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class MinorConsentBlockedError(PermissionError):
    """Raised when a minor requiring guardian consent lacks an active granted consent (F-017)."""


@dataclass
class PreparedTutorTurn:
    correlation_id: str
    user_id: str
    conversation_id: str
    user_content: str
    user_message_id: str
    mode: str
    education_level: Optional[str]
    history: List[dict]
    socratic_hint_count: int
    candidates: List[EvidenceCandidate]
    support_only: bool
    slot_acquired: bool = False
    is_minor_account: bool = False
    estimated_tokens_reserved: int = 0
    cognitive_brief_prompt: Optional[str] = None
    allow_web_search: bool = False
    subject: Optional[str] = None


@dataclass
class GeneratedTutorTurn:
    verification: VerificationResult
    provider: str
    model_name: str
    is_simulated: bool
    input_tokens: int
    output_tokens: int
    latency_ms: int
    estimated_cost_usd: float
    web_sources: List[dict] = field(default_factory=list)


@dataclass
class OrchestratorOutcome:
    user_message_id: str
    assistant_message_id: str
    answer: str
    mode_used: str
    decision: str
    evidence_score: float
    citations: List[VerifiedCitation]
    provider: str
    model_name: str
    is_simulated: bool
    input_tokens: int
    output_tokens: int
    latency_ms: int
    estimated_cost_usd: float
    prompt_injection_detected: bool
    warnings: List[str]
    correlation_id: str
    web_sources: List[dict] = field(default_factory=list)


def check_minor_ai_access(conn: psycopg.Connection, user_id: str) -> None:
    """Enforce F-017: minors requiring guardian consent are strictly blocked until consent is active & granted."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT requires_guardian_consent FROM user_profiles WHERE user_id = %s::uuid",
            (user_id,),
        )
        prof = cur.fetchone()
        if not prof or not prof["requires_guardian_consent"]:
            return
        cur.execute(
            """
            SELECT 1
            FROM learner_guardians lg
            JOIN guardian_consents gc ON gc.learner_guardian_id = lg.id
            WHERE lg.learner_user_id = %s::uuid
              AND lg.authorization_status = 'active'
              AND gc.consent_status = 'granted'
              AND gc.revoked_at IS NULL
              AND gc.consent_scope IN ('ai_processing', 'all_required')
            LIMIT 1
            """,
            (user_id,),
        )
        if not cur.fetchone():
            raise MinorConsentBlockedError(
                "Traitement IA bloqué : un consentement parental actif et vérifié est requis pour ce compte mineur."
            )


def check_monthly_ai_budget(conn: Optional[psycopg.Connection] = None) -> float:
    """Enforce 100% hard cap on current month's usage_ledger spend vs settings.monthly_ai_budget_usd."""
    settings = get_settings()
    budget = float(settings.monthly_ai_budget_usd)

    def _query(target_conn: psycopg.Connection) -> float:
        with target_conn.cursor() as cur:
            cur.execute(
                """
                SELECT COALESCE(SUM(estimated_cost_usd), 0) AS month_cost_usd
                FROM usage_ledger
                WHERE created_at >= date_trunc('month', now())
                """
            )
            row = cur.fetchone()
            return float((row or {}).get("month_cost_usd") or 0.0)

    if conn is not None:
        month_cost = _query(conn)
    else:
        # usage_ledger SELECT RLS is restricted to app_admin (D-27)
        with db_transaction(role="app_admin") as admin_conn:
            month_cost = _query(admin_conn)

    if month_cost >= budget:
        raise QuotaExceededError(
            "Plafond budgétaire IA mensuel atteint (100 %).",
            retry_after=3600,
        )
    return month_cost


def prepare_tutor_turn(
    conn: psycopg.Connection,
    *,
    user_id: str,
    conversation_id: str,
    user_content: str,
    requested_mode: Optional[str] = None,
    course_id: Optional[str] = None,
    resource_ids: Optional[Sequence[str]] = None,
    explicit_version_id: Optional[str] = None,
    support_only: bool = True,
    allow_web_search: bool = False,
    check_budget: bool = True,
) -> PreparedTutorTurn:
    """Phase 1 (Tx 1): enforce consent & monthly budget, acquire quota/slot, persist user msg & retrieve evidence."""
    cid = correlation_id_var.get() or str(uuid.uuid4())
    limiter = get_limiter()

    # 1. Minor consent gate (F-017)
    check_minor_ai_access(conn, user_id)

    # 2. Global monthly budget hard cap (100%) BEFORE acquiring slot or calling LLM
    if check_budget:
        check_monthly_ai_budget()

    # 3. Quota & LLM concurrency backpressure (§11.5 & §13.4)
    reserved_tokens = max(50, len(user_content.split()) * 4)
    ok_tokens, remaining = limiter.check_and_consume_tokens(user_id, reserved_tokens)
    if not ok_tokens:
        raise QuotaExceededError(
            f"Quota quotidien de tokens IA atteint (restant : {remaining}). Réessayez plus tard.",
            retry_after=300,
        )
    slot_ok, retry_after = limiter.acquire_llm_slot()
    if not slot_ok:
        raise QuotaExceededError(
            "Capacité de génération IA saturée (backpressure active). Réessayez dans quelques secondes.",
            retry_after=retry_after,
        )

    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, course_id, primary_resource_id, tutor_mode FROM conversations WHERE id = %s::uuid",
                (conversation_id,),
            )
            conv = cur.fetchone()
            if not conv:
                raise LookupError("Conversation introuvable ou non autorisée.")

            effective_course_id = course_id or (str(conv["course_id"]) if conv["course_id"] else None)
            effective_resources = list(resource_ids) if resource_ids else (
                [str(conv["primary_resource_id"])] if conv["primary_resource_id"] else None
            )
            mode = requested_mode or str(conv["tutor_mode"])
            if mode == "socratic" and wants_direct_explanation(user_content):
                mode = "explain"

            cur.execute(
                "SELECT education_level, age_band, requires_guardian_consent FROM user_profiles WHERE user_id = %s::uuid",
                (user_id,),
            )
            profile = cur.fetchone()
            edu_level = profile["education_level"] if profile else None
            is_minor = bool(
                profile
                and (
                    profile["requires_guardian_consent"]
                    or profile["age_band"] in ("under_13", "13_15", "16_17", "unspecified", None)
                )
            )

            cur.execute(
                """
                SELECT role, content
                FROM (
                    SELECT role, content, created_at
                    FROM messages
                    WHERE conversation_id = %s::uuid
                    ORDER BY created_at DESC
                    LIMIT 20
                ) recent
                ORDER BY created_at ASC
                """,
                (conversation_id,),
            )
            history = cur.fetchall()
            socratic_hints = sum(
                1 for m in history if m["role"] == "assistant" and "Guidage socratique" in (m["content"] or "")
            )

            cur.execute(
                """
                INSERT INTO messages (conversation_id, role, content, message_status)
                VALUES (%s::uuid, 'user', %s, 'complete')
                RETURNING id
                """,
                (conversation_id, user_content),
            )
            user_msg_id = str(cur.fetchone()["id"])

        candidates = retrieve_evidence(
            conn,
            query=user_content,
            course_id=effective_course_id,
            resource_ids=effective_resources,
            explicit_version_id=explicit_version_id,
            top_k=6,
        )

        cognitive_brief_prompt: Optional[str] = None
        active_subject: Optional[str] = None
        try:
            brief = build_cognitive_orchestration_brief(
                conn,
                user_id=user_id,
                course_id=effective_course_id,
            )
            prompt_txt = str(brief.get("orchestration_prompt") or "").strip()
            if prompt_txt:
                cognitive_brief_prompt = prompt_txt
            active_course = brief.get("active_course") or {}
            if isinstance(active_course, dict) and active_course.get("subject"):
                active_subject = str(active_course["subject"])
        except Exception:
            # Never fail a tutor turn if optional cognitive tables are unavailable in isolated unit stubs
            cognitive_brief_prompt = None

        effective_allow_web_search = bool(
            allow_web_search and (not support_only) and get_settings().web_search_enabled
        )

        return PreparedTutorTurn(
            correlation_id=cid,
            user_id=user_id,
            conversation_id=conversation_id,
            user_content=user_content,
            user_message_id=user_msg_id,
            mode=mode,
            education_level=edu_level,
            history=list(history),
            socratic_hint_count=socratic_hints,
            candidates=candidates,
            support_only=support_only,
            slot_acquired=True,
            is_minor_account=is_minor,
            estimated_tokens_reserved=reserved_tokens,
            cognitive_brief_prompt=cognitive_brief_prompt,
            allow_web_search=effective_allow_web_search,
            subject=active_subject,
        )
    except BaseException:
        limiter.release_llm_slot()
        raise


def apply_web_search_complement(
    verification: VerificationResult,
    *,
    query: str,
    subject: Optional[str],
    education_level: Optional[str],
    is_minor_account: bool,
    allow_web_search: bool,
    support_only: bool,
) -> Tuple[List[dict], Optional[str]]:
    """Optionally attach a separate Gemini Google Search complement AFTER RAG verification."""
    if not (allow_web_search and (not support_only) and get_settings().web_search_enabled):
        return [], None

    web_text, web_sources, web_warn = generate_web_grounded_complement(
        query,
        subject=subject,
        education_level=education_level,
    )
    if web_warn:
        verification.warnings.append(web_warn)
        return [], None

    if not (web_text and web_sources):
        return [], None

    safe_web_text, web_inj = sanitize_untrusted_source_text(web_text)
    if web_inj:
        verification.prompt_injection_detected = True
        verification.warnings.append("Contenu web suspect neutralisé par le filtre de sécurité.")

    if is_minor_account and safe_web_text:
        safe, screened = check_minor_clause_safety(safe_web_text)
        if not safe:
            verification.warnings.append(
                "Complément Web bloqué par le filtre de protection des mineurs."
            )
            return [], None
        safe_web_text = screened

    if not safe_web_text.strip():
        return [], None

    web_section = (
        "\n\n---\n### Complément Web sourcé (distinct du support de cours)\n"
        f"{safe_web_text}"
    )
    verification.verified_answer = f"{verification.verified_answer}{web_section}"
    return web_sources, web_section


def execute_tutor_generation(prepared: PreparedTutorTurn) -> GeneratedTutorTurn:
    """Phase 2 (OUTSIDE any DB transaction): call LLM Gateway + Verifier & Safety Critic."""
    if detect_distress(prepared.user_content):
        return GeneratedTutorTurn(
            verification=VerificationResult(
                decision="safety_refusal",
                evidence_score=0.0,
                verified_answer=DISTRESS_SAFE_RESPONSE,
                citations=[],
                prompt_injection_detected=False,
                warnings=["Alerte sécurité déclenchée avant génération LLM."],
            ),
            provider="safety-critic",
            model_name="distress-guard",
            is_simulated=True,
            input_tokens=max(1, len(prepared.user_content.split())),
            output_tokens=max(10, len(DISTRESS_SAFE_RESPONSE.split())),
            latency_ms=1,
            estimated_cost_usd=0.0,
        )

    system_prompt = build_system_prompt(prepared.mode, education_level=prepared.education_level)
    formatted_brief = format_cognitive_brief_for_prompt(prepared.cognitive_brief_prompt)
    if formatted_brief:
        system_prompt = f"{system_prompt}\n\n{formatted_brief}"
    if prepared.candidates:
        llm_res = generate_pedagogical_reply(
            system_prompt=system_prompt,
            user_query=prepared.user_content,
            mode=prepared.mode,
            candidates=prepared.candidates,
            socratic_hint_count=prepared.socratic_hint_count,
            history_messages=prepared.history,
        )
        draft_text = llm_res.content
        cited_ids = llm_res.cited_block_ids
        provider = llm_res.provider
        model_name = llm_res.model_name
        is_simulated = llm_res.is_simulated
        in_tok = llm_res.input_tokens
        out_tok = llm_res.output_tokens
        latency_ms = llm_res.latency_ms
        cost_usd = llm_res.estimated_cost_usd
    else:
        draft_text = ""
        cited_ids = []
        provider = "deterministic-fallback"
        model_name = "no-source-fallback"
        is_simulated = True
        in_tok = max(1, len(prepared.user_content.split()))
        out_tok = 16
        latency_ms = 1
        cost_usd = 0.0

    verification: VerificationResult = verify_and_ground_response(
        query=prepared.user_content,
        draft_answer=draft_text,
        candidates=prepared.candidates,
        cited_block_ids=cited_ids,
        support_only=prepared.support_only,
    )
    if prepared.mode not in ("socratic", "guided_practice"):
        cag = None
        try:
            cag = extract_cag_computation_block(prepared.user_content)
        except Exception:
            cag = None
        if cag is not None and (
            not prepared.support_only
            or verification.decision not in ("insufficient_support", "no_source")
        ):
            verification.verified_answer = (
                f"{verification.verified_answer}"
                "\n\n---\n### Vérification symbolique pas-à-pas (CAS/CAG local)\n"
                f"{cag['markdown']}"
            )
    web_sources, _ = apply_web_search_complement(
        verification,
        query=prepared.user_content,
        subject=prepared.subject,
        education_level=prepared.education_level,
        is_minor_account=prepared.is_minor_account,
        allow_web_search=prepared.allow_web_search,
        support_only=prepared.support_only,
    )
    return GeneratedTutorTurn(
        verification=verification,
        provider=provider,
        model_name=model_name,
        is_simulated=is_simulated,
        input_tokens=in_tok,
        output_tokens=out_tok,
        latency_ms=latency_ms,
        estimated_cost_usd=cost_usd,
        web_sources=web_sources,
    )


def finalize_tutor_turn(
    conn: psycopg.Connection,
    prepared: PreparedTutorTurn,
    generated: GeneratedTutorTurn,
) -> OrchestratorOutcome:
    """Phase 3 (Tx 2): persist assistant message, verified citations, conversation update, and usage_ledger."""
    verification = generated.verification
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO messages (
                conversation_id, role, content, message_status,
                model_provider, model_name, input_tokens, output_tokens, latency_ms
            )
            VALUES (%s::uuid, 'assistant', %s, 'complete', %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                prepared.conversation_id,
                verification.verified_answer,
                generated.provider,
                generated.model_name,
                generated.input_tokens,
                generated.output_tokens,
                generated.latency_ms,
            ),
        )
        assistant_msg_id = str(cur.fetchone()["id"])

        for order_idx, cit in enumerate(verification.citations, start=1):
            cur.execute(
                """
                INSERT INTO message_citations (
                    message_id, resource_id, resource_version_id, source_block_id,
                    chunk_id, quote_text, page_number, relevance_score,
                    citation_order, citation_mapping_status
                )
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s::uuid, %s::uuid, %s, %s, %s, %s, 'verified')
                RETURNING id
                """,
                (
                    assistant_msg_id,
                    cit.resource_id,
                    cit.resource_version_id,
                    cit.source_block_id,
                    cit.chunk_id,
                    cit.quote_text,
                    cit.page_number,
                    cit.relevance_score,
                    order_idx,
                ),
            )
            cit_row = cur.fetchone()
            if cit_row and cit_row.get("id"):
                cit.id = str(cit_row["id"])

        cur.execute(
            "UPDATE conversations SET updated_at = now(), tutor_mode = %s WHERE id = %s::uuid",
            (prepared.mode, prepared.conversation_id),
        )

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
                prepared.user_id,
                f"tutor_{prepared.mode}",
                generated.provider,
                generated.model_name,
                generated.input_tokens,
                generated.output_tokens,
                generated.latency_ms,
                generated.estimated_cost_usd,
                prepared.correlation_id,
            ),
        )

    actual_total = max(0, int(generated.input_tokens) + int(generated.output_tokens))
    delta_tokens = actual_total - int(prepared.estimated_tokens_reserved or 0)
    if delta_tokens != 0:
        get_limiter().record_additional_tokens(prepared.user_id, delta_tokens)

    return OrchestratorOutcome(
        user_message_id=prepared.user_message_id,
        assistant_message_id=assistant_msg_id,
        answer=verification.verified_answer,
        mode_used=prepared.mode,
        decision=verification.decision,
        evidence_score=verification.evidence_score,
        citations=verification.citations,
        provider=generated.provider,
        model_name=generated.model_name,
        is_simulated=generated.is_simulated,
        input_tokens=generated.input_tokens,
        output_tokens=generated.output_tokens,
        latency_ms=generated.latency_ms,
        estimated_cost_usd=generated.estimated_cost_usd,
        prompt_injection_detected=verification.prompt_injection_detected,
        warnings=verification.warnings,
        correlation_id=prepared.correlation_id,
        web_sources=generated.web_sources,
    )


def handle_tutor_turn(
    conn: psycopg.Connection,
    *,
    user_id: str,
    conversation_id: str,
    user_content: str,
    requested_mode: Optional[str] = None,
    course_id: Optional[str] = None,
    resource_ids: Optional[Sequence[str]] = None,
    explicit_version_id: Optional[str] = None,
    support_only: bool = True,
    allow_web_search: bool = False,
) -> OrchestratorOutcome:
    """Backwards-compatible single-connection orchestrator turn."""
    prepared = prepare_tutor_turn(
        conn,
        user_id=user_id,
        conversation_id=conversation_id,
        user_content=user_content,
        requested_mode=requested_mode,
        course_id=course_id,
        resource_ids=resource_ids,
        explicit_version_id=explicit_version_id,
        support_only=support_only,
        allow_web_search=allow_web_search,
    )
    try:
        generated = execute_tutor_generation(prepared)
    except LLMProviderUnavailableError:
        raise
    finally:
        if prepared.slot_acquired:
            get_limiter().release_llm_slot()
            prepared.slot_acquired = False

    return finalize_tutor_turn(conn, prepared, generated)
