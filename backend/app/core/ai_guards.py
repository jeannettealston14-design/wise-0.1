"""Reusable AI safety, consent, quota, and grounding guards for convergence extensions (Lots B1..B5).

All new AI endpoints (``app.brain``, ``app.cas``, ``app.compositions``) MUST import and
apply these helpers rather than calling LLMs or DB pools directly.
"""

from __future__ import annotations

from typing import Tuple

import psycopg

from app.core.db import db_transaction
from app.core.rate_limit import get_limiter
from app.orchestrator.router import (
    MinorConsentBlockedError,
    QuotaExceededError,
    check_minor_ai_access,
    check_monthly_ai_budget,
)
from app.verifier.critic import (
    MINOR_SAFETY_FALLBACK_MESSAGE,
    MinorStreamSafetyBuffer,
    check_minor_clause_safety,
    sanitize_untrusted_source_text,
    verify_and_ground_response,
)

DISTRESS_SAFE_RESPONSE: str = MINOR_SAFETY_FALLBACK_MESSAGE


def is_minor_account(conn: psycopg.Connection, user_id: str) -> bool:
    """Return True if the user profile represents a minor or unspecified age band (fail-closed)."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT age_band, requires_guardian_consent FROM user_profiles WHERE user_id = %s::uuid",
            (user_id,),
        )
        prof = cur.fetchone()
    if not prof:
        return True
    return bool(
        prof.get("requires_guardian_consent")
        or prof.get("age_band") in ("under_13", "13_15", "16_17", "unspecified", None)
    )


def check_and_consume_tokens(user_id: str, tokens: int) -> Tuple[bool, int]:
    """Consume UTC daily AI tokens atomically via the global rate/quota limiter."""
    return get_limiter().check_and_consume_tokens(user_id, max(1, int(tokens)))


def acquire_llm_slot() -> Tuple[bool, int]:
    """Acquire a concurrent LLM generation slot (returns ``(allowed, retry_after_s)``)."""
    return get_limiter().acquire_llm_slot()


def release_llm_slot() -> None:
    """Release a previously acquired LLM generation slot."""
    get_limiter().release_llm_slot()


def detect_distress(text: str) -> bool:
    """Return True if text triggers minor/distress safety patterns."""
    safe, _ = check_minor_clause_safety(text)
    return not safe


def verify_stream_clause(clause: str, *, is_minor: bool) -> Tuple[bool, str]:
    """Screen a streamed clause/sentence before emitting tokens or audio to a minor account."""
    if not clause:
        return True, ""
    if is_minor:
        return check_minor_clause_safety(clause)
    cleaned, _ = sanitize_untrusted_source_text(clause)
    return True, cleaned


__all__ = [
    "DISTRESS_SAFE_RESPONSE",
    "MINOR_SAFETY_FALLBACK_MESSAGE",
    "MinorConsentBlockedError",
    "MinorStreamSafetyBuffer",
    "QuotaExceededError",
    "acquire_llm_slot",
    "check_and_consume_tokens",
    "check_minor_ai_access",
    "check_minor_clause_safety",
    "check_monthly_ai_budget",
    "db_transaction",
    "detect_distress",
    "is_minor_account",
    "release_llm_slot",
    "sanitize_untrusted_source_text",
    "verify_and_ground_response",
    "verify_stream_clause",
]
