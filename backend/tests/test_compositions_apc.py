"""Tests for Lot B4: Concours negative marking, 8-page ClamAV upload, APC 4 criteria & RLS."""

from __future__ import annotations

import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

PG_AVAILABLE = os.getenv("RUN_POSTGRES_TESTS") == "1"
VALID_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\x0dIHDR" + b"\x00" * 16


def test_concours_negative_marking_apc_rubric_magic_and_ssrf_unit():
    from app.compositions.engine import (
        evaluate_apc_rubric,
        score_concours_answers,
        validate_image_magic_bytes,
        validate_safe_external_url,
    )

    # 2 correct (+2), 1 wrong (-0.25), 1 blank (0) => 1.75 / 4
    concours = score_concours_answers(
        answers={"q1": "A", "q2": "B", "q3": "C", "q4": ""},
        answer_key={"q1": "A", "q2": "B", "q3": "D", "q4": "A"},
    )
    assert concours["correct_count"] == 2
    assert concours["wrong_count"] == 1
    assert concours["blank_count"] == 1
    assert concours["raw_score"] == 1.75

    # APC 4 criteria + low OCR triggers needs_human_review & indicative=True
    apc = evaluate_apc_rubric(
        {"pertinence": 4.0, "correction": 3.5, "coherence": 4.0, "perfectionnement": 2.5},
        ocr_confidences=[0.91, 0.62],
    )
    assert apc["total_over_20"] == 14.0
    assert apc["indicative"] is True
    assert apc["low_ocr_confidence"] is True
    assert apc["needs_human_review"] is True

    assert validate_image_magic_bytes(VALID_PNG) == "png"
    with pytest.raises(ValueError):
        validate_image_magic_bytes(b"<html>not-an-image</html>")

    assert validate_safe_external_url("https://eduscol.education.fr/sujet.pdf").startswith("https://")
    for bad_url in (
        "http://eduscol.education.fr/sujet.pdf",
        "https://127.0.0.1/admin",
        "https://169.254.169.254/latest/meta-data",
        "https://10.0.0.5/internal",
        "https://localhost/secret",
    ):
        with pytest.raises(ValueError):
            validate_safe_external_url(bad_url)


def _register_and_login(
    client,
    email: str,
    *,
    role: str = "learner",
    age_band: str = "adult",
    verify: bool = True,
) -> tuple[str, dict[str, str]]:
    pwd = "Password2026!"
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": pwd,
            "display_name": f"User {role}",
            "platform_role": role,
            "country_code": "CM",
            "age_band": age_band,
        },
    )
    assert reg.status_code == 201
    uid = reg.json()["user_id"]
    if verify:
        tok = reg.json()["dev_verification_token"]
        assert client.post("/api/v1/auth/verify-email", json={"email": email, "token": tok}).status_code == 200
    login = client.post("/api/v1/auth/login", json={"email": email, "password": pwd})
    assert login.status_code == 200
    return uid, {"Authorization": f"Bearer {login.json()['access_token']}"}


@pytest.mark.skipif(not PG_AVAILABLE, reason="Requiert RUN_POSTGRES_TESTS=1 avec PostgreSQL 16 / PGlite actif.")
def test_lot_b4_concours_8pages_clamav_apc_and_rls_e2e():
    from fastapi.testclient import TestClient
    from app.core.antivirus import EICAR_SIGNATURE
    from app.core.db import db_transaction
    from app.main import app

    client = TestClient(app)
    sfx = uuid.uuid4().hex[:8]
    uid_a, hdr_a = _register_and_login(client, f"b4-a-{sfx}@test.cm", role="learner", age_band="adult", verify=True)
    _, hdr_b = _register_and_login(client, f"b4-b-{sfx}@test.cm", role="learner", age_band="adult", verify=True)
    _, hdr_pending = _register_and_login(client, f"b4-p-{sfx}@test.cm", role="guardian", verify=False)
    _, hdr_minor = _register_and_login(client, f"b4-m-{sfx}@test.cm", role="learner", age_band="13_15", verify=True)

    # Pending and unconsented minors must be blocked (403)
    assert client.post("/api/v1/assessments/concours", headers=hdr_pending, json={"duration_minutes": 30}).status_code == 403
    assert client.post("/api/v1/assessments/concours", headers=hdr_minor, json={"duration_minutes": 30}).status_code == 403

    # 1. Create Concours session and submit with +1/-0.25/0 scoring
    conc = client.post("/api/v1/assessments/concours", headers=hdr_a, json={"duration_minutes": 45})
    assert conc.status_code == 201
    conc_id = conc.json()["id"]

    # Cross-tenant RLS isolation: User B cannot upload to or submit User A's composition
    assert (
        client.post(
            f"/api/v1/compositions/{conc_id}/pages",
            headers=hdr_b,
            data={"page_index": "1"},
            files={"file": ("p1.png", VALID_PNG, "image/png")},
        ).status_code
        == 404
    )
    assert client.post(f"/api/v1/compositions/{conc_id}/submit", headers=hdr_b, json={}).status_code == 404

    sub_conc = client.post(
        f"/api/v1/compositions/{conc_id}/submit",
        headers=hdr_a,
        json={
            "answers": {"q1": "A", "q2": "C", "q3": ""},
            "answer_key": {"q1": "A", "q2": "B", "q3": "D"},
        },
    )
    assert sub_conc.status_code == 200
    assert sub_conc.json()["indicative_score"] == 0.75
    assert sub_conc.json()["status"] == "graded"

    # 2. Create APC composition + test page index bounds (9 rejected), EICAR (422), valid PNG, and rubric submit
    apc_comp = client.post(
        "/api/v1/compositions",
        headers=hdr_a,
        json={"exam_mode": "apc", "duration_minutes": 90},
    )
    assert apc_comp.status_code == 201
    apc_id = apc_comp.json()["id"]

    bad_idx = client.post(
        f"/api/v1/compositions/{apc_id}/pages",
        headers=hdr_a,
        data={"page_index": "9"},
        files={"file": ("p9.png", VALID_PNG, "image/png")},
    )
    assert bad_idx.status_code == 422

    eicar_upload = client.post(
        f"/api/v1/compositions/{apc_id}/pages",
        headers=hdr_a,
        data={"page_index": "1"},
        files={"file": ("bad.png", VALID_PNG + EICAR_SIGNATURE, "image/png")},
    )
    assert eicar_upload.status_code == 422

    ok_page = client.post(
        f"/api/v1/compositions/{apc_id}/pages",
        headers=hdr_a,
        data={"page_index": "1", "ocr_confidence": "0.65", "ocr_text": "Copie manuscrite"},
        files={"file": ("p1.png", VALID_PNG, "image/png")},
    )
    assert ok_page.status_code == 201

    sub_apc = client.post(
        f"/api/v1/compositions/{apc_id}/submit",
        headers=hdr_a,
        json={
            "apc_criteria_scores": {
                "pertinence": 4.5,
                "correction": 4.0,
                "coherence": 4.0,
                "perfectionnement": 3.0,
            }
        },
    )
    assert sub_apc.status_code == 200
    apc_json = sub_apc.json()
    assert apc_json["indicative"] is True
    assert apc_json["needs_human_review"] is True
    assert apc_json["indicative_score"] == 15.5
    assert apc_json["details"]["low_ocr_confidence"] is True

    # 3. Authoritative server deadline: overdue composition returns 409 and marks expired
    late = client.post("/api/v1/assessments/concours", headers=hdr_a, json={"duration_minutes": 30})
    assert late.status_code == 201
    late_id = late.json()["id"]
    with db_transaction(role="app_worker") as conn_w:
        with conn_w.cursor() as cur_w:
            cur_w.execute(
                "UPDATE exam_compositions SET deadline_at = %s WHERE id = %s::uuid AND user_id = %s::uuid",
                (datetime.now(timezone.utc) - timedelta(minutes=2), late_id, uid_a),
            )
    late_res = client.post(f"/api/v1/compositions/{late_id}/submit", headers=hdr_a, json={})
    assert late_res.status_code == 409
