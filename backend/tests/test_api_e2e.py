"""End-to-End FastAPI Integration Tests (requires FastAPI + PostgreSQL 16+ in Docker/CI)."""

from __future__ import annotations

import os
import pytest

RUN_E2E = os.getenv("RUN_POSTGRES_TESTS") == "1"


@pytest.mark.skipif(not RUN_E2E, reason="Requiert FastAPI + PostgreSQL 16+ actif (RUN_POSTGRES_TESTS=1).")
def test_full_pedagogical_loop_f001_to_f020():
    from fastapi.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    # 1. Register & verify teacher (F-001)
    r = client.post(
        "/api/v1/auth/register",
        json={
            "email": "prof.e2e@lycee.cm",
            "password": "Password2026!",
            "display_name": "Prof. E2E",
            "platform_role": "teacher",
            "country_code": "CM",
            "age_band": "adult",
        },
    )
    assert r.status_code == 201
    token_verif = r.json()["dev_verification_token"]
    assert client.post("/api/v1/auth/verify-email", json={"email": "prof.e2e@lycee.cm", "token": token_verif}).status_code == 200

    login = client.post("/api/v1/auth/login", json={"email": "prof.e2e@lycee.cm", "password": "Password2026!"})
    assert login.status_code == 200
    t_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # 2. Create course, objective & invite code (F-003)
    c = client.post(
        "/api/v1/courses",
        headers=t_headers,
        json={"title": "Biologie E2E", "subject": "SVT", "education_level": "Terminale", "visibility": "private"},
    )
    assert c.status_code == 201
    course_id = c.json()["id"]

    obj = client.post(
        f"/api/v1/courses/{course_id}/objectives",
        headers=t_headers,
        json={"title": "Expliquer la photosynthèse"},
    )
    assert obj.status_code == 201
    obj_id = obj.json()["id"]

    # 3. Upload Markdown resource & index synchronously (F-004..F-007)
    up = client.post(
        "/api/v1/resources/upload",
        headers=t_headers,
        data={"title": "Cours Photosynthèse", "course_id": course_id, "is_private": "false", "process_sync": "true"},
        files={"file": ("cours.md", b"# Photosynthese\n\nLa photosynthese produit du glucose dans les chloroplastes.", "text/markdown")},
    )
    assert up.status_code == 201
    res_id = up.json()["resource_id"]

    # 4. Tutor RAG query with verified SourceBlock citation (F-008..F-011)
    conv = client.post(
        "/api/v1/conversations",
        headers=t_headers,
        json={"course_id": course_id, "primary_resource_id": res_id, "tutor_mode": "explain"},
    )
    assert conv.status_code == 201
    conv_id = conv.json()["id"]

    msg = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=t_headers,
        json={"content": "Où se déroule la photosynthèse ?", "support_only": True},
    )
    assert msg.status_code == 200
    assert len(msg.json()["citations"]) >= 1

    # 5. Generate & complete grounded quiz -> Mastery updated (F-013..F-015)
    quiz = client.post(
        "/api/v1/assessments/generate",
        headers=t_headers,
        json={
            "course_id": course_id,
            "source_resource_id": res_id,
            "objective_id": obj_id,
            "title": "Quiz E2E",
            "assessment_kind": "quiz",
            "auto_publish": True,
        },
    )
    assert quiz.status_code == 201
