"""Tutoring conversations, synchronous RAG + SSE streaming with event_id, and citation flagging (F-008..F-012)."""

from __future__ import annotations

import json
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.core.db import db_transaction
from app.core.observability import metrics
from app.identity.deps import AuthPrincipal, get_current_user
from app.orchestrator.router import (
    MinorConsentBlockedError,
    QuotaExceededError,
    handle_tutor_turn,
)
from app.tutor.llm_gateway import LLMProviderUnavailableError, stream_text_chunks

router = APIRouter(tags=["Tutorat & RAG"])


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


class FlagCitationRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post("/conversations", status_code=status.HTTP_201_CREATED)
def create_conversation(payload: CreateConversationRequest, principal: AuthPrincipal = Depends(get_current_user)):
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
def list_conversations(principal: AuthPrincipal = Depends(get_current_user)):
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
def list_conversation_messages(conversation_id: str, principal: AuthPrincipal = Depends(get_current_user)):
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


def _execute_turn(conversation_id: str, payload: SendMessageRequest, principal: AuthPrincipal):
    try:
        with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
            return handle_tutor_turn(
                conn,
                user_id=principal.user_id,
                conversation_id=conversation_id,
                user_content=payload.content,
                requested_mode=payload.mode,
                course_id=payload.course_id,
                resource_ids=payload.resource_ids,
                explicit_version_id=payload.explicit_version_id,
                support_only=payload.support_only,
            )
    except MinorConsentBlockedError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except QuotaExceededError as exc:
        raise HTTPException(
            status_code=429,
            detail=str(exc),
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc
    except LLMProviderUnavailableError as exc:
        raise HTTPException(
            status_code=503,
            detail=str(exc),
            headers={"Retry-After": "15"},
        ) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/conversations/{conversation_id}/messages")
def send_message(
    conversation_id: str,
    payload: SendMessageRequest,
    principal: AuthPrincipal = Depends(get_current_user),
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
        "citations": [
            {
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
    principal: AuthPrincipal = Depends(get_current_user),
):
    """Server-Sent Events streaming response with event_id and heartbeat (CDC §11.1 & §13.4)."""
    outcome = _execute_turn(conversation_id, payload, principal)

    def event_generator():
        metrics.sse_active_streams += 1
        seq = 1
        stream_id = str(uuid.uuid4())[:8]
        try:
            meta = {
                "assistant_message_id": outcome.assistant_message_id,
                "mode_used": outcome.mode_used,
                "decision": outcome.decision,
                "evidence_score": outcome.evidence_score,
                "provider": outcome.provider,
                "model_name": outcome.model_name,
                "is_simulated": outcome.is_simulated,
                "correlation_id": outcome.correlation_id,
            }
            yield f"id: {stream_id}-{seq}\nevent: meta\ndata: {json.dumps(meta, ensure_ascii=False)}\n\n"
            seq += 1

            for piece in stream_text_chunks(outcome.answer):
                yield f"id: {stream_id}-{seq}\nevent: token\ndata: {json.dumps({'text': piece}, ensure_ascii=False)}\n\n"
                seq += 1

            cits_payload = [
                {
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
            yield f"id: {stream_id}-{seq}\nevent: citations\ndata: {json.dumps({'citations': cits_payload, 'warnings': outcome.warnings}, ensure_ascii=False)}\n\n"
            seq += 1
            yield f"id: {stream_id}-{seq}\nevent: done\ndata: {json.dumps({'status': 'complete'}, ensure_ascii=False)}\n\n"
        finally:
            metrics.sse_active_streams = max(0, metrics.sse_active_streams - 1)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/citations/{citation_id}/flag")
def flag_incorrect_citation(
    citation_id: str,
    payload: FlagCitationRequest,
    principal: AuthPrincipal = Depends(get_current_user),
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
