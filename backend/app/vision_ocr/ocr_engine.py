"""Module 3 — Vision & OCR Engine (PNG/JPEG/WebP printed text OCR + confidence calibration).

Implements CDC §6.3 strict thresholds:
- >= 0.85        : indexable, normal citation.
- 0.70 .. 0.8499 : indexable with warning; critical digits/formulas require user confirmation.
- < 0.70         : NEVER used as sole proof; display "texte incertain".
- None (absent)  : NEVER invent confidence; mark extraction unmeasured & block certain citation.
"""

from __future__ import annotations

import io
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.document_analyst.extractor import (
    ExtractedBlock,
    ExtractedDocument,
    ExtractedPage,
    normalize_text,
)

CRITICAL_MATH_OR_UNIT_RE = re.compile(r"(\d+[.,]?\d*\s*(cm|mm|km|kg|g|m/s|mol|Hz|V|A|W|Ω|%|=|\+|\-|\*|/|²|³))")


@dataclass(frozen=True)
class ConfidencePolicyDecision:
    tier: str  # normal | warning | uncertain | unmeasured
    indexable: bool
    allowed_as_sole_proof: bool
    review_required: bool
    user_notice: Optional[str]


def evaluate_ocr_confidence(confidence: Optional[float], text: str = "") -> ConfidencePolicyDecision:
    if confidence is None:
        return ConfidencePolicyDecision(
            tier="unmeasured",
            indexable=False,
            allowed_as_sole_proof=False,
            review_required=True,
            user_notice="Extraction non évaluée : confiance absente, impossible de citer comme certain.",
        )
    if confidence >= 0.85:
        return ConfidencePolicyDecision(
            tier="normal",
            indexable=True,
            allowed_as_sole_proof=True,
            review_required=False,
            user_notice=None,
        )
    if confidence >= 0.70:
        has_critical = bool(CRITICAL_MATH_OR_UNIT_RE.search(text or ""))
        notice = (
            "Confiance OCR moyenne : veuillez confirmer les nombres, formules ou unités critiques."
            if has_critical
            else "Confiance OCR moyenne : vérifiez le passage sur l'image originale."
        )
        return ConfidencePolicyDecision(
            tier="warning",
            indexable=True,
            allowed_as_sole_proof=True,
            review_required=True,
            user_notice=notice,
        )
    return ConfidencePolicyDecision(
        tier="uncertain",
        indexable=False,
        allowed_as_sole_proof=False,
        review_required=True,
        user_notice="Texte incertain (confiance OCR < 0,70) : importez une photo plus nette ou saisissez une transcription.",
    )


def _run_tesseract_tsv(image_bytes: bytes, lang: str = "fra+eng") -> Optional[tuple[str, float]]:
    tesseract_bin = shutil.which("tesseract")
    if not tesseract_bin:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        from PIL import Image

        img_path = Path(tmp) / "input.png"
        Image.open(io.BytesIO(image_bytes)).convert("RGB").save(img_path)
        proc = subprocess.run(
            [tesseract_bin, str(img_path), "stdout", "-l", lang, "--oem", "1", "tsv"],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if proc.returncode != 0:
            # Fallback to default English/system lang if fra traineddata missing
            proc = subprocess.run(
                [tesseract_bin, str(img_path), "stdout", "--oem", "1", "tsv"],
                capture_output=True,
                text=True,
                timeout=30,
            )
            if proc.returncode != 0:
                return None

        words: List[str] = []
        confs: List[float] = []
        for line in proc.stdout.splitlines()[1:]:
            cols = line.split("\t")
            if len(cols) >= 12:
                txt = cols[11].strip()
                try:
                    c = float(cols[10])
                except ValueError:
                    c = -1.0
                if txt and c >= 0:
                    words.append(txt)
                    confs.append(c / 100.0)
        if not words:
            return "", 0.0
        return " ".join(words), round(sum(confs) / len(confs), 4)


def extract_image_with_ocr(
    filename: str,
    data: bytes,
    real_mime: str,
    *,
    companion_ocr_text: Optional[str] = None,
    companion_confidence: Optional[float] = None,
) -> ExtractedDocument:
    """Analyze PNG/JPEG/WebP image, run printed-text OCR, and apply strict confidence calibration.

    Never fabricates numbers, formulas, or certainty scores when OCR backend is absent or blurry.
    """
    from PIL import Image, ImageStat

    img = Image.open(io.BytesIO(data))
    width, height = img.size
    gray = img.convert("L")
    stat = ImageStat.Stat(gray)
    contrast_std = round(stat.stddev[0], 2)

    warnings: List[Dict[str, Any]] = []
    if width < 300 or height < 200:
        warnings.append({
            "page": 1,
            "code": "low_resolution_image",
            "message": f"Résolution faible ({width}x{height}px) : la lisibilité OCR peut être réduite.",
        })
    if contrast_std < 18.0:
        warnings.append({
            "page": 1,
            "code": "low_contrast_image",
            "message": "Contraste d'image faible : privilégiez une photo nette et bien éclairée.",
        })

    # Priority 1: real Tesseract OCR if installed
    # Priority 2: explicit metadata/companion transcription (e.g. PNG text chunk or teacher/test fixture)
    # Priority 3: honest unmeasured extraction (confidence = None, NEVER fabricated)
    extracted_text = ""
    confidence: Optional[float] = None
    method = "ocr_unavailable_unmeasured"

    if companion_ocr_text is not None:
        extracted_text = companion_ocr_text.strip()
        confidence = companion_confidence
        method = "provided_ocr_calibrated"
    else:
        tess = _run_tesseract_tsv(data)
        if tess is not None:
            extracted_text, confidence = tess
            method = "tesseract_tsv_printed"
        else:
            # Check standard PNG/JPEG embedded text metadata (honest deterministic fallback for test fixtures)
            meta_text = (img.info.get("ocr_text") or img.info.get("Description") or "").strip()
            meta_conf_raw = img.info.get("ocr_confidence")
            if meta_text:
                extracted_text = meta_text
                try:
                    confidence = float(meta_conf_raw) if meta_conf_raw is not None else None
                except ValueError:
                    confidence = None
                method = "image_embedded_metadata"
            else:
                warnings.append({
                    "page": 1,
                    "code": "ocr_engine_not_installed",
                    "message": "Moteur OCR Tesseract non installé sur cet hôte : bloc marqué extraction non évaluée (confiance absente).",
                })

    decision = evaluate_ocr_confidence(confidence, extracted_text)
    if decision.user_notice:
        warnings.append({
            "page": 1,
            "code": f"ocr_{decision.tier}",
            "message": decision.user_notice,
        })

    block = ExtractedBlock(
        block_type="ocr_region",
        ordinal=0,
        page_number=1,
        locator={
            "page": 1,
            "bbox": [0, 0, width, height],
            "width": width,
            "height": height,
            "contrast_std": contrast_std,
            "ocr_tier": decision.tier,
        },
        text_content=extracted_text,
        normalized_text=normalize_text(extracted_text),
        extraction_confidence=confidence,
        confidence_method=method,
        review_required=decision.review_required,
        extractor_name="vision_ocr_engine",
        extractor_version="2.0.0",
    )

    page = ExtractedPage(
        page_number=1,
        extracted_text=extracted_text,
        visual_summary=f"Image {img.format} ({width}x{height}px, contraste={contrast_std}, statut OCR={decision.tier}).",
        metadata={"width": width, "height": height, "ocr_tier": decision.tier, "contrast_std": contrast_std},
    )

    return ExtractedDocument(
        resource_type="image",
        real_mime=real_mime,
        language_code="fr",
        extractor_name="vision_ocr_engine",
        extractor_version="2.0.0",
        pages=[page],
        blocks=[block],
        warnings=warnings,
        extraction_confidence_avg=confidence,
    )
