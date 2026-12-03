"""Module 2 — Document Analyst (PDF, DOCX, PPTX, TXT/MD, plus quarantine & MIME validation).

Implements CDC §6.1 & §6.2:
- Real MIME inspection via magic bytes (never trusting file extension alone).
- Quarantine anti-malware & macro/script blocking (EICAR signature, OOXML VBA macros).
- Configurable size/page limits with clear French splitting feedback.
- Canonical page + SourceBlock extraction with quality warnings.
"""

from __future__ import annotations

import io
import re
import zipfile
import zlib
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from app.core.antivirus import (
    EICAR_SIGNATURE as EICAR_SIGNATURE,
    MalwareDetectedError,
    run_antivirus_scan,
)
from app.core.config import get_settings


class ResourceValidationError(ValueError):
    """Raised when an uploaded resource violates MIME, size, page limit, or security policy."""


class ResourceSizeExceededError(ResourceValidationError):
    """Raised when an uploaded resource exceeds its configured byte quota (maps to HTTP 413)."""


@dataclass
class ExtractedBlock:
    block_type: str  # title | paragraph | list_item | table | table_cell | image_region | equation | ocr_region | other
    ordinal: int
    page_number: int
    locator: Dict[str, Any]
    text_content: str
    normalized_text: str
    extraction_confidence: Optional[float]
    confidence_method: str
    review_required: bool
    extractor_name: str
    extractor_version: str


@dataclass
class ExtractedPage:
    page_number: int
    extracted_text: str
    visual_summary: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class ExtractedDocument:
    resource_type: str
    real_mime: str
    language_code: str
    extractor_name: str
    extractor_version: str
    pages: List[ExtractedPage]
    blocks: List[ExtractedBlock]
    warnings: List[Dict[str, Any]]
    extraction_confidence_avg: Optional[float]


def normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


_MAX_ZIP_ENTRIES = 5000
_MAX_ZIP_UNCOMPRESSED_BYTES = 500 * 1024 * 1024  # 500 MiB (supports up to 200 Mo OOXML files)
_MAX_ZIP_XML_BYTES = 30 * 1024 * 1024  # 30 MiB cumulative max for .xml / .rels entries
_MAX_ZIP_COMPRESSION_RATIO = 100.0
_ZIP_RATIO_CHECK_MIN_BYTES = 10 * 1024 * 1024  # 10 MiB global threshold before ratio guard
_ZIP_ENTRY_RATIO_CHECK_MIN_BYTES = 1024 * 1024  # 1 MiB per-entry threshold before ratio guard
_ZIP_STREAM_CHUNK_BYTES = 65536


def _is_xml_or_rels_entry(filename: str) -> bool:
    lower = (filename or "").lower()
    return lower.endswith(".xml") or lower.endswith(".rels")


def _check_entry_ratio(uncompressed_bytes: int, compress_size: int, max_compression_ratio: float) -> None:
    if uncompressed_bytes > _ZIP_ENTRY_RATIO_CHECK_MIN_BYTES:
        if compress_size <= 0 or (uncompressed_bytes / compress_size) > max_compression_ratio:
            raise ResourceValidationError(
                "Archive rejetée : ratio de compression anormal sur une entrée (protection anti-Zip-Bomb)."
            )


def _read_zip_entry_bounded(
    zf: zipfile.ZipFile,
    name: str,
    *,
    max_bytes: int = _MAX_ZIP_XML_BYTES,
    max_compression_ratio: float = _MAX_ZIP_COMPRESSION_RATIO,
) -> bytes:
    """Read a ZIP entry in bounded 64 KiB streaming chunks to block spoofed info.file_size."""
    info = zf.getinfo(name)
    _check_entry_ratio(max(0, int(info.file_size)), max(0, int(info.compress_size)), max_compression_ratio)
    chunks: List[bytes] = []
    actual_bytes = 0
    try:
        with zf.open(info, "r") as fp:
            while True:
                chunk = fp.read(_ZIP_STREAM_CHUNK_BYTES)
                if not chunk:
                    break
                actual_bytes += len(chunk)
                if actual_bytes > max_bytes:
                    raise ResourceValidationError(
                        "Archive rejetée : taille XML/RELS décompressée excessive (protection anti-Zip-Bomb)."
                    )
                _check_entry_ratio(actual_bytes, max(0, int(info.compress_size)), max_compression_ratio)
                chunks.append(chunk)
    except (zipfile.BadZipFile, zlib.error, EOFError) as exc:
        raise ResourceValidationError(
            "Archive OOXML corrompue ou taille d'en-tête falsifiée (protection anti-Zip-Bomb)."
        ) from exc
    return b"".join(chunks)


def validate_ooxml_zip_bounds(
    zf: zipfile.ZipFile,
    *,
    max_entries: int = _MAX_ZIP_ENTRIES,
    max_uncompressed_bytes: int = _MAX_ZIP_UNCOMPRESSED_BYTES,
    max_xml_bytes: int = _MAX_ZIP_XML_BYTES,
    max_compression_ratio: float = _MAX_ZIP_COMPRESSION_RATIO,
) -> None:
    """Reject compressed archive bombs via header checks and bounded streaming decompression."""
    infos = zf.infolist()
    if len(infos) > max_entries:
        raise ResourceValidationError(
            f"Archive rejetée (trop d'entrées : {len(infos)} > {max_entries})."
        )

    total_header_uncompressed = 0
    total_compressed = 0
    total_header_xml = 0
    for info in infos:
        fsize = max(0, int(info.file_size))
        csize = max(0, int(info.compress_size))
        total_header_uncompressed += fsize
        total_compressed += csize
        _check_entry_ratio(fsize, csize, max_compression_ratio)
        if _is_xml_or_rels_entry(info.filename):
            total_header_xml += fsize

    if total_header_uncompressed > max_uncompressed_bytes:
        raise ResourceValidationError(
            "Archive rejetée : taille décompressée excessive (protection anti-Zip-Bomb)."
        )
    if total_header_xml > max_xml_bytes:
        raise ResourceValidationError(
            "Archive rejetée : taille XML/RELS décompressée excessive (protection anti-Zip-Bomb)."
        )
    if (
        total_header_uncompressed > _ZIP_RATIO_CHECK_MIN_BYTES
        and (total_compressed <= 0 or (total_header_uncompressed / total_compressed) > max_compression_ratio)
    ):
        raise ResourceValidationError(
            "Archive rejetée : ratio de compression anormal (protection anti-Zip-Bomb)."
        )

    # Stream every entry in 64 KiB chunks to defeat spoofed info.file_size headers.
    actual_total_uncompressed = 0
    actual_xml_bytes = 0
    for info in infos:
        if info.is_dir():
            continue
        is_xml = _is_xml_or_rels_entry(info.filename)
        entry_bytes = 0
        csize = max(0, int(info.compress_size))
        try:
            with zf.open(info, "r") as fp:
                while True:
                    chunk = fp.read(_ZIP_STREAM_CHUNK_BYTES)
                    if not chunk:
                        break
                    n = len(chunk)
                    entry_bytes += n
                    actual_total_uncompressed += n
                    if actual_total_uncompressed > max_uncompressed_bytes:
                        raise ResourceValidationError(
                            "Archive rejetée : taille décompressée excessive (protection anti-Zip-Bomb)."
                        )
                    if is_xml:
                        actual_xml_bytes += n
                        if actual_xml_bytes > max_xml_bytes:
                            raise ResourceValidationError(
                                "Archive rejetée : taille XML/RELS décompressée excessive (protection anti-Zip-Bomb)."
                            )
                    _check_entry_ratio(entry_bytes, csize, max_compression_ratio)
        except (zipfile.BadZipFile, zlib.error, EOFError) as exc:
            raise ResourceValidationError(
                "Archive OOXML corrompue ou taille d'en-tête falsifiée (protection anti-Zip-Bomb)."
            ) from exc

    if (
        actual_total_uncompressed > _ZIP_RATIO_CHECK_MIN_BYTES
        and (total_compressed <= 0 or (actual_total_uncompressed / total_compressed) > max_compression_ratio)
    ):
        raise ResourceValidationError(
            "Archive rejetée : ratio de compression anormal (protection anti-Zip-Bomb)."
        )


def _decode_text_bytes(data: bytes) -> str:
    """Decode TXT/MD/CSV bytes across UTF-16 BOM, UTF-8 (with optional BOM), and Windows cp1252."""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return data.decode("utf-16")
        except UnicodeDecodeError:
            pass
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        pass
    try:
        return data.decode("cp1252")
    except UnicodeDecodeError:
        return data.decode("utf-8", errors="replace")


def detect_real_mime(filename: str, data: bytes) -> Tuple[str, str]:
    """Detect (resource_type, real_mime) strictly from magic bytes and container structure."""
    ext = (filename.rsplit(".", 1)[-1].lower() if "." in filename else "")

    # PDF magic bytes (%PDF- allowed anywhere within the first 1024 bytes per ISO 32000)
    pdf_offset = data[:1024].find(b"%PDF-")
    if pdf_offset != -1 and (
        ext == "pdf" or not data[:pdf_offset].strip(b"\xef\xbb\xbf\r\n\t \x00")
    ):
        return "pdf", "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image", "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image", "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image", "image/webp"

    # Audio magic bytes (WAV, MP3/ID3, OGG, FLAC)
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "audio", "audio/wav"
    if data.startswith(b"ID3") or (len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0):
        return "audio", "audio/mpeg"
    if data.startswith(b"OggS"):
        return "audio", "audio/ogg"
    if data.startswith(b"fLaC"):
        return "audio", "audio/flac"

    # Video / ISO-BMFF (MP4, MOV, M4A) & WebM/MKV & AVI
    if len(data) >= 12 and data[4:8] == b"ftyp":
        brand = data[8:12]
        if brand in (b"M4A ", b"M4B ") or ext in ("m4a",):
            return "audio", "audio/mp4"
        return "video", "video/mp4"
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        return "video", "video/webm" if ext == "webm" else "video/x-matroska"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"AVI ":
        return "video", "video/x-msvideo"

    # ZIP-based OOXML formats (DOCX, PPTX, XLSX)
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                validate_ooxml_zip_bounds(zf)
                names = set(zf.namelist())
                # Block macro-enabled Office documents (CDC §6.6 & §12.4)
                if any("vbaproject.bin" in n.lower() for n in names):
                    raise ResourceValidationError(
                        "Fichier rejeté en quarantaine : les macros VBA/scripts embarqués sont interdits."
                    )
                if "word/document.xml" in names:
                    return "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                if "ppt/presentation.xml" in names:
                    return "pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"
                if "xl/workbook.xml" in names:
                    return "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        except zipfile.BadZipFile as exc:
            raise ResourceValidationError("Archive documentaire corrompue ou invalide.") from exc

    # Plain text / Markdown / CSV check (UTF-16 BOM, UTF-8/BOM, or printable cp1252 fallback)
    if ext in ("md", "markdown", "txt", "text", "csv", ""):
        def _text_mime() -> Tuple[str, str]:
            if ext in ("md", "markdown"):
                return "text", "text/markdown"
            if ext == "csv":
                return "text", "text/csv"
            return "text", "text/plain"

        if data.startswith((b"\xff\xfe", b"\xfe\xff")):
            try:
                decoded = data[:8192].decode("utf-16")
                printable_ratio = sum(1 for ch in decoded if ch.isprintable() or ch in "\r\n\t\f") / max(1, len(decoded))
                if printable_ratio >= 0.85:
                    return _text_mime()
            except UnicodeDecodeError:
                pass
        elif b"\x00" not in data[:4096]:
            try:
                data.decode("utf-8-sig")
                return _text_mime()
            except UnicodeDecodeError:
                try:
                    decoded_sample = data[:8192].decode("cp1252")
                    printable_ratio = (
                        sum(1 for ch in decoded_sample if ch.isprintable() or ch in "\r\n\t\f")
                        / max(1, len(decoded_sample))
                    )
                    if printable_ratio >= 0.85:
                        return _text_mime()
                except UnicodeDecodeError:
                    pass

    raise ResourceValidationError(
        f"Type de fichier non supporté ou incohérent (extension '.{ext}'). "
        "Formats autorisés : PDF, DOCX, PPTX, XLSX, TXT/Markdown/CSV, images PNG/JPEG/WebP, audio WAV/MP3/OGG/M4A et vidéo MP4/WebM/MKV."
    )


def quarantine_scan(filename: str, data: bytes) -> Tuple[str, str]:
    """Perform quarantine malware/macro check, real MIME validation, and configurable size enforcement."""
    settings = get_settings()

    if not data:
        raise ResourceValidationError("Le fichier importé est vide.")

    try:
        run_antivirus_scan(data)
    except MalwareDetectedError as exc:
        raise ResourceValidationError(str(exc)) from exc

    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext in ("docm", "pptm", "xlsm", "exe", "bat", "cmd", "sh", "js", "vbs", "ps1"):
        raise ResourceValidationError("Les fichiers exécutables ou contenant des macros sont interdits.")

    resource_type, real_mime = detect_real_mime(filename, data)

    # Feature-flag scope enforcement (configurable via Settings, Decision D-30)
    if resource_type == "xlsx" and not settings.enable_p1_xlsx:
        raise ResourceValidationError(
            "Format Excel (.xlsx) désactivé dans cette configuration (activez ENABLE_P1_XLSX=true)."
        )
    if resource_type == "audio" and not settings.enable_p1_audio:
        raise ResourceValidationError(
            "Format audio désactivé dans cette configuration (activez ENABLE_P1_AUDIO=true)."
        )
    if resource_type == "video" and not settings.enable_p2_video:
        raise ResourceValidationError(
            "Format vidéo désactivé dans cette configuration (activez ENABLE_P2_VIDEO=true)."
        )

    size = len(data)
    size_mb = size / (1024 * 1024)
    if resource_type == "pdf" and size > settings.max_pdf_bytes:
        raise ResourceSizeExceededError(
            f"PDF trop volumineux ({size_mb:.1f} Mo > limite {settings.max_pdf_bytes // (1024*1024)} Mo). "
            "Veuillez fractionner le document par chapitre avant import."
        )
    if resource_type in ("docx", "pptx", "xlsx") and size > settings.max_office_bytes:
        raise ResourceSizeExceededError(
            f"Document Office trop volumineux ({size_mb:.1f} Mo > {settings.max_office_bytes // (1024*1024)} Mo). "
            "Veuillez le fractionner avant import."
        )
    if resource_type == "text" and size > settings.max_office_bytes:
        raise ResourceSizeExceededError(
            f"Document texte trop volumineux ({size_mb:.1f} Mo > {settings.max_office_bytes // (1024*1024)} Mo). "
            "Veuillez le fractionner avant import."
        )
    if resource_type == "image" and size > settings.max_image_bytes:
        raise ResourceSizeExceededError(
            f"Image trop volumineuse ({size_mb:.1f} Mo > {settings.max_image_bytes // (1024*1024)} Mo). "
            "Veuillez compresser ou recadrer l'image."
        )
    if resource_type == "audio" and size > settings.max_audio_bytes:
        raise ResourceSizeExceededError(
            f"Fichier audio trop volumineux ({size_mb:.1f} Mo > {settings.max_audio_bytes // (1024*1024)} Mo). "
            "Veuillez découper l'enregistrement."
        )
    if resource_type == "video" and size > settings.max_video_bytes:
        raise ResourceSizeExceededError(
            f"Fichier vidéo trop volumineux ({size_mb:.1f} Mo > {settings.max_video_bytes // (1024*1024)} Mo). "
            "Veuillez compresser ou découper la vidéo par chapitre."
        )

    return resource_type, real_mime


def _detect_language(text: str) -> str:
    sample = (text or "").lower()
    fr_markers = (" le ", " la ", " les ", " des ", " une ", " dans ", " pour ", " est ", " avec ", " cours ", "é", "è", "ê", "à")
    en_markers = (" the ", " and ", " with ", " that ", " from ", " this ", " is ", " are ")
    fr_score = sum(sample.count(m) for m in fr_markers)
    en_score = sum(sample.count(m) for m in en_markers)
    return "fr" if fr_score >= en_score else "en"


def extract_document(filename: str, data: bytes, resource_type: str, real_mime: str) -> ExtractedDocument:
    """Extract canonical pages and SourceBlocks for PDF, DOCX, PPTX, TXT/MD."""
    if resource_type == "text":
        return _extract_text_markdown(data, real_mime)
    if resource_type == "pdf":
        return _extract_pdf(data, real_mime)
    if resource_type == "docx":
        return _extract_docx(data, real_mime)
    if resource_type == "pptx":
        return _extract_pptx(data, real_mime)
    if resource_type == "xlsx":
        return _extract_xlsx_p1(data, real_mime)
    raise ResourceValidationError(f"Extracteur documentaire non applicable pour le type '{resource_type}'.")


def _extract_text_markdown(data: bytes, real_mime: str) -> ExtractedDocument:
    raw = _decode_text_bytes(data).replace("\r\n", "\n")
    blocks: List[ExtractedBlock] = []
    warnings: List[Dict[str, Any]] = []
    ordinal = 0
    page_num = 1
    current_section = ""

    # Support explicit page breaks (`---page---` or form feed `\f`)
    raw_pages = re.split(r"\f|\n---page---\n", raw)
    pages: List[ExtractedPage] = []

    for p_idx, page_body in enumerate(raw_pages, start=1):
        page_num = p_idx
        page_lines: List[str] = []
        paragraphs = re.split(r"\n\s*\n", page_body.strip())
        for para in paragraphs:
            text = para.strip()
            if not text:
                continue
            if text.startswith("#"):
                level = len(text) - len(text.lstrip("#"))
                clean = text.lstrip("#").strip()
                current_section = clean
                btype = "title"
                locator = {"page": page_num, "heading_level": level, "section": current_section}
            elif text.startswith(("- ", "* ", "• ")) or re.match(r"^\d+\.\s", text):
                clean = text
                btype = "list_item"
                locator = {"page": page_num, "section": current_section}
            else:
                clean = text
                btype = "paragraph"
                locator = {"page": page_num, "section": current_section}

            blocks.append(
                ExtractedBlock(
                    block_type=btype,
                    ordinal=ordinal,
                    page_number=page_num,
                    locator=locator,
                    text_content=clean,
                    normalized_text=normalize_text(clean),
                    extraction_confidence=0.99,
                    confidence_method="native_utf8_text",
                    review_required=False,
                    extractor_name="document_analyst_markdown",
                    extractor_version="2.0.0",
                )
            )
            page_lines.append(clean)
            ordinal += 1

        joined = "\n\n".join(page_lines)
        if not joined.strip():
            warnings.append({"page": page_num, "code": "empty_page", "message": f"Page {page_num} vide."})
        pages.append(ExtractedPage(page_number=page_num, extracted_text=joined, metadata={"format": real_mime}))

    full_text = "\n".join(p.extracted_text for p in pages)
    return ExtractedDocument(
        resource_type="text",
        real_mime=real_mime,
        language_code=_detect_language(full_text),
        extractor_name="document_analyst_markdown",
        extractor_version="2.0.0",
        pages=pages,
        blocks=blocks,
        warnings=warnings,
        extraction_confidence_avg=0.99 if blocks else None,
    )


def _extract_pdf(data: bytes, real_mime: str) -> ExtractedDocument:
    from pypdf import PdfReader

    settings = get_settings()
    pdf_offset = data[:1024].find(b"%PDF-")
    pdf_bytes = data[pdf_offset:] if pdf_offset > 0 else data
    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        if getattr(reader, "is_encrypted", False):
            try:
                decrypted = reader.decrypt("")
            except Exception as exc:
                raise ResourceValidationError(
                    "Ce PDF est protégé par mot de passe. Retirez le mot de passe avant de l'importer."
                ) from exc
            if decrypted == 0:
                raise ResourceValidationError(
                    "Ce PDF est protégé par mot de passe. Retirez le mot de passe avant de l'importer."
                )
        num_pages = len(reader.pages)
    except ResourceValidationError:
        raise
    except Exception as exc:
        raise ResourceValidationError(
            "Impossible de lire ce PDF (fichier endommagé ou format non standard)."
        ) from exc

    if num_pages > settings.max_pdf_pages:
        raise ResourceValidationError(
            f"Ce PDF contient {num_pages} pages (limite configurée : {settings.max_pdf_pages} pages). "
            "Veuillez le découper en plusieurs fichiers."
        )

    pages: List[ExtractedPage] = []
    blocks: List[ExtractedBlock] = []
    warnings: List[Dict[str, Any]] = []
    confidences: List[float] = []
    ordinal = 0

    for idx, page in enumerate(reader.pages, start=1):
        try:
            raw_text = (page.extract_text() or "").strip()
        except Exception:
            raw_text = ""
        if not raw_text:
            warnings.append({
                "page": idx,
                "code": "empty_or_scanned_page",
                "message": f"Page {idx} sans texte natif (page vide ou scan nécessitant OCR).",
            })
            pages.append(ExtractedPage(page_number=idx, extracted_text="", metadata={"needs_ocr": True}))
            # Record an uncertain OCR placeholder block with NULL confidence (never invent text/confidence)
            blocks.append(
                ExtractedBlock(
                    block_type="ocr_region",
                    ordinal=ordinal,
                    page_number=idx,
                    locator={"page": idx, "status": "needs_ocr"},
                    text_content="",
                    normalized_text="",
                    extraction_confidence=None,
                    confidence_method="pdf_native_empty_scan_detected",
                    review_required=True,
                    extractor_name="document_analyst_pypdf",
                    extractor_version="2.0.0",
                )
            )
            ordinal += 1
            continue

        pages.append(ExtractedPage(page_number=idx, extracted_text=raw_text, metadata={"needs_ocr": False}))
        chunks = [p.strip() for p in re.split(r"\n\s*\n", raw_text) if p.strip()]
        if not chunks:
            chunks = [raw_text]

        for c_idx, para in enumerate(chunks):
            is_title = c_idx == 0 and len(para) < 120 and "\n" not in para
            btype = "title" if is_title else "paragraph"
            conf = 0.96
            confidences.append(conf)
            blocks.append(
                ExtractedBlock(
                    block_type=btype,
                    ordinal=ordinal,
                    page_number=idx,
                    locator={"page": idx, "paragraph_index": c_idx},
                    text_content=para,
                    normalized_text=normalize_text(para),
                    extraction_confidence=conf,
                    confidence_method="pypdf_native_text",
                    review_required=False,
                    extractor_name="document_analyst_pypdf",
                    extractor_version="2.0.0",
                )
            )
            ordinal += 1

    full_text = "\n".join(p.extracted_text for p in pages)
    avg_conf = round(sum(confidences) / len(confidences), 4) if confidences else None
    return ExtractedDocument(
        resource_type="pdf",
        real_mime=real_mime,
        language_code=_detect_language(full_text),
        extractor_name="document_analyst_pypdf",
        extractor_version="2.0.0",
        pages=pages,
        blocks=blocks,
        warnings=warnings,
        extraction_confidence_avg=avg_conf,
    )


def _extract_docx(data: bytes, real_mime: str) -> ExtractedDocument:
    import docx

    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        validate_ooxml_zip_bounds(zf)
    doc = docx.Document(io.BytesIO(data))
    blocks: List[ExtractedBlock] = []
    warnings: List[Dict[str, Any]] = []
    ordinal = 0
    page_texts: List[str] = []

    for p_idx, para in enumerate(doc.paragraphs):
        text = para.text.strip()
        if not text:
            continue
        style_name = (para.style.name or "").lower() if para.style else ""
        if "heading" in style_name or "titre" in style_name or "title" in style_name:
            btype = "title"
        elif "list" in style_name or text.startswith(("- ", "• ")):
            btype = "list_item"
        else:
            btype = "paragraph"

        blocks.append(
            ExtractedBlock(
                block_type=btype,
                ordinal=ordinal,
                page_number=1,
                locator={"page": 1, "paragraph_index": p_idx, "style": style_name},
                text_content=text,
                normalized_text=normalize_text(text),
                extraction_confidence=0.97,
                confidence_method="python_docx_xml",
                review_required=False,
                extractor_name="document_analyst_docx",
                extractor_version="2.0.0",
            )
        )
        page_texts.append(text)
        ordinal += 1

    for t_idx, table in enumerate(doc.tables):
        rows_txt: List[str] = []
        complex_warning = False
        for row in table.rows:
            cells = [c.text.strip().replace("\n", " ") for c in row.cells]
            if len(set(id(c._tc) for c in row.cells)) < len(row.cells):
                complex_warning = True
            rows_txt.append(" | ".join(cells))
        table_text = "\n".join(rows_txt).strip()
        if complex_warning:
            warnings.append({
                "page": 1,
                "code": "partial_complex_table",
                "message": f"Tableau #{t_idx + 1} contenant des cellules fusionnées : extraction partielle signalée.",
            })
        if table_text:
            blocks.append(
                ExtractedBlock(
                    block_type="table",
                    ordinal=ordinal,
                    page_number=1,
                    locator={"page": 1, "table_index": t_idx, "merged_cells": complex_warning},
                    text_content=table_text,
                    normalized_text=normalize_text(table_text),
                    extraction_confidence=0.82 if complex_warning else 0.94,
                    confidence_method="python_docx_table",
                    review_required=complex_warning,
                    extractor_name="document_analyst_docx",
                    extractor_version="2.0.0",
                )
            )
            page_texts.append(table_text)
            ordinal += 1

    full_text = "\n\n".join(page_texts)
    pages = [ExtractedPage(page_number=1, extracted_text=full_text, metadata={"tables": len(doc.tables)})]
    confs = [b.extraction_confidence for b in blocks if b.extraction_confidence is not None]
    avg_conf = round(sum(confs) / len(confs), 4) if confs else None

    return ExtractedDocument(
        resource_type="docx",
        real_mime=real_mime,
        language_code=_detect_language(full_text),
        extractor_name="document_analyst_docx",
        extractor_version="2.0.0",
        pages=pages,
        blocks=blocks,
        warnings=warnings,
        extraction_confidence_avg=avg_conf,
    )


def _extract_pptx(data: bytes, real_mime: str) -> ExtractedDocument:
    from pptx import Presentation

    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        validate_ooxml_zip_bounds(zf)
    prs = Presentation(io.BytesIO(data))
    pages: List[ExtractedPage] = []
    blocks: List[ExtractedBlock] = []
    warnings: List[Dict[str, Any]] = []
    ordinal = 0

    for s_idx, slide in enumerate(prs.slides, start=1):
        slide_texts: List[str] = []
        for sh_idx, shape in enumerate(slide.shapes):
            if getattr(shape, "has_text_frame", False) and shape.text_frame:
                txt = shape.text_frame.text.strip()
                if not txt:
                    continue
                is_title = shape == slide.shapes.title
                blocks.append(
                    ExtractedBlock(
                        block_type="title" if is_title else "paragraph",
                        ordinal=ordinal,
                        page_number=s_idx,
                        locator={"slide": s_idx, "page": s_idx, "shape_index": sh_idx},
                        text_content=txt,
                        normalized_text=normalize_text(txt),
                        extraction_confidence=0.97,
                        confidence_method="python_pptx_xml",
                        review_required=False,
                        extractor_name="document_analyst_pptx",
                        extractor_version="2.0.0",
                    )
                )
                slide_texts.append(txt)
                ordinal += 1
            elif getattr(shape, "has_table", False):
                rows = [" | ".join(c.text.strip() for c in r.cells) for r in shape.table.rows]
                tbl_txt = "\n".join(rows).strip()
                if tbl_txt:
                    blocks.append(
                        ExtractedBlock(
                            block_type="table",
                            ordinal=ordinal,
                            page_number=s_idx,
                            locator={"slide": s_idx, "page": s_idx, "shape_index": sh_idx},
                            text_content=tbl_txt,
                            normalized_text=normalize_text(tbl_txt),
                            extraction_confidence=0.92,
                            confidence_method="python_pptx_table",
                            review_required=False,
                            extractor_name="document_analyst_pptx",
                            extractor_version="2.0.0",
                        )
                    )
                    slide_texts.append(tbl_txt)
                    ordinal += 1

        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                blocks.append(
                    ExtractedBlock(
                        block_type="paragraph",
                        ordinal=ordinal,
                        page_number=s_idx,
                        locator={"slide": s_idx, "page": s_idx, "region": "speaker_notes"},
                        text_content=notes,
                        normalized_text=normalize_text(notes),
                        extraction_confidence=0.96,
                        confidence_method="python_pptx_notes",
                        review_required=False,
                        extractor_name="document_analyst_pptx",
                        extractor_version="2.0.0",
                    )
                )
                slide_texts.append(f"[Notes] {notes}")
                ordinal += 1

        if not slide_texts:
            warnings.append({"page": s_idx, "code": "empty_slide", "message": f"Diapositive {s_idx} sans texte."})
        pages.append(ExtractedPage(page_number=s_idx, extracted_text="\n".join(slide_texts), metadata={"slide": s_idx}))

    full_text = "\n".join(p.extracted_text for p in pages)
    confs = [b.extraction_confidence for b in blocks if b.extraction_confidence is not None]
    return ExtractedDocument(
        resource_type="pptx",
        real_mime=real_mime,
        language_code=_detect_language(full_text),
        extractor_name="document_analyst_pptx",
        extractor_version="2.0.0",
        pages=pages,
        blocks=blocks,
        warnings=warnings,
        extraction_confidence_avg=round(sum(confs) / len(confs), 4) if confs else None,
    )


def _extract_xlsx_p1(data: bytes, real_mime: str) -> ExtractedDocument:
    """Structured Excel (.xlsx) value reader (F-021) — zero macro execution, explicit formula flagging.

    Uses Python stdlib OOXML XML parsing directly (always available, deterministic, zero-macro),
    extracting sheet names, exact A1 cell references, cached values, merged-cell warnings,
    and uncomputed formula flags.
    """
    from defusedxml.ElementTree import fromstring as xml_fromstring

    ns_main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ns_rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    ns_pkg = "http://schemas.openxmlformats.org/package/2006/relationships"

    pages: List[ExtractedPage] = []
    blocks: List[ExtractedBlock] = []
    warnings: List[Dict[str, Any]] = []
    ordinal = 0

    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        validate_ooxml_zip_bounds(zf)
        names = set(zf.namelist())
        if any("vbaproject.bin" in n.lower() for n in names):
            raise ResourceValidationError("Macros VBA interdites dans les classeurs Excel.")

        # 1. Shared strings table
        shared_strings: List[str] = []
        if "xl/sharedStrings.xml" in names:
            ss_root = xml_fromstring(_read_zip_entry_bounded(zf, "xl/sharedStrings.xml"))
            for si in ss_root.findall(f"{{{ns_main}}}si"):
                parts = [t.text or "" for t in si.iter(f"{{{ns_main}}}t")]
                shared_strings.append("".join(parts))

        # 2. Resolve workbook sheet names -> worksheet XML paths
        wb_root = xml_fromstring(_read_zip_entry_bounded(zf, "xl/workbook.xml"))
        rel_targets: Dict[str, str] = {}
        if "xl/_rels/workbook.xml.rels" in names:
            rel_root = xml_fromstring(_read_zip_entry_bounded(zf, "xl/_rels/workbook.xml.rels"))
            for rel in rel_root.findall(f"{{{ns_pkg}}}Relationship"):
                rid = rel.attrib.get("Id", "")
                tgt = rel.attrib.get("Target", "").lstrip("/")
                if not tgt.startswith("xl/"):
                    tgt = f"xl/{tgt}"
                rel_targets[rid] = tgt

        sheets_info: List[Tuple[str, str]] = []
        for idx_sh, sh in enumerate(wb_root.findall(f".//{{{ns_main}}}sheet"), start=1):
            sh_name = sh.attrib.get("name", f"Feuille_{idx_sh}")
            rid = sh.attrib.get(f"{{{ns_rel}}}id", "")
            target = rel_targets.get(rid, f"xl/worksheets/sheet{idx_sh}.xml")
            if target in names:
                sheets_info.append((sh_name, target))

        # 3. Parse each worksheet deterministically with exact A1 references
        for s_idx, (sheet_name, xml_path) in enumerate(sheets_info, start=1):
            ws_root = xml_fromstring(_read_zip_entry_bounded(zf, xml_path))
            merged = ws_root.findall(f".//{{{ns_main}}}mergeCell")
            if merged:
                warnings.append({
                    "page": s_idx,
                    "code": "xlsx_merged_cells",
                    "message": f"Feuille '{sheet_name}' : {len(merged)} zone(s) de cellules fusionnées détectée(s) — vérifier l'alignement.",
                })

            lines: List[str] = []
            for row_el in ws_root.findall(f".//{{{ns_main}}}sheetData/{{{ns_main}}}row"):
                row_num = int(row_el.attrib.get("r", "0") or "0")
                row_entries: List[str] = []
                cell_refs: List[str] = []
                row_has_uncomputed_formula = False

                for c_el in row_el.findall(f"{{{ns_main}}}c"):
                    ref = c_el.attrib.get("r", f"R{row_num}")
                    c_type = c_el.attrib.get("t", "")
                    f_el = c_el.find(f"{{{ns_main}}}f")
                    v_el = c_el.find(f"{{{ns_main}}}v")
                    is_el = c_el.find(f"{{{ns_main}}}is")

                    val_str: Optional[str] = None
                    if c_type == "s" and v_el is not None and v_el.text is not None:
                        idx_ss = int(v_el.text)
                        val_str = shared_strings[idx_ss] if 0 <= idx_ss < len(shared_strings) else ""
                    elif c_type == "inlineStr" and is_el is not None:
                        val_str = "".join(t.text or "" for t in is_el.iter(f"{{{ns_main}}}t"))
                    elif c_type == "b" and v_el is not None:
                        val_str = "VRAI" if v_el.text == "1" else "FAUX"
                    elif v_el is not None and v_el.text is not None:
                        val_str = v_el.text

                    if f_el is not None:
                        formula_expr = f"={(f_el.text or '').lstrip('=')}"
                        if val_str is None or val_str == "":
                            row_has_uncomputed_formula = True
                            warnings.append({
                                "page": s_idx,
                                "code": "uncomputed_formula",
                                "message": f"Feuille '{sheet_name}' cellule {ref} : formule non recalculée ({formula_expr}).",
                            })
                            row_entries.append(f"{ref}=[FORMULE:{formula_expr}]")
                        else:
                            warnings.append({
                                "page": s_idx,
                                "code": "formula_cached_value_not_recalculated",
                                "message": f"Feuille '{sheet_name}' cellule {ref} : valeur en cache ({val_str}) issue de la formule {formula_expr} (non ré-exécutée).",
                            })
                            row_entries.append(f"{ref}={val_str} (formule {formula_expr})")
                        cell_refs.append(ref)
                    elif val_str is not None and val_str.strip() != "":
                        row_entries.append(f"{ref}={val_str.strip()}")
                        cell_refs.append(ref)

                if row_entries:
                    line = f"[{sheet_name} | Ligne {row_num}] " + " | ".join(row_entries)
                    lines.append(line)
                    conf = 0.78 if row_has_uncomputed_formula else 0.94
                    blocks.append(
                        ExtractedBlock(
                            block_type="table_cell",
                            ordinal=ordinal,
                            page_number=s_idx,
                            locator={
                                "sheet": sheet_name,
                                "page": s_idx,
                                "row": row_num,
                                "cells": cell_refs,
                                "has_uncomputed_formula": row_has_uncomputed_formula,
                            },
                            text_content=line,
                            normalized_text=normalize_text(line),
                            extraction_confidence=conf,
                            confidence_method="ooxml_xlsx_structured_values",
                            review_required=row_has_uncomputed_formula,
                            extractor_name="document_analyst_xlsx",
                            extractor_version="2.0.1",
                        )
                    )
                    ordinal += 1

            if not lines:
                warnings.append({"page": s_idx, "code": "empty_sheet", "message": f"Feuille '{sheet_name}' vide."})
            pages.append(
                ExtractedPage(
                    page_number=s_idx,
                    extracted_text="\n".join(lines),
                    metadata={"sheet": sheet_name, "row_blocks": len(lines)},
                )
            )

    full_text = "\n".join(p.extracted_text for p in pages)
    confs = [b.extraction_confidence for b in blocks if b.extraction_confidence is not None]
    avg_conf = round(sum(confs) / len(confs), 4) if confs else None
    return ExtractedDocument(
        resource_type="xlsx",
        real_mime=real_mime,
        language_code=_detect_language(full_text),
        extractor_name="document_analyst_xlsx",
        extractor_version="2.0.1",
        pages=pages,
        blocks=blocks,
        warnings=warnings,
        extraction_confidence_avg=avg_conf,
    )
