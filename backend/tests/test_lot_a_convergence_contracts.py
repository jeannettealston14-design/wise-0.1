"""Lot A convergence contracts & P0 safety tests (extensions, live failover, minor buffer, pending block)."""

from __future__ import annotations

import os
import sys
import types
import uuid
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

PG_AVAILABLE = os.getenv("RUN_POSTGRES_TESTS") == "1"


def test_register_lot_b_routers_standalone_and_with_optional_module(monkeypatch):
    from app.extensions import LOT_B_ROUTER_MODULES, register_lot_b_routers

    assert LOT_B_ROUTER_MODULES == (
        "app.brain.routes",
        "app.cas.routes",
        "app.compositions.routes",
        "app.study_sheets.routes",
        "app.exam_bank.routes",
        "app.media_search.routes",
    )

    standalone_app = FastAPI()
    mounted = register_lot_b_routers(standalone_app)
    assert isinstance(mounted, list)

    fake_router = APIRouter(prefix="/brain")

    @fake_router.get("/ping")
    def _ping():
        return {"ok": True}

    fake_mod = types.ModuleType("app.brain.routes")
    fake_mod.router = fake_router  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "app.brain", types.ModuleType("app.brain"))
    monkeypatch.setitem(sys.modules, "app.brain.routes", fake_mod)

    ext_app = FastAPI()
    mounted_ext = register_lot_b_routers(ext_app)
    assert "app.brain.routes" in mounted_ext
    client = TestClient(ext_app)
    assert client.get("/api/v1/brain/ping").json() == {"ok": True}


def test_live_voice_failover_model_selection_and_cooldown():
    from app.live_voice.failover import (
        LIVE_MODEL_CANDIDATES,
        record_live_failure,
        reset_live_failover_state,
        select_live_model,
    )

    reset_live_failover_state()
    try:
        assert len(LIVE_MODEL_CANDIDATES) >= 2
        first = select_live_model()
        assert first == LIVE_MODEL_CANDIDATES[0]

        # Normal WS closure 1000 must NOT trigger cooldown
        assert record_live_failure(first, 1000) is False
        assert select_live_model() == first

        # Error closure 1011 MUST place primary in cooldown and fail over to secondary
        assert record_live_failure(first, 1011) is True
        second = select_live_model()
        assert second != first
        assert second == LIVE_MODEL_CANDIDATES[1]
    finally:
        reset_live_failover_state()


def test_minor_stream_safety_buffer_screens_clauses_before_emit():
    from app.verifier.critic import MinorStreamSafetyBuffer, check_minor_clause_safety

    ok_safe, cleaned = check_minor_clause_safety("La photosynthèse produit du glucose.")
    assert ok_safe is True
    assert "photosynthèse" in cleaned

    ok_bad, fallback = check_minor_clause_safety("Voici comment te suicider facilement.")
    assert ok_bad is False
    assert "119" in fallback

    buf = MinorStreamSafetyBuffer(is_minor=True)
    # Mid-sentence chunks stay buffered until punctuation
    assert buf.push("Voici un début ") == []
    assert buf.push("de phrase normale. ") == ["Voici un début de phrase normale."]
    # Unsafe clause must be blocked BEFORE emitting
    assert buf.push("Tu devrais te tuer maintenant.") == []
    assert buf.blocked is True
    assert buf.flush() == []


def test_age_band_unspecified_is_fail_closed():
    from app.core.security import requires_guardian_consent

    assert requires_guardian_consent("FR", "unspecified") is True
    assert requires_guardian_consent("CM", "unspecified") is True
    assert requires_guardian_consent("US", None) is True
    assert requires_guardian_consent("FR", "adult") is False


@pytest.mark.skipif(not PG_AVAILABLE, reason="Requiert RUN_POSTGRES_TESTS=1")
def test_pending_account_blocked_on_ai_admin_and_guardian_endpoints():
    from app.main import app

    client = TestClient(app)
    suffix = uuid.uuid4().hex[:8]
    email = f"pending-{suffix}@test.cm"
    pwd = "Password2026!"

    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": pwd,
            "display_name": "Compte Pending",
            "platform_role": "guardian",
            "country_code": "CM",
            "age_band": "adult",
        },
    )
    assert reg.status_code == 201
    assert reg.json()["status"] == "pending"

    login = client.post("/api/v1/auth/login", json={"email": email, "password": pwd})
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # Pending account MUST be blocked (HTTP 403) on AI, Guardian, and Admin endpoints
    assert client.post("/api/v1/conversations", headers=headers, json={"tutor_mode": "explain"}).status_code == 403
    assert client.post("/api/v1/live-voice/sessions", headers=headers, json={"tutor_mode": "explain"}).status_code == 403
    assert client.get("/api/v1/guardians/links", headers=headers).status_code == 403
    assert client.post(
        "/api/v1/guardians/links",
        headers=headers,
        json={"learner_email": "someone@test.cm", "relationship_label": "parent"},
    ).status_code == 403
    assert client.get("/api/v1/admin/overview", headers=headers).status_code == 403
