"""Deterministic Active Recall Evaluator (Blurting & Feynman modes) grounded on SourceBlocks."""

from __future__ import annotations

import re
import unicodedata
from typing import Any, Dict, List, Optional, Sequence

from app.verifier.critic import EvidenceCandidate, sanitize_untrusted_source_text

_FR_STOPWORDS = frozenset({
    "ainsi", "alors", "apres", "assez", "aucun", "aucune", "aussi", "autre", "autres",
    "avant", "avec", "avoir", "beaucoup", "bien", "ceci", "cela", "celle", "celles",
    "celui", "cependant", "certain", "certaine", "certaines", "certains", "cette",
    "chaque", "comme", "comment", "contre", "dans", "depuis", "devant", "doit",
    "doivent", "donc", "dont", "elle", "elles", "encore", "entre", "envers",
    "etaient", "etait", "etant", "etre", "faire", "fait", "faites", "faut",
    "grace", "hors", "jamais", "jusqu", "jusque", "laquelle", "lequel",
    "lesquels", "lesquelles", "leur", "leurs", "lors", "lorsque", "mais",
    "malgre", "meme", "memes", "moins", "moyen", "neanmoins", "notre", "nous",
    "parce", "parmi", "partir", "pendant", "peut", "peuvent", "peux", "plus",
    "plusieurs", "pour", "pourquoi", "pourtant", "pres", "presque", "puis",
    "puisque", "quand", "quant", "quel", "quelle", "quelles", "quels", "quelque",
    "quelques", "quoi", "quoique", "rien", "sans", "sauf", "selon", "sera",
    "seront", "seul", "seule", "seules", "seuls", "sien", "sienne", "sinon",
    "soit", "sont", "sous", "souvent", "suis", "suivant", "surtout", "tandis",
    "tant", "telle", "telles", "tels", "toujours", "tous", "tout", "toute",
    "toutes", "tres", "trop", "vers", "voici", "voila", "votre", "vous",
    "aura", "auront", "avait", "avaient", "ayant", "furent", "serait",
})

_STEM_SHORT_KEYWORDS = frozenset({
    "ph", "adn", "arn", "atp", "co2", "h2o", "mol", "ion",
    "ohm", "sin", "cos", "ln", "pka", "hcl", "vih",
})

_COMMON_LONG_WORDS = frozenset({
    "apprentissage", "augmentation", "automatiquement", "caracteristique", "caracteristiques",
    "communication", "completement", "comprehension", "comprehensible", "concretement",
    "connaissances", "consequence", "consequences", "developpement", "differemment",
    "difficilement", "diminution", "directement", "environnement", "essentiellement",
    "eventuellement", "exactement", "explication", "explications", "facilement",
    "fonctionnement", "fondamentalement", "generalement", "habituellement", "immediatement",
    "indispensable", "informatique", "mathematiques", "naturellement", "normalement",
    "obligatoirement", "organisation", "particulierement", "principalement",
    "probablement", "regulierement", "representation", "representations", "simplement",
    "transformation", "transformations",
})

_CLARITY_MARKER_PATTERNS = (
    r"\bpar exemple\b",
    r"\bcomme\b",
    r"\bc['’]est[- ]a[- ]dire\b",
    r"\bimagine(?:z|ons)?\b",
    r"\ben clair\b",
    r"\bdonc\b",
    r"\bparce que\b",
)

_EXPLANATION_AFTER_PHRASES = (
    "c'est-a-dire",
    "c'est a dire",
    "autrement dit",
    "signifie",
    "veut dire",
    "en clair",
    "c'est comme",
    "c'est quand",
    "c'est un",
    "c'est une",
    "c'est le",
    "c'est la",
    "qui permet",
    "qui sert",
    "un peu comme",
    "par exemple",
)

_EXPLANATION_BEFORE_PHRASES = (
    "c'est-a-dire",
    "c'est a dire",
    "autrement dit",
    "en clair",
    "appele",
    "appelee",
    "qu'on appelle",
)


def _normalize_text(text: str) -> str:
    """Return lowercase NFKD-accent-stripped text with unified apostrophes."""
    nfkd = unicodedata.normalize("NFKD", (text or "").replace("’", "'"))
    stripped = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return stripped.lower()


def _extract_keywords(text: str) -> List[str]:
    """Extract ordered unique significant keywords (>= 4 chars or short STEM acronyms, excluding French stopwords)."""
    tokens = re.findall(r"[a-z0-9]{2,}", _normalize_text(text))
    ordered: List[str] = []
    seen: set[str] = set()
    for tok in tokens:
        if tok in _FR_STOPWORDS or tok in seen:
            continue
        if len(tok) < 4 and tok not in _STEM_SHORT_KEYWORDS:
            continue
        seen.add(tok)
        ordered.append(tok)
    return ordered


def _extract_key_points(
    candidates: Sequence[EvidenceCandidate],
    topic: str,
) -> tuple[List[Dict[str, Optional[str]]], bool, List[str]]:
    """Extract up to 6 key sentences from retrieved EvidenceCandidates or 3 topic fallback criteria."""
    points: List[Dict[str, Optional[str]]] = []
    seen_norm: set[str] = set()
    used_block_ids: List[str] = []
    seen_blocks: set[str] = set()

    for cand in candidates:
        clean_raw, _ = sanitize_untrusted_source_text(cand.text or "")
        if not clean_raw.strip():
            continue
        if cand.source_block_id and cand.source_block_id not in seen_blocks:
            seen_blocks.add(cand.source_block_id)
            used_block_ids.append(cand.source_block_id)

        raw_lines = [re.sub(r"^[#*\-\s•\d.)]+", "", ln).strip() for ln in clean_raw.splitlines()]
        segments: List[str] = []
        for ln in raw_lines:
            if not ln or "[CONTENU_NON_FIABLE_NEUTRALISÉ]" in ln:
                continue
            parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+", ln) if len(p.strip()) >= 12]
            if parts:
                segments.extend(parts)
            elif len(ln) >= 12:
                segments.append(ln)

        if not segments:
            collapsed = " ".join(clean_raw.replace("[CONTENU_NON_FIABLE_NEUTRALISÉ]", "").split()).strip()
            if len(collapsed) >= 8:
                segments.append(collapsed)

        for seg in segments:
            text_pt = " ".join(seg.split())[:260].strip()
            norm_pt = _normalize_text(text_pt)
            if not norm_pt or norm_pt in seen_norm or not _extract_keywords(text_pt):
                continue
            seen_norm.add(norm_pt)
            points.append({"text": text_pt, "source_block_id": cand.source_block_id})
            if len(points) >= 6:
                return points, True, used_block_ids

    if points:
        return points, True, used_block_ids

    topic_label = topic.strip() or "la notion étudiée"
    fallback_texts = [
        f"Définition de {topic_label}",
        f"Mécanisme et étapes clés de {topic_label}",
        f"Exemple concret et conséquences de {topic_label}",
    ]
    return [{"text": txt, "source_block_id": None} for txt in fallback_texts], False, []


def _token_matches_response(tok: str, resp_keywords: set[str], norm_resp: str) -> bool:
    """Return True if keyword or its simple singular/prefix/inflection matches the normalized response."""
    if len(tok) < 4:
        return tok in resp_keywords or bool(re.search(rf"\b{re.escape(tok)}\b", norm_resp))
    if tok in resp_keywords:
        return True
    if re.search(rf"\b{re.escape(tok)}", norm_resp):
        return True
    if len(tok) >= 6 and tok.endswith(("s", "x")) and tok[:-1] in resp_keywords:
        return True
    for suffix in ("aient", "nt", "ait", "ons", "ant", "es", "er", "ir", "ez"):
        if tok.endswith(suffix) and len(tok) - len(suffix) >= 5:
            stem = tok[: -len(suffix)]
            if re.search(rf"\b{re.escape(stem)}", norm_resp):
                return True
    return False


def _is_point_covered(point_text: str, resp_keywords: set[str], norm_resp: str) -> bool:
    """Check whether >= 50% of significant keywords appear in normalized response."""
    pt_keywords = _extract_keywords(point_text)
    if not pt_keywords:
        return False
    matched = sum(1 for tok in pt_keywords if _token_matches_response(tok, resp_keywords, norm_resp))
    return (matched / len(pt_keywords)) >= 0.50


def _is_explained_nearby(text: str, start: int, end: int) -> bool:
    """Return True if a jargon term has an inline explanation nearby."""
    after_raw = text[end : end + 100]
    if re.match(r"^\s*(?:\(|:|—|=|-\s)", after_raw):
        return True
    after_clause = re.split(r"[.!?]", after_raw, maxsplit=1)[0]
    norm_after = _normalize_text(after_clause)
    if any(phrase in norm_after for phrase in _EXPLANATION_AFTER_PHRASES):
        return True
    norm_before = _normalize_text(text[max(0, start - 40) : start])
    return any(phrase in norm_before for phrase in _EXPLANATION_BEFORE_PHRASES)


def _detect_unexplained_jargon(learner_response: str) -> List[str]:
    """Identify long technical terms (>=13 chars) or complex scientific acronyms lacking explanation."""
    alpha_chars = [ch for ch in learner_response if ch.isalpha()]
    mostly_upper = bool(alpha_chars) and (sum(1 for ch in alpha_chars if ch.isupper()) / len(alpha_chars)) > 0.65

    flags: List[str] = []
    seen_lower: set[str] = set()
    for match in re.finditer(r"\b[A-Za-zÀ-ÖØ-öø-ÿ0-9-]{3,}\b", learner_response):
        token = match.group(0)
        norm_tok = _normalize_text(token)
        alpha_only = re.sub(r"[^a-z]", "", norm_tok)

        is_long_jargon = len(alpha_only) >= 13 and norm_tok not in _COMMON_LONG_WORDS
        is_complex_acronym = (
            not mostly_upper
            and (
                bool(re.fullmatch(r"[A-Z]{4,}[0-9]*", token))
                or bool(re.fullmatch(r"[A-Z]{3,}[a-z]+[A-Za-z0-9]*", token))
                or bool(re.fullmatch(r"[A-Z][a-z]+[A-Z][A-Za-z0-9]*", token))
                or bool(re.fullmatch(r"(?:[A-Z][0-9]+){2,}[A-Za-z0-9]*", token))
            )
        )
        if not (is_long_jargon or is_complex_acronym):
            continue
        if _is_explained_nearby(learner_response, match.start(), match.end()):
            continue
        key = token.lower()
        if key not in seen_lower:
            seen_lower.add(key)
            flags.append(token)
            if len(flags) >= 10:
                break
    return flags


def _compute_feynman_clarity(learner_response: str) -> tuple[int, List[str]]:
    """Compute Feynman clarity score (0..100) and unexplained jargon flags."""
    words = re.findall(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9'-]+", learner_response)
    total_words = len(words)
    if total_words == 0:
        return 0, []

    sentences = [
        seg.strip()
        for seg in re.split(r"[.!?\n;]+", learner_response)
        if re.search(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9]", seg)
    ]
    avg_words = total_words / max(1, len(sentences))

    jargon_flags = _detect_unexplained_jargon(learner_response)
    norm_resp = _normalize_text(learner_response)
    marker_hits = sum(1 for pat in _CLARITY_MARKER_PATTERNS if re.search(pat, norm_resp))

    score = 50
    if total_words < 8:
        score -= 20
    elif avg_words <= 18:
        score += 20
    elif avg_words < 28:
        score += 12
    else:
        score -= 15

    score += min(30, marker_hits * 10)
    score -= min(45, len(jargon_flags) * 12)
    return max(0, min(100, int(round(score)))), jargon_flags


def _build_feedback_md(
    *,
    mode: str,
    topic: str,
    score_pct: int,
    clarity_score: Optional[int],
    grounded: bool,
    covered_points: Sequence[str],
    missed_points: Sequence[str],
    jargon_flags: Sequence[str],
) -> str:
    """Format constructive pedagogical feedback in French Markdown."""
    mode_label = "Méthode Feynman" if mode == "feynman" else "Blurting (rappel libre)"
    lines = [
        f"### Bilan {mode_label} — {topic}",
        f"- **Score de couverture** : **{score_pct}%** ({len(covered_points)}/{len(covered_points) + len(missed_points)} points clés).",
    ]
    if clarity_score is not None:
        lines.append(f"- **Clarté pédagogique Feynman** : **{clarity_score}/100**.")
    if not grounded:
        lines.append(
            "- *Repère* : aucun extrait indexé correspondant trouvé pour ce thème ; "
            "l'évaluation s'appuie sur 3 critères thématiques généraux."
        )

    if covered_points:
        lines.append("\n**Points restitués :**")
        lines.extend(f"- {pt}" for pt in covered_points)

    if missed_points:
        lines.append("\n**Points manquants à consolider :**")
        lines.extend(f"- {pt}" for pt in missed_points)
    else:
        lines.append("\nBravo ! Tous les points clés attendus ont été mobilisés.")

    if mode == "feynman":
        if jargon_flags:
            terms = ", ".join(f"`{t}`" for t in jargon_flags)
            lines.append(
                f"\n**Jargon à vulgariser** : {terms}. "
                "Reformule ces termes avec une analogie simple (« par exemple », « c'est-à-dire », « comme »)."
            )
        elif clarity_score is not None and clarity_score >= 75:
            lines.append("\n**Clarté** : explication fluide, accessible et bien illustrée.")
        else:
            lines.append(
                "\n**Conseil Feynman** : ajoute un exemple concret et des phrases plus courtes "
                "pour rendre l'explication encore plus limpide."
            )
    return "\n".join(lines)


def evaluate_active_recall(
    *,
    mode: str,
    topic: str,
    learner_response: str,
    candidates: Sequence[EvidenceCandidate],
) -> Dict[str, Any]:
    """Deterministically evaluate a Blurting or Feynman active recall attempt against SourceBlocks."""
    if mode not in ("blurting", "feynman"):
        raise ValueError("Le mode de rappel actif doit être 'blurting' ou 'feynman'.")

    topic_clean = " ".join((topic or "").split())[:240] or "Notion étudiée"
    response_clean = (learner_response or "").strip()

    points, grounded, source_block_ids = _extract_key_points(candidates, topic_clean)
    norm_resp = _normalize_text(response_clean)
    resp_keywords = set(_extract_keywords(response_clean))

    covered_points: List[str] = []
    missed_items: List[Dict[str, Optional[str]]] = []

    for pt in points:
        pt_text = str(pt["text"])
        if _is_point_covered(pt_text, resp_keywords, norm_resp):
            covered_points.append(pt_text)
        else:
            missed_items.append(pt)

    missed_points = [str(item["text"]) for item in missed_items]
    score_pct = int(round(100 * len(covered_points) / max(1, len(points))))

    clarity_score: Optional[int] = None
    jargon_flags: List[str] = []
    if mode == "feynman":
        clarity_score, jargon_flags = _compute_feynman_clarity(response_clean)

    suggested_flashcards: List[Dict[str, Optional[str]]] = []
    suggested_errors: List[Dict[str, Optional[str]]] = []
    for item in missed_items:
        pt_text = str(item["text"])
        bid = item.get("source_block_id")
        kws = ", ".join(_extract_keywords(pt_text)[:3]) or topic_clean
        suggested_flashcards.append(
            {
                "front_md": f"[{topic_clean}] Rappel actif : quel point clé concerne « {kws} » ?"[:2000],
                "back_md": pt_text[:4000],
                "source_block_id": bid,
            }
        )
        suggested_errors.append(
            {
                "error_summary": f"Point oublié en rappel actif ({topic_clean}) : {pt_text}"[:2000],
                "source_block_id": bid,
            }
        )

    feedback_md = _build_feedback_md(
        mode=mode,
        topic=topic_clean,
        score_pct=score_pct,
        clarity_score=clarity_score,
        grounded=grounded,
        covered_points=covered_points,
        missed_points=missed_points,
        jargon_flags=jargon_flags,
    )

    return {
        "mode": mode,
        "topic": topic_clean,
        "evaluation_method": "lexical_heuristic_indicative",
        "score_pct": score_pct,
        "clarity_score": clarity_score,
        "grounded": grounded,
        "covered_points": covered_points,
        "missed_points": missed_points,
        "jargon_flags": jargon_flags,
        "source_block_ids": source_block_ids,
        "feedback_md": feedback_md,
        "suggested_flashcards": suggested_flashcards,
        "suggested_errors": suggested_errors,
    }
