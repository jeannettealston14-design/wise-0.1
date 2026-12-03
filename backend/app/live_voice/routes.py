"""FastAPI REST & WebSocket routes for Real-Time Bidirectional Live Voice Tutor (F-025)."""

from __future__ import annotations

import asyncio
import base64
import hmac
import json
import threading
import uuid
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.db import db_transaction
from app.core.rate_limit import get_limiter
from app.core.security import decode_access_token
from app.identity.deps import AuthPrincipal, require_active_user
from app.live_voice.failover import (
    LIVE_MODEL_CANDIDATES,
    record_live_failure,
    record_live_success,
    select_live_model,
)
from app.live_voice.service import (
    LiveVoiceSessionState,
    build_gemini_live_connect_config,
    build_live_system_instruction,
    consume_ws_ticket,
    create_live_session_state,
    get_live_voice_provider_info,
    is_session_expired,
    process_grounded_live_turn,
)
from app.orchestrator.router import (
    MinorConsentBlockedError,
    QuotaExceededError,
    check_minor_ai_access,
    check_monthly_ai_budget,
)
from app.retrieval.retriever import retrieve_evidence
from app.tutor.llm_gateway import estimate_cost_usd
from app.verifier.critic import (
    MINOR_SAFETY_FALLBACK_MESSAGE,
    MinorStreamSafetyBuffer,
    check_minor_clause_safety,
    sanitize_untrusted_source_text,
)

router = APIRouter(prefix="/live-voice", tags=["Appel Vocal Live (F-025)"])

_session_lock = threading.Lock()
_SESSIONS: Dict[str, LiveVoiceSessionState] = {}


def _save_session(state: LiveVoiceSessionState) -> None:
    with _session_lock:
        _SESSIONS[state.session_id] = state
    r = get_limiter()._get_redis()
    if r is not None:
        try:
            ttl = max(60, int(get_settings().live_voice_max_session_minutes) * 60)
            payload = json.dumps(
                {
                    "session_id": state.session_id,
                    "user_id": state.user_id,
                    "active_org_id": state.active_org_id,
                    "course_id": state.course_id,
                    "resource_ids": state.resource_ids,
                    "tutor_mode": state.tutor_mode,
                    "support_only": state.support_only,
                    "provider": state.provider,
                    "is_simulated": state.is_simulated,
                    "created_at": state.created_at.isoformat(),
                    "is_minor_account": state.is_minor_account,
                }
            )
            r.set(f"live:session:{state.session_id}", payload, ex=ttl)
            if state.ws_ticket:
                r.set(f"live:ticket:{state.session_id}", state.ws_ticket, ex=60)
                setattr(state, "_ticket_in_redis", True)
        except Exception:
            pass


def _get_session(session_id: str) -> Optional[LiveVoiceSessionState]:
    with _session_lock:
        state = _SESSIONS.get(session_id)
    if state is not None:
        return state
    r = get_limiter()._get_redis()
    if r is not None:
        try:
            raw = r.get(f"live:session:{session_id}")
            if raw:
                data = json.loads(raw)
                restored = LiveVoiceSessionState(
                    session_id=data["session_id"],
                    user_id=data["user_id"],
                    active_org_id=data.get("active_org_id"),
                    course_id=data.get("course_id"),
                    resource_ids=list(data.get("resource_ids") or []),
                    tutor_mode=data["tutor_mode"],
                    support_only=bool(data.get("support_only", True)),
                    provider=data["provider"],
                    is_simulated=bool(data.get("is_simulated", False)),
                    created_at=datetime.fromisoformat(data["created_at"]),
                    ws_ticket=None,
                    ws_ticket_expires_at=datetime.now(timezone.utc) + timedelta(seconds=60),
                    ws_ticket_used=False,
                    is_minor_account=bool(data.get("is_minor_account", False)),
                )
                setattr(restored, "_ticket_in_redis", True)
                with _session_lock:
                    _SESSIONS[session_id] = restored
                return restored
        except Exception:
            pass
    return None


def _consume_session_ws_ticket(
    session_id: str,
    state: LiveVoiceSessionState,
    candidate_ticket: Optional[str],
) -> bool:
    """Atomically consume a single-use ws_ticket via Redis GETDEL or in-memory lock."""
    if not candidate_ticket:
        return False

    r = get_limiter()._get_redis()
    if r is not None and getattr(state, "_ticket_in_redis", False):
        ticket_key = f"live:ticket:{session_id}"
        try:
            if hasattr(r, "getdel"):
                stored = r.getdel(ticket_key)
            else:
                pipe = r.pipeline()
                pipe.get(ticket_key)
                pipe.delete(ticket_key)
                stored, _ = pipe.execute()
        except Exception:
            return False

        if isinstance(stored, bytes):
            stored = stored.decode("utf-8", errors="replace")

        with _session_lock:
            expired = bool(state.ws_ticket_expires_at and datetime.now(timezone.utc) > state.ws_ticket_expires_at)
            state.ws_ticket_used = True
            state.ws_ticket = None
        if not stored or expired:
            return False
        return hmac.compare_digest(str(stored), candidate_ticket)

    with _session_lock:
        return consume_ws_ticket(state, candidate_ticket)


def _drop_session(session_id: str) -> Optional[LiveVoiceSessionState]:
    with _session_lock:
        popped = _SESSIONS.pop(session_id, None)
    r = get_limiter()._get_redis()
    if r is not None:
        try:
            r.delete(f"live:session:{session_id}", f"live:ticket:{session_id}")
        except Exception:
            pass
    return popped


def _prune_sessions() -> None:
    settings = get_settings()
    max_mins = max(1, int(settings.live_voice_max_session_minutes))
    with _session_lock:
        stale_ids = [
            sid
            for sid, s in _SESSIONS.items()
            if not s.active or is_session_expired(s, max_mins)
        ]
    for sid in stale_ids:
        _drop_session(sid)


def _record_live_usage(
    state: LiveVoiceSessionState,
    *,
    operation: str,
    input_tokens: int,
    output_tokens: int,
    duration_ms: int = 0,
) -> None:
    cost = estimate_cost_usd(
        input_tokens,
        output_tokens,
        state.is_simulated,
        provider=("gemini" if "gemini" in state.provider else state.provider),
        model_name=state.provider,
    )
    with db_transaction(role="app_runtime", user_id=state.user_id, org_id=state.active_org_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO usage_ledger (
                    user_id, operation, provider, model_name,
                    input_tokens, output_tokens, duration_ms, estimated_cost_usd, correlation_id
                )
                VALUES (%s::uuid, %s, %s, %s, %s, %s, %s, %s, %s::uuid)
                """,
                (
                    state.user_id,
                    operation,
                    state.provider,
                    state.provider,
                    max(0, input_tokens),
                    max(0, output_tokens),
                    max(0, duration_ms),
                    cost,
                    str(uuid.uuid4()),
                ),
            )


class CreateLiveSessionRequest(BaseModel):
    course_id: Optional[str] = None
    resource_ids: List[str] = Field(default_factory=list)
    tutor_mode: str = Field(default="explain", pattern="^(explain|guided_practice|socratic|document_qa)$")
    support_only: bool = True


class LiveTurnRequest(BaseModel):
    transcript: str = Field(min_length=1, max_length=2000)
    mode: Optional[str] = Field(default=None, pattern="^(explain|guided_practice|socratic|document_qa)$")


@router.get("/capabilities")
def live_voice_capabilities():
    """Return active live voice engine status (Gemini 3.8 Live vs explicit simulated fallback)."""
    return get_live_voice_provider_info()


@router.post("/sessions", status_code=status.HTTP_201_CREATED)
def start_live_voice_session(
    payload: CreateLiveSessionRequest,
    principal: AuthPrincipal = Depends(require_active_user),
):
    settings = get_settings()
    if not settings.enable_p2_live_voice:
        raise HTTPException(status_code=403, detail="L'appel vocal live est désactivé dans cette configuration.")

    if settings.is_production and not get_live_voice_provider_info()["native_gemini_live_ready"]:
        raise HTTPException(
            status_code=503,
            detail="Service vocal live Gemini indisponible en production (fail-closed).",
        )

    # Enforce F-017 minor consent and monthly AI budget BEFORE opening live voice call
    is_minor = False
    try:
        check_monthly_ai_budget()
        with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
            check_minor_ai_access(conn, principal.user_id)
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT age_band, requires_guardian_consent FROM user_profiles WHERE user_id = %s::uuid",
                    (principal.user_id,),
                )
                prof = cur.fetchone()
                is_minor = bool(
                    prof
                    and (
                        prof["requires_guardian_consent"]
                        or prof["age_band"] in ("under_13", "13_15", "16_17", "unspecified", None)
                    )
                )
    except MinorConsentBlockedError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc), headers={"Retry-After": str(exc.retry_after)}) from exc

    _prune_sessions()
    state = create_live_session_state(
        user_id=principal.user_id,
        active_org_id=principal.active_org_id,
        course_id=payload.course_id,
        resource_ids=payload.resource_ids,
        tutor_mode=payload.tutor_mode,
        support_only=payload.support_only,
        is_minor_account=is_minor,
    )
    if not state.is_simulated:
        state.provider = select_live_model()
    _save_session(state)
    return {
        "session_id": state.session_id,
        "ws_path": f"/api/v1/live-voice/ws/{state.session_id}",
        "ws_ticket": state.ws_ticket,
        "ws_ticket_expires_at": state.ws_ticket_expires_at.isoformat() if state.ws_ticket_expires_at else None,
        "max_session_minutes": settings.live_voice_max_session_minutes,
        "provider": state.provider,
        "is_simulated": state.is_simulated,
        "tutor_mode": state.tutor_mode,
        "support_only": state.support_only,
        "input_audio_mime": "audio/pcm;rate=16000",
        "output_audio_rate_hz": 24000,
    }


@router.post("/sessions/{session_id}/turn")
def send_live_voice_turn_http(
    session_id: str,
    payload: LiveTurnRequest,
    principal: AuthPrincipal = Depends(require_active_user),
):
    """HTTP fallback for live voice turns (useful when WebSocket proxy is unavailable)."""
    settings = get_settings()
    _prune_sessions()
    state = _get_session(session_id)
    if not state or state.user_id != principal.user_id or not state.active:
        raise HTTPException(status_code=404, detail="Session d'appel live introuvable ou terminée.")
    if is_session_expired(state, settings.live_voice_max_session_minutes):
        state.active = False
        _drop_session(session_id)
        raise HTTPException(status_code=408, detail="Session d'appel live expirée (durée maximale atteinte).")

    try:
        check_monthly_ai_budget()
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc), headers={"Retry-After": str(exc.retry_after)}) from exc
    ok_tokens, remaining = get_limiter().check_and_consume_tokens(
        principal.user_id, max(20, len(payload.transcript.split()) * 4)
    )
    if not ok_tokens:
        raise HTTPException(
            status_code=429,
            detail=f"Quota quotidien de tokens IA atteint (restant : {remaining}).",
            headers={"Retry-After": "300"},
        )

    with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
        candidates = retrieve_evidence(
            conn,
            query=payload.transcript,
            course_id=state.course_id,
            resource_ids=state.resource_ids or None,
            top_k=5,
        )
        turn = process_grounded_live_turn(
            state,
            user_transcript=payload.transcript,
            candidates=candidates,
            requested_mode=payload.mode,
        )
        in_tok = max(5, len(payload.transcript.split()))
        out_tok = max(10, len(turn.agent_spoken_text.split()))
        cost = estimate_cost_usd(
            in_tok,
            out_tok,
            turn.is_simulated,
            provider=("gemini" if "gemini" in turn.provider else turn.provider),
            model_name=turn.provider,
        )
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO usage_ledger (
                    user_id, operation, provider, model_name,
                    input_tokens, output_tokens, duration_ms, estimated_cost_usd, correlation_id
                )
                VALUES (%s::uuid, 'live_voice_turn', %s, %s, %s, %s, 0, %s, %s::uuid)
                """,
                (
                    principal.user_id,
                    turn.provider,
                    turn.provider,
                    in_tok,
                    out_tok,
                    cost,
                    str(uuid.uuid4()),
                ),
            )

    return {
        "session_id": turn.session_id,
        "turn_index": turn.turn_index,
        "user_transcript": turn.user_transcript,
        "agent_spoken_text": turn.agent_spoken_text,
        "mode_used": turn.mode_used,
        "decision": turn.decision,
        "evidence_score": turn.evidence_score,
        "provider": turn.provider,
        "is_simulated": turn.is_simulated,
        "warnings": turn.warnings,
        "citations": [
            {
                "source_block_id": c.source_block_id,
                "resource_id": c.resource_id,
                "resource_version_id": c.resource_version_id,
                "resource_title": c.resource_title,
                "version_no": c.version_no,
                "page_number": c.page_number,
                "quote_text": c.quote_text,
                "extraction_confidence": c.extraction_confidence,
            }
            for c in turn.citations
        ],
    }


@router.post("/sessions/{session_id}/end")
def end_live_voice_session(session_id: str, principal: AuthPrincipal = Depends(require_active_user)):
    state = _get_session(session_id)
    if state and state.user_id == principal.user_id:
        state.active = False
        _drop_session(session_id)
        return {"session_id": session_id, "status": "ended", "turns": state.turn_count}
    raise HTTPException(status_code=404, detail="Session introuvable.")


def _extract_ws_ticket_from_protocols(websocket: WebSocket) -> Tuple[Optional[str], Optional[str]]:
    raw_proto = websocket.headers.get("sec-websocket-protocol") or ""
    for proto in [p.strip() for p in raw_proto.split(",") if p.strip()]:
        if proto.startswith("ticket."):
            return proto[len("ticket.") :], proto
    return None, None


@router.websocket("/ws/{session_id}")
async def live_voice_websocket(
    websocket: WebSocket,
    session_id: str,
    ticket: Optional[str] = Query(default=None),
    token: Optional[str] = Query(default=None),
):
    """Bidirectional WebSocket for live voice tutoring (Gemini 3.8 Live proxy + grounded fallback).

    Auth requires single-use `ws_ticket` (`?ticket=` or `Sec-WebSocket-Protocol: ticket.<val>`)
    or `Authorization: Bearer <jwt>`. Raw JWT `?token=` query params are strictly rejected.
    """
    settings = get_settings()

    # Reject raw JWT in URL query params so tokens never leak into proxy/server logs
    if token is not None:
        await websocket.close(code=4401)
        return

    origin = (websocket.headers.get("origin") or "").strip()
    if origin and origin not in settings.cors_origin_list:
        await websocket.close(code=4403)
        return

    state = _get_session(session_id)
    if not state or not state.active:
        await websocket.close(code=4404)
        return

    if is_session_expired(state, settings.live_voice_max_session_minutes):
        state.active = False
        _drop_session(session_id)
        await websocket.close(code=4408)
        return

    proto_ticket, accepted_proto = _extract_ws_ticket_from_protocols(websocket)
    auth_header = websocket.headers.get("authorization") or ""
    authenticated = False

    if auth_header.lower().startswith("bearer "):
        bearer_jwt = auth_header.split(" ", 1)[1].strip()
        try:
            claims = decode_access_token(bearer_jwt)
            authenticated = str(claims.get("sub") or "") == state.user_id
        except Exception:
            authenticated = False
    else:
        candidate_ticket = ticket or proto_ticket
        authenticated = _consume_session_ws_ticket(session_id, state, candidate_ticket)

    if not authenticated:
        await websocket.close(code=4401)
        return

    # Re-verify account is still active in DB
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT status FROM users WHERE id = %s::uuid", (state.user_id,))
            user_row = cur.fetchone()
            if not user_row or user_row["status"] != "active":
                await websocket.close(code=4401)
                return

    if accepted_proto:
        await websocket.accept(subprotocol=accepted_proto)
    else:
        await websocket.accept()

    info = get_live_voice_provider_info()
    await websocket.send_json(
        {
            "type": "session_ready",
            "session_id": session_id,
            "provider": state.provider,
            "is_simulated": state.is_simulated,
            "tutor_mode": state.tutor_mode,
            "max_session_minutes": settings.live_voice_max_session_minutes,
            "input_audio_mime": "audio/pcm;rate=16000",
            "output_audio_rate_hz": 24000,
        }
    )

    try:
        if info["native_gemini_live_ready"]:
            await _run_gemini_38_live_proxy(websocket, state)
        else:
            await _run_grounded_simulated_live_ws(websocket, state)
    finally:
        state.active = False
        _drop_session(session_id)
        _prune_sessions()


async def _run_gemini_38_live_proxy(websocket: WebSocket, state: LiveVoiceSessionState) -> None:
    """Official `google-genai` async Gemini 3.8 Live bidirectional audio proxy with NON_BLOCKING RAG tool."""
    from google import genai
    from google.genai import types

    settings = get_settings()
    use_vertex = (
        settings.gemini_use_vertexai == "true"
        or (settings.gemini_use_vertexai == "auto" and settings.gemini_api_key.startswith("AQ."))
    )
    client = (
        genai.Client(vertexai=True, api_key=settings.gemini_api_key)
        if use_vertex
        else genai.Client(api_key=settings.gemini_api_key)
    )
    sys_inst = build_live_system_instruction(tutor_mode=state.tutor_mode)
    config = build_gemini_live_connect_config(sys_inst)

    last_exc: Optional[Exception] = None
    for _attempt in range(max(1, len(LIVE_MODEL_CANDIDATES))):
        active_model = select_live_model()
        state.provider = active_model
        try:
            async with client.aio.live.connect(model=active_model, config=config) as live_session:
                record_live_success(active_model)
                await _proxy_gemini_live_session(websocket, state, live_session, types, settings)
                return
        except WebSocketDisconnect:
            state.active = False
            return
        except Exception as exc:
            last_exc = exc
            close_code = getattr(exc, "code", None) or getattr(exc, "status_code", None) or 1011
            record_live_failure(active_model, int(close_code) if isinstance(close_code, int) else 1011)
    if last_exc is not None:
        raise last_exc


async def _proxy_gemini_live_session(websocket: WebSocket, state: LiveVoiceSessionState, live_session, types, settings) -> None:
    if True:
        turn_in_chars = 0
        turn_out_chars = 0
        deadline = state.created_at + timedelta(minutes=max(1, int(settings.live_voice_max_session_minutes)))
        safety_buffer = MinorStreamSafetyBuffer(is_minor=state.is_minor_account)
        pending_minor_audio: List[bytes] = []

        async def session_watchdog() -> None:
            remaining = (deadline - datetime.now(timezone.utc)).total_seconds()
            if remaining > 0:
                await asyncio.sleep(remaining)
            state.active = False
            try:
                await websocket.send_json(
                    {"type": "session_expired", "detail": "Durée maximale de session vocale atteinte."}
                )
            except Exception:
                pass
            try:
                await websocket.close(code=4408)
            except Exception:
                pass

        async def client_to_gemini() -> None:
            nonlocal turn_in_chars
            while state.active:
                msg = await websocket.receive_json()
                mtype = msg.get("type")
                if mtype == "audio_pcm" and msg.get("data_b64"):
                    raw = base64.b64decode(msg["data_b64"])
                    turn_in_chars += max(1, len(raw) // 640)
                    await live_session.send_realtime_input(
                        audio=types.Blob(data=raw, mime_type=msg.get("mime_type") or "audio/pcm;rate=16000")
                    )
                elif mtype == "audio_stream_end":
                    await live_session.send_realtime_input(audio_stream_end=True)
                elif mtype == "video_frame" and msg.get("data_b64"):
                    raw = base64.b64decode(msg["data_b64"])
                    await live_session.send_realtime_input(
                        video=types.Blob(data=raw, mime_type="image/jpeg")
                    )
                elif mtype == "transcript_turn" and msg.get("text"):
                    txt = str(msg["text"])
                    turn_in_chars += len(txt)
                    await live_session.send_realtime_input(text=txt)
                elif mtype == "set_mode" and msg.get("mode"):
                    state.tutor_mode = str(msg["mode"])
                    await live_session.send_client_content(
                        turns=types.Content(
                            role="user",
                            parts=[types.Part(text=f"Bascule maintenant en mode pédagogique : {state.tutor_mode}.")],
                        ),
                        turn_complete=False,
                    )
                elif mtype == "interrupt":
                    state.interrupted_count += 1
                    await websocket.send_json({"type": "interrupted"})

        async def gemini_to_client() -> None:
            nonlocal turn_in_chars, turn_out_chars, safety_buffer
            async for response in live_session.receive():
                # 1. Handle NON_BLOCKING RAG function calls with strict RLS scoping
                if getattr(response, "tool_call", None):
                    fn_responses = []
                    for fc in response.tool_call.function_calls:
                        if fc.name == "search_course_evidence":
                            q = str((fc.args or {}).get("query") or "")
                            with db_transaction(
                                role="app_runtime",
                                user_id=state.user_id,
                                org_id=state.active_org_id,
                            ) as conn:
                                cands = retrieve_evidence(
                                    conn,
                                    query=q,
                                    course_id=state.course_id,
                                    resource_ids=state.resource_ids or None,
                                    top_k=5,
                                )
                            cits_payload = []
                            for c in cands:
                                if c.extraction_confidence is not None and c.extraction_confidence >= 0.70:
                                    clean_q, _ = sanitize_untrusted_source_text(c.text)
                                    cits_payload.append(
                                        {
                                            "source_block_id": c.source_block_id,
                                            "resource_title": c.resource_title,
                                            "version_no": c.version_no,
                                            "page_number": c.page_number,
                                            "quote_text": clean_q[:260],
                                            "extraction_confidence": c.extraction_confidence,
                                        }
                                    )
                            await websocket.send_json({"type": "citations", "citations": cits_payload})
                            fn_responses.append(
                                types.FunctionResponse(
                                    id=fc.id,
                                    name=fc.name,
                                    response={"passages": cits_payload, "found": len(cits_payload) > 0},
                                )
                            )
                    if fn_responses:
                        await live_session.send_tool_response(function_responses=fn_responses)

                # 2. Process ALL parts in server_content (audio + transcripts + interruption)
                content = getattr(response, "server_content", None)
                if content:
                    if getattr(content, "interrupted", False):
                        pending_minor_audio.clear()
                        await websocket.send_json({"type": "interrupted"})
                    if getattr(content, "input_transcription", None) and content.input_transcription.text:
                        turn_in_chars += len(content.input_transcription.text)
                        await websocket.send_json(
                            {"type": "input_transcription", "text": content.input_transcription.text}
                        )
                    if getattr(content, "output_transcription", None) and content.output_transcription.text:
                        out_txt = content.output_transcription.text
                        turn_out_chars += len(out_txt)
                        if state.is_minor_account:
                            safe_clauses = safety_buffer.push(out_txt)
                            if safety_buffer.blocked:
                                pending_minor_audio.clear()
                                await websocket.send_json(
                                    {"type": "retract", "reason": "minor_safety_guard", "text": MINOR_SAFETY_FALLBACK_MESSAGE}
                                )
                            elif safe_clauses:
                                for audio_chunk in pending_minor_audio:
                                    await websocket.send_json(
                                        {
                                            "type": "audio_pcm_out",
                                            "data_b64": base64.b64encode(audio_chunk).decode("ascii"),
                                            "sample_rate_hz": 24000,
                                        }
                                    )
                                pending_minor_audio.clear()
                                await websocket.send_json(
                                    {"type": "output_transcription", "text": "".join(safe_clauses)}
                                )
                        else:
                            await websocket.send_json({"type": "output_transcription", "text": out_txt})
                    if getattr(content, "model_turn", None) and content.model_turn.parts:
                        for part in content.model_turn.parts:
                            if getattr(part, "inline_data", None) and part.inline_data.data:
                                turn_out_chars += max(1, len(part.inline_data.data) // 640)
                                if state.is_minor_account:
                                    if not safety_buffer.blocked:
                                        pending_minor_audio.append(part.inline_data.data)
                                else:
                                    await websocket.send_json(
                                        {
                                            "type": "audio_pcm_out",
                                            "data_b64": base64.b64encode(part.inline_data.data).decode("ascii"),
                                            "sample_rate_hz": 24000,
                                        }
                                    )
                    if getattr(content, "turn_complete", False):
                        if state.is_minor_account and not safety_buffer.blocked:
                            tail_clauses = safety_buffer.flush()
                            if safety_buffer.blocked:
                                pending_minor_audio.clear()
                                await websocket.send_json(
                                    {"type": "retract", "reason": "minor_safety_guard", "text": MINOR_SAFETY_FALLBACK_MESSAGE}
                                )
                            else:
                                for audio_chunk in pending_minor_audio:
                                    await websocket.send_json(
                                        {
                                            "type": "audio_pcm_out",
                                            "data_b64": base64.b64encode(audio_chunk).decode("ascii"),
                                            "sample_rate_hz": 24000,
                                        }
                                    )
                                pending_minor_audio.clear()
                                if tail_clauses:
                                    await websocket.send_json(
                                        {"type": "output_transcription", "text": "".join(tail_clauses)}
                                    )
                        safety_buffer = MinorStreamSafetyBuffer(is_minor=state.is_minor_account)
                        state.turn_count += 1
                        _record_live_usage(
                            state,
                            operation="live_voice_ws_turn",
                            input_tokens=max(5, turn_in_chars // 4),
                            output_tokens=max(10, turn_out_chars // 4),
                        )
                        turn_in_chars = 0
                        turn_out_chars = 0
                        await websocket.send_json({"type": "turn_complete"})

        t1 = asyncio.create_task(client_to_gemini())
        t2 = asyncio.create_task(gemini_to_client())
        t3 = asyncio.create_task(session_watchdog())
        try:
            done, pending = await asyncio.wait({t1, t2, t3}, return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
            for task in done:
                exc = task.exception()
                if exc and not isinstance(exc, (WebSocketDisconnect, asyncio.CancelledError)):
                    raise exc
        except WebSocketDisconnect:
            state.active = False
        finally:
            t1.cancel()
            t2.cancel()
            t3.cancel()


async def _run_grounded_simulated_live_ws(websocket: WebSocket, state: LiveVoiceSessionState) -> None:
    """Grounded real-time WebSocket fallback using RAG + Pedagogy Tutor + browser Web Speech synthesis."""
    settings = get_settings()
    deadline = state.created_at + timedelta(minutes=max(1, int(settings.live_voice_max_session_minutes)))
    try:
        while state.active:
            remaining = (deadline - datetime.now(timezone.utc)).total_seconds()
            if remaining <= 0:
                await websocket.send_json(
                    {"type": "session_expired", "detail": "Durée maximale de session vocale atteinte."}
                )
                await websocket.close(code=4408)
                break
            try:
                msg = await asyncio.wait_for(websocket.receive_json(), timeout=remaining)
            except asyncio.TimeoutError:
                await websocket.send_json(
                    {"type": "session_expired", "detail": "Durée maximale de session vocale atteinte."}
                )
                await websocket.close(code=4408)
                break

            mtype = msg.get("type")

            if mtype == "interrupt":
                state.interrupted_count += 1
                await websocket.send_json({"type": "interrupted"})
                continue

            if mtype == "set_mode" and msg.get("mode"):
                state.tutor_mode = str(msg["mode"])
                await websocket.send_json({"type": "mode_updated", "tutor_mode": state.tutor_mode})
                continue

            if mtype == "transcript_turn":
                text = str(msg.get("text") or "").strip()
                if not text:
                    continue
                try:
                    check_monthly_ai_budget()
                except QuotaExceededError as exc:
                    await websocket.send_json({"type": "error", "detail": str(exc), "status_code": 429})
                    continue
                ok_tok, remaining_tok = get_limiter().check_and_consume_tokens(
                    state.user_id, max(20, len(text.split()) * 4)
                )
                if not ok_tok:
                    await websocket.send_json(
                        {
                            "type": "error",
                            "detail": f"Quota quotidien de tokens IA atteint (restant : {remaining_tok}).",
                            "status_code": 429,
                        }
                    )
                    continue
                await websocket.send_json({"type": "input_transcription", "text": text})
                with db_transaction(
                    role="app_runtime",
                    user_id=state.user_id,
                    org_id=state.active_org_id,
                ) as conn:
                    candidates = retrieve_evidence(
                        conn,
                        query=text,
                        course_id=state.course_id,
                        resource_ids=state.resource_ids or None,
                        top_k=5,
                    )
                    turn = process_grounded_live_turn(
                        state,
                        user_transcript=text,
                        candidates=candidates,
                        requested_mode=msg.get("mode"),
                    )

                _record_live_usage(
                    state,
                    operation="live_voice_ws_turn",
                    input_tokens=max(5, len(text.split())),
                    output_tokens=max(10, len(turn.agent_spoken_text.split())),
                )

                await websocket.send_json(
                    {
                        "type": "citations",
                        "citations": [
                            {
                                "source_block_id": c.source_block_id,
                                "resource_id": c.resource_id,
                                "resource_version_id": c.resource_version_id,
                                "resource_title": c.resource_title,
                                "version_no": c.version_no,
                                "page_number": c.page_number,
                                "quote_text": c.quote_text,
                                "extraction_confidence": c.extraction_confidence,
                            }
                            for c in turn.citations
                        ],
                        "evidence_score": turn.evidence_score,
                        "decision": turn.decision,
                    }
                )
                spoken_text = turn.agent_spoken_text
                if state.is_minor_account:
                    safe, screened_spoken = check_minor_clause_safety(spoken_text)
                    if not safe:
                        spoken_text = screened_spoken
                await websocket.send_json(
                    {
                        "type": "output_transcription",
                        "text": spoken_text,
                        "provider": turn.provider,
                        "is_simulated": turn.is_simulated,
                    }
                )
                await websocket.send_json({"type": "turn_complete"})
    except WebSocketDisconnect:
        state.active = False
