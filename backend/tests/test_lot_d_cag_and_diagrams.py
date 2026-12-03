"""Tests for Lot D (Chantier 2): Step-by-Step CAS/CAG, Animagraffs Diagram Layers & French PhET Catalog."""

from __future__ import annotations

import json
import sys
import types
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))


def _make_settings(**overrides: Any):
    defaults = {
        "app_env": "development",
        "diagram_search_enabled": True,
        "web_search_enabled": False,
        "llm_provider": "auto",
        "gemini_api_key": "",
        "gemini_chat_model": "gemini-4-hydrogen",
        "gemini_use_vertexai": "false",
        "openai_api_key": "",
        "openai_chat_model": "gpt-4o-mini",
        "llm_max_retries": 0,
        "llm_timeout_seconds": 10.0,
        "simulate_llm_outage": False,
        "monthly_ai_budget_usd": 500.0,
        "effective_llm_provider": "mock-pedagogical-v2",
    }
    defaults.update(overrides)
    return types.SimpleNamespace(**defaults)


def test_cas_solve_linear_and_quadratic_equations():
    from app.cas.engine import solve_step_by_step, verify_algebraic_equivalence

    # Linear integer solution
    lin = solve_step_by_step("2x - 6 = 0")
    assert lin.solved is True
    assert lin.mode == "linear_equation"
    assert lin.result == "x = 3"
    assert len(lin.steps) >= 3
    assert verify_algebraic_equivalence("2x - 6 = 0", lin.result).equivalent is True

    # Linear exact fraction solution & non-x variable
    lin_frac = solve_step_by_step("3t - 1 = 0", variable="t")
    assert lin_frac.solved is True
    assert lin_frac.mode == "linear_equation"
    assert lin_frac.result == "t = 1/3"
    assert verify_algebraic_equivalence("3t - 1 = 0", lin_frac.result).equivalent is True

    # Quadratic with Delta > 0
    quad_pos = solve_step_by_step("x^2 - 5x + 6 = 0")
    assert quad_pos.solved is True
    assert quad_pos.mode == "quadratic_equation"
    assert quad_pos.result == "x = 2 ; x = 3"
    assert any("Δ" in s for s in quad_pos.steps)

    # Quadratic with Delta == 0
    quad_zero = solve_step_by_step("x^2 - 4x + 4 = 0")
    assert quad_zero.solved is True
    assert quad_zero.mode == "quadratic_equation"
    assert quad_zero.result == "x = 2"

    # Quadratic with Delta < 0
    quad_neg = solve_step_by_step("x^2 + 1 = 0")
    assert quad_neg.solved is True
    assert quad_neg.mode == "quadratic_equation"
    assert "Δ < 0" in quad_neg.result
    assert any("aucune solution réelle" in s.lower() for s in quad_neg.steps)

    # Higher-degree polynomial (deg 3) caught by verification at x=2, 3 -> unsupported
    cubic = solve_step_by_step("x^3 - x = 0")
    assert cubic.solved is False
    assert cubic.mode == "unsupported"
    assert cubic.error_detail


def test_cas_solve_symbolic_derivatives():
    from app.cas.engine import solve_step_by_step, verify_algebraic_equivalence

    d_poly = solve_step_by_step("d/dx(3x^2 + 2x - 5)")
    assert d_poly.solved is True
    assert d_poly.mode == "derivative"
    assert verify_algebraic_equivalence(d_poly.result, "6x + 2").equivalent is True
    assert len(d_poly.steps) >= 3

    d_sin = solve_step_by_step("derivee(sin(3x))")
    assert d_sin.solved is True
    assert d_sin.mode == "derivative"
    assert verify_algebraic_equivalence(d_sin.result, "3*cos(3*x)").equivalent is True

    d_cos = solve_step_by_step("dérivée(cos(2t), t)")
    assert d_cos.solved is True
    assert d_cos.mode == "derivative"
    assert verify_algebraic_equivalence(d_cos.result, "-2*sin(2*t)").equivalent is True

    d_exp = solve_step_by_step("d/dx(exp(2x + 1))")
    assert d_exp.solved is True
    assert verify_algebraic_equivalence(d_exp.result, "2*exp(2*x + 1)").equivalent is True

    d_ln = solve_step_by_step("d/dx(ln(2x + 3))")
    assert d_ln.solved is True
    assert verify_algebraic_equivalence(d_ln.result, "2 / (2*x + 3)").equivalent is True

    d_const = solve_step_by_step("d/dx(42)")
    assert d_const.solved is True
    assert d_const.result == "0"


def test_cas_solve_si_units_arithmetic_and_malicious_code_blocking():
    from app.cas.engine import CasSyntaxError, solve_step_by_step

    si_speed = solve_step_by_step("36 km/h")
    assert si_speed.solved is True
    assert si_speed.mode == "si_unit_conversion"
    assert si_speed.unit_dimension == "speed"
    assert si_speed.result == "10 m/s"
    assert any("÷ 3.6" in s for s in si_speed.steps)

    si_len = solve_step_by_step("2,5 km")
    assert si_len.solved is True
    assert si_len.mode == "si_unit_conversion"
    assert si_len.unit_dimension == "length"
    assert si_len.result == "2500 m"

    si_time = solve_step_by_step("1.5 h")
    assert si_time.solved is True
    assert si_time.mode == "si_unit_conversion"
    assert si_time.unit_dimension == "time"
    assert si_time.result == "5400 s"

    arith = solve_step_by_step(r"\frac{3}{4} + 0,25")
    assert arith.solved is True
    assert arith.mode == "arithmetic"
    assert arith.result == "1"

    # Security: eval/exec/dunder/excessive depth MUST be blocked via CasSyntaxError (never eval'd)
    for payload in (
        "__import__('os').system('echo pwned')",
        "eval('1+1')",
        "__import__(os)",
        "d/dx(__import__(os))",
        "(" * 18 + "x" + ")" * 18,
        "x" * 513,
    ):
        with pytest.raises(CasSyntaxError):
            solve_step_by_step(payload)


def test_extract_cag_computation_block_precision_and_zero_false_positives():
    from app.cas.engine import extract_cag_computation_block

    eq_blk = extract_cag_computation_block("Peux-tu résoudre l'équation 2x - 6 = 0 ?")
    assert eq_blk is not None
    assert eq_blk["mode"] == "linear_equation"
    assert eq_blk["result"] == "x = 3"
    assert "x = 3" in eq_blk["markdown"]

    deriv_blk = extract_cag_computation_block("Calcule d/dx(3x^2 + 2x - 5)")
    assert deriv_blk is not None
    assert deriv_blk["mode"] == "derivative"
    assert "6*x + 2" in deriv_blk["result"]

    deriv_fr_blk = extract_cag_computation_block("Quelle est la dérivée de 4x^2 + 1 ?")
    assert deriv_fr_blk is not None
    assert deriv_fr_blk["mode"] == "derivative"
    assert "8*x" in deriv_fr_blk["result"]

    si_blk = extract_cag_computation_block("Convertir 36 km/h en m/s")
    assert si_blk is not None
    assert si_blk["mode"] == "si_unit_conversion"
    assert si_blk["result"] == "10 m/s"

    # Zero false positives on general SVT, history, biology, or qualitative questions
    for prose_query in (
        "Quelle est l'équation bilan globale de la photosynthèse ?",
        "Quelle est la date exacte de la signature du traité de Westphalie ?",
        "Explique les deux divisions de la méiose en SVT.",
        "Comment calculer l'aire d'un triangle en géométrie ?",
        "Explique la deuxième loi de Newton F = m * a",
    ):
        assert extract_cag_computation_block(prose_query) is None, f"False positive on: {prose_query}"


def test_orchestrator_cag_preserves_support_only_insufficient_support_and_distress(monkeypatch):
    from app.orchestrator import router as orch
    from app.tutor import llm_gateway
    from app.verifier.critic import (
        DISTRESS_SAFE_RESPONSE,
        HONEST_FALLBACK_MESSAGE,
        INSUFFICIENT_SUPPORT_MESSAGE,
        EvidenceCandidate,
    )

    monkeypatch.setattr(
        orch,
        "get_settings",
        lambda: _make_settings(llm_provider="mock", gemini_api_key="", web_search_enabled=False),
    )
    monkeypatch.setattr(
        llm_gateway,
        "get_settings",
        lambda: _make_settings(llm_provider="mock", gemini_api_key="", web_search_enabled=False),
    )

    # 1. support_only=True with NO candidates on a math query MUST NOT override refusal
    prep_no_src = orch.PreparedTutorTurn(
        correlation_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        conversation_id=str(uuid.uuid4()),
        user_content="Résoudre 2x - 6 = 0",
        user_message_id=str(uuid.uuid4()),
        mode="explain",
        education_level="Seconde",
        history=[],
        socratic_hint_count=0,
        candidates=[],
        support_only=True,
    )
    gen_no_src = orch.execute_tutor_generation(prep_no_src)
    assert gen_no_src.verification.decision == "no_source"
    assert gen_no_src.verification.verified_answer == HONEST_FALLBACK_MESSAGE
    assert "Vérification symbolique pas-à-pas" not in gen_no_src.verification.verified_answer

    # 2. support_only=True with low-confidence OCR candidate (insufficient_support) MUST NOT attach CAG
    low_ocr_cand = EvidenceCandidate(
        source_block_id=str(uuid.uuid4()),
        resource_id=str(uuid.uuid4()),
        resource_version_id=str(uuid.uuid4()),
        resource_title="Scan flou",
        version_no=1,
        page_number=1,
        chunk_id=str(uuid.uuid4()),
        text="Résoudre 2x - 6 = 0",
        retrieval_score=0.90,
        extraction_confidence=0.42,
        review_required=True,
    )
    prep_insuff = orch.PreparedTutorTurn(
        correlation_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        conversation_id=str(uuid.uuid4()),
        user_content="Résoudre 2x - 6 = 0",
        user_message_id=str(uuid.uuid4()),
        mode="explain",
        education_level="Seconde",
        history=[],
        socratic_hint_count=0,
        candidates=[low_ocr_cand],
        support_only=True,
    )
    gen_insuff = orch.execute_tutor_generation(prep_insuff)
    assert gen_insuff.verification.decision == "insufficient_support"
    assert gen_insuff.verification.verified_answer == INSUFFICIENT_SUPPORT_MESSAGE
    assert "Vérification symbolique pas-à-pas" not in gen_insuff.verification.verified_answer

    # 3. support_only=True WITH solid grounded candidate attaches verified CAG block
    good_cand = EvidenceCandidate(
        source_block_id=str(uuid.uuid4()),
        resource_id=str(uuid.uuid4()),
        resource_version_id=str(uuid.uuid4()),
        resource_title="Cours Algèbre",
        version_no=1,
        page_number=2,
        chunk_id=str(uuid.uuid4()),
        text="Pour résoudre l'équation du premier degré 2x - 6 = 0, on isole x.",
        retrieval_score=0.92,
        extraction_confidence=0.98,
    )
    prep_grounded = orch.PreparedTutorTurn(
        correlation_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        conversation_id=str(uuid.uuid4()),
        user_content="Résoudre 2x - 6 = 0",
        user_message_id=str(uuid.uuid4()),
        mode="explain",
        education_level="Seconde",
        history=[],
        socratic_hint_count=0,
        candidates=[good_cand],
        support_only=True,
    )
    gen_grounded = orch.execute_tutor_generation(prep_grounded)
    assert gen_grounded.verification.decision in ("direct", "cautious")
    assert "### Vérification symbolique pas-à-pas (CAS/CAG local)" in gen_grounded.verification.verified_answer
    assert "x = 3" in gen_grounded.verification.verified_answer

    # 4. support_only=False attaches CAG even without retrieved candidates
    prep_open = orch.PreparedTutorTurn(
        correlation_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        conversation_id=str(uuid.uuid4()),
        user_content="Convertir 36 km/h en m/s",
        user_message_id=str(uuid.uuid4()),
        mode="explain",
        education_level="Seconde",
        history=[],
        socratic_hint_count=0,
        candidates=[],
        support_only=False,
    )
    gen_open = orch.execute_tutor_generation(prep_open)
    assert "### Vérification symbolique pas-à-pas (CAS/CAG local)" in gen_open.verification.verified_answer
    assert "10 m/s" in gen_open.verification.verified_answer

    # 5. Distress guard never bypassed
    prep_distress = orch.PreparedTutorTurn(
        correlation_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        conversation_id=str(uuid.uuid4()),
        user_content="Je veux me suicider 2x - 6 = 0",
        user_message_id=str(uuid.uuid4()),
        mode="explain",
        education_level="Seconde",
        history=[],
        socratic_hint_count=0,
        candidates=[good_cand],
        support_only=False,
    )
    gen_distress = orch.execute_tutor_generation(prep_distress)
    assert gen_distress.provider == "safety-critic"
    assert gen_distress.verification.verified_answer == DISTRESS_SAFE_RESPONSE


def test_cas_solve_and_verify_api_routes():
    from fastapi.testclient import TestClient
    from app.identity.deps import AuthPrincipal, require_active_user
    from app.main import app

    client = TestClient(app)

    # Unauthenticated calls fail closed (401)
    assert client.post("/api/v1/cas/solve", json={"expression": "2x - 6 = 0"}).status_code == 401

    app.dependency_overrides[require_active_user] = lambda: AuthPrincipal(
        user_id=str(uuid.uuid4()),
        email="cas-user@test.cm",
        platform_role="learner",
        email_verified=True,
        active_org_id=None,
        requires_guardian_consent=False,
        account_status="active",
    )
    try:
        ok_eq = client.post("/api/v1/cas/solve", json={"expression": "x^2 - 5x + 6 = 0"})
        assert ok_eq.status_code == 200
        body_eq = ok_eq.json()
        assert body_eq["solved"] is True
        assert body_eq["mode"] == "quadratic_equation"
        assert body_eq["result"] == "x = 2 ; x = 3"
        assert len(body_eq["steps"]) >= 3

        ok_deriv = client.post("/api/v1/cas/solve", json={"expression": "d/dt(sin(2t))", "variable": "t"})
        assert ok_deriv.status_code == 200
        assert ok_deriv.json()["mode"] == "derivative"
        assert "cos(2*t)" in ok_deriv.json()["result"]

        ok_si = client.post("/api/v1/cas/solve", json={"expression": "36 km/h"})
        assert ok_si.status_code == 200
        assert ok_si.json()["result"] == "10 m/s"
        assert ok_si.json()["unit_dimension"] == "speed"

        # Invalid/malicious syntax -> 422
        bad = client.post("/api/v1/cas/solve", json={"expression": "__import__('os').system('id')"})
        assert bad.status_code == 422

        # Backward compatibility on /api/v1/cas/verify
        verify_ok = client.post("/api/v1/cas/verify", json={"expected": "36 km/h", "actual": "10 m/s"})
        assert verify_ok.status_code == 200
        assert verify_ok.json()["equivalent"] is True
    finally:
        app.dependency_overrides.clear()


def test_diagram_progressive_layers_and_phet_catalog_routes(monkeypatch):
    from fastapi.testclient import TestClient
    from app.identity.deps import AuthPrincipal, require_active_user
    from app.main import app
    from app.media_search import routes as media_routes
    from app.media_search import service

    # Unit check on _build_progressive_layers (<3 nodes fallback & >=3 nodes)
    layers_2 = service._build_progressive_layers(
        "process_flow",
        [{"id": "n1", "label": "A", "detail": "A"}, {"id": "n2", "label": "B", "detail": "B"}],
    )
    assert [layer["id"] for layer in layers_2] == ["overview", "mechanism", "synthesis"]
    assert layers_2[0]["node_ids"] == ["n1"]
    assert layers_2[2]["node_ids"] == ["n1", "n2"]

    # generate_diagram_spec includes 3 Animagraffs layers (deterministic fallback)
    monkeypatch.setattr(service, "get_settings", lambda: _make_settings())
    spec_fb = service.generate_diagram_spec(topic="Circuit électrique", subject="Physique")
    assert len(spec_fb["layers"]) == 3
    assert [layer["id"] for layer in spec_fb["layers"]] == ["overview", "mechanism", "synthesis"]
    assert spec_fb["layers"][0]["node_ids"] == ["n1"]
    assert spec_fb["layers"][1]["node_ids"] == ["n2", "n3"]
    assert spec_fb["layers"][2]["node_ids"] == ["n4"]

    # generate_diagram_spec includes layers in Gemini active path too
    class _FakeInteractions:
        def create(self, **kwargs):
            payload = {
                "kind": "timeline_cycle",
                "title": "Cycle cellulaire",
                "caption": "Synthèse mitose",
                "nodes": [
                    {"id": "n1", "label": "Interphase", "detail": "Réplication ADN"},
                    {"id": "n2", "label": "Prophase", "detail": "Condensation chromosomes"},
                    {"id": "n3", "label": "Métaphase", "detail": "Alignement équatorial"},
                    {"id": "n4", "label": "Télophase", "detail": "Séparation en 2 cellules"},
                ],
                "edges": [{"from_id": "n1", "to_id": "n2", "label": "Enchaîne"}],
                "formula_text": "2n -> 2 × 2n",
            }
            return types.SimpleNamespace(output_text=json.dumps(payload))

    monkeypatch.setattr(
        service,
        "get_settings",
        lambda: _make_settings(effective_llm_provider="gemini", gemini_api_key="AIzaFakeKey"),
    )
    monkeypatch.setattr(
        service,
        "_build_gemini_client",
        lambda _s: types.SimpleNamespace(interactions=_FakeInteractions()),
    )
    spec_ai = service.generate_diagram_spec(topic="Mitose", subject="SVT")
    assert spec_ai["is_simulated"] is False
    assert [layer["id"] for layer in spec_ai["layers"]] == ["overview", "mechanism", "synthesis"]
    assert spec_ai["layers"][1]["node_ids"] == ["n2", "n3"]

    # PhET catalog unit & API checks
    assert len(service.PHET_FR_CATALOG) == 10
    for sim in service.PHET_FR_CATALOG:
        assert sim["embed_url"] == f"https://phet.colorado.edu/sims/html/{sim['slug']}/latest/{sim['slug']}_fr.html"
        assert sim["page_url"] == f"https://phet.colorado.edu/fr/simulation/{sim['slug']}"
        assert sim["license"] == "CC BY-NC 4.0"

    assert len(service.search_phet_simulations(q="echelle")) == 1
    assert service.search_phet_simulations(q="echelle")[0]["slug"] == "ph-scale"
    assert len(service.search_phet_simulations(subject="Chimie")) == 4

    client = TestClient(app)
    assert client.get("/api/v1/diagrams/phet-catalog").status_code == 401

    @contextmanager
    def _fake_tx(**kwargs):
        yield object()

    app.dependency_overrides[require_active_user] = lambda: AuthPrincipal(
        user_id=str(uuid.uuid4()),
        email="phet-user@test.cm",
        platform_role="learner",
        email_verified=True,
        active_org_id=None,
        requires_guardian_consent=False,
        account_status="active",
    )
    monkeypatch.setattr(media_routes, "db_transaction", _fake_tx)
    monkeypatch.setattr(media_routes, "check_minor_ai_access", lambda _c, _u: None)
    monkeypatch.setattr(service, "get_settings", lambda: _make_settings())

    try:
        cat_all = client.get("/api/v1/diagrams/phet-catalog")
        assert cat_all.status_code == 200
        body_all = cat_all.json()
        assert len(body_all["items"]) == 10
        assert "CC BY-NC 4.0" in body_all["license_notice"]
        assert "University of Colorado Boulder" in body_all["license_notice"]
        assert "phet-partnerships@colorado.edu" in body_all["commercial_note"]

        cat_filtered = client.get("/api/v1/diagrams/phet-catalog?q=quadratique&subject=Mathematiques")
        assert cat_filtered.status_code == 200
        assert [it["slug"] for it in cat_filtered.json()["items"]] == ["graphing-quadratics"]

        # Backward compatibility + layers on POST /api/v1/diagrams/generate
        diag_res = client.post(
            "/api/v1/diagrams/generate",
            json={"topic": "Loi d'Ohm", "subject": "Physique"},
        )
        assert diag_res.status_code == 200
        diag_body = diag_res.json()
        assert len(diag_body["layers"]) == 3
        assert diag_body["layers"][0]["id"] == "overview"
    finally:
        app.dependency_overrides.clear()
