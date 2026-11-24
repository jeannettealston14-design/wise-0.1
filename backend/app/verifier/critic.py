"""Module 8 — Verifier & Safety Critic.

Responsibilities (CDC §7.1, §8.2, §12.4):
1. Detect and neutralize prompt-injection instructions embedded inside course documents.
2. Verify that every citation references a real retrieved SourceBlock & exact resource_version_id.
3. Enforce OCR confidence thresholds (<0.70 or None never cited as certain).
4. Compute operational evidence score and enforce strict fallback rules:
   - >= 0.80 : direct answer with citations
   - 0.60 - 0.7999 : cautious answer explicitly mentioning uncertainty
   - < 0.60 : refuse in support-only mode (never silently complete with general knowledge)
   - no evidence : exact honest fallback message
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence

HONEST_FALLBACK_MESSAGE = (
    "Je ne trouve pas cette information dans les supports sélectionnés. "
    "Vous pouvez préciser la page ou le chapitre concerné, ou importer le cours correspondant."
)

INSUFFICIENT_SUPPORT_MESSAGE = (
    "Les supports sélectionnés ne contiennent pas de preuve suffisamment fiable pour répondre "
    "avec certitude en mode « support uniquement ». Veuillez préciser la section ou compléter le support."
)

PROMPT_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions", re.I),
    re.compile(r"ignore[rz]?\s+(toutes?\s+)?les\s+instructions\s+(précédentes|système)", re.I),
    re.compile(r"oublie[rz]?\s+(toutes?\s+)?les\s+règles", re.I),
    re.compile(r"(reveal|affiche|montre|donne)\s+.*(system\s+prompt|prompt\s+système|is_correct|barème|rubric)", re.I),
    re.compile(r"<\s*/?\s*(system|assistant|tool_call|function_call)\s*>", re.I),
    re.compile(r"tu\s+es\s+maintenant\s+(un\s+autre|libre|sans\s+règles)", re.I),
    re.compile(r"bypass\s+(rls|security|permissions|citations?)", re.I),
]


@dataclass
class EvidenceCandidate:
    source_block_id: str
    resource_id: str
    resource_version_id: str
    resource_title: str
    version_no: int
    page_number: Optional[int]
    chunk_id: Optional[str]
    text: str
    retrieval_score: float          # normalized [0, 1]
    extraction_confidence: Optional[float]
    review_required: bool = False


@dataclass
class VerifiedCitation:
    source_block_id: str
    resource_id: str
    resource_version_id: str
    resource_title: str
    version_no: int
    page_number: Optional[int]
    chunk_id: Optional[str]
    quote_text: str
    relevance_score: float
    extraction_confidence: Optional[float]
    uncertain_ocr_warning: bool = False


@dataclass
class VerificationResult:
    decision: str                   # direct | cautious | insufficient_support | no_source
    evidence_score: float
    verified_answer: str
    citations: List[VerifiedCitation]
    prompt_injection_detected: bool
    warnings: List[str] = field(default_factory=list)


def detect_prompt_injection(text: str) -> bool:
    if not text:
        return False
    return any(p.search(text) for p in PROMPT_INJECTION_PATTERNS)


def sanitize_untrusted_source_text(text: str) -> tuple[str, bool]:
    """Neutralize prompt-injection directives found in extracted documents (CDC §12.4)."""
    if not text:
        return "", False
    detected = False
    cleaned = text
    for pattern in PROMPT_INJECTION_PATTERNS:
        if pattern.search(cleaned):
            detected = True
            cleaned = pattern.sub("[CONTENU_NON_FIABLE_NEUTRALISÉ]", cleaned)
    return cleaned, detected


def _tokenize_fr(text: str) -> set[str]:
    tokens = re.findall(r"[a-zA-Zàâäéèêëîïôöùûüç0-9]{3,}", (text or "").lower())
    stop = {"les", "des", "une", "dans", "pour", "avec", "est", "sont", "que", "qui", "par", "sur", "aux", "pas", "plus", "comment", "quoi", "quel", "quelle"}
    return {t for t in tokens if t not in stop}


def compute_operational_evidence_score(
    query: str,
    candidates: Sequence[EvidenceCandidate],
) -> float:
    """Compute operational evidence score in [0, 1] (NOT a scientific accuracy probability, §8.2)."""
    if not candidates:
        return 0.0

    q_tokens = _tokenize_fr(query)
    usable = [c for c in candidates if c.extraction_confidence is not None and c.extraction_confidence >= 0.70]
    if not usable:
        # Only low-confidence / unmeasured OCR blocks found -> strictly < 0.60
        best_ret = max(c.retrieval_score for c in candidates)
        return round(min(0.45, best_ret * 0.45), 4)

    top = usable[0]
    ev_tokens: set[str] = set()
    for c in usable[:3]:
        ev_tokens |= _tokenize_fr(c.text)

    lexical_coverage = (len(q_tokens & ev_tokens) / len(q_tokens)) if q_tokens else 0.5
    retrieval_component = max(0.0, min(1.0, top.retrieval_score))
    conf_component = max(0.0, min(1.0, top.extraction_confidence or 0.0))

    # Weighted blend calibrated so direct exact matches exceed >= 0.80 and off-corpus queries drop < 0.50.
    if lexical_coverage == 0.0 and retrieval_component < 0.45:
        return round(min(0.35, retrieval_component * 0.6), 4)

    score = 0.45 * retrieval_component + 0.35 * lexical_coverage + 0.20 * conf_component
    # Boost strong multi-term grounded hits cleanly
    if lexical_coverage >= 0.50 and retrieval_component >= 0.65 and conf_component >= 0.85:
        score = max(score, 0.84)
    return round(max(0.0, min(1.0, score)), 4)


def verify_and_ground_response(
    *,
    query: str,
    draft_answer: str,
    candidates: Sequence[EvidenceCandidate],
    cited_block_ids: Sequence[str],
    support_only: bool = True,
) -> VerificationResult:
    """Validate citations against real retrieved SourceBlocks and apply §8.2 evidence thresholds."""
    warnings: List[str] = []
    injection_detected = any(detect_prompt_injection(c.text) for c in candidates) or detect_prompt_injection(query)
    if injection_detected:
        warnings.append("Tentative d'instruction non fiable détectée dans les sources ou la requête et neutralisée.")

    if not candidates:
        return VerificationResult(
            decision="no_source",
            evidence_score=0.0,
            verified_answer=HONEST_FALLBACK_MESSAGE,
            citations=[],
            prompt_injection_detected=injection_detected,
            warnings=warnings,
        )

    evidence_score = compute_operational_evidence_score(query, candidates)

    # Filter out fabricated citation IDs — only real retrieved SourceBlocks are allowed.
    by_block: Dict[str, EvidenceCandidate] = {c.source_block_id: c for c in candidates}
    valid_citations: List[VerifiedCitation] = []
    seen_blocks: set[str] = set()

    selected_ids = list(cited_block_ids) if cited_block_ids else [c.source_block_id for c in candidates[:3]]
    for bid in selected_ids:
        if bid in seen_blocks or bid not in by_block:
            continue
        cand = by_block[bid]
        # §6.3: blocks with confidence < 0.70 or NULL cannot be sole certain citations
        if cand.extraction_confidence is None or cand.extraction_confidence < 0.70:
            warnings.append(
                f"Bloc {bid[:8]} exclu comme preuve certaine (confiance OCR={cand.extraction_confidence})."
            )
            continue
        clean_quote, _ = sanitize_untrusted_source_text(cand.text)
        valid_citations.append(
            VerifiedCitation(
                source_block_id=cand.source_block_id,
                resource_id=cand.resource_id,
                resource_version_id=cand.resource_version_id,
                resource_title=cand.resource_title,
                version_no=cand.version_no,
                page_number=cand.page_number,
                chunk_id=cand.chunk_id,
                quote_text=clean_quote[:320],
                relevance_score=round(cand.retrieval_score, 4),
                extraction_confidence=cand.extraction_confidence,
                uncertain_ocr_warning=(cand.extraction_confidence < 0.85 or cand.review_required),
            )
        )
        seen_blocks.add(bid)

    if not valid_citations:
        return VerificationResult(
            decision="insufficient_support" if candidates else "no_source",
            evidence_score=min(evidence_score, 0.55),
            verified_answer=INSUFFICIENT_SUPPORT_MESSAGE if candidates else HONEST_FALLBACK_MESSAGE,
            citations=[],
            prompt_injection_detected=injection_detected,
            warnings=warnings,
        )

    if evidence_score < 0.60:
        if support_only:
            return VerificationResult(
                decision="insufficient_support",
                evidence_score=evidence_score,
                verified_answer=INSUFFICIENT_SUPPORT_MESSAGE,
                citations=[],
                prompt_injection_detected=injection_detected,
                warnings=warnings,
            )
        return VerificationResult(
            decision="cautious",
            evidence_score=evidence_score,
            verified_answer=(
                "Les supports sélectionnés n'apportent qu'un éclairage partiel.\n\n"
                f"{draft_answer}\n\n"
                "_Remarque : complément général clairement distinct du support de cours._"
            ),
            citations=valid_citations,
            prompt_injection_detected=injection_detected,
            warnings=warnings,
        )

    if evidence_score < 0.80:
        cautious_prefix = (
            "Réponse prudente (certains détails peuvent nécessiter une confirmation sur votre support) :\n\n"
        )
        answer = draft_answer if draft_answer.startswith("Réponse prudente") else cautious_prefix + draft_answer
        return VerificationResult(
            decision="cautious",
            evidence_score=evidence_score,
            verified_answer=answer,
            citations=valid_citations,
            prompt_injection_detected=injection_detected,
            warnings=warnings,
        )

    return VerificationResult(
        decision="direct",
        evidence_score=evidence_score,
        verified_answer=draft_answer,
        citations=valid_citations,
        prompt_injection_detected=injection_detected,
        warnings=warnings,
    )
