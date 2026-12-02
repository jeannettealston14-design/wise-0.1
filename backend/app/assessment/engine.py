"""Module 7 — Assessment Engine (grounded quiz/diagnostic generation, deterministic grading, mastery evidence).

Security guarantees (CDC §12.2 & F-013/F-014):
- Every published item MUST reference a real SourceBlock + resource_version_id + objective_id.
- Objective items (single_choice, multiple_choice, true_false, numeric, fill_blank) are graded deterministically.
- Open items (short_answer, long_answer) use explicit keyword/rubric criteria; ambiguous cases are flagged
  `a_revoir` instead of being arbitrarily scored by an LLM.
- Answer keys (`is_correct`, `rubric`, `explanation`) are created/read strictly via `app_worker`, NEVER `app_runtime`.
"""

from __future__ import annotations

import hashlib
import math
import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Dict, List, Optional


@dataclass
class GeneratedChoice:
    choice_text: str
    is_correct: bool
    sort_order: int


@dataclass
class GeneratedItem:
    question_type: str
    prompt: str
    explanation: str
    points: float
    difficulty: str  # easy | standard | advanced
    objective_id: Optional[str]
    resource_version_id: str
    source_block_id: str
    question_fingerprint: str
    rubric: Dict[str, Any]
    choices: List[GeneratedChoice]


@dataclass
class GradedAnswer:
    is_correct: Optional[bool]
    awarded_points: float
    max_points: float
    feedback: str
    needs_human_review: bool = False


def compute_question_fingerprint(prompt: str, objective_id: Optional[str]) -> str:
    norm = re.sub(r"\s+", " ", (prompt or "").strip().lower())
    key = f"{objective_id or 'none'}::{norm}"
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def _extract_key_sentence(text: str) -> str:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", (text or "").strip()) if len(s.strip()) >= 25]
    return sentences[0] if sentences else (text or "").strip()[:180]


def _normalize_for_match(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text or "")
    no_accents = "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower()
    no_punct = re.sub(r"[^\w\s]", " ", no_accents)
    return re.sub(r"\s+", " ", no_punct).strip()


def _extract_keywords(text: str, limit: int = 5) -> List[str]:
    stop = {"dans", "avec", "pour", "sont", "cette", "comme", "plus", "tout", "tous", "ainsi", "entre", "être", "avoir"}
    words = re.findall(r"[a-zA-Zàâäéèêëîïôöùûüç]{5,}", (text or "").lower())
    seen: list[str] = []
    for w in words:
        if w not in stop and w not in seen:
            seen.append(w)
        if len(seen) >= limit:
            break
    return seen


_FRENCH_NEGATION_RULES = [
    (re.compile(r"\best\b", re.I), "n'est pas"),
    (re.compile(r"\bsont\b", re.I), "ne sont pas"),
    (re.compile(r"\bse déroule\b", re.I), "ne se déroule pas"),
    (re.compile(r"\bse deroule\b", re.I), "ne se deroule pas"),
    (re.compile(r"\bconvertit\b", re.I), "ne convertit pas"),
    (re.compile(r"\bproduit\b", re.I), "ne produit pas"),
    (re.compile(r"\bpermet\b", re.I), "ne permet pas"),
    (re.compile(r"\bassure\b", re.I), "n'assure pas"),
    (re.compile(r"\brelie\b", re.I), "ne relie pas"),
    (re.compile(r"\bcontient\b", re.I), "ne contient pas"),
    (re.compile(r"\bprovoque\b", re.I), "ne provoque pas"),
    (re.compile(r"\ba\b"), "n'a pas"),
    (re.compile(r"\bont\b"), "n'ont pas"),
]


def _invert_sentence_for_false_tf(sentence: str, focus_term: str) -> str:
    """Create a verifiable negated statement from a French source sentence for Faux T/F items."""
    clean = (sentence or "").strip()
    # If already negated, remove negation to invert polarity
    if re.search(r"\b(?:ne|n')\s+\w+\s+pas\b", clean, re.I):
        unnegated = re.sub(r"\b(?:ne\s+|n')(\w+)\s+pas\b", r"\1", clean, count=1, flags=re.I)
        if unnegated != clean:
            return unnegated

    for pattern, repl in _FRENCH_NEGATION_RULES:
        if pattern.search(clean):
            return pattern.sub(repl, clean, count=1)

    return f"La notion « {focus_term} » n'intervient pas dans le passage : « {clean[:115]} »"


def generate_grounded_items_from_blocks(
    blocks: List[dict],
    *,
    objective_id: Optional[str],
    difficulty: str = "standard",
    count: int = 4,
    assessment_kind: str = "quiz",
) -> List[GeneratedItem]:
    """Generate deterministic grounded assessment items strictly tied to real SourceBlocks (F-013)."""
    usable = [
        b
        for b in blocks
        if (b.get("text_content") or "").strip()
        and b.get("extraction_confidence") is not None
        and float(b["extraction_confidence"]) >= 0.70
    ]
    if not usable:
        raise ValueError("Impossible de générer un quiz sans SourceBlock fiable (confiance ≥ 0,70).")

    items: List[GeneratedItem] = []
    tf_counter = 0
    for idx in range(min(count, max(1, len(usable)))):
        blk = usable[idx % len(usable)]
        sentence = _extract_key_sentence(blk["text_content"])
        keywords = _extract_keywords(sentence)
        focus_term = keywords[0] if keywords else "la notion centrale"
        norm_focus = _normalize_for_match(focus_term)

        if idx % 3 == 0:
            # Single choice grounded item with distractors sourced from OTHER blocks when available
            prompt = (
                f"[{'Diagnostic' if assessment_kind == 'diagnostic' else 'Question'} #{idx + 1}] "
                f"D'après le support (page {blk.get('page_number') or 1}), quelle affirmation correspond "
                f"exactement à la notion liée à « {focus_term} » ?"
            )
            correct_text = sentence[:180]
            distractors: List[str] = []
            for offset in range(1, len(usable)):
                other_blk = usable[(idx + offset) % len(usable)]
                other_sent = _extract_key_sentence(other_blk["text_content"])[:180]
                if not other_sent or other_sent == correct_text:
                    continue
                if norm_focus and norm_focus in _normalize_for_match(other_sent):
                    cand = _invert_sentence_for_false_tf(other_sent, focus_term)[:180]
                else:
                    cand = other_sent
                if cand != correct_text and cand not in distractors:
                    distractors.append(cand)
                if len(distractors) >= 2:
                    break

            fallback_distractors = [
                f"Le support indique que « {focus_term} » n'a aucun lien avec ce chapitre.",
                f"Le support exclut totalement l'application de « {focus_term} ».",
            ]
            for fb in fallback_distractors:
                if len(distractors) >= 2:
                    break
                if fb not in distractors:
                    distractors.append(fb)

            raw_options = [
                (correct_text, True),
                (distractors[0], False),
                (distractors[1], False),
            ]
            rot = idx % len(raw_options)
            rotated = raw_options[rot:] + raw_options[:rot]
            choices = [
                GeneratedChoice(choice_text=txt, is_correct=ok, sort_order=s_idx)
                for s_idx, (txt, ok) in enumerate(rotated)
            ]
            q_type = "single_choice"
            rubric = {"criteria": ["Correspondance exacte avec l'extrait source"], "keywords": keywords}
        elif idx % 3 == 1:
            # Balanced True/False (~50% Vrai, ~50% Faux via syntactic negation/inversion)
            expect_true = (tf_counter % 2 == 0)
            tf_counter += 1
            stmt = sentence[:160] if expect_true else _invert_sentence_for_false_tf(sentence, focus_term)[:160]
            prompt = (
                f"[{'Diagnostic' if assessment_kind == 'diagnostic' else 'Question'} #{idx + 1}] "
                f"Vrai ou Faux : D'après le support, « {stmt} » ?"
            )
            choices = [
                GeneratedChoice(choice_text="Vrai", is_correct=expect_true, sort_order=0),
                GeneratedChoice(choice_text="Faux", is_correct=(not expect_true), sort_order=1),
            ]
            q_type = "true_false"
            rubric = {"criteria": ["Vérification factuelle sur le support"], "expected_bool": expect_true}
        else:
            # Short answer with explicit formative criteria
            prompt = (
                f"[{'Diagnostic' if assessment_kind == 'diagnostic' else 'Question'} #{idx + 1}] "
                f"Explique avec tes propres mots le rôle ou la définition de « {focus_term} » d'après le cours."
            )
            choices = []
            q_type = "short_answer"
            rubric = {
                "criteria": [
                    f"Mentionne le concept clé ({focus_term})",
                    "Reste cohérent avec le passage source",
                ],
                "expected_keywords": keywords[:4],
                "reference_excerpt": sentence[:220],
            }

        fp = compute_question_fingerprint(prompt, objective_id)
        items.append(
            GeneratedItem(
                question_type=q_type,
                prompt=prompt,
                explanation=f"Extrait de référence (page {blk.get('page_number') or 1}) : {sentence[:240]}",
                points=1.0,
                difficulty=difficulty,
                objective_id=objective_id,
                resource_version_id=str(blk["resource_version_id"]),
                source_block_id=str(blk["id"]),
                question_fingerprint=fp,
                rubric=rubric,
                choices=choices,
            )
        )
    return items


def grade_answer(
    *,
    question_type: str,
    max_points: float,
    answer_payload: Dict[str, Any],
    choices: List[dict],
    rubric: Dict[str, Any],
    explanation: Optional[str],
) -> GradedAnswer:
    """Grade objective responses deterministically and open responses via explicit rubric criteria (F-014)."""
    if question_type in ("single_choice", "true_false"):
        selected_id = str(answer_payload.get("choice_id") or "")
        correct_ids = {str(c["id"]) for c in choices if c["is_correct"]}
        ok = selected_id in correct_ids and bool(correct_ids)
        return GradedAnswer(
            is_correct=ok,
            awarded_points=max_points if ok else 0.0,
            max_points=max_points,
            feedback=(
                f"Correct ! {explanation or ''}".strip()
                if ok
                else f"Réponse inexacte. {explanation or 'Révise le passage source indiqué.'}".strip()
            ),
        )

    if question_type == "multiple_choice":
        selected_ids = {str(x) for x in (answer_payload.get("choice_ids") or [])}
        correct_ids = {str(c["id"]) for c in choices if c["is_correct"]}
        ok = selected_ids == correct_ids and bool(correct_ids)
        return GradedAnswer(
            is_correct=ok,
            awarded_points=max_points if ok else 0.0,
            max_points=max_points,
            feedback=(
                f"Toutes les bonnes réponses ont été sélectionnées. {explanation or ''}".strip()
                if ok
                else f"Sélection incomplète ou erronée. {explanation or ''}".strip()
            ),
        )

    if question_type == "numeric":
        expected = rubric.get("expected_value")
        tol = float(rubric.get("tolerance", 1e-3))
        try:
            val = float(answer_payload.get("value"))
            ok = expected is not None and math.isclose(val, float(expected), abs_tol=tol)
        except (TypeError, ValueError):
            ok = False
        return GradedAnswer(
            is_correct=ok,
            awarded_points=max_points if ok else 0.0,
            max_points=max_points,
            feedback=(f"Valeur exacte ({expected})." if ok else f"Valeur attendue : {expected}. {explanation or ''}").strip(),
        )

    # Open responses (`short_answer`, `long_answer`, `fill_blank`): explicit rubric criteria, ambiguous -> review
    text = (answer_payload.get("text") or "").strip()
    expected_kw = [k.lower() for k in (rubric.get("expected_keywords") or [])]
    criteria = rubric.get("criteria") or ["Exactitude notionnelle par rapport au support"]
    if not text:
        return GradedAnswer(
            is_correct=False,
            awarded_points=0.0,
            max_points=max_points,
            feedback="Aucune réponse fournie. Critères attendus : " + " ; ".join(criteria),
        )

    if not expected_kw:
        return GradedAnswer(
            is_correct=None,
            awarded_points=0.0,
            max_points=max_points,
            feedback="Réponse enregistrée — marquée « à revoir » (grille sans mots-clés déterministes).",
            needs_human_review=True,
        )

    norm_text = _normalize_for_match(text)
    norm_tokens = set(norm_text.split())
    matched = []
    for kw in expected_kw:
        norm_kw = _normalize_for_match(kw)
        if not norm_kw:
            continue
        if (" " not in norm_kw and norm_kw in norm_tokens) or norm_kw in norm_text:
            matched.append(kw)
    ratio = len(matched) / len(expected_kw)

    if ratio >= 0.6:
        return GradedAnswer(
            is_correct=True,
            awarded_points=max_points,
            max_points=max_points,
            feedback=(
                f"Bonne réponse formative ({len(matched)}/{len(expected_kw)} critères clés couverts : {', '.join(matched)}). "
                f"{explanation or ''}"
            ).strip(),
        )
    if ratio >= 0.25:
        return GradedAnswer(
            is_correct=None,
            awarded_points=round(max_points * 0.5, 2),
            max_points=max_points,
            feedback=(
                f"Réponse partielle marquée « à revoir » ({len(matched)}/{len(expected_kw)} critères clés trouvés). "
                f"Critères : {' ; '.join(criteria)}. {explanation or ''}"
            ).strip(),
            needs_human_review=True,
        )
    return GradedAnswer(
        is_correct=False,
        awarded_points=0.0,
        max_points=max_points,
        feedback=(
            f"Notions clés attendues absentes ({', '.join(expected_kw)}). "
            f"Critères : {' ; '.join(criteria)}. {explanation or ''}"
        ).strip(),
    )
