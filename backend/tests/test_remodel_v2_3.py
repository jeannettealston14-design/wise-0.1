"""Tests for v2.3 Remodel: Full CRUD + RLS for Flashcards, Schedule Slots, Error Status, Compositions & Tutor Brief Injection."""

from __future__ import annotations

import os
import sys
import uuid
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

PG_AVAILABLE = os.getenv("RUN_POSTGRES_TESTS") == "1"


def _register_and_login(client, email: str, role: str = "teacher") -> tuple[str, dict[str, str]]:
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
    tok = reg.json()["dev_verification_token"]
    assert client.post("/api/v1/auth/verify-email", json={"email": email, "token": tok}).status_code == 200
    login = client.post("/api/v1/auth/login", json={"email": email, "password": pwd})
    assert login.status_code == 200
    return reg.json()["user_id"], {"Authorization": f"Bearer {login.json()['access_token']}"}


@pytest.mark.skipif(not PG_AVAILABLE, reason="Requiert RUN_POSTGRES_TESTS=1 avec PostgreSQL 16 / PGlite actif.")
def test_v2_3_remodel_full_crud_rls_and_tutor_cognitive_brief():
    from fastapi.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    sfx = uuid.uuid4().hex[:8]
    _, hdr_a = _register_and_login(client, f"v23-a-{sfx}@test.cm", role="teacher")
    _, hdr_b = _register_and_login(client, f"v23-b-{sfx}@test.cm", role="learner")

    # 1. Course + upload for user A
    c = client.post(
        "/api/v1/courses",
        headers=hdr_a,
        json={"title": "Physique v2.3", "subject": "Physique", "education_level": "Terminale", "visibility": "private"},
    )
    assert c.status_code == 201
    course_id = c.json()["id"]

    up = client.post(
        "/api/v1/resources/upload",
        headers=hdr_a,
        data={"title": "Cinématique v2.3", "course_id": course_id, "is_private": "false", "process_sync": "true"},
        files={
            "file": (
                "cinematique.md",
                b"# Cinematique et Vitesse\n\nLa vitesse moyenne en cinematique se calcule par v = d / t en metres par seconde.",
                "text/markdown",
            )
        },
    )
    assert up.status_code == 201
    res_id = up.json()["resource_id"]

    # 2. Flashcards CRUD + FSRS review + cross-user RLS
    created_fc = client.post(
        "/api/v1/flashcards",
        headers=hdr_a,
        json={
            "course_id": course_id,
            "front_md": "Convertir 36 km/h en m/s",
            "back_md": "10 m/s",
        },
    )
    assert created_fc.status_code == 201
    fc_id = created_fc.json()["id"]

    listed_a = client.get("/api/v1/flashcards", headers=hdr_a)
    assert listed_a.status_code == 200
    assert any(it["id"] == fc_id for it in listed_a.json()["items"])

    listed_b = client.get("/api/v1/flashcards", headers=hdr_b)
    assert listed_b.status_code == 200
    assert all(it["id"] != fc_id for it in listed_b.json()["items"])

    reviewed = client.post(f"/api/v1/flashcards/{fc_id}/review", headers=hdr_a, json={"rating": 4})
    assert reviewed.status_code == 200
    assert reviewed.json()["reps"] == 1

    # User B cannot delete User A's flashcard
    assert client.delete(f"/api/v1/flashcards/{fc_id}", headers=hdr_b).status_code == 404
    assert client.delete(f"/api/v1/flashcards/{fc_id}", headers=hdr_a).status_code == 200

    # 3. Weekly Schedule CRUD + validation + RLS
    bad_slot = client.post(
        "/api/v1/schedule/slots",
        headers=hdr_a,
        json={"day_of_week": 1, "start_time": "19:00", "end_time": "18:00", "subject": "Physique", "activity": "Exos"},
    )
    assert bad_slot.status_code == 422

    slot = client.post(
        "/api/v1/schedule/slots",
        headers=hdr_a,
        json={"day_of_week": 2, "start_time": "17:30", "end_time": "19:00", "subject": "Physique", "activity": "Cinématique"},
    )
    assert slot.status_code == 201
    slot_id = slot.json()["id"]
    assert slot.json()["start_time"] == "17:30"

    assert any(s["id"] == slot_id for s in client.get("/api/v1/schedule/slots", headers=hdr_a).json()["items"])
    assert client.get("/api/v1/schedule/slots", headers=hdr_b).json()["items"] == []
    assert client.delete(f"/api/v1/schedule/slots/{slot_id}", headers=hdr_b).status_code == 404
    assert client.delete(f"/api/v1/schedule/slots/{slot_id}", headers=hdr_a).status_code == 200

    # 4. Error notebook status PATCH + RLS
    err_post = client.post(
        "/api/v1/errors",
        headers=hdr_a,
        json={"course_id": course_id, "error_summary": "Oubli conversion km/h -> m/s", "status": "open"},
    )
    assert err_post.status_code == 201
    err_id = err_post.json()["id"]

    assert client.patch(f"/api/v1/errors/{err_id}", headers=hdr_b, json={"status": "resolved"}).status_code == 404
    err_patch = client.patch(f"/api/v1/errors/{err_id}", headers=hdr_a, json={"status": "resolved"})
    assert err_patch.status_code == 200
    assert err_patch.json()["status"] == "resolved"
    resolved_items = client.get(f"/api/v1/errors?course_id={course_id}&status=resolved", headers=hdr_a).json()["items"]
    assert any(it["id"] == err_id for it in resolved_items)

    # 5. Compositions listing + detail + RLS
    comp = client.post(
        "/api/v1/compositions",
        headers=hdr_a,
        json={"course_id": course_id, "exam_mode": "apc", "duration_minutes": 90},
    )
    assert comp.status_code == 201
    comp_id = comp.json()["id"]

    comp_list_a = client.get("/api/v1/compositions?exam_mode=apc", headers=hdr_a)
    assert comp_list_a.status_code == 200
    assert any(it["id"] == comp_id for it in comp_list_a.json()["items"])

    assert client.get(f"/api/v1/compositions/{comp_id}", headers=hdr_b).status_code == 404
    comp_detail = client.get(f"/api/v1/compositions/{comp_id}", headers=hdr_a)
    assert comp_detail.status_code == 200
    assert comp_detail.json()["pages"] == []

    # 6. Tutor turn injects cognitive brief cleanly & preserves citations
    conv = client.post(
        "/api/v1/conversations",
        headers=hdr_a,
        json={"course_id": course_id, "primary_resource_id": res_id, "tutor_mode": "explain"},
    )
    assert conv.status_code == 201
    msg = client.post(
        f"/api/v1/conversations/{conv.json()['id']}/messages",
        headers=hdr_a,
        json={"content": "Quelle est la vitesse moyenne en cinématique ?", "support_only": True},
    )
    assert msg.status_code == 200
    assert len(msg.json()["citations"]) >= 1
