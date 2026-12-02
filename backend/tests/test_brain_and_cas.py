"""Tests for Lot B1: Pure-Python AST CAS, RLS Cognitive Brain, Semantic Cache, Error Notebook, FSRS-6 & Worker Maintenance."""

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


def test_cas_symbolic_and_si_equivalence_unit():
    from app.cas.engine import CasSyntaxError, verify_algebraic_equivalence

    assert verify_algebraic_equivalence(r"\frac{1}{2}", "0,5").equivalent is True
    assert verify_algebraic_equivalence("(x+1)^2", "x^2 + 2x + 1").equivalent is True
    assert verify_algebraic_equivalence("2x - 6 = 0", "x = 3").equivalent is True
    assert verify_algebraic_equivalence("2x - 6 = 0", "x = -3").equivalent is False
    assert verify_algebraic_equivalence("500 g", "0,5 kg").equivalent is True
    assert verify_algebraic_equivalence("36 km/h", "10 m/s").equivalent is True
    assert verify_algebraic_equivalence("5 m", "5 kg").equivalent is False

    with pytest.raises(CasSyntaxError):
        verify_algebraic_equivalence("x" * 513, "x")

    deep = "(" * 18 + "x" + ")" * 18
    with pytest.raises(CasSyntaxError):
        verify_algebraic_equivalence(deep, "x")

    with pytest.raises(CasSyntaxError):
        verify_algebraic_equivalence("__import__('os').system('echo pwned')", "0")


def test_fsrs6_deterministic_review_unit():
    from app.brain.service import compute_fsrs6_review

    now = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)
    good = compute_fsrs6_review(stability=2.0, difficulty=5.0, reps=0, lapses=0, rating=3, now=now)
    assert good["reps"] == 1
    assert good["lapses"] == 0
    assert good["stability"] > 2.0
    assert good["due_at"] > now

    again = compute_fsrs6_review(stability=4.0, difficulty=5.0, reps=2, lapses=0, rating=1, now=now)
    assert again["reps"] == 3
    assert again["lapses"] == 1
    assert again["stability"] < 4.0
    assert again["interval_days"] == 0.25


def _register_and_login(client, email: str, role: str = "teacher", verify: bool = True) -> tuple[str, dict[str, str]]:
    pwd = "Password2026!"
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": pwd,
            "display_name": f"User {role}",
            "platform_role": role,
            "country_code": "CM",
            "age_band": "adult",
        },
    )
    assert reg.status_code == 201
    user_id = reg.json()["user_id"]
    if verify:
        tok = reg.json()["dev_verification_token"]
        assert client.post("/api/v1/auth/verify-email", json={"email": email, "token": tok}).status_code == 200
    login = client.post("/api/v1/auth/login", json={"email": email, "password": pwd})
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    return user_id, headers


@pytest.mark.skipif(not PG_AVAILABLE, reason="Requiert RUN_POSTGRES_TESTS=1 avec PostgreSQL 16 / PGlite actif.")
def test_lot_b1_brain_cas_rls_and_maintenance_e2e():
    from fastapi.testclient import TestClient
    from app.brain.service import get_semantic_cache_entry, set_semantic_cache_entry
    from app.core.db import db_transaction
    from app.main import app
    from workers.brain_maintenance import run_brain_maintenance_cycle

    client = TestClient(app)
    sfx = uuid.uuid4().hex[:8]
    uid_a, hdr_a = _register_and_login(client, f"b1-a-{sfx}@test.cm", role="teacher", verify=True)
    uid_b, hdr_b = _register_and_login(client, f"b1-b-{sfx}@test.cm", role="teacher", verify=True)
    _, hdr_pending = _register_and_login(client, f"b1-p-{sfx}@test.cm", role="guardian", verify=False)

    # Pending account must be blocked on all Lot B1 endpoints
    assert client.post("/api/v1/cas/verify", headers=hdr_pending, json={"expected": "1/2", "actual": "0.5"}).status_code == 403
    assert client.get("/api/v1/brain/brief", headers=hdr_pending).status_code == 403
    assert client.get("/api/v1/errors", headers=hdr_pending).status_code == 403

    # CAS API happy path + 422 rejection
    cas_ok = client.post(
        "/api/v1/cas/verify",
        headers=hdr_a,
        json={"expected": r"\frac{3}{4}", "actual": "0,75"},
    )
    assert cas_ok.status_code == 200
    assert cas_ok.json()["equivalent"] is True

    cas_bad = client.post(
        "/api/v1/cas/verify",
        headers=hdr_a,
        json={"expected": "eval('1+1')", "actual": "2"},
    )
    assert cas_bad.status_code == 422

    # Course + objective + markdown resource for Org/User A
    course_res = client.post(
        "/api/v1/courses",
        headers=hdr_a,
        json={"title": "Biologie Cellulaire B1", "subject": "SVT", "education_level": "Terminale", "visibility": "private"},
    )
    assert course_res.status_code == 201
    course_a = course_res.json()["id"]

    obj_res = client.post(
        f"/api/v1/courses/{course_a}/objectives",
        headers=hdr_a,
        json={"title": "Phases de la méiose"},
    )
    assert obj_res.status_code == 201
    obj_a = obj_res.json()["id"]

    up_res = client.post(
        "/api/v1/resources/upload",
        headers=hdr_a,
        data={"title": "Cours Méiose", "course_id": course_a, "is_private": "true", "process_sync": "true"},
        files={"file": ("meiose.md", b"# Meiose\n\nLa meiose comprend deux divisions successives.", "text/markdown")},
    )
    assert up_res.status_code == 201
    ver_a = up_res.json()["version_id"]

    # Record deduplicated error for User A
    err1 = client.post(
        "/api/v1/errors",
        headers=hdr_a,
        json={"course_id": course_a, "objective_id": obj_a, "fingerprint": "meiose-chiasma", "error_summary": "Confusion prophase I et II"},
    )
    assert err1.status_code == 201
    err2 = client.post(
        "/api/v1/errors",
        headers=hdr_a,
        json={"course_id": course_a, "objective_id": obj_a, "fingerprint": "meiose-chiasma", "error_summary": "Confusion prophase I et II corrigée"},
    )
    assert err2.status_code == 201
    assert err1.json()["id"] == err2.json()["id"]

    # Seed FSRS flashcard, expired & live compositions, and tenant-scoped semantic cache
    expired_comp_id = str(uuid.uuid4())
    card_id = str(uuid.uuid4())
    with db_transaction(role="app_runtime", user_id=uid_a) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO fsrs_flashcards (id, organization_id, user_id, course_id, objective_id, front_md, back_md)
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s::uuid, %s::uuid, 'Chiasma ?', 'Croisement chromatides prophase I')
                """,
                (card_id, uid_a, uid_a, course_a, obj_a),
            )
            cur.execute(
                """
                INSERT INTO exam_compositions (id, organization_id, course_id, user_id, exam_mode, deadline_at, status)
                VALUES (%s::uuid, NULL, %s::uuid, %s::uuid, 'concours', %s, 'in_progress')
                """,
                (expired_comp_id, course_a, uid_a, datetime.now(timezone.utc) - timedelta(minutes=15)),
            )
        set_semantic_cache_entry(
            conn,
            organization_id=uid_a,
            cache_key="meiose-summary",
            course_id=course_a,
            resource_version_id=ver_a,
            prompt_version="v1",
            payload={"summary": "Synthèse A"},
            ttl_seconds=600,
        )
        set_semantic_cache_entry(
            conn,
            organization_id=uid_a,
            cache_key="meiose-expired",
            course_id=course_a,
            resource_version_id=ver_a,
            prompt_version="v1",
            payload={"summary": "Expiré"},
            ttl_seconds=60,
        )
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE semantic_cache SET expires_at = now() - interval '5 minutes' WHERE cache_key = 'meiose-expired'"
            )

    # User A reviews flashcard + reads brief
    rev = client.post(f"/api/v1/flashcards/{card_id}/review", headers=hdr_a, json={"rating": 3})
    assert rev.status_code == 200
    assert rev.json()["reps"] == 1
    assert rev.json()["stability"] > 1.0

    brief = client.get(f"/api/v1/brain/brief?course_id={course_a}", headers=hdr_a)
    assert brief.status_code == 200
    bdata = brief.json()
    assert bdata["active_course"]["subject"] == "SVT"
    assert len(bdata["weak_objectives"]) >= 1
    assert len(bdata["open_errors"]) == 1
    assert "RÈGLE DISCIPLINAIRE" in bdata["orchestration_prompt"]

    # Cross-tenant RLS isolation: User B sees 0 errors, 404 on flashcard, None on User A cache
    err_b = client.get("/api/v1/errors", headers=hdr_b)
    assert err_b.status_code == 200
    assert err_b.json()["items"] == []
    assert client.post(f"/api/v1/flashcards/{card_id}/review", headers=hdr_b, json={"rating": 4}).status_code == 404

    with db_transaction(role="app_runtime", user_id=uid_b) as conn_b:
        assert (
            get_semantic_cache_entry(
                conn_b,
                organization_id=uid_a,
                cache_key="meiose-summary",
                course_id=course_a,
                resource_version_id=ver_a,
                prompt_version="v1",
            )
            is None
        )

    # Worker maintenance expires overdue composition & prunes expired semantic cache
    maint = run_brain_maintenance_cycle()
    assert maint["expired_compositions"] >= 1
    assert maint["purged_semantic_cache"] >= 1

    with db_transaction(role="app_worker") as conn_w:
        with conn_w.cursor() as cur:
            cur.execute("SELECT status FROM exam_compositions WHERE id = %s::uuid", (expired_comp_id,))
            assert cur.fetchone()["status"] == "expired"
        assert (
            get_semantic_cache_entry(
                conn_w,
                organization_id=uid_a,
                cache_key="meiose-summary",
                course_id=course_a,
                resource_version_id=ver_a,
                prompt_version="v1",
            )
            == {"summary": "Synthèse A"}
        )
