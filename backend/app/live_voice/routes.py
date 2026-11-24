"""FastAPI REST & WebSocket routes for Real-Time Bidirectional Live Voice Tutor (F-025)."""

from __future__ import annotations

import asyncio
import base64
import uuid
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.db import db_transaction
from app.core.security import decode_access_token
from app.identity.deps import AuthPrincipal, get_current_user
from app.live_voice.service import (
    LiveVoiceSessionState,
    build_gemini_live_connect_config,
    build_live_system_instruction,
    create_live_session_state,
    get_live_voice_provider_info,
    process_grounded_live_turn,
)
from app.orchestrator.router import MinorConsentBlockedError, check_minor_ai_access
from app.retrieval.retriever import retrieve_evidence

router = APIRouter(prefix="/live-voice", tags=["Appel Vocal Live (F-025)"])

_SESSIONS: Dict[str, LiveVoiceSessionState] = {}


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
    principal: AuthPrincipal = Depends(get_current_user),
):
    settings = get_settings()
    if not settings.enable_p2_live_voice:
        raise HTTPException(status_code=403, detail="L'appel vocal live est désactivé dans cette configuration.")

    # Enforce F-017 minor consent BEFORE opening live voice call
    try:
        with db_transaction(role="app_runtime", user_id=principal.user_id, org_id=principal.active_org_id) as conn:
            check_minor_ai_access(conn, principal.user_id)
    except MinorConsentBlockedError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc

    state = create_live_session_state(
        user_id=principal.user_id,
        active_org_id=principal.active_org_id,
        course_id=payload.course_id,
        resource_ids=payload.resource_ids,
        tutor_mode=payload.tutor_mode,
        support_only=payload.support_only,
    )
    _SESSIONS[state.session_id] = state
    return {
        "session_id": state.session_id,
        "ws_path": f"/api/v1/live-voice/ws/{state.session_id}",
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
    principal: AuthPrincipal = Depends(get_current_user),
):
    """HTTP fallback for live voice turns (useful when WebSocket proxy is unavailable)."""
    state = _SESSIONS.get(session_id)
    if not state or state.user_id != principal.user_id or not state.active:
        raise HTTPException(status_code=404, detail="Session d'appel live introuvable ou terminée.")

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
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO usage_ledger (
                    user_id, operation, provider, model_name,
                    input_tokens, output_tokens, duration_ms, estimated_cost_usd, correlation_id
                )
                VALUES (%s::uuid, 'live_voice_turn', %s, %s, %s, %s, 0, 0.0005, %s::uuid)
                """,
                (
                    principal.user_id,
                    turn.provider,
                    turn.provider,
                    max(5, len(payload.transcript.split())),
                    max(10, len(turn.agent_spoken_text.split())),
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
def end_live_voice_session(session_id: str, principal: AuthPrincipal = Depends(get_current_user)):
    state = _SESSIONS.get(session_id)
    if state and state.user_id == principal.user_id:
        state.active = False
        return {"session_id": session_id, "status": "ended", "turns": state.turn_count}
    raise HTTPException(status_code=404, detail="Session introuvable.")


@router.websocket("/ws/{session_id}")
async def live_voice_websocket(
    websocket: WebSocket,
    session_id: str,
    token: str = Query(...),
):
    """Bidirectional WebSocket for live voice tutoring (Gemini 3.8 Live proxy + grounded fallback).

    Client JSON frames:
    - `{"type": "audio_pcm", "data_b64": "...", "mime_type": "audio/pcm;rate=16000"}`
    - `{"type": "audio_stream_end"}` (Hybrid VAD end-of-speech signal)
    - `{"type": "video_frame", "data_b64": "...", "mime_type": "image/jpeg"}`
    - `{"type": "transcript_turn", "text": "...", "mode": "explain|guided_practice|socratic"}`
    - `{"type": "interrupt"}` (Barge-in: stop agent speech & clear audio queue)
    - `{"type": "set_mode", "mode": "..."}`
    """
    try:
        claims = decode_access_token(token)
    except Exception:
        await websocket.close(code=4401)
        return

    user_id = str(claims.get("sub") or "")
    state = _SESSIONS.get(session_id)
    if not state or state.user_id != user_id or not state.active:
        await websocket.close(code=4404)
        return

    await websocket.accept()
    info = get_live_voice_provider_info()
    await websocket.send_json(
        {
            "type": "session_ready",
            "session_id": session_id,
            "provider": state.provider,
            "is_simulated": state.is_simulated,
            "tutor_mode": state.tutor_mode,
            "input_audio_mime": "audio/pcm;rate=16000",
            "output_audio_rate_hz": 24000,
        }
    )

    if info["native_gemini_live_ready"]:
        await _run_gemini_38_live_proxy(websocket, state)
    else:
        await _run_grounded_simulated_live_ws(websocket, state)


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

    async with client.aio.live.connect(model=settings.gemini_live_model, config=config) as live_session:
        async def client_to_gemini() -> None:
            while True:
                msg = await websocket.receive_json()
                mtype = msg.get("type")
                if mtype == "audio_pcm" and msg.get("data_b64"):
                    raw = base64.b64decode(msg["data_b64"])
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
                    await live_session.send_realtime_input(text=str(msg["text"]))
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
                            cits_payload = [
                                {
                                    "source_block_id": c.source_block_id,
                                    "resource_title": c.resource_title,
                                    "version_no": c.version_no,
                                    "page_number": c.page_number,
                                    "quote_text": c.text[:260],
                                    "extraction_confidence": c.extraction_confidence,
                                }
                                for c in cands
                                if c.extraction_confidence is not None and c.extraction_confidence >= 0.70
                            ]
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
                        await websocket.send_json({"type": "interrupted"})
                    if getattr(content, "input_transcription", None) and content.input_transcription.text:
                        await websocket.send_json(
                            {"type": "input_transcription", "text": content.input_transcription.text}
                        )
                    if getattr(content, "output_transcription", None) and content.output_transcription.text:
                        await websocket.send_json(
                            {"type": "output_transcription", "text": content.output_transcription.text}
                        )
                    if getattr(content, "model_turn", None) and content.model_turn.parts:
                        for part in content.model_turn.parts:
                            if getattr(part, "inline_data", None) and part.inline_data.data:
                                await websocket.send_json(
                                    {
                                        "type": "audio_pcm_out",
                                        "data_b64": base64.b64encode(part.inline_data.data).decode("ascii"),
                                        "sample_rate_hz": 24000,
                                    }
                                )
                    if getattr(content, "turn_complete", False):
                        await websocket.send_json({"type": "turn_complete"})

        t1 = asyncio.create_task(client_to_gemini())
        t2 = asyncio.create_task(gemini_to_client())
        try:
            await asyncio.gather(t1, t2)
        except WebSocketDisconnect:
            state.active = False
        finally:
            t1.cancel()
            t2.cancel()


async def _run_grounded_simulated_live_ws(websocket: WebSocket, state: LiveVoiceSessionState) -> None:
    """Grounded real-time WebSocket fallback using RAG + Pedagogy Tutor + browser Web Speech synthesis."""
    try:
        while True:
            msg = await websocket.receive_json()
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
                await websocket.send_json(
                    {
                        "type": "output_transcription",
                        "text": turn.agent_spoken_text,
                        "provider": turn.provider,
                        "is_simulated": turn.is_simulated,
                    }
                )
                await websocket.send_json({"type": "turn_complete"})
    except WebSocketDisconnect:
        state.active = False
