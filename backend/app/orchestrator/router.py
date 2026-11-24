"""Module 1 — AI Orchestrator & Router (deterministic routing, quota/consent guard, RAG -> Tutor -> Verifier)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import List, Optional, Sequence

import psycopg

from app.core.observability import correlation_id_var
from app.core.rate_limit import get_limiter
from app.retrieval.retriever import retrieve_evidence
from app.tutor.llm_gateway import LLMProviderUnavailableError, generate_pedagogical_reply
from app.tutor.pedagogy import build_system_prompt, wants_direct_explanation
from app.verifier.critic import VerificationResult, VerifiedCitation, verify_and_ground_response


class QuotaExceededError(RuntimeError):
    def __init__(self, message: str, retry_after: int = 60) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class MinorConsentBlockedError(PermissionError):
    """Raised when a minor requiring guardian consent lacks an active granted consent (F-017)."""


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
) -> OrchestratorOutcome:
    """Execute one full RAG + Pedagogy + Verifier + Citation + Ledger turn inside an RLS transaction."""
    cid = correlation_id_var.get() or str(uuid.uuid4())
    limiter = get_limiter()

    # 1. Minor consent gate (F-017)
    check_minor_ai_access(conn, user_id)

    # 2. Quota & LLM concurrency backpressure (§11.5 & §13.4)
    ok_tokens, remaining = limiter.check_and_consume_tokens(user_id, max(50, len(user_content.split()) * 4))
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
                "SELECT education_level FROM user_profiles WHERE user_id = %s::uuid",
                (user_id,),
            )
            profile = cur.fetchone()
            edu_level = profile["education_level"] if profile else None

            # Fetch recent history & count prior socratic hint turns
            cur.execute(
                "SELECT role, content FROM messages WHERE conversation_id = %s::uuid ORDER BY created_at ASC LIMIT 20",
                (conversation_id,),
            )
            history = cur.fetchall()
            socratic_hints = sum(
                1 for m in history if m["role"] == "assistant" and "Guidage socratique" in (m["content"] or "")
            )

            # Persist user message
            cur.execute(
                """
                INSERT INTO messages (conversation_id, role, content, message_status)
                VALUES (%s::uuid, 'user', %s, 'complete')
                RETURNING id
                """,
                (conversation_id, user_content),
            )
            user_msg_id = str(cur.fetchone()["id"])

        # 3. Evidence Retrieval (ACL + active version + hybrid FTS/vector + RRF + SourceBlocks)
        candidates = retrieve_evidence(
            conn,
            query=user_content,
            course_id=effective_course_id,
            resource_ids=effective_resources,
            explicit_version_id=explicit_version_id,
            top_k=6,
        )

        # 4. Pedagogy Tutor + LLM Gateway
        system_prompt = build_system_prompt(mode, education_level=edu_level)
        if candidates:
            llm_res = generate_pedagogical_reply(
                system_prompt=system_prompt,
                user_query=user_content,
                mode=mode,
                candidates=candidates,
                socratic_hint_count=socratic_hints,
                history_messages=history,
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
            # Skip paid generation when zero evidence retrieved in support-only mode
            draft_text = ""
            cited_ids = []
            provider = "deterministic-fallback"
            model_name = "no-source-fallback"
            is_simulated = True
            in_tok = max(1, len(user_content.split()))
            out_tok = 16
            latency_ms = 1
            cost_usd = 0.0

        # 5. Verifier & Safety Critic
        verification: VerificationResult = verify_and_ground_response(
            query=user_content,
            draft_answer=draft_text,
            candidates=candidates,
            cited_block_ids=cited_ids,
            support_only=support_only,
        )

        # 6. Persist assistant message, verified citations (version + SourceBlock), and usage_ledger (F-020)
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
                    conversation_id,
                    verification.verified_answer,
                    provider,
                    model_name,
                    in_tok,
                    out_tok,
                    latency_ms,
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

            cur.execute(
                "UPDATE conversations SET updated_at = now(), tutor_mode = %s WHERE id = %s::uuid",
                (mode, conversation_id),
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
                    user_id,
                    f"tutor_{mode}",
                    provider,
                    model_name,
                    in_tok,
                    out_tok,
                    latency_ms,
                    cost_usd,
                    cid,
                ),
            )

        return OrchestratorOutcome(
            user_message_id=user_msg_id,
            assistant_message_id=assistant_msg_id,
            answer=verification.verified_answer,
            mode_used=mode,
            decision=verification.decision,
            evidence_score=verification.evidence_score,
            citations=verification.citations,
            provider=provider,
            model_name=model_name,
            is_simulated=is_simulated,
            input_tokens=in_tok,
            output_tokens=out_tok,
            latency_ms=latency_ms,
            estimated_cost_usd=cost_usd,
            prompt_injection_detected=verification.prompt_injection_detected,
            warnings=verification.warnings,
            correlation_id=cid,
        )
    except LLMProviderUnavailableError:
        raise
    finally:
        limiter.release_llm_slot()
