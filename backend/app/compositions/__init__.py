"""Concours negative-marking, 8-page copy validation, anti-SSRF & APC 4-criteria rubric (Lot B4)."""

from app.compositions.engine import (
    APC_CRITERIA,
    MAX_FETCH_BYTES,
    MAX_REDIRECTS,
    evaluate_apc_rubric,
    score_concours_answers,
    validate_image_magic_bytes,
    validate_safe_external_url,
)

__all__ = [
    "APC_CRITERIA",
    "MAX_FETCH_BYTES",
    "MAX_REDIRECTS",
    "evaluate_apc_rubric",
    "score_concours_answers",
    "validate_image_magic_bytes",
    "validate_safe_external_url",
]
