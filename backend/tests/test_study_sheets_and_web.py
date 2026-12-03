"""Tests for Lot C: Study Sheets CRUD + FSRS conversion + Gemini 4 Google Search Web Grounding."""

from __future__ import annotations

import json
import os
import sys
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

PG_AVAILABLE = os.getenv("RUN_POSTGRES_TESTS") == "1"


def _make_fake_settings(
    *,
    llm_provider: str = "gemini",
    gemini_api_key: str = "AIza-test-key",
    gemini_chat_model: str = "gemini-2.5-flash",
    web_search_enabled: bool = True,
    simulate_llm_outage: bool = False,
):
    effective = "gemini" if (llm_provider in ("auto", "gemini") and gemini_api_key) else "mock-pedagogical-v2"
    return SimpleNamespace(
        app_env="development",
        llm_provider=llm_provider,
        effective_llm_provider=effective,
        gemini_api_key=gemini_api_key,
        gemini_chat_model=gemini_chat_model,
        gemini_use_vertexai="false",
        openai_api_key="",
        openai_chat_model="gpt-4o-mini",
        llm_max_retries=0,
        llm_timeout_seconds=10.0,
        simulate_llm_outage=simulate_llm_outage,
        web_search_enabled=web_search_enabled,
        monthly_ai_budget_usd=500.0,
    )


def test_resolve_gemini_interaction_model_unit():
    from app.tutor.llm_gateway import _resolve_gemini_interaction_model

    assert _resolve_gemini_interaction_model("gemini-2.5-flash") == "gemini-4-hydrogen"
    assert _resolve_gemini_interaction_model("gemini-2.5-pro") == "gemini-4-hydrogen"
    assert _resolve_gemini_interaction_model("") == "gemini-4-hydrogen"
    assert _resolve_gemini_interaction_model("gemini-4-hydrogen") == "gemini-4-hydrogen"
    assert _resolve_gemini_interaction_model("gemini-4-neon") == "gemini-4-neon"


def test_web_grounded_complement_parses_url_citations_and_falls_back(monkeypatch):
    from app.tutor import llm_gateway

    recorded_calls = []

    class _FakeInteractions:
        def create(self, **kwargs):
            recorded_calls.append(kwargs)
            txt = "La photosynthèse oxygénique produit du dioxygène dans les chloroplastes."
            ann = SimpleNamespace(
                type="url_citation",
                title="eduscol.education.fr",
                url="https://eduscol.education.fr/biologie/photosynthese",
                start_index=0,
                end_index=35,
            )
            block = SimpleNamespace(type="text", text=txt, annotations=[ann])
            step = SimpleNamespace(type="model_output", content=[block])
            return SimpleNamespace(steps=[step], output_text=txt)

    fake_client = SimpleNamespace(interactions=_FakeInteractions())
    monkeypatch.setattr(
        llm_gateway,
        "get_settings",
        lambda: _make_fake_settings(gemini_chat_model="gemini-2.5-flash"),
    )
    monkeypatch.setattr(llm_gateway, "_build_gemini_client", lambda _s: fake_client)

    summary, sources, warn = llm_gateway.generate_web_grounded_complement(
        "Explique la photosynthèse",
        subject="SVT",
        education_level="Terminale",
    )
    assert warn is None
    assert "chloroplastes" in summary
    assert len(sources) == 1
    assert sources[0] == {
        "title": "eduscol.education.fr",
        "url": "https://eduscol.education.fr/biologie/photosynthese",
        "snippet": "La photosynthèse oxygénique produit",
    }
    assert recorded_calls[0]["model"] == "gemini-4-hydrogen"
    assert recorded_calls[0]["tools"] == [{"type": "google_search"}]
    assert recorded_calls[0]["store"] is False

    # Graceful fallback on 401 / network exception
    class _FailingInteractions:
        def create(self, **_kwargs):
            raise RuntimeError("401 Unauthorized: invalid API key")

    monkeypatch.setattr(
        llm_gateway,
        "_build_gemini_client",
        lambda _s: SimpleNamespace(interactions=_FailingInteractions()),
    )
    summary_err, sources_err, warn_err = llm_gateway.generate_web_grounded_complement("Photosynthèse")
    assert summary_err == ""
    assert sources_err == []
    assert warn_err is not None and "indisponible" in warn_err.lower()

    # Graceful fallback in mock provider mode
    monkeypatch.setattr(
        llm_gateway,
        "get_settings",
        lambda: _make_fake_settings(llm_provider="mock", gemini_api_key=""),
    )
    summary_mock, sources_mock, warn_mock = llm_gateway.generate_web_grounded_complement("Photosynthèse")
    assert summary_mock == ""
    assert sources_mock == []
    assert warn_mock is not None


def test_support_only_blocks_web_search_in_orchestrator(monkeypatch):
    from app.orchestrator import router as orch
    from app.tutor import llm_gateway
    from app.verifier.critic import EvidenceCandidate

    web_called = {"count": 0}

    def _fake_web(*_args, **_kwargs):
        web_called["count"] += 1
        return (
            "Complément externe vérifié sur les chloroplastes.",
            [{"title": "svt.fr", "url": "https://svt.fr/chloro", "snippet": "chloroplastes"}],
            None,
        )

    monkeypatch.setattr(orch, "generate_web_grounded_complement", _fake_web)
    monkeypatch.setattr(
        orch,
        "get_settings",
        lambda: _make_fake_settings(llm_provider="mock", gemini_api_key="", web_search_enabled=True),
    )
    monkeypatch.setattr(
        llm_gateway,
        "get_settings",
        lambda: _make_fake_settings(llm_provider="mock", gemini_api_key="", web_search_enabled=True),
    )

    cand = EvidenceCandidate(
        source_block_id=str(uuid.uuid4()),
        resource_id=str(uuid.uuid4()),
        resource_version_id=str(uuid.uuid4()),
        resource_title="Cours SVT",
        version_no=1,
        page_number=1,
        chunk_id=str(uuid.uuid4()),
        text="La photosynthèse transforme l'énergie lumineuse en glucose dans les chloroplastes.",
        retrieval_score=0.92,
        extraction_confidence=0.98,
    )

    # 1. Even if allow_web_search=True, support_only=True MUST strictly block web search
    prepared_locked = orch.PreparedTutorTurn(
        correlation_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        conversation_id=str(uuid.uuid4()),
        user_content="Où se déroule la photosynthèse ?",
        user_message_id=str(uuid.uuid4()),
        mode="explain",
        education_level="Terminale",
        history=[],
        socratic_hint_count=0,
        candidates=[cand],
        support_only=True,
        allow_web_search=True,
    )
    gen_locked = orch.execute_tutor_generation(prepared_locked)
    assert web_called["count"] == 0
    assert gen_locked.web_sources == []
    assert "Complément Web sourcé" not in gen_locked.verification.verified_answer
    assert len(gen_locked.verification.citations) == 1

    # 2. With support_only=False and allow_web_search=True, web search runs AFTER verification & preserves citations
    prepared_open = orch.PreparedTutorTurn(
        correlation_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        conversation_id=str(uuid.uuid4()),
        user_content="Où se déroule la photosynthèse ?",
        user_message_id=str(uuid.uuid4()),
        mode="explain",
        education_level="Terminale",
        history=[],
        socratic_hint_count=0,
        candidates=[cand],
        support_only=False,
        allow_web_search=True,
        subject="SVT",
    )
    gen_open = orch.execute_tutor_generation(prepared_open)
    assert web_called["count"] == 1
    assert len(gen_open.web_sources) == 1
    assert "Complément Web sourcé (distinct du support de cours)" in gen_open.verification.verified_answer
    assert len(gen_open.verification.citations) == 1
    assert gen_open.verification.citations[0].source_block_id == cand.source_block_id


def test_study_sheet_draft_gemini_and_deterministic_fallback(monkeypatch):
    from app.study_sheets import service

    blocks = [
        {
            "source_block_id": str(uuid.uuid4()),
            "resource_id": str(uuid.uuid4()),
            "resource_version_id": str(uuid.uuid4()),
            "resource_title": "Cours Cinématique",
            "page_number": 1,
            "text_content": "La vitesse moyenne vaut v = d / t. L'accélération mesure la variation de vitesse.",
        }
    ]

    # Gemini success with deprecated model normalized to gemini-4-hydrogen
    called = {}

    class _OkInteractions:
        def create(self, **kwargs):
            called.update(kwargs)
            payload = {
                "title": "Fiche Cinématique Terminale",
                "content_md": "# Fiche Cinématique\n\n- Vitesse moyenne : v = d / t",
                "key_points": [
                    "Vitesse moyenne : v = d / t en m/s.",
                    "Accélération : variation temporelle du vecteur vitesse.",
                ],
            }
            return SimpleNamespace(output_text=json.dumps(payload, ensure_ascii=False))

    monkeypatch.setattr(
        service,
        "get_settings",
        lambda: _make_fake_settings(gemini_chat_model="gemini-2.5-flash"),
    )
    monkeypatch.setattr(service, "_build_gemini_client", lambda _s: SimpleNamespace(interactions=_OkInteractions()))

    res_ok = service.generate_study_sheet_draft(
        sheet_kind="revision_sheet",
        topic="Cinématique",
        course_title="Physique",
        subject="Physique",
        resource_title="Cours Cinématique",
        blocks=blocks,
    )
    assert called["model"] == "gemini-4-hydrogen"
    assert res_ok["is_simulated"] is False
    assert res_ok["title"] == "Fiche Cinématique Terminale"
    assert len(res_ok["key_points_json"]) == 2

    # 401 failure falls back deterministically with is_simulated=True
    class _FailInteractions:
        def create(self, **_kwargs):
            raise RuntimeError("401 Unauthorized")

    monkeypatch.setattr(service, "_build_gemini_client", lambda _s: SimpleNamespace(interactions=_FailInteractions()))
    res_fb = service.generate_study_sheet_draft(
        sheet_kind="summary",
        topic="Cinématique",
        course_title="Physique",
        subject="Physique",
        resource_title="Cours Cinématique",
        blocks=blocks,
    )
    assert res_fb["is_simulated"] is True
    assert len(res_fb["key_points_json"]) >= 2
    assert "v = d / t" in res_fb["content_md"]

    cards = service.derive_flashcards_from_sheet(
        title=res_fb["title"],
        content_md=res_fb["content_md"],
        key_points=res_fb["key_points_json"],
        limit=3,
    )
    assert 1 <= len(cards) <= 3


def _register_and_login(
    client,
    email: str,
    *,
    role: str = "teacher",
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
def test_study_sheets_rls_flashcards_and_web_grounding_e2e(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    from app.orchestrator import router as orch
    from app.study_sheets import service as sheet_service
    from app.tutor import llm_gateway

    # Isolate E2E from external network while keeping full Gemini web-grounding parsing active
    fake_settings = _make_fake_settings(
        llm_provider="gemini",
        gemini_api_key="AIza-e2e-mock-key",
        gemini_chat_model="gemini-2.5-flash",
        web_search_enabled=True,
    )
    monkeypatch.setattr(llm_gateway, "get_settings", lambda: fake_settings)
    monkeypatch.setattr(orch, "get_settings", lambda: fake_settings)
    monkeypatch.setattr(sheet_service, "get_settings", lambda: fake_settings)

    class _E2EInteractions:
        def create(self, **kwargs):
            if kwargs.get("tools") == [{"type": "google_search"}]:
                txt = "Les chloroplastes contiennent de la chlorophylle qui capte les photons."
                ann = SimpleNamespace(
                    type="url_citation",
                    title="eduscol.education.fr",
                    url="https://eduscol.education.fr/svt/chloroplastes",
                    start_index=0,
                    end_index=48,
                )
                step = SimpleNamespace(
                    type="model_output",
                    content=[SimpleNamespace(type="text", text=txt, annotations=[ann])],
                )
                return SimpleNamespace(steps=[step], output_text=txt)
            if kwargs.get("stream"):
                events = [
                    SimpleNamespace(
                        event_type="step.delta",
                        delta=SimpleNamespace(type="text", text="D'après votre support, la photosynthèse a lieu dans les chloroplastes."),
                    ),
                    SimpleNamespace(
                        event_type="interaction.completed",
                        interaction=SimpleNamespace(usage=None, output_text=None),
                    ),
                ]
                return iter(events)
            # Study sheet generation fails with 401 -> deterministic fallback with is_simulated=True,
            # while tutor chat generation succeeds cleanly
            if "format JSON strict" in str(kwargs.get("input") or ""):
                raise RuntimeError("401 simulated for deterministic sheet fallback")
            return SimpleNamespace(
                output_text="D'après le support de cours, la photosynthèse produit du glucose dans les chloroplastes.",
                usage=SimpleNamespace(total_input_tokens=40, total_output_tokens=20),
            )

    monkeypatch.setattr(
        llm_gateway,
        "_build_gemini_client",
        lambda _s: SimpleNamespace(interactions=_E2EInteractions()),
    )

    client = TestClient(app)
    sfx = uuid.uuid4().hex[:8]
    _, hdr_a = _register_and_login(client, f"lotc-a-{sfx}@test.cm", role="teacher", age_band="adult", verify=True)
    _, hdr_b = _register_and_login(client, f"lotc-b-{sfx}@test.cm", role="learner", age_band="adult", verify=True)
    _, hdr_minor = _register_and_login(client, f"lotc-m-{sfx}@test.cm", role="learner", age_band="13_15", verify=True)
    _, hdr_pending = _register_and_login(client, f"lotc-p-{sfx}@test.cm", role="learner", age_band="adult", verify=False)

    # Pending and unconsented minor accounts MUST be blocked
    assert client.post("/api/v1/study-sheets/generate", headers=hdr_pending, json={"topic": "SVT"}).status_code == 403
    assert client.post("/api/v1/study-sheets/generate", headers=hdr_minor, json={"topic": "SVT"}).status_code == 403

    # 1. Create course + upload markdown resource for User A
    c = client.post(
        "/api/v1/courses",
        headers=hdr_a,
        json={"title": "Biologie Lot C", "subject": "SVT", "education_level": "Terminale", "visibility": "private"},
    )
    assert c.status_code == 201
    course_id = c.json()["id"]

    up = client.post(
        "/api/v1/resources/upload",
        headers=hdr_a,
        data={"title": "Cours Photosynthèse Lot C", "course_id": course_id, "is_private": "false", "process_sync": "true"},
        files={
            "file": (
                "photosynthese.md",
                (
                    b"# Photosynthese\n\n"
                    b"La photosynthese produit du glucose dans les chloroplastes.\n"
                    b"La phase photochimique se deroule dans les thylakoides et libere du dioxygene."
                ),
                "text/markdown",
            )
        },
    )
    assert up.status_code == 201
    res_id = up.json()["resource_id"]

    # 2. Generate Study Sheet -> List -> Update -> Convert to Flashcards -> List Flashcards -> Delete
    gen = client.post(
        "/api/v1/study-sheets/generate",
        headers=hdr_a,
        json={
            "course_id": course_id,
            "resource_id": res_id,
            "topic": "Photosynthèse",
            "sheet_kind": "revision_sheet",
        },
    )
    assert gen.status_code == 201
    sheet = gen.json()
    sheet_id = sheet["id"]
    assert sheet["course_id"] == course_id
    assert sheet["resource_id"] == res_id
    assert sheet["resource_version_id"] is not None
    assert len(sheet["source_block_ids"]) >= 1
    assert sheet["is_simulated"] is True
    assert len(sheet["key_points_json"]) >= 2

    listed_a = client.get(f"/api/v1/study-sheets?course_id={course_id}&sheet_kind=revision_sheet", headers=hdr_a)
    assert listed_a.status_code == 200
    assert any(it["id"] == sheet_id for it in listed_a.json()["items"])

    # Cross-user RLS isolation for User B
    listed_b = client.get("/api/v1/study-sheets", headers=hdr_b)
    assert listed_b.status_code == 200
    assert listed_b.json()["items"] == []
    assert client.patch(f"/api/v1/study-sheets/{sheet_id}", headers=hdr_b, json={"title": "Piratage"}).status_code == 404
    assert client.post(f"/api/v1/study-sheets/{sheet_id}/to-flashcards", headers=hdr_b, json={}).status_code == 404
    assert client.delete(f"/api/v1/study-sheets/{sheet_id}", headers=hdr_b).status_code == 404

    patched = client.patch(
        f"/api/v1/study-sheets/{sheet_id}",
        headers=hdr_a,
        json={"title": "Fiche Photosynthèse Révisée"},
    )
    assert patched.status_code == 200
    assert patched.json()["title"] == "Fiche Photosynthèse Révisée"

    fc_conv = client.post(
        f"/api/v1/study-sheets/{sheet_id}/to-flashcards",
        headers=hdr_a,
        json={"limit": 3},
    )
    assert fc_conv.status_code == 200
    fc_data = fc_conv.json()
    assert fc_data["created_count"] >= 1
    assert fc_data["created_count"] <= 3
    created_fc_ids = {item["id"] for item in fc_data["items"]}

    fc_list = client.get(f"/api/v1/flashcards?course_id={course_id}", headers=hdr_a)
    assert fc_list.status_code == 200
    assert created_fc_ids.issubset({item["id"] for item in fc_list.json()["items"]})

    deleted = client.delete(f"/api/v1/study-sheets/{sheet_id}", headers=hdr_a)
    assert deleted.status_code == 200
    assert deleted.json() == {"deleted": True, "id": sheet_id}

    # Topic-only sheet without course_id returns 422 on /to-flashcards when course_id is omitted
    topic_sheet = client.post(
        "/api/v1/study-sheets/generate",
        headers=hdr_a,
        json={"topic": "Optique géométrique", "sheet_kind": "summary"},
    )
    assert topic_sheet.status_code == 201
    topic_sheet_id = topic_sheet.json()["id"]
    assert client.post(f"/api/v1/study-sheets/{topic_sheet_id}/to-flashcards", headers=hdr_a).status_code == 422

    # 3. Tutor turn with allow_web_search=True and support_only=False (sync & SSE stream)
    conv = client.post(
        "/api/v1/conversations",
        headers=hdr_a,
        json={"course_id": course_id, "primary_resource_id": res_id, "tutor_mode": "explain"},
    )
    assert conv.status_code == 201
    conv_id = conv.json()["id"]

    msg_open = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=hdr_a,
        json={
            "content": "Où se déroule la photosynthèse dans les chloroplastes ?",
            "support_only": False,
            "allow_web_search": True,
        },
    )
    assert msg_open.status_code == 200
    mdata = msg_open.json()
    assert len(mdata["citations"]) >= 1
    assert len(mdata["web_sources"]) == 1
    assert mdata["web_sources"][0]["url"] == "https://eduscol.education.fr/svt/chloroplastes"
    assert "Complément Web sourcé (distinct du support de cours)" in mdata["answer"]

    # support_only=True MUST keep web_sources empty even if allow_web_search=True
    msg_strict = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=hdr_a,
        json={
            "content": "Où se déroule la photosynthèse ?",
            "support_only": True,
            "allow_web_search": True,
        },
    )
    assert msg_strict.status_code == 200
    assert msg_strict.json()["web_sources"] == []

    # SSE stream also includes web_sources in final payload
    with client.stream(
        "POST",
        f"/api/v1/conversations/{conv_id}/messages/stream",
        headers=hdr_a,
        json={
            "content": "Où se déroule la photosynthèse dans les chloroplastes ?",
            "support_only": False,
            "allow_web_search": True,
        },
    ) as stream_resp:
        assert stream_resp.status_code == 200
        raw_sse = stream_resp.read().decode("utf-8")
    assert '"web_sources":' in raw_sse
    assert "https://eduscol.education.fr/svt/chloroplastes" in raw_sse
