"""Pure scoring, APC 4-criteria rubric, image magic-byte validation, and anti-SSRF guards."""

from __future__ import annotations

import ipaddress
from typing import Any, Dict, Mapping, Optional, Sequence
from urllib.parse import urlparse

APC_CRITERIA = ("pertinence", "correction", "coherence", "perfectionnement")
MAX_REDIRECTS = 4
MAX_FETCH_BYTES = 4 * 1024 * 1024  # 4 MiB

_BLOCKED_HOSTS = frozenset(
    {
        "localhost",
        "metadata.google.internal",
    }
)


def score_concours_answers(
    answers: Mapping[str, Optional[str]],
    answer_key: Mapping[str, str],
    scoring_policy: Optional[Mapping[str, Any]] = None,
) -> Dict[str, Any]:
    """Score multiple-choice Concours answers with configurable negative marking (+1/-0.25/0)."""
    policy = scoring_policy or {}
    pts_correct = float(policy.get("correct", 1.0))
    pts_wrong = float(policy.get("wrong", -0.25))
    pts_blank = float(policy.get("blank", 0.0))

    correct_count = 0
    wrong_count = 0
    blank_count = 0
    raw_score = 0.0

    for q_id, expected in answer_key.items():
        given = answers.get(q_id)
        if given is None or str(given).strip() == "":
            blank_count += 1
            raw_score += pts_blank
        elif str(given).strip().upper() == str(expected).strip().upper():
            correct_count += 1
            raw_score += pts_correct
        else:
            wrong_count += 1
            raw_score += pts_wrong

    max_score = float(len(answer_key)) * pts_correct if answer_key else 0.0
    score_pct = max(0.0, round((raw_score / max_score) * 100.0, 2)) if max_score > 0 else 0.0
    return {
        "correct_count": correct_count,
        "wrong_count": wrong_count,
        "blank_count": blank_count,
        "raw_score": round(raw_score, 4),
        "max_score": round(max_score, 4),
        "score_pct": score_pct,
        "policy": {"correct": pts_correct, "wrong": pts_wrong, "blank": pts_blank},
    }


def evaluate_apc_rubric(
    criteria_scores: Mapping[str, float],
    ocr_confidences: Optional[Sequence[Optional[float]]] = None,
) -> Dict[str, Any]:
    """Evaluate official 4-criterion APC rubric (always marked indicative; flags low OCR)."""
    normalized: Dict[str, float] = {}
    for criterion in APC_CRITERIA:
        val = float(criteria_scores.get(criterion, 0.0))
        normalized[criterion] = round(min(5.0, max(0.0, val)), 2)

    total_over_20 = round(sum(normalized.values()), 2)
    score_pct = round((total_over_20 / 20.0) * 100.0, 2)

    low_ocr_confidence = False
    if ocr_confidences is not None:
        for conf in ocr_confidences:
            if conf is None or float(conf) < 0.70:
                low_ocr_confidence = True
                break

    return {
        "criteria": normalized,
        "total_over_20": total_over_20,
        "score_pct": score_pct,
        "indicative": True,
        "low_ocr_confidence": low_ocr_confidence,
        # Official APC copy grading always marks needs_human_review=True
        "needs_human_review": True,
    }


def validate_image_magic_bytes(data: bytes) -> str:
    """Inspect magic bytes and return canonical extension (`png`|`jpg`|`webp`) or raise ValueError."""
    if not data or len(data) < 12:
        raise ValueError("Fichier image vide ou corrompu (< 12 octets).")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    raise ValueError("Format d'image non reconnu (seuls PNG, JPEG et WebP valides sont acceptés).")


def validate_safe_external_url(url: str) -> str:
    """Validate an external HTTPS URL against SSRF (private/loopback/link-local/metadata IPs)."""
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    if parsed.scheme.lower() != "https" or not parsed.netloc or not parsed.hostname:
        raise ValueError("URL externe refusée : schéma HTTPS strict et hôte valide requis.")

    host = parsed.hostname.strip().lower()
    if host in _BLOCKED_HOSTS or host.endswith(".local") or host.endswith(".internal"):
        raise ValueError(f"Hôte interne interdit (anti-SSRF) : {host}")

    try:
        ip_obj = ipaddress.ip_address(host)
    except ValueError:
        ip_obj = None

    if ip_obj is not None and (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    ):
        raise ValueError(f"Adresse IP non publique interdite (anti-SSRF) : {host}")

    return raw
