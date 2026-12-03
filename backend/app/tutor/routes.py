"""Tutoring conversations, synchronous RAG + SSE streaming with event_id, and citation flagging (F-008..F-012)."""

from __future__ import annotations

import json
import threading
import time
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.cas.engine import extract_cag_computation_block
from app.core.config import get_settings
from app.core.db import db_transaction
from app.core.observability import metrics
from app.core.rate_limit import get_limiter
from app.identity.deps import AuthPrincipal, require_active_user
from app.orchestrator.router import (
    GeneratedTutorTurn,
    MinorConsentBlockedError,
    PreparedTutorTurn,
    QuotaExceededError,
    apply_web_search_complement,
    check_monthly_ai_budget,
    execute_tutor_generation,
    finalize_tutor_turn,
    format_cognitive_brief_for_prompt,
    prepare_tutor_turn,
)
from app.tutor.llm_gateway import (
    LLMProviderUnavailableError,
    _resolve_gemini_interaction_model,
    stream_pedagogical_reply,
    stream_text_chunks,
)
from app.tutor.pedagogy import build_system_prompt
from app.verifier.critic import (
    DISTRESS_SAFE_RESPONSE,
    HONEST_FALLBACK_MESSAGE,
    INSUFFICIENT_SUPPORT_MESSAGE,
    MINOR_SAFETY_FALLBACK_MESSAGE,
    MinorStreamSafetyBuffer,
    VerificationResult,
    compute_operational_evidence_score,
    detect_distress,
    verify_and_ground_response,
)

router = APIRouter(tags=["Tutorat & RAG"])
_sse_lock = threading.Lock()


def _inc_sse() -> None:
    inc_fn = getattr(metrics, "inc_sse", None)
    if callable(inc_fn):
        inc_fn()
        return
    with _sse_lock:
        metrics.sse_active_streams += 1


def _dec_sse() -> None:
    dec_fn = getattr(metrics, "dec_sse", None)
    if callable(dec_fn):
        dec_fn()
        return
    with _sse_lock:
        metrics.sse_active_streams = max(0, metrics.sse_active_streams - 1)


class CreateConversationRequest(BaseModel):
    course_id: Optional[str] = None
    primary_resource_id: Optional[str] = None
    title: Optional[str] = Field(default="Session de tutorat", max_length=240)
    tutor_mode: str = Field(
        default="explain",
        pattern="^(explain|guided_practice|revision|exam_prep|socratic|document_qa)$",
    )
    learner_goal: Optional[str] = None


class SendMessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=4000)
    mode: Optional[str] = Field(
        default=None,
        pattern="^(explain|guided_practice|revision|exam_prep|socratic|document_qa)$",
    )
    course_id: Optional[str] = None
    resource_ids: Optional[List[str]] = None
    explicit_version_id: Optional[str] = None
    support_only: bool = True
    allow_web_search: bool = False


class FlagCitationRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post("/conversations", status_code=status.HTTP_201_CREATED)
def create_conversation(payload: CreateConversationRequest, principal: AuthPrincipal = Depends(require_active_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO conversations (user_id, course_id, primary_resource_id, title, tutor_mode)
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s)
                RETURNING id, user_id, course_id, primary_resource_id, title, tutor_mode, created_at
                """,
                (
                    principal.user_id,
                    payload.course_id,
                    payload.primary_resource_id,
                    payload.title,
                    payload.tutor_mode,
                ),
            )
            conv = cur.fetchone()
            cur.execute(
                """
                INSERT INTO tutor_sessions (user_id, conversation_id, course_id, mode, learner_goal)
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s)
                RETURNING id
                """,
                (principal.user_id, conv["id"], payload.course_id, payload.tutor_mode, payload.learner_goal),
            )
            sess_id = str(cur.fetchone()["id"])
    return {
        **{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(conv).items()},
        "tutor_session_id": sess_id,
    }


@router.get("/conversations")
def list_conversations(principal: AuthPrincipal = Depends(require_active_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, course_id, primary_resource_id, title, tutor_mode, created_at, updated_at
                FROM conversations
                ORDER BY updated_at DESC
                LIMIT 50
                """
            )
            rows = cur.fetchall()
    return {
        "conversations": [
            {k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(r).items()}
            for r in rows
        ]
    }


@router.get("/conversations/{conversation_id}/messages")
def list_conversation_messages(conversation_id: str, principal: AuthPrincipal = Depends(require_active_user)):
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, conversation_id, role, content, message_status,
                       model_provider, model_name, input_tokens, output_tokens, latency_ms, created_at
                FROM messages
                WHERE conversation_id = %s::uuid
                ORDER BY created_at ASC
                """,
                (conversation_id,),
            )
            msgs = cur.fetchall()
            msg_ids = [str(m["id"]) for m in msgs]
            cits_by_msg: dict[str, list[dict]] = {}
            if msg_ids:
                cur.execute(
                    """
                    SELECT mc.id, mc.message_id, mc.resource_id, mc.resource_version_id,
                           mc.source_block_id, mc.chunk_id, mc.quote_text, mc.page_number,
                           mc.relevance_score, mc.citation_order, mc.citation_mapping_status,
                           mc.flagged_incorrect, mc.flagged_reason,
                           lr.title AS resource_title, rv.version_no, sb.extraction_confidence
                    FROM message_citations mc
                    LEFT JOIN learning_resources lr ON lr.id = mc.resource_id
                    LEFT JOIN resource_versions rv ON rv.id = mc.resource_version_id
                    LEFT JOIN source_blocks sb ON sb.id = mc.source_block_id
                    WHERE mc.message_id = ANY(%s::uuid[])
                    ORDER BY mc.citation_order ASC
                    """,
                    (msg_ids,),
                )
                for c in cur.fetchall():
                    mid = str(c["message_id"])
                    cits_by_msg.setdefault(mid, []).append(
                        {
                            **{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(c).items()},
                            "relevance_score": float(c["relevance_score"]) if c["relevance_score"] is not None else None,
                            "extraction_confidence": float(c["extraction_confidence"]) if c["extraction_confidence"] is not None else None,
                        }
                    )

    return {
        "messages": [
            {
                **{k: (str(v) if k.endswith("id") and v is not None else v) for k, v in dict(m).items()},
                "citations": cits_by_msg.get(str(m["id"]), []),
            }
            for m in msgs
        ]
    }


def _prepare_turn_tx1(
    conversation_id: str,
    payload: SendMessageRequest,
    principal: AuthPrincipal,
) -> PreparedTutorTurn:
    """Phase 1 (Tx 1): validate consent/budget/quota, persist user msg & retrieve evidence, then commit & close DB."""
    try:
        # Check global monthly AI budget BEFORE opening the app_runtime transaction (no nested DB connections)
        check_monthly_ai_budget()
        with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
            return prepare_tutor_turn(
                conn,
                user_id=principal.user_id,
                conversation_id=conversation_id,
                user_content=payload.content,
                requested_mode=payload.mode,
                course_id=payload.course_id,
                resource_ids=payload.resource_ids,
                explicit_version_id=payload.explicit_version_id,
                support_only=payload.support_only,
                allow_web_search=payload.allow_web_search,
                check_budget=False,
            )
    except MinorConsentBlockedError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except QuotaExceededError as exc:
        raise HTTPException(
            status_code=429,
            detail=str(exc),
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


def _execute_turn(conversation_id: str, payload: SendMessageRequest, principal: AuthPrincipal):
    prepared = _prepare_turn_tx1(conversation_id, payload, principal)
    try:
        try:
            generated = execute_tutor_generation(prepared)
        finally:
            if prepared.slot_acquired:
                get_limiter().release_llm_slot()
                prepared.slot_acquired = False
    except LLMProviderUnavailableError as exc:
        raise HTTPException(
            status_code=503,
            detail=str(exc),
            headers={"Retry-After": "15"},
        ) from exc

    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        return finalize_tutor_turn(conn, prepared, generated)


@router.post("/conversations/{conversation_id}/messages")
def send_message(
    conversation_id: str,
    payload: SendMessageRequest,
    principal: AuthPrincipal = Depends(require_active_user),
):
    outcome = _execute_turn(conversation_id, payload, principal)
    return {
        "user_message_id": outcome.user_message_id,
        "assistant_message_id": outcome.assistant_message_id,
        "answer": outcome.answer,
        "mode_used": outcome.mode_used,
        "decision": outcome.decision,
        "evidence_score": outcome.evidence_score,
        "provider": outcome.provider,
        "model_name": outcome.model_name,
        "is_simulated": outcome.is_simulated,
        "input_tokens": outcome.input_tokens,
        "output_tokens": outcome.output_tokens,
        "latency_ms": outcome.latency_ms,
        "estimated_cost_usd": outcome.estimated_cost_usd,
        "prompt_injection_detected": outcome.prompt_injection_detected,
        "warnings": outcome.warnings,
        "correlation_id": outcome.correlation_id,
        "web_sources": outcome.web_sources,
        "citations": [
            {
                "id": c.id,
                "source_block_id": c.source_block_id,
                "resource_id": c.resource_id,
                "resource_version_id": c.resource_version_id,
                "resource_title": c.resource_title,
                "version_no": c.version_no,
                "page_number": c.page_number,
                "chunk_id": c.chunk_id,
                "quote_text": c.quote_text,
                "relevance_score": c.relevance_score,
                "extraction_confidence": c.extraction_confidence,
                "uncertain_ocr_warning": c.uncertain_ocr_warning,
            }
            for c in outcome.citations
        ],
    }


@router.post("/conversations/{conversation_id}/messages/stream")
def send_message_sse(
    conversation_id: str,
    payload: SendMessageRequest,
    last_event_id: Optional[str] = Header(default=None, alias="Last-Event-ID"),
    principal: AuthPrincipal = Depends(require_active_user),
):
    """Server-Sent Events progressive streaming response with event_id, Last-Event-ID & heartbeat (CDC §11.1 & §13.4)."""
    prepared = _prepare_turn_tx1(conversation_id, payload, principal)
    settings = get_settings()

    def event_generator():
        _inc_sse()
        seq = 1
        stream_id = str(uuid.uuid4())[:8]
        if last_event_id and "-" in last_event_id:
            try:
                seq = max(1, int(last_event_id.rsplit("-", 1)[-1]) + 1)
            except ValueError:
                seq = 1
        last_heartbeat = time.monotonic()

        try:
            # Emit SSE comment heartbeat immediately so headers/first byte flush without blocking on LLM
            yield ": heartbeat\n\n"

            is_distress = detect_distress(prepared.user_content)
            if is_distress:
                prelim_score = 0.0
                prelim_decision = "safety_refusal"
                eff_provider = "safety-critic"
                eff_model = "distress-guard"
                is_sim = True
            else:
                usable_cands = [
                    c for c in prepared.candidates
                    if c.extraction_confidence is not None and c.extraction_confidence >= 0.70
                ]
                prelim_score = compute_operational_evidence_score(prepared.user_content, prepared.candidates)
                if not prepared.candidates:
                    prelim_decision = "no_source"
                elif not usable_cands or (prelim_score < 0.60 and prepared.support_only):
                    prelim_decision = "insufficient_support"
                elif prelim_score < 0.80:
                    prelim_decision = "cautious"
                else:
                    prelim_decision = "direct"

                eff_provider = settings.effective_llm_provider
                eff_model = (
                    _resolve_gemini_interaction_model(settings.gemini_chat_model)
                    if eff_provider == "gemini"
                    else (settings.openai_chat_model if eff_provider == "openai" else "mock-pedagogical-v2-deterministic")
                )
                if prelim_decision in ("no_source", "insufficient_support"):
                    eff_provider = "deterministic-fallback"
                    eff_model = "no-source-fallback"
                is_sim = eff_provider in ("mock-pedagogical-v2", "deterministic-fallback")

            meta = {
                "user_message_id": prepared.user_message_id,
                "assistant_message_id": None,
                "mode_used": prepared.mode,
                "decision": prelim_decision,
                "evidence_score": prelim_score,
                "provider": eff_provider,
                "model_name": eff_model,
                "is_simulated": is_sim,
                "correlation_id": prepared.correlation_id,
                "resumed_from_event_id": last_event_id,
            }
            yield f"id: {stream_id}-{seq}\nevent: meta\ndata: {json.dumps(meta, ensure_ascii=False)}\n\n"
            seq += 1

            llm_res = None
            safety_buffer = MinorStreamSafetyBuffer(is_minor=prepared.is_minor_account)
            if is_distress:
                draft_text = DISTRESS_SAFE_RESPONSE
                cited_ids: List[str] = []
                for piece in stream_text_chunks(draft_text):
                    yield f"id: {stream_id}-{seq}\nevent: token\ndata: {json.dumps({'text': piece}, ensure_ascii=False)}\n\n"
                    seq += 1
                provider = "safety-critic"
                model_name = "distress-guard"
                is_simulated = True
                in_tok = max(1, len(prepared.user_content.split()))
                out_tok = max(10, len(draft_text.split()))
                latency_ms = 1
                cost_usd = 0.0
            elif prelim_decision == "no_source":
                draft_text = HONEST_FALLBACK_MESSAGE
                cited_ids = []
                for piece in stream_text_chunks(draft_text):
                    yield f"id: {stream_id}-{seq}\nevent: token\ndata: {json.dumps({'text': piece}, ensure_ascii=False)}\n\n"
                    seq += 1
                provider = "deterministic-fallback"
                model_name = "no-source-fallback"
                is_simulated = True
                in_tok = max(1, len(prepared.user_content.split()))
                out_tok = max(12, len(draft_text.split()))
                latency_ms = 1
                cost_usd = 0.0
            elif prelim_decision == "insufficient_support":
                draft_text = INSUFFICIENT_SUPPORT_MESSAGE
                cited_ids = []
                for piece in stream_text_chunks(draft_text):
                    yield f"id: {stream_id}-{seq}\nevent: token\ndata: {json.dumps({'text': piece}, ensure_ascii=False)}\n\n"
                    seq += 1
                provider = "deterministic-fallback"
                model_name = "insufficient-support-fallback"
                is_simulated = True
                in_tok = max(1, len(prepared.user_content.split()))
                out_tok = max(12, len(draft_text.split()))
                latency_ms = 1
                cost_usd = 0.0
            else:
                if prelim_decision == "cautious":
                    cautious_prefix = (
                        "Réponse prudente (certains détails peuvent nécessiter une confirmation sur votre support) :\n\n"
                    )
                    yield f"id: {stream_id}-{seq}\nevent: token\ndata: {json.dumps({'text': cautious_prefix}, ensure_ascii=False)}\n\n"
                    seq += 1

                system_prompt = build_system_prompt(prepared.mode, education_level=prepared.education_level)
                formatted_brief = format_cognitive_brief_for_prompt(prepared.cognitive_brief_prompt)
                if formatted_brief:
                    system_prompt = f"{system_prompt}\n\n{formatted_brief}"
                for ev in stream_pedagogical_reply(
                    system_prompt=system_prompt,
                    user_query=prepared.user_content,
                    mode=prepared.mode,
                    candidates=prepared.candidates,
                    socratic_hint_count=prepared.socratic_hint_count,
                    history_messages=prepared.history,
                ):
                    if time.monotonic() - last_heartbeat >= 15.0:
                        yield ": heartbeat\n\n"
                        last_heartbeat = time.monotonic()
                    if ev.kind == "delta" and ev.text:
                        for safe_piece in safety_buffer.push(ev.text):
                            yield f"id: {stream_id}-{seq}\nevent: token\ndata: {json.dumps({'text': safe_piece}, ensure_ascii=False)}\n\n"
                            seq += 1
                            last_heartbeat = time.monotonic()
                        if safety_buffer.blocked:
                            yield (
                                f"id: {stream_id}-{seq}\nevent: retract\n"
                                f"data: {json.dumps({'reason': 'minor_safety_guard', 'replacement_text': MINOR_SAFETY_FALLBACK_MESSAGE}, ensure_ascii=False)}\n\n"
                            )
                            seq += 1
                            break
                    elif ev.kind == "final" and ev.result is not None:
                        llm_res = ev.result

                if not safety_buffer.blocked:
                    for tail_piece in safety_buffer.flush():
                        yield f"id: {stream_id}-{seq}\nevent: token\ndata: {json.dumps({'text': tail_piece}, ensure_ascii=False)}\n\n"
                        seq += 1
                    if safety_buffer.blocked:
                        yield (
                            f"id: {stream_id}-{seq}\nevent: retract\n"
                            f"data: {json.dumps({'reason': 'minor_safety_guard', 'replacement_text': MINOR_SAFETY_FALLBACK_MESSAGE}, ensure_ascii=False)}\n\n"
                        )
                        seq += 1

                if safety_buffer.blocked:
                    draft_text = MINOR_SAFETY_FALLBACK_MESSAGE
                    cited_ids = []
                    provider = "safety-critic"
                    model_name = "minor-safety-guard"
                    is_simulated = True
                    in_tok = max(1, len(prepared.user_content.split()))
                    out_tok = max(10, len(draft_text.split()))
                    latency_ms = 1
                    cost_usd = 0.0
                else:
                    if llm_res is None:
                        raise LLMProviderUnavailableError("Flux LLM interrompu avant complétion.")
                    draft_text = llm_res.content
                    cited_ids = llm_res.cited_block_ids
                    provider = llm_res.provider
                    model_name = llm_res.model_name
                    is_simulated = llm_res.is_simulated
                    in_tok = llm_res.input_tokens
                    out_tok = llm_res.output_tokens
                    latency_ms = llm_res.latency_ms
                    cost_usd = llm_res.estimated_cost_usd

            if prepared.slot_acquired:
                get_limiter().release_llm_slot()
                prepared.slot_acquired = False

            if is_distress or safety_buffer.blocked:
                verification = VerificationResult(
                    decision="safety_refusal",
                    evidence_score=0.0,
                    verified_answer=draft_text,
                    citations=[],
                    prompt_injection_detected=False,
                    warnings=["Alerte sécurité déclenchée pendant la génération."],
                )
            else:
                verification = verify_and_ground_response(
                    query=prepared.user_content,
                    draft_answer=draft_text,
                    candidates=prepared.candidates,
                    cited_block_ids=cited_ids,
                    support_only=prepared.support_only,
                )

            if (
                not is_distress
                and not safety_buffer.blocked
                and prepared.mode not in ("socratic", "guided_practice")
            ):
                cag = None
                try:
                    cag = extract_cag_computation_block(prepared.user_content)
                except Exception:
                    cag = None
                if cag is not None and (
                    not prepared.support_only
                    or verification.decision not in ("insufficient_support", "no_source")
                ):
                    cag_section = (
                        "\n\n---\n### Vérification symbolique pas-à-pas (CAS/CAG local)\n"
                        f"{cag['markdown']}"
                    )
                    verification.verified_answer = f"{verification.verified_answer}{cag_section}"
                    for piece in stream_text_chunks(cag_section):
                        yield (
                            f"id: {stream_id}-{seq}\nevent: token\n"
                            f"data: {json.dumps({'text': piece}, ensure_ascii=False)}\n\n"
                        )
                        seq += 1

            web_sources: List[dict] = []
            if not is_distress and not safety_buffer.blocked:
                web_sources, web_section = apply_web_search_complement(
                    verification,
                    query=prepared.user_content,
                    subject=prepared.subject,
                    education_level=prepared.education_level,
                    is_minor_account=prepared.is_minor_account,
                    allow_web_search=prepared.allow_web_search,
                    support_only=prepared.support_only,
                )
                if web_section:
                    for piece in stream_text_chunks(web_section):
                        yield (
                            f"id: {stream_id}-{seq}\nevent: token\n"
                            f"data: {json.dumps({'text': piece}, ensure_ascii=False)}\n\n"
                        )
                        seq += 1

            generated = GeneratedTutorTurn(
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
            with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
                outcome = finalize_tutor_turn(conn, prepared, generated)

            cits_payload = [
                {
                    "id": c.id,
                    "source_block_id": c.source_block_id,
                    "resource_id": c.resource_id,
                    "resource_version_id": c.resource_version_id,
                    "resource_title": c.resource_title,
                    "version_no": c.version_no,
                    "page_number": c.page_number,
                    "quote_text": c.quote_text,
                    "relevance_score": c.relevance_score,
                    "extraction_confidence": c.extraction_confidence,
                    "uncertain_ocr_warning": c.uncertain_ocr_warning,
                }
                for c in outcome.citations
            ]
            yield (
                f"id: {stream_id}-{seq}\nevent: citations\n"
                f"data: {json.dumps({'assistant_message_id': outcome.assistant_message_id, 'decision': outcome.decision, 'evidence_score': outcome.evidence_score, 'citations': cits_payload, 'web_sources': outcome.web_sources, 'warnings': outcome.warnings}, ensure_ascii=False)}\n\n"
            )
            seq += 1
            yield (
                f"id: {stream_id}-{seq}\nevent: done\n"
                f"data: {json.dumps({'status': 'complete', 'assistant_message_id': outcome.assistant_message_id, 'web_sources': outcome.web_sources}, ensure_ascii=False)}\n\n"
            )
        except LLMProviderUnavailableError as exc:
            yield f"id: {stream_id}-{seq}\nevent: error\ndata: {json.dumps({'detail': str(exc), 'status_code': 503}, ensure_ascii=False)}\n\n"
        finally:
            if prepared.slot_acquired:
                get_limiter().release_llm_slot()
                prepared.slot_acquired = False
            _dec_sse()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/citations/{citation_id}/flag")
def flag_incorrect_citation(
    citation_id: str,
    payload: FlagCitationRequest,
    principal: AuthPrincipal = Depends(require_active_user),
):
    """Allow learner/teacher to flag an incorrect citation and inspect alternative blocks (CDC §9.1)."""
    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE message_citations
                SET flagged_incorrect = true, flagged_reason = %s, flagged_at = now()
                WHERE id = %s::uuid
                RETURNING id, resource_version_id, source_block_id, flagged_incorrect, flagged_at
                """,
                (payload.reason, citation_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Citation introuvable ou non autorisée.")

            # Propose up to 3 alternative SourceBlocks from the same resource version
            cur.execute(
                """
                SELECT sb.id, rp.page_number, sb.text_content, sb.extraction_confidence
                FROM source_blocks sb
                LEFT JOIN resource_pages rp ON rp.id = sb.resource_page_id
                WHERE sb.resource_version_id = %s::uuid
                  AND sb.id <> COALESCE(%s::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
                  AND sb.extraction_confidence >= 0.70
                ORDER BY sb.ordinal ASC
                LIMIT 3
                """,
                (row["resource_version_id"], row["source_block_id"]),
            )
            alternatives = cur.fetchall()

    return {
        "citation_id": str(row["id"]),
        "flagged_incorrect": True,
        "flagged_at": row["flagged_at"],
        "alternatives": [
            {
                "source_block_id": str(a["id"]),
                "page_number": a["page_number"],
                "excerpt": (a["text_content"] or "")[:240],
                "extraction_confidence": float(a["extraction_confidence"]),
            }
            for a in alternatives
        ],
    }
