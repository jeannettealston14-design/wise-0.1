"""Tests for WISE Lot C: Official Exam Bank, Draft Auto-Save, Anti-Cheat Grading & Error Notebook."""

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


def test_starter_exam_bank_catalog_and_router_registration_unit():
    from app.exam_bank.seed import STARTER_EXAM_PAPERS
    from app.main import app

    assert len(STARTER_EXAM_PAPERS) == 4
    by_type = {p["exam_type"]: p for p in STARTER_EXAM_PAPERS}
    assert "bac" in by_type
    assert "concours" in by_type
    assert "probatoire" in by_type

    bac_papers = [p for p in STARTER_EXAM_PAPERS if p["exam_type"] == "bac"]
    assert len(bac_papers) == 2
    for bp in bac_papers:
        assert bp["exam_mode"] == "concours"
        assert [q["question_code"] for q in bp["questions"]] == ["q1", "q2", "q3", "q4"]
        assert all(q["question_type"] == "single_choice" for q in bp["questions"])
        assert all(len(q["choices"]) == 4 and q["correct_answer"] in {"A", "B", "C", "D"} for q in bp["questions"])

    polytech = next(p for p in STARTER_EXAM_PAPERS if p["exam_type"] == "concours")
    assert polytech["duration_minutes"] == 90
    assert len(polytech["questions"]) == 4

    probatoire = next(p for p in STARTER_EXAM_PAPERS if p["exam_type"] == "probatoire")
    assert probatoire["exam_mode"] == "apc"
    assert len(probatoire["questions"]) == 2
    assert all(q["question_type"] == "open_apc" for q in probatoire["questions"])

    openapi_paths = set(app.openapi()["paths"].keys())
    assert "/api/v1/exam-bank/papers" in openapi_paths
    assert "/api/v1/exam-bank/papers/{paper_id}" in openapi_paths
    assert "/api/v1/compositions/{composition_id}/draft" in openapi_paths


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
def test_lot_c_exam_bank_anticheat_draft_deadline_errors_and_rbac_e2e():
    from fastapi.testclient import TestClient
    from app.core.db import db_transaction
    from app.exam_bank.seed import ensure_starter_exam_bank_seeded
    from app.main import app

    client = TestClient(app)
    sfx = uuid.uuid4().hex[:8]
    uid_learner, hdr_learner = _register_and_login(client, f"lc-l1-{sfx}@test.cm", role="learner")
    _, hdr_other = _register_and_login(client, f"lc-l2-{sfx}@test.cm", role="learner")
    _, hdr_teacher = _register_and_login(client, f"lc-t1-{sfx}@test.cm", role="teacher")
    _, hdr_pending = _register_and_login(client, f"lc-p1-{sfx}@test.cm", role="learner", verify=False)

    # Pending account blocked
    assert client.get("/api/v1/exam-bank/papers", headers=hdr_pending).status_code == 403

    # 1. GET /exam-bank/papers auto-seeds 4 starter papers & supports filters
    list_res = client.get("/api/v1/exam-bank/papers", headers=hdr_learner)
    assert list_res.status_code == 200
    all_items = list_res.json()["items"]
    starter_titles = {
        "Baccalauréat D — SVT (Méiose, Génétique & Immunologie)",
        "Baccalauréat C/D — Physique-Chimie (Titrage & Cinématique)",
        "Concours Polytechnique — Mathématiques (Analyse & Algèbre)",
        "Probatoire D — Épreuve APC SVT & Raisonnement scientifique",
    }
    assert starter_titles.issubset({item["title"] for item in all_items})
    assert ensure_starter_exam_bank_seeded() == 0

    bac_res = client.get("/api/v1/exam-bank/papers?exam_type=bac", headers=hdr_learner)
    assert bac_res.status_code == 200
    bac_items = bac_res.json()["items"]
    assert len(bac_items) >= 2
    assert all(p["exam_type"] == "bac" for p in bac_items)

    search_res = client.get("/api/v1/exam-bank/papers?q=Polytechnique", headers=hdr_learner)
    assert search_res.status_code == 200
    assert any("Polytechnique" in p["title"] for p in search_res.json()["items"])

    prob_res = client.get(
        "/api/v1/exam-bank/papers?series=D&education_level=Première&subject=SVT&exam_year=2024",
        headers=hdr_learner,
    )
    assert prob_res.status_code == 200
    assert any(p["exam_type"] == "probatoire" for p in prob_res.json()["items"])

    assert client.get(f"/api/v1/exam-bank/papers/{uuid.uuid4()}", headers=hdr_learner).status_code == 404
    assert (
        client.post(
            "/api/v1/assessments/concours",
            headers=hdr_learner,
            json={"paper_id": str(uuid.uuid4())},
        ).status_code
        == 404
    )

    bac_svt = next(p for p in bac_items if "Méiose" in p["title"])
    bac_svt_id = bac_svt["id"]
    assert bac_svt["question_count"] == 4

    # 2. Detail endpoint NEVER exposes correct_answer or explanation_md
    detail_res = client.get(f"/api/v1/exam-bank/papers/{bac_svt_id}", headers=hdr_learner)
    assert detail_res.status_code == 200
    detail_json = detail_res.json()
    assert len(detail_json["questions"]) == 4
    assert "correct_answer" not in detail_res.text
    assert "explanation_md" not in detail_res.text
    for q in detail_json["questions"]:
        assert "correct_answer" not in q
        assert "explanation_md" not in q

    # 3. Create a course for learner to test automatic Error Notebook capture
    course_res = client.post(
        "/api/v1/courses",
        headers=hdr_learner,
        json={
            "title": "SVT Terminale D",
            "subject": "SVT",
            "education_level": "Terminale",
            "visibility": "private",
        },
    )
    assert course_res.status_code == 201
    course_id = course_res.json()["id"]

    # 4. Create timed Concours composition linked to paper_id + course_id
    comp_res = client.post(
        "/api/v1/assessments/concours",
        headers=hdr_learner,
        json={"paper_id": bac_svt_id, "course_id": course_id},
    )
    assert comp_res.status_code == 201
    comp_data = comp_res.json()
    comp_id = comp_data["id"]
    assert comp_data["paper_id"] == bac_svt_id
    assert comp_data["course_id"] == course_id
    assert comp_data["draft_answers"] == {}
    assert comp_data["status"] == "in_progress"

    # Cross-user RLS check on draft & detail
    assert (
        client.patch(
            f"/api/v1/compositions/{comp_id}/draft",
            headers=hdr_other,
            json={"draft_answers": {"q1": "A"}},
        ).status_code
        == 404
    )

    # 5. Draft auto-save and retrieval via GET /compositions/{id} & GET /compositions
    draft_res = client.patch(
        f"/api/v1/compositions/{comp_id}/draft",
        headers=hdr_learner,
        json={"draft_answers": {"q1": "A", "q2": "A"}},
    )
    assert draft_res.status_code == 200
    assert draft_res.json()["draft_answers"] == {"q1": "A", "q2": "A"}

    get_comp = client.get(f"/api/v1/compositions/{comp_id}", headers=hdr_learner)
    assert get_comp.status_code == 200
    assert get_comp.json()["paper_id"] == bac_svt_id
    assert get_comp.json()["draft_answers"] == {"q1": "A", "q2": "A"}

    list_comp = client.get("/api/v1/compositions", headers=hdr_learner)
    assert list_comp.status_code == 200
    assert any(c["id"] == comp_id and c["paper_id"] == bac_svt_id for c in list_comp.json()["items"])

    # 6. Anti-cheat submit: client sends FAKE answer_key AND fake apc_criteria_scores!
    # Real DB keys for Bac D SVT: q1=A, q2=B, q3=C, q4=D.
    # Answers: q1=A (+1), q2=A (wrong, -0.25), q3=C (+1), q4="" (blank, 0) => 1.75
    submit_res = client.post(
        f"/api/v1/compositions/{comp_id}/submit",
        headers=hdr_learner,
        json={
            "answers": {"q1": "A", "q2": "A", "q3": "C", "q4": ""},
            "answer_key": {"q1": "A", "q2": "A", "q3": "C", "q4": ""},
            "apc_criteria_scores": {"pertinence": 5.0, "correction": 5.0, "coherence": 5.0, "perfectionnement": 5.0},
        },
    )
    assert submit_res.status_code == 200
    sub_json = submit_res.json()
    assert sub_json["status"] == "graded"
    assert sub_json["indicative_score"] == 1.75
    assert sub_json["details"]["correct_count"] == 2
    assert sub_json["details"]["wrong_count"] == 1
    assert sub_json["details"]["blank_count"] == 1

    # Draft cannot be modified after grading (409)
    assert (
        client.patch(
            f"/api/v1/compositions/{comp_id}/draft",
            headers=hdr_learner,
            json={"draft_answers": {"q1": "B"}},
        ).status_code
        == 409
    )

    # 7. Automatic Error Notebook capture for wrong non-blank answer (q2 only)
    err_res = client.get(f"/api/v1/errors?course_id={course_id}&status=open", headers=hdr_learner)
    assert err_res.status_code == 200
    errors = err_res.json()["items"]
    assert len(errors) == 1
    assert errors[0]["fingerprint"] == f"exam_bank:{bac_svt_id}:q2"
    assert errors[0]["status"] == "open"
    assert "q2" in (errors[0]["error_summary"] or "")

    # 8. Submit WITHOUT answer_key using auto-saved draft_answers fallback
    comp2_res = client.post(
        "/api/v1/compositions",
        headers=hdr_learner,
        json={"paper_id": bac_svt_id},
    )
    assert comp2_res.status_code == 201
    comp2_id = comp2_res.json()["id"]
    assert comp2_res.json()["exam_mode"] == "concours"
    assert (
        client.patch(
            f"/api/v1/compositions/{comp2_id}/draft",
            headers=hdr_learner,
            json={"draft_answers": {"q1": "A", "q2": "B", "q3": "C", "q4": "D"}},
        ).status_code
        == 200
    )
    comp2_submit = client.post(f"/api/v1/compositions/{comp2_id}/submit", headers=hdr_learner, json={})
    assert comp2_submit.status_code == 200
    assert comp2_submit.json()["indicative_score"] == 4.0
    assert comp2_submit.json()["details"]["correct_count"] == 4

    # 9. Expired deadline rejects both /draft and /submit with 409
    late_draft = client.post("/api/v1/assessments/concours", headers=hdr_learner, json={"paper_id": bac_svt_id})
    late_sub = client.post("/api/v1/assessments/concours", headers=hdr_learner, json={"paper_id": bac_svt_id})
    assert late_draft.status_code == 201 and late_sub.status_code == 201
    late_draft_id = late_draft.json()["id"]
    late_sub_id = late_sub.json()["id"]
    past = datetime.now(timezone.utc) - timedelta(minutes=3)
    with db_transaction(role="app_worker") as conn_w:
        with conn_w.cursor() as cur_w:
            cur_w.execute(
                "UPDATE exam_compositions SET deadline_at = %s WHERE id IN (%s::uuid, %s::uuid) AND user_id = %s::uuid",
                (past, late_draft_id, late_sub_id, uid_learner),
            )
    assert (
        client.patch(
            f"/api/v1/compositions/{late_draft_id}/draft",
            headers=hdr_learner,
            json={"draft_answers": {"q1": "A"}},
        ).status_code
        == 409
    )
    assert client.post(f"/api/v1/compositions/{late_sub_id}/submit", headers=hdr_learner, json={}).status_code == 409

    # 10. RBAC on POST /exam-bank/papers: learner -> 403, teacher -> 201
    paper_payload = {
        "title": f"BEPC Blanc Mathématiques {sfx}",
        "exam_type": "bepc",
        "series": "Tronc commun",
        "subject": "Mathématiques",
        "education_level": "3ème",
        "exam_year": 2025,
        "duration_minutes": 45,
        "exam_mode": "concours",
        "visibility": "public",
        "questions": [
            {
                "question_code": "q1",
                "prompt_md": "Résoudre 3x - 9 = 0.",
                "question_type": "single_choice",
                "choices_json": [{"key": "A", "label": "x = 3"}, {"key": "B", "label": "x = -3"}],
                "correct_answer": "A",
                "explanation_md": "3x = 9 donne x = 3.",
            },
            {
                "question_code": "q2",
                "prompt_md": "Calculer √49.",
                "question_type": "single_choice",
                "choices_json": [{"key": "A", "label": "6"}, {"key": "B", "label": "7"}],
                "correct_answer": "B",
                "explanation_md": "7 × 7 = 49.",
            },
        ],
    }
    assert client.post("/api/v1/exam-bank/papers", headers=hdr_learner, json=paper_payload).status_code == 403

    # Private teacher paper is hidden from learner by RLS
    private_payload = {**paper_payload, "title": f"Sujet Privé Prof {sfx}", "visibility": "private"}
    priv_res = client.post("/api/v1/exam-bank/papers", headers=hdr_teacher, json=private_payload)
    assert priv_res.status_code == 201
    priv_id = priv_res.json()["id"]
    assert client.get(f"/api/v1/exam-bank/papers/{priv_id}", headers=hdr_learner).status_code == 404
    assert client.get(f"/api/v1/exam-bank/papers/{priv_id}", headers=hdr_teacher).status_code == 200

    created_paper = client.post("/api/v1/exam-bank/papers", headers=hdr_teacher, json=paper_payload)
    assert created_paper.status_code == 201
    assert "correct_answer" not in created_paper.text
    assert "explanation_md" not in created_paper.text
    created_paper_id = created_paper.json()["id"]

    # Learner takes teacher's custom paper using question UUID keys (UI format) and gets graded strictly from DB keys
    t_detail = client.get(f"/api/v1/exam-bank/papers/{created_paper_id}", headers=hdr_learner)
    assert t_detail.status_code == 200
    t_q_by_code = {q["question_code"]: q["id"] for q in t_detail.json()["questions"]}

    l_comp = client.post(
        "/api/v1/assessments/concours",
        headers=hdr_learner,
        json={"paper_id": created_paper_id},
    )
    assert l_comp.status_code == 201
    l_sub = client.post(
        f"/api/v1/compositions/{l_comp.json()['id']}/submit",
        headers=hdr_learner,
        json={"answers": {t_q_by_code["q1"]: "A", t_q_by_code["q2"]: "A"}},
    )
    assert l_sub.status_code == 200
    assert l_sub.json()["indicative_score"] == 0.75
