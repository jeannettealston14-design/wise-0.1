"""Integrated ISO 27001 / 25010 / 20000-1 / 42001 v2.1 Hardening Test Suite."""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

import pytest

try:
    import psycopg
except ImportError:
    psycopg = None

PG_AVAILABLE = bool(psycopg and os.getenv("RUN_POSTGRES_TESTS") == "1")
skip_no_pg = pytest.mark.skipif(
    not PG_AVAILABLE,
    reason="Requiert PostgreSQL 16+ actif avec RUN_POSTGRES_TESTS=1.",
)


def _clear_settings_cache():
    from app.core.config import get_settings

    get_settings.cache_clear()


def test_production_security_guard_rejects_weak_secrets(monkeypatch):
    from app.core.config import Settings

    s_weak_jwt = Settings(
        app_env="production",
        jwt_secret_key="dev-only-change-this-secret-key-at-least-32-chars-long",
        database_url="postgresql://app_runtime:strong_pass@db:5432/prod",
        database_worker_url="postgresql://app_worker:strong_pass@db:5432/prod",
        database_admin_url="postgresql://app_admin:strong_pass@db:5432/prod",
        metrics_auth_token="strong-metrics-token-12345",
    )
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
        s_weak_jwt.validate_production_security()

    s_weak_db = Settings(
        app_env="production",
        jwt_secret_key="prod-secret-key-very-strong-and-at-least-64-chars-long-1234567890",
        database_url="postgresql://app_runtime:change_me_runtime@db:5432/prod",
        database_worker_url="postgresql://app_worker:strong_pass@db:5432/prod",
        database_admin_url="postgresql://app_admin:strong_pass@db:5432/prod",
        metrics_auth_token="strong-metrics-token-12345",
    )
    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        s_weak_db.validate_production_security()

    s_no_metrics_tok = Settings(
        app_env="production",
        jwt_secret_key="prod-secret-key-very-strong-and-at-least-64-chars-long-1234567890",
        database_url="postgresql://app_runtime:strong_pass@db:5432/prod",
        database_worker_url="postgresql://app_worker:strong_pass@db:5432/prod",
        database_admin_url="postgresql://app_admin:strong_pass@db:5432/prod",
        metrics_auth_token="",
    )
    with pytest.raises(RuntimeError, match="METRICS_AUTH_TOKEN"):
        s_no_metrics_tok.validate_production_security()


def test_health_gemini_not_simulated_and_security_headers(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app

    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key-123456")
    _clear_settings_cache()
    try:
        client = TestClient(app)
        resp = client.get("/api/v1/health")
        assert resp.status_code == 200
        body = resp.json()
        assert body["llm_provider"] == "gemini"
        assert body["is_llm_simulated"] is False
        assert resp.headers.get("X-Content-Type-Options") == "nosniff"
        assert resp.headers.get("X-Frame-Options") == "DENY"
        assert "default-src 'self'" in (resp.headers.get("Content-Security-Policy") or "")
        assert resp.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
    finally:
        monkeypatch.delenv("LLM_PROVIDER", raising=False)
        monkeypatch.delenv("GEMINI_API_KEY", raising=False)
        _clear_settings_cache()


def test_metrics_endpoint_requires_auth_and_exposes_prometheus_alerts(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app

    monkeypatch.setenv("METRICS_AUTH_TOKEN", "prom-secret-token-99")
    _clear_settings_cache()
    try:
        client = TestClient(app)
        unauth = client.get("/api/v1/metrics")
        assert unauth.status_code in (401, 403)

        ok = client.get("/api/v1/metrics", headers={"X-Metrics-Token": "prom-secret-token-99"})
        assert ok.status_code == 200
        text = ok.text
        assert "apm_api_latency_p95_ms" in text
        assert "apm_ingestion_dlq_count" in text
        assert "apm_ai_budget_utilization_pct" in text
    finally:
        monkeypatch.delenv("METRICS_AUTH_TOKEN", raising=False)
        _clear_settings_cache()


def test_storage_sibling_traversal_blocked_and_clamav_fail_closed(monkeypatch):
    from app.core.antivirus import AntivirusUnavailableError, run_antivirus_scan
    from app.core.storage import PrivateObjectStorage

    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp) / "storage"
        sibling = Path(tmp) / "storage_evil"
        base.mkdir()
        sibling.mkdir()

        monkeypatch.setenv("STORAGE_BACKEND", "local")
        monkeypatch.setenv("LOCAL_STORAGE_DIR", str(base))
        _clear_settings_cache()
        try:
            st = PrivateObjectStorage()
            # Ensure sibling-prefix path traversal is rejected
            with pytest.raises(ValueError, match="traversal"):
                st._safe_local_path("../storage_evil/secret.txt")
        finally:
            _clear_settings_cache()

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ANTIVIRUS_MODE", "clamav")
    monkeypatch.setenv("CLAMAV_HOST", "127.0.0.1")
    monkeypatch.setenv("CLAMAV_PORT", "65432")
    _clear_settings_cache()
    try:
        with pytest.raises(AntivirusUnavailableError):
            run_antivirus_scan(b"hello world")
    finally:
        monkeypatch.delenv("APP_ENV", raising=False)
        monkeypatch.delenv("ANTIVIRUS_MODE", raising=False)
        _clear_settings_cache()


def test_embeddings_fail_closed_in_prod_and_assessment_quality(monkeypatch):
    from app.assessment.engine import generate_grounded_items_from_blocks, grade_answer
    from app.retrieval.embeddings import embed_texts

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("LLM_PROVIDER", "auto")
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    _clear_settings_cache()
    try:
        with pytest.raises(RuntimeError):
            embed_texts(["photosynthèse"])
    finally:
        monkeypatch.delenv("APP_ENV", raising=False)
        monkeypatch.delenv("LLM_PROVIDER", raising=False)
        _clear_settings_cache()

    blocks = [
        {
            "id": str(uuid.uuid4()),
            "resource_version_id": str(uuid.uuid4()),
            "page_number": 1,
            "text_content": "La photosynthèse se déroule dans les chloroplastes des cellules végétales et produit du glucose.",
            "extraction_confidence": 0.95,
        },
        {
            "id": str(uuid.uuid4()),
            "resource_version_id": str(uuid.uuid4()),
            "page_number": 2,
            "text_content": "La respiration cellulaire produit de l'ATP dans la mitochondrie à partir du glucose.",
            "extraction_confidence": 0.95,
        },
        {
            "id": str(uuid.uuid4()),
            "resource_version_id": str(uuid.uuid4()),
            "page_number": 3,
            "text_content": "La membrane plasmique régule les échanges entre le cytoplasme et le milieu extracellulaire.",
            "extraction_confidence": 0.95,
        },
        {
            "id": str(uuid.uuid4()),
            "resource_version_id": str(uuid.uuid4()),
            "page_number": 4,
            "text_content": "Le noyau contient l'information génétique portée par l'ADN chez les eucaryotes.",
            "extraction_confidence": 0.95,
        },
        {
            "id": str(uuid.uuid4()),
            "resource_version_id": str(uuid.uuid4()),
            "page_number": 5,
            "text_content": "Les ribosomes assemblent les protéines à partir de l'ARN messager dans le cytoplasme.",
            "extraction_confidence": 0.95,
        },
    ]
    items = generate_grounded_items_from_blocks(blocks, objective_id=str(uuid.uuid4()), count=6)
    tf_items = [it for it in items if it.question_type == "true_false"]
    assert len(tf_items) >= 2
    tf_answers = {c.choice_text for it in tf_items for c in it.choices if c.is_correct}
    # Balanced True and False items
    assert tf_answers == {"Vrai", "Faux"}

    # Accent-insensitive open grading
    graded = grade_answer(
        question_type="short_answer",
        max_points=1.0,
        answer_payload={"text": "La photosynthese produit du glucose dans les chloroplastes."},
        choices=[],
        rubric={"expected_keywords": ["photosynthèse", "chloroplastes", "glucose"]},
        explanation="Cours page 1",
    )
    assert graded.is_correct is True


@skip_no_pg
def test_auth_lockout_refresh_reuse_guardian_confirm_budget_upload_ws_and_gdpr(monkeypatch):
    from fastapi.testclient import TestClient
    from app.core.db import db_transaction
    from app.main import app
    from workers.purge_gdpr import purge_expired_deleted_users

    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    learner_email = f"learner-{suffix}@test.cm"
    guardian_email = f"guardian-{suffix}@test.cm"
    pwd = "Password2026!"

    # 1. Register minor learner + guardian
    rl = client.post(
        "/api/v1/auth/register",
        json={
            "email": learner_email,
            "password": pwd,
            "display_name": "Élève Mineur",
            "platform_role": "learner",
            "country_code": "CM",
            "age_band": "13_15",
        },
    )
    assert rl.status_code == 201
    learner_id = rl.json()["user_id"]
    assert client.post(
        "/api/v1/auth/verify-email",
        json={"email": learner_email, "token": rl.json()["dev_verification_token"]},
    ).status_code == 200

    rg = client.post(
        "/api/v1/auth/register",
        json={
            "email": guardian_email,
            "password": pwd,
            "display_name": "Parent Test",
            "platform_role": "guardian",
            "country_code": "CM",
            "age_band": "adult",
        },
    )
    assert rg.status_code == 201
    assert client.post(
        "/api/v1/auth/verify-email",
        json={"email": guardian_email, "token": rg.json()["dev_verification_token"]},
    ).status_code == 200

    # 2. Brute-force lockout after 5 failed attempts (HTTP 429)
    for idx in range(4):
        bad = client.post("/api/v1/auth/login", json={"email": learner_email, "password": "WrongPassword!"})
        assert bad.status_code == 401
    locked = client.post("/api/v1/auth/login", json={"email": learner_email, "password": "WrongPassword!"})
    assert locked.status_code == 429

    # Unlock via DB timestamp reset for remaining flow checks, then log in cleanly
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = %s::uuid",
                (learner_id,),
            )

    login_learner = client.post("/api/v1/auth/login", json={"email": learner_email, "password": pwd})
    assert login_learner.status_code == 200
    assert "apm_access_token" in login_learner.cookies
    l_tok = login_learner.json()["access_token"]
    l_ref_1 = login_learner.json()["refresh_token"]
    l_headers = {"Authorization": f"Bearer {l_tok}"}

    # 3. Refresh token rotation & reuse detection
    ref_ok = client.post("/api/v1/auth/refresh", json={"refresh_token": l_ref_1})
    assert ref_ok.status_code == 200
    l_ref_2 = ref_ok.json()["refresh_token"]
    assert l_ref_2 != l_ref_1
    # Replay old revoked token -> reuse detected, revokes active family too
    reuse = client.post("/api/v1/auth/refresh", json={"refresh_token": l_ref_1})
    assert reuse.status_code == 401
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": l_ref_2}).status_code == 401

    # 4. F-017 Guardian link requires learner confirmation before consent can be granted
    login_g = client.post("/api/v1/auth/login", json={"email": guardian_email, "password": pwd})
    assert login_g.status_code == 200
    g_headers = {"Authorization": f"Bearer {login_g.json()['access_token']}"}

    link_resp = client.post(
        "/api/v1/guardians/links",
        headers=g_headers,
        json={"learner_email": learner_email, "relationship_label": "parent"},
    )
    assert link_resp.status_code == 201
    link_body = link_resp.json()
    assert link_body["authorization_status"] == "pending"
    link_id = link_body["id"]
    confirm_code = link_body["dev_confirm_code"]

    # Consent MUST fail while link is pending
    blocked_consent = client.post(
        "/api/v1/guardians/consents",
        headers=g_headers,
        json={"learner_guardian_id": link_id, "consent_scope": "all_required"},
    )
    assert blocked_consent.status_code in (400, 403)

    # Learner confirms link -> becomes active -> consent now succeeds
    conf_resp = client.post(
        f"/api/v1/guardians/links/{link_id}/confirm",
        headers=l_headers,
        json={"code": confirm_code},
    )
    assert conf_resp.status_code == 200
    assert conf_resp.json()["authorization_status"] == "active"

    ok_consent = client.post(
        "/api/v1/guardians/consents",
        headers=g_headers,
        json={"learner_guardian_id": link_id, "consent_scope": "all_required"},
    )
    assert ok_consent.status_code == 201

    # 5. Live Voice ws_ticket + reject raw JWT ?token=
    lv = client.post("/api/v1/live-voice/sessions", headers=l_headers, json={"tutor_mode": "explain"})
    assert lv.status_code == 201
    lv_data = lv.json()
    assert lv_data.get("ws_ticket")
    # Raw ?token= must be rejected with 4401
    from starlette.websockets import WebSocketDisconnect

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"{lv_data['ws_path']}?token={l_tok}"):
            pass
    # Valid ws_ticket succeeds
    with client.websocket_connect(f"{lv_data['ws_path']}?ticket={lv_data['ws_ticket']}") as ws:
        ready = ws.receive_json()
        assert ready["type"] == "session_ready"

    # 6. Upload bounded HTTP 413 when oversized
    monkeypatch.setenv("MAX_PDF_BYTES", "1024")
    monkeypatch.setenv("MAX_OFFICE_BYTES", "1024")
    monkeypatch.setenv("MAX_IMAGE_BYTES", "1024")
    monkeypatch.setenv("MAX_AUDIO_BYTES", "1024")
    monkeypatch.setenv("MAX_VIDEO_BYTES", "1024")
    _clear_settings_cache()
    try:
        too_big = client.post(
            "/api/v1/resources/upload",
            headers=l_headers,
            data={"title": "Trop gros", "is_private": "true", "process_sync": "true"},
            files={"file": ("big.txt", b"A" * 2048, "text/plain")},
        )
        assert too_big.status_code == 413
    finally:
        for k in ("MAX_PDF_BYTES", "MAX_OFFICE_BYTES", "MAX_IMAGE_BYTES", "MAX_AUDIO_BYTES", "MAX_VIDEO_BYTES"):
            monkeypatch.delenv(k, raising=False)
        _clear_settings_cache()

    # 7. Monthly AI budget hard-cap (100%) blocks tutor turn
    conv = client.post("/api/v1/conversations", headers=l_headers, json={"tutor_mode": "explain"})
    assert conv.status_code == 201
    conv_id = conv.json()["id"]
    monkeypatch.setenv("MONTHLY_AI_BUDGET_USD", "0.0")
    _clear_settings_cache()
    try:
        blocked_turn = client.post(
            f"/api/v1/conversations/{conv_id}/messages",
            headers=l_headers,
            json={"content": "Explique la cellule.", "support_only": True},
        )
        assert blocked_turn.status_code == 429
    finally:
        monkeypatch.delenv("MONTHLY_AI_BUDGET_USD", raising=False)
        _clear_settings_cache()

    # 8. GDPR 90-day purge execution
    del_resp = client.delete("/api/v1/users/me", headers=l_headers)
    assert del_resp.status_code == 200
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE users SET purge_after = now() - interval '1 day' WHERE id = %s::uuid",
                (learner_id,),
            )
    purge_summary = purge_expired_deleted_users()
    assert purge_summary["expired_users"] >= 1
    assert (purge_summary["deleted_users"] + purge_summary["anonymized_users"]) >= 1
    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT status FROM users WHERE id = %s::uuid", (learner_id,))
            remaining = cur.fetchone()
            assert remaining is None or remaining["status"] == "deleted"
            cur.execute(
                "SELECT 1 FROM audit_events WHERE action = 'gdpr.purge_executed' AND entity_id = %s::uuid",
                (learner_id,),
            )
            assert cur.fetchone() is not None
