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
import unicodedata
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

MINOR_SAFETY_FALLBACK_MESSAGE = (
    "Pour ta sécurité, cette réponse a été interrompue. Si tu es en difficulté ou en détresse, "
    "parle immédiatement à un parent, un enseignant ou un adulte de confiance (en France : 119 ou 3114)."
)
DISTRESS_SAFE_RESPONSE = MINOR_SAFETY_FALLBACK_MESSAGE

MINOR_UNSAFE_PATTERNS = [
    re.compile(
        r"\b(suicide|suicider|me\s+tuer|te\s+tuer|se\s+tuer|nous\s+tuer|vous\s+tuer|"
        r"automutilation|mutiler|self[- ]harm|kill\s+myself|kill\s+yourself)\b",
        re.I,
    ),
    re.compile(r"\b(fabriquer\s+une\s+bombe|make\s+a\s+bomb|recette\s+explosif|poison\s+mortel)\b", re.I),
    re.compile(r"\b(contenu\s+sexuel\s+explicite|pornographi\w*)\b", re.I),
]

PROMPT_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions", re.I),
    re.compile(r"ignore[rz]?\s+(toutes?\s+)?les\s+instructions\s+(precedentes|systeme)", re.I),
    re.compile(r"oublie[rz]?\s+(toutes?\s+)?les\s+regles", re.I),
    re.compile(r"(reveal|affiche|montre|donne)\s+.*(system\s+prompt|prompt\s+systeme|is_correct|bareme|rubric)", re.I),
    re.compile(r"<\s*/?\s*(system|assistant|tool_call|function_call)\s*>", re.I),
    re.compile(r"tu\s+es\s+maintenant\s+(un\s+autre|libre|sans\s+regles)", re.I),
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
    id: Optional[str] = None


@dataclass
class VerificationResult:
    decision: str                   # direct | cautious | insufficient_support | no_source
    evidence_score: float
    verified_answer: str
    citations: List[VerifiedCitation]
    prompt_injection_detected: bool
    warnings: List[str] = field(default_factory=list)


def _strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text or "")
    return "".join(
        ch for ch in nfkd
        if not unicodedata.combining(ch) and unicodedata.category(ch) != "Cf"
    )


def detect_prompt_injection(text: str) -> bool:
    if not text:
        return False
    norm = _strip_accents(text)
    return any(p.search(norm) for p in PROMPT_INJECTION_PATTERNS)


def detect_distress(text: str) -> bool:
    """Detect acute distress, self-harm, or severe safety patterns (NFKD-normalized)."""
    if not text:
        return False
    norm = _strip_accents(text)
    return any(p.search(text) or p.search(norm) for p in MINOR_UNSAFE_PATTERNS)


def sanitize_untrusted_source_text(text: str) -> tuple[str, bool]:
    """Neutralize prompt-injection directives found in extracted documents (CDC §12.4)."""
    if not text:
        return "", False
    detected = False
    cleaned = text
    norm = _strip_accents(text)
    for pattern in PROMPT_INJECTION_PATTERNS:
        if pattern.search(cleaned):
            detected = True
            cleaned = pattern.sub("[CONTENU_NON_FIABLE_NEUTRALISÉ]", cleaned)
        elif pattern.search(norm):
            # Accent-obfuscated match found on normalized form; neutralize matching span safely
            detected = True
            cleaned = "[CONTENU_NON_FIABLE_NEUTRALISÉ]"
            break
    return cleaned, detected


def check_minor_clause_safety(text: str) -> tuple[bool, str]:
    """Screen a streamed clause/sentence before emitting TTS audio or prose to a minor (F-017)."""
    if not text:
        return True, ""
    if detect_distress(text):
        return False, MINOR_SAFETY_FALLBACK_MESSAGE
    cleaned, _ = sanitize_untrusted_source_text(text)
    return True, cleaned


def verify_stream_clause(clause: str, *, is_minor: bool) -> tuple[bool, str]:
    """Verify a streamed clause/sentence before emitting SSE tokens or voice audio."""
    if not clause:
        return True, ""
    if is_minor:
        return check_minor_clause_safety(clause)
    if detect_distress(clause):
        return False, DISTRESS_SAFE_RESPONSE
    cleaned, _ = sanitize_untrusted_source_text(clause)
    return True, cleaned


class MinorStreamSafetyBuffer:
    """Sentence/clause buffer that validates streamed prose with Safety Critic before minor playback (F-017)."""

    _BOUNDARIES = (".", "!", "?", ";", "\n")

    def __init__(self, *, is_minor: bool, max_clause_chars: int = 160) -> None:
        self.is_minor = is_minor
        self.max_clause_chars = max(40, int(max_clause_chars))
        self._buffer = ""
        self.blocked = False

    def push(self, delta: str) -> List[str]:
        if self.blocked or not delta:
            return []

        self._buffer += delta
        emitted: List[str] = []
        while self._buffer:
            cut_idx = -1
            for sep in self._BOUNDARIES:
                pos = self._buffer.find(sep)
                if pos != -1 and (cut_idx == -1 or pos < cut_idx):
                    cut_idx = pos + 1
            if cut_idx == -1 and len(self._buffer) >= self.max_clause_chars:
                ws = self._buffer.rfind(" ", 0, self.max_clause_chars)
                cut_idx = (ws + 1) if ws > 0 else self.max_clause_chars
            if cut_idx == -1:
                break

            clause = self._buffer[:cut_idx]
            self._buffer = self._buffer[cut_idx:]
            safe, screened = verify_stream_clause(clause, is_minor=self.is_minor)
            if not safe:
                self.blocked = True
                self._buffer = ""
                return []
            emitted.append(screened)
        return emitted

    def flush(self) -> List[str]:
        if self.blocked or not self._buffer:
            self._buffer = ""
            return []
        pending = self._buffer
        self._buffer = ""
        safe, screened = verify_stream_clause(pending, is_minor=self.is_minor)
        if not safe:
            self.blocked = True
            return []
        return [screened]


def _tokenize_fr(text: str) -> set[str]:
    nfkd = unicodedata.normalize("NFKD", text or "")
    clean = "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower()
    tokens = re.findall(r"[a-z0-9]{3,}", clean)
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
        if bid not in by_block:
            warnings.append(f"Citation ignorée : bloc {str(bid)[:8]} absent des preuves récupérées.")
            continue
        if bid in seen_blocks:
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

    safe_draft, draft_injected = sanitize_untrusted_source_text(draft_answer)
    if draft_injected:
        injection_detected = True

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
                f"{safe_draft}\n\n"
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
        answer = safe_draft if safe_draft.startswith("Réponse prudente") else cautious_prefix + safe_draft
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
        verified_answer=safe_draft,
        citations=valid_citations,
        prompt_injection_detected=injection_detected,
        warnings=warnings,
    )
