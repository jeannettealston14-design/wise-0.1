"""Tests for 200 Mo document upload caps, MIME resilience, async large-file queue, and learner RLS handling."""

from __future__ import annotations

import io
import os
import sys
import uuid
import zipfile
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

PG_AVAILABLE = os.getenv("RUN_POSTGRES_TESTS") == "1"


def _clear_settings_cache() -> None:
    from app.core.config import get_settings

    get_settings.cache_clear()


def _build_minimal_pdf_bytes(prefix: bytes = b"") -> bytes:
    """Construct a tiny, valid single-page PDF with optional leading BOM/whitespace."""
    from pypdf import PdfWriter

    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    return prefix + buf.getvalue()


def test_default_limits_support_200mb_and_1000_pdf_pages(monkeypatch):
    from app.core.config import Settings

    for env_key in (
        "MAX_PDF_PAGES",
        "MAX_PDF_BYTES",
        "MAX_OFFICE_BYTES",
        "MAX_IMAGE_BYTES",
        "MAX_AUDIO_BYTES",
        "MAX_VIDEO_BYTES",
    ):
        monkeypatch.delenv(env_key, raising=False)

    defaults = Settings(_env_file=None)
    assert defaults.max_pdf_pages == 1000
    assert defaults.max_pdf_bytes == 200 * 1024 * 1024
    assert defaults.max_office_bytes == 200 * 1024 * 1024
    assert defaults.max_image_bytes == 50 * 1024 * 1024
    assert defaults.max_audio_bytes == 200 * 1024 * 1024
    assert defaults.max_video_bytes == 200 * 1024 * 1024


def test_quarantine_accepts_32mb_pdf_and_leading_bom_and_cp1252_text():
    from app.document_analyst.extractor import extract_document, quarantine_scan

    _clear_settings_cache()
    # 1. PDF > 30 Mo (previously rejected at 25 Mo) is accepted under 200 Mo limit
    base_pdf = _build_minimal_pdf_bytes()
    large_pdf = base_pdf + (b"\n%padding\n" * ((32 * 1024 * 1024) // 10))
    assert len(large_pdf) > 30 * 1024 * 1024
    rtype, mime = quarantine_scan("grand_manuel.pdf", large_pdf)
    assert rtype == "pdf"
    assert mime == "application/pdf"

    # 2. PDF with UTF-8 BOM + whitespace within first 1024 bytes extracts cleanly
    bom_pdf = _build_minimal_pdf_bytes(prefix=b"\xef\xbb\xbf   \r\n")
    rtype_bom, mime_bom = quarantine_scan("bom_cours.pdf", bom_pdf)
    assert rtype_bom == "pdf"
    extracted_pdf = extract_document("bom_cours.pdf", bom_pdf, rtype_bom, mime_bom)
    assert len(extracted_pdf.pages) == 1

    # 3. French Windows cp1252 encoded .txt file is accepted and decoded accurately
    cp1252_bytes = "Équation différentielle à résoudre — €100".encode("cp1252")
    rtype_txt, mime_txt = quarantine_scan("notes_windows.txt", cp1252_bytes)
    assert rtype_txt == "text"
    assert mime_txt == "text/plain"
    extracted_txt = extract_document("notes_windows.txt", cp1252_bytes, rtype_txt, mime_txt)
    assert "Équation différentielle" in extracted_txt.pages[0].extracted_text


def test_quarantine_raises_size_exceeded_and_ooxml_ratio_zip_bomb_guard(monkeypatch):
    from app.document_analyst.extractor import (
        ResourceSizeExceededError,
        ResourceValidationError,
        quarantine_scan,
        validate_ooxml_zip_bounds,
    )

    monkeypatch.setenv("MAX_PDF_BYTES", "1024")
    _clear_settings_cache()
    try:
        oversized_pdf = _build_minimal_pdf_bytes() + (b"%" * 1500)
        with pytest.raises(ResourceSizeExceededError, match="trop volumineux"):
            quarantine_scan("trop_gros.pdf", oversized_pdf)
    finally:
        monkeypatch.delenv("MAX_PDF_BYTES", raising=False)
        _clear_settings_cache()

    # Extreme compression ratio (> 100x on > 10 MiB uncompressed) still rejected as Zip-Bomb
    bio = io.BytesIO()
    with zipfile.ZipFile(bio, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.writestr("word/document.xml", b"0" * (12 * 1024 * 1024))
    bio.seek(0)
    with zipfile.ZipFile(bio, "r") as zf:
        with pytest.raises(ResourceValidationError, match="Zip-Bomb"):
            validate_ooxml_zip_bounds(zf)


def _register_and_login(client, email: str, role: str) -> tuple[str, dict[str, str]]:
    pwd = "Password2026!"
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": pwd,
            "display_name": f"Test {role}",
            "platform_role": role,
            "country_code": "CM",
            "age_band": "adult",
        },
    )
    assert reg.status_code == 201
    tok = reg.json()["dev_verification_token"]
    assert client.post("/api/v1/auth/verify-email", json={"email": email, "token": tok}).status_code == 200
    login = client.post("/api/v1/auth/login", json={"email": email, "password": pwd})
    assert login.status_code == 200
    return reg.json()["user_id"], {"Authorization": f"Bearer {login.json()['access_token']}"}


@pytest.mark.skipif(not PG_AVAILABLE, reason="Requiert RUN_POSTGRES_TESTS=1 avec PostgreSQL 16 / PGlite actif.")
def test_upload_api_learner_course_fallback_http_413_and_async_large_file(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    import app.resources.routes as resources_routes

    client = TestClient(app)
    sfx = uuid.uuid4().hex[:8]
    _, teacher_hdr = _register_and_login(client, f"up-prof-{sfx}@test.cm", "teacher")
    _, learner_hdr = _register_and_login(client, f"up-eleve-{sfx}@test.cm", "learner")
    _, outsider_hdr = _register_and_login(client, f"up-ext-{sfx}@test.cm", "learner")

    course = client.post(
        "/api/v1/courses",
        headers=teacher_hdr,
        json={"title": "Chimie Organique", "subject": "Chimie", "education_level": "Terminale", "visibility": "private"},
    )
    assert course.status_code == 201
    course_id = course.json()["id"]

    inv = client.post(
        f"/api/v1/courses/{course_id}/invitations",
        headers=teacher_hdr,
        json={"target_role": "learner", "max_uses": 5, "expires_in_hours": 24},
    )
    assert inv.status_code == 201
    invite_code = inv.json()["invite_code"]

    joined = client.post("/api/v1/courses/join", headers=learner_hdr, json={"invite_code": invite_code})
    assert joined.status_code == 200

    # 1. Enrolled learner uploading with course_id selected falls back cleanly to private personal library (201)
    learner_up = client.post(
        "/api/v1/resources/upload",
        headers=learner_hdr,
        data={"title": "Fiches Élève", "course_id": course_id, "is_private": "false", "process_sync": "true"},
        files={"file": ("fiches.txt", b"Resume des alcanes et alcenes.", "text/plain")},
    )
    assert learner_up.status_code == 201
    assert learner_up.json()["saved_to_personal_library"] is True
    assert learner_up.json()["status"] == "succeeded"

    # Non-member still rejected with 403
    outsider_up = client.post(
        "/api/v1/resources/upload",
        headers=outsider_hdr,
        data={"title": "Intrusion", "course_id": course_id, "is_private": "false", "process_sync": "true"},
        files={"file": ("intrusion.txt", b"Test non membre.", "text/plain")},
    )
    assert outsider_up.status_code == 403

    # 2. Large upload (> _SYNC_INGESTION_MAX_BYTES) auto-switches to async and returns valid job status
    monkeypatch.setattr(resources_routes, "_SYNC_INGESTION_MAX_BYTES", 64)
    large_txt = b"# Grand Cours\n\n" + (b"Paragraphe pedagogique detaille. " * 10)
    queued_up = client.post(
        "/api/v1/resources/upload",
        headers=teacher_hdr,
        data={"title": "Support Volumineux", "course_id": course_id, "is_private": "false", "process_sync": "true"},
        files={"file": ("grand_cours.md", large_txt, "text/markdown")},
    )
    assert queued_up.status_code == 201
    q_body = queued_up.json()
    assert q_body["async_fallback"] is True
    assert q_body["job_id"]
    job_res = client.get(f"/api/v1/jobs/{q_body['job_id']}", headers=teacher_hdr)
    assert job_res.status_code == 200
    assert job_res.json()["id"] == q_body["job_id"]

    # 3. Over-limit file for a sub-category returns HTTP 413 (e.g., PNG > MAX_IMAGE_BYTES while video cap is 200 Mo)
    monkeypatch.setenv("MAX_IMAGE_BYTES", "128")
    _clear_settings_cache()
    try:
        fake_png = b"\x89PNG\r\n\x1a\n" + (b"\x00" * 256)
        too_big_img = client.post(
            "/api/v1/resources/upload",
            headers=teacher_hdr,
            data={"title": "Grande image", "is_private": "true", "process_sync": "true"},
            files={"file": ("schema.png", fake_png, "image/png")},
        )
        assert too_big_img.status_code == 413
    finally:
        monkeypatch.delenv("MAX_IMAGE_BYTES", raising=False)
        _clear_settings_cache()
