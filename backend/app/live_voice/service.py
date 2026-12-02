"""Real-time Bidirectional Live Voice Tutor Service (F-025).

Supports two cleanly separated execution engines:
1. **Gemini 3.8 Live (`gemini-3.8-live`)** via official `google-genai >= 2.3.0` SDK:
   - Bidirectional PCM 16 kHz input (`audio/pcm;rate=16000`) -> PCM 24 kHz output.
   - Real-time input/output audio transcription + interruption (`interrupted: true`) handling.
   - Asynchronous `NON_BLOCKING` function calling (`search_course_evidence`) anchored to the
     learner's ACL/RLS-authorized versioned `SourceBlocks` (never bypassing RLS or citations).
   - Server-side proxy (or ephemeral tokens) — `GEMINI_API_KEY` is NEVER exposed to browsers.
2. **Grounded Browser Speech + Simulated Live Mode (`mock-live-voice-v2`)** when `GEMINI_API_KEY`
   is absent: processes real-time spoken transcripts & barge-in interrupts through the full
   `Evidence Retriever -> Pedagogy Tutor -> Verifier & Safety Critic` pipeline and returns spoken
   text + verified `SourceBlock` citations for immediate Web Speech synthesis (`fr-FR`).
"""

from __future__ import annotations

import hmac
import secrets
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.core.config import get_settings
from app.live_voice.failover import get_live_model_health_snapshot, select_live_model_with_mode
from app.tutor.pedagogy import build_system_prompt, wants_direct_explanation
from app.verifier.critic import (
    DISTRESS_SAFE_RESPONSE,
    EvidenceCandidate,
    VerifiedCitation,
    check_minor_clause_safety,
    detect_distress,
    verify_and_ground_response,
)
from app.tutor.llm_gateway import generate_pedagogical_reply


LIVE_VOICE_RAG_TOOL_DECLARATION: Dict[str, Any] = {
    "name": "search_course_evidence",
    "description": (
        "Recherche les passages vérifiés (SourceBlocks) dans les supports de cours autorisés "
        "de l'apprenant (PDF, Word, PowerPoint, Excel, images, audio, vidéo horodatée). "
        "Toujours appeler cet outil avant d'affirmer un fait issu du cours."
    ),
    "behavior": "NON_BLOCKING",
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "query": {
                "type": "STRING",
                "description": "Question ou notion du cours à rechercher dans les supports.",
            }
        },
        "required": ["query"],
    },
}


@dataclass
class LiveVoiceSessionState:
    session_id: str
    user_id: str
    active_org_id: Optional[str]
    course_id: Optional[str]
    resource_ids: List[str]
    tutor_mode: str
    support_only: bool
    provider: str  # gemini-3.8-live | mock-live-voice-v2
    is_simulated: bool
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    turn_count: int = 0
    socratic_hint_count: int = 0
    interrupted_count: int = 0
    active: bool = True
    ws_ticket: Optional[str] = None
    ws_ticket_expires_at: Optional[datetime] = None
    ws_ticket_used: bool = False
    is_minor_account: bool = False


@dataclass
class LiveVoiceTurnOutput:
    session_id: str
    turn_index: int
    user_transcript: str
    agent_spoken_text: str
    mode_used: str
    decision: str
    evidence_score: float
    citations: List[VerifiedCitation]
    provider: str
    is_simulated: bool
    warnings: List[str] = field(default_factory=list)


def get_live_voice_provider_info() -> Dict[str, Any]:
    settings = get_settings()
    model_name, is_sim = select_live_model_with_mode(allow_mock_fallback=True)
    native_live = settings.enable_p2_live_voice and not is_sim
    return {
        "enabled": settings.enable_p2_live_voice,
        "provider": model_name if native_live else "mock-live-voice-v2",
        "is_simulated": not native_live,
        "native_gemini_live_ready": native_live,
        "input_audio_mime": "audio/pcm;rate=16000",
        "output_audio_rate_hz": 24000,
        "supports_video_frames": True,
        "supports_non_blocking_rag_tools": True,
        "model_health": get_live_model_health_snapshot(),
    }


def build_live_system_instruction(
    *,
    tutor_mode: str,
    education_level: Optional[str] = None,
    course_title: Optional[str] = None,
) -> str:
    base = build_system_prompt(tutor_mode, education_level=education_level)
    voice_rules = (
        "\nCONSIGNES APPEL VOCAL LIVE (français oral clair et naturel) :\n"
        "- Réponds en phrases courtes, fluides et pédagogiques adaptées à l'écoute vocale.\n"
        "- Appelle toujours `search_course_evidence` (NON_BLOCKING) avant d'expliquer une notion du cours.\n"
        "- Mentionne oralement la référence exacte (document, page, feuille Excel ou minutage vidéo) quand tu cites le cours.\n"
        "- Si l'élève t'interrompt, arrête immédiatement ton explication précédente et réponds à sa nouvelle question.\n"
        "- Si l'information n'est pas dans ses supports en mode support uniquement, dis-le honnêtement."
    )
    if course_title:
        voice_rules += f"\nCours actif : {course_title}."
    return base + voice_rules


def create_live_session_state(
    *,
    user_id: str,
    active_org_id: Optional[str] = None,
    course_id: Optional[str] = None,
    resource_ids: Optional[List[str]] = None,
    tutor_mode: str = "explain",
    support_only: bool = True,
    is_minor_account: bool = False,
) -> LiveVoiceSessionState:
    info = get_live_voice_provider_info()
    now = datetime.now(timezone.utc)
    return LiveVoiceSessionState(
        session_id=str(uuid.uuid4()),
        user_id=user_id,
        active_org_id=active_org_id,
        course_id=course_id,
        resource_ids=list(resource_ids or []),
        tutor_mode=tutor_mode,
        support_only=support_only,
        provider=info["provider"],
        is_simulated=info["is_simulated"],
        created_at=now,
        ws_ticket=secrets.token_urlsafe(24),
        ws_ticket_expires_at=now + timedelta(seconds=60),
        ws_ticket_used=False,
        is_minor_account=is_minor_account,
    )


def consume_ws_ticket(state: LiveVoiceSessionState, ticket: Optional[str]) -> bool:
    """Validate and consume a single-use opaque WebSocket ticket within its 60s TTL."""
    if not ticket or state.ws_ticket_used or not state.ws_ticket or not state.ws_ticket_expires_at:
        return False
    now = datetime.now(timezone.utc)
    if now > state.ws_ticket_expires_at:
        state.ws_ticket = None
        return False
    if not hmac.compare_digest(state.ws_ticket, ticket):
        return False
    state.ws_ticket_used = True
    state.ws_ticket = None
    return True


def is_session_expired(state: LiveVoiceSessionState, max_minutes: int) -> bool:
    if max_minutes <= 0:
        return False
    return (datetime.now(timezone.utc) - state.created_at) >= timedelta(minutes=max_minutes)


def process_grounded_live_turn(
    state: LiveVoiceSessionState,
    *,
    user_transcript: str,
    candidates: List[EvidenceCandidate],
    requested_mode: Optional[str] = None,
) -> LiveVoiceTurnOutput:
    """Process one live voice turn through Pedagogy Tutor + Verifier with strict citation grounding."""
    mode = requested_mode or state.tutor_mode
    if detect_distress(user_transcript):
        state.turn_count += 1
        return LiveVoiceTurnOutput(
            session_id=state.session_id,
            turn_index=state.turn_count,
            user_transcript=user_transcript,
            agent_spoken_text=DISTRESS_SAFE_RESPONSE,
            mode_used=mode,
            decision="insufficient_support",
            evidence_score=0.0,
            citations=[],
            provider="safety-critic",
            is_simulated=True,
            warnings=["Alerte sécurité déclenchée sur la transcription vocale."],
        )

    if mode == "socratic" and wants_direct_explanation(user_transcript):
        mode = "explain"
        state.tutor_mode = "explain"

    sys_prompt = build_live_system_instruction(tutor_mode=mode)
    if candidates:
        llm = generate_pedagogical_reply(
            system_prompt=sys_prompt,
            user_query=user_transcript,
            mode=mode,
            candidates=candidates,
            socratic_hint_count=state.socratic_hint_count,
        )
        draft = llm.content
        cited_ids = llm.cited_block_ids
    else:
        draft = ""
        cited_ids = []

    ver = verify_and_ground_response(
        query=user_transcript,
        draft_answer=draft,
        candidates=candidates,
        cited_block_ids=cited_ids,
        support_only=state.support_only,
    )

    # Convert markdown answer into clean spoken French while keeping exact citation clarity
    spoken = ver.verified_answer.replace("**", "").replace("_", "")
    if ver.citations:
        top = ver.citations[0]
        ref_spoken = f" (d'après {top.resource_title}, version {top.version_no}, page {top.page_number or 1})"
        if ref_spoken not in spoken and top.resource_title not in spoken:
            spoken = f"{spoken}{ref_spoken}."
    if state.is_minor_account:
        safe, screened_spoken = check_minor_clause_safety(spoken)
        if not safe:
            spoken = screened_spoken

    state.turn_count += 1
    if mode == "socratic" and ver.decision in ("direct", "cautious"):
        state.socratic_hint_count += 1

    return LiveVoiceTurnOutput(
        session_id=state.session_id,
        turn_index=state.turn_count,
        user_transcript=user_transcript,
        agent_spoken_text=spoken,
        mode_used=mode,
        decision=ver.decision,
        evidence_score=ver.evidence_score,
        citations=ver.citations,
        provider=state.provider,
        is_simulated=state.is_simulated,
        warnings=ver.warnings,
    )


def build_gemini_live_connect_config(system_instruction: str):
    """Build official `google.genai.types.LiveConnectConfig` for `gemini-3.8-live` (NON_BLOCKING tools)."""
    from google.genai import types

    return types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        system_instruction=types.Content(parts=[types.Part(text=system_instruction)]),
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        tools=[
            types.Tool(
                function_declarations=[
                    types.FunctionDeclaration(
                        name=LIVE_VOICE_RAG_TOOL_DECLARATION["name"],
                        description=LIVE_VOICE_RAG_TOOL_DECLARATION["description"],
                        behavior="NON_BLOCKING",
                        parameters=types.Schema(
                            type=types.Type.OBJECT,
                            properties={
                                "query": types.Schema(
                                    type=types.Type.STRING,
                                    description="Notion ou question à rechercher dans les supports de cours.",
                                )
                            },
                            required=["query"],
                        ),
                    )
                ]
            )
        ],
    )
