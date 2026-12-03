"""ISO v2.5.1 Security, RLS, OOXML/Upload Streaming & GDPR Hardening Test Suite."""

from __future__ import annotations

import io
import os
import sys
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

try:
    import psycopg
except ImportError:
    psycopg = None

PG_AVAILABLE = bool(psycopg and os.getenv("RUN_POSTGRES_TESTS") == "1")
skip_no_pg = pytest.mark.skipif(
    not PG_AVAILABLE,
    reason="Requiert PostgreSQL 16+ actif avec RUN_POSTGRES_TESTS=1.",
)

VALID_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\x0dIHDR" + b"\x00" * 16


def _clear_settings_cache() -> None:
    from app.core.config import get_settings

    get_settings.cache_clear()


# ---------------------------------------------------------------------------
# 1. Config v2.5.1 defaults & production security guards
# ---------------------------------------------------------------------------
def test_config_v2_5_1_defaults_and_production_security_hardening(monkeypatch):
    from app.core.config import Settings

    for key in ("COMMERCIAL_MODE", "ENABLE_PHET_CATALOG"):
        monkeypatch.delenv(key, raising=False)

    s_def = Settings(_env_file=None)
    assert s_def.app_version == "2.5.1"
    assert s_def.commercial_mode is False
    assert s_def.enable_phet_catalog is True

    monkeypatch.setenv("COMMERCIAL_MODE", "true")
    monkeypatch.setenv("ENABLE_PHET_CATALOG", "false")
    s_env = Settings(_env_file=None)
    assert s_env.commercial_mode is True
    assert s_env.enable_phet_catalog is False

    base_prod_kwargs: Dict[str, Any] = {
        "_env_file": None,
        "app_env": "production",
        "jwt_secret_key": "prod-secret-key-very-strong-and-at-least-64-chars-long-1234567890",
        "database_url": "postgresql://app_runtime:strong_pass@db:5432/prod",
        "database_worker_url": "postgresql://app_worker:strong_pass@db:5432/prod",
        "database_admin_url": "postgresql://app_admin:strong_pass@db:5432/prod",
        "metrics_auth_token": "strong-metrics-token-12345",
        "antivirus_mode": "clamav",
        "storage_backend": "s3",
        "s3_access_key_id": "prod-s3-key",
        "s3_secret_access_key": "prod-s3-secret",
        "llm_provider": "auto",
        "gemini_api_key": "AIzaSyValidProdKey123456",
        "db_use_set_local_role": False,
        "smtp_host": "smtp.example.org",
        "cors_origins": "https://app.example.org",
        "trusted_proxies": "10.0.0.1",
    }

    # Valid production settings pass without error
    Settings(**base_prod_kwargs).validate_production_security()

    # Reject effective mock-pedagogical-v2 (auto without API keys)
    with pytest.raises(RuntimeError, match="LLM_PROVIDER"):
        Settings(**{**base_prod_kwargs, "gemini_api_key": "", "openai_api_key": ""}).validate_production_security()

    # Reject db_use_set_local_role=True
    with pytest.raises(RuntimeError, match="DB_USE_SET_LOCAL_ROLE"):
        Settings(**{**base_prod_kwargs, "db_use_set_local_role": True}).validate_production_security()

    # Reject minioadmin S3 access key
    with pytest.raises(RuntimeError, match="S3_ACCESS_KEY_ID"):
        Settings(**{**base_prod_kwargs, "s3_access_key_id": "minioadmin"}).validate_production_security()

    # Reject empty SMTP_HOST
    with pytest.raises(RuntimeError, match="SMTP_HOST"):
        Settings(**{**base_prod_kwargs, "smtp_host": "   "}).validate_production_security()

    # Reject wildcard '*' in TRUSTED_PROXIES
    with pytest.raises(RuntimeError, match="TRUSTED_PROXIES"):
        Settings(**{**base_prod_kwargs, "trusted_proxies": "10.0.0.1, *"}).validate_production_security()


# ---------------------------------------------------------------------------
# 2. Identity X-Org-Id strict validation (400 / 403 / 200)
# ---------------------------------------------------------------------------
def test_identity_x_org_id_validation_400_and_403(monkeypatch):
    from fastapi.testclient import TestClient
    from app.core.security import create_access_token
    from app.identity import deps as identity_deps
    from app.main import app
    from app.resources import routes as resources_routes

    uid = str(uuid.uuid4())
    org_member = str(uuid.uuid4())
    org_outsider = str(uuid.uuid4())
    raise_on_org_check = {"flag": False}

    class _FakeCursor:
        def __init__(self) -> None:
            self._row: Any = None
            self._rows: List[Any] = []

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def execute(self, sql: str, params: Any = None) -> None:
            if "FROM users u" in sql:
                self._row = {
                    "id": uid,
                    "email": "user@test.cm",
                    "status": "active",
                    "email_verified_at": datetime.now(timezone.utc),
                    "platform_role": "learner",
                    "requires_guardian_consent": False,
                }
            elif "FROM organization_memberships" in sql:
                if raise_on_org_check["flag"]:
                    raise RuntimeError("DB membership failure")
                req_org = params[1] if params and len(params) > 1 else None
                self._row = {"organization_id": org_member} if req_org == org_member else None
            else:
                self._rows = []

        def fetchone(self):
            return self._row

        def fetchall(self):
            return self._rows

    class _FakeConn:
        def cursor(self):
            return _FakeCursor()

    @contextmanager
    def _fake_db_tx(**_kwargs):
        yield _FakeConn()

    monkeypatch.setattr(identity_deps, "db_transaction", _fake_db_tx)
    monkeypatch.setattr(resources_routes, "db_transaction", _fake_db_tx)

    tok = create_access_token(user_id=uid, email="user@test.cm", platform_role="learner")
    client = TestClient(app)

    # Invalid X-Org-Id -> 400
    r_bad = client.get(
        "/api/v1/resources",
        headers={"Authorization": f"Bearer {tok}", "X-Org-Id": "not-a-uuid"},
    )
    assert r_bad.status_code == 400

    # Valid UUID but user is not an active member -> 403
    r_non_member = client.get(
        "/api/v1/resources",
        headers={"Authorization": f"Bearer {tok}", "X-Org-Id": org_outsider},
    )
    assert r_non_member.status_code == 403

    # DB error during membership check -> 403 (fail-closed)
    raise_on_org_check["flag"] = True
    r_err = client.get(
        "/api/v1/resources",
        headers={"Authorization": f"Bearer {tok}", "X-Org-Id": org_member},
    )
    assert r_err.status_code == 403
    raise_on_org_check["flag"] = False

    # Valid UUID and active member -> 200
    r_ok = client.get(
        "/api/v1/resources",
        headers={"Authorization": f"Bearer {tok}", "X-Org-Id": org_member},
    )
    assert r_ok.status_code == 200


# ---------------------------------------------------------------------------
# 3. Live Voice ws_ticket atomic consumption (memory lock + Redis GETDEL)
# ---------------------------------------------------------------------------
def test_live_voice_ws_ticket_atomic_memory_and_redis(monkeypatch):
    import threading
    from app.live_voice import routes as lv_routes
    from app.live_voice.service import create_live_session_state

    # A. Concurrent in-memory consumption under _session_lock
    lv_routes._SESSIONS.clear()
    monkeypatch.setattr(
        lv_routes,
        "get_limiter",
        lambda: type("_L", (), {"_get_redis": staticmethod(lambda: None)})(),
    )
    state = create_live_session_state(user_id=str(uuid.uuid4()))
    ticket = state.ws_ticket
    assert ticket

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(
            pool.map(
                lambda _i: lv_routes._consume_session_ws_ticket(state.session_id, state, ticket),
                range(8),
            )
        )
    assert results.count(True) == 1
    assert results.count(False) == 7

    # B. Multi-worker Redis GETDEL atomic consumption
    class _AtomicMockRedis:
        def __init__(self) -> None:
            self._lock = threading.Lock()
            self.kv: Dict[str, str] = {}
            self.getdel_calls = 0

        def set(self, key: str, val: str, ex: int = 60) -> None:
            with self._lock:
                self.kv[key] = val

        def get(self, key: str) -> Optional[str]:
            with self._lock:
                return self.kv.get(key)

        def getdel(self, key: str) -> Optional[str]:
            with self._lock:
                self.getdel_calls += 1
                return self.kv.pop(key, None)

        def delete(self, *keys: str) -> None:
            with self._lock:
                for k in keys:
                    self.kv.pop(k, None)

    mock_redis = _AtomicMockRedis()
    monkeypatch.setattr(
        lv_routes,
        "get_limiter",
        lambda: type("_L", (), {"_get_redis": staticmethod(lambda: mock_redis)})(),
    )
    state2 = create_live_session_state(user_id=str(uuid.uuid4()))
    t2 = state2.ws_ticket
    lv_routes._save_session(state2)

    # Simulate second worker restoring session from Redis (local memory cleared)
    lv_routes._SESSIONS.pop(state2.session_id, None)
    restored = lv_routes._get_session(state2.session_id)
    assert restored is not None

    assert lv_routes._consume_session_ws_ticket(state2.session_id, restored, t2) is True
    assert lv_routes._consume_session_ws_ticket(state2.session_id, restored, t2) is False
    assert mock_redis.getdel_calls >= 2


# ---------------------------------------------------------------------------
# 4. OOXML Zip-Bomb bounds: 30 MiB XML cap, per-entry > 1 MiB ratio, spoofed file_size
# ---------------------------------------------------------------------------
def test_ooxml_zip_bounds_30mb_xml_per_entry_ratio_and_spoofed_file_size():
    from app.document_analyst.extractor import (
        _MAX_ZIP_XML_BYTES,
        ResourceValidationError,
        _extract_xlsx_p1,
        validate_ooxml_zip_bounds,
    )

    assert _MAX_ZIP_XML_BYTES == 30 * 1024 * 1024

    # A. Per-entry compression ratio (> 100x on > 1 MiB, even when total < 10 MiB)
    bio_entry = io.BytesIO()
    with zipfile.ZipFile(bio_entry, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.writestr("word/document.xml", b"A" * (2 * 1024 * 1024))
    bio_entry.seek(0)
    with zipfile.ZipFile(bio_entry, "r") as zf:
        with pytest.raises(ResourceValidationError, match="Zip-Bomb"):
            validate_ooxml_zip_bounds(zf)

    # B. Cumulative XML/RELS cap enforcement
    bio_xml = io.BytesIO()
    with zipfile.ZipFile(bio_xml, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("word/document.xml", b"<doc>" + b"x" * 1000 + b"</doc>")
        zf.writestr("word/_rels/document.xml.rels", b"<rels>" + b"y" * 1000 + b"</rels>")
    bio_xml.seek(0)
    with zipfile.ZipFile(bio_xml, "r") as zf:
        with pytest.raises(ResourceValidationError, match="Zip-Bomb"):
            validate_ooxml_zip_bounds(zf, max_xml_bytes=1500)

    # C. Spoofed info.file_size (header claims 10 bytes while entry decompresses to 2 MiB)
    bio_spoof = io.BytesIO()
    with zipfile.ZipFile(bio_spoof, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.writestr("xl/workbook.xml", b"<workbook><sheets/></workbook>")
        zf.writestr("xl/sharedStrings.xml", b"0" * (2 * 1024 * 1024))
    bio_spoof.seek(0)
    with zipfile.ZipFile(bio_spoof, "r") as zf:
        info = zf.getinfo("xl/sharedStrings.xml")
        info.file_size = 10  # Falsified header size
        with pytest.raises(ResourceValidationError, match="Zip-Bomb"):
            validate_ooxml_zip_bounds(zf)

    # D. _extract_xlsx_p1 enforces bounded XML reading
    bio_xlsx = io.BytesIO()
    with zipfile.ZipFile(bio_xlsx, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.writestr("xl/workbook.xml", b"<workbook/>")
        zf.writestr("xl/sharedStrings.xml", b"0" * (2 * 1024 * 1024))
    with pytest.raises(ResourceValidationError, match="Zip-Bomb"):
        _extract_xlsx_p1(bio_xlsx.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


# ---------------------------------------------------------------------------
# 5. Compositions hardening: paper lock, APC learner status='submitted', bounds
# ---------------------------------------------------------------------------
def test_compositions_hardening_unit(monkeypatch):
    from fastapi.testclient import TestClient
    from app.compositions import routes as comp_routes
    from app.identity.deps import AuthPrincipal, require_active_user
    from app.main import app

    learner_principal = AuthPrincipal(
        user_id=str(uuid.uuid4()),
        email="learner@test.cm",
        platform_role="learner",
        email_verified=True,
        active_org_id=None,
        requires_guardian_consent=False,
    )

    app.dependency_overrides[require_active_user] = lambda: learner_principal
    client = TestClient(app)
    try:
        comp_id = str(uuid.uuid4())
        paper_id = str(uuid.uuid4())

        # A. Bounds: > 200 draft_answers, > 200 answers, invalid ocr_confidence, > 20000 ocr_text
        too_many = {f"q{i}": "A" for i in range(201)}
        assert (
            client.patch(f"/api/v1/compositions/{comp_id}/draft", json={"draft_answers": too_many}).status_code
            == 422
        )
        assert (
            client.post(f"/api/v1/compositions/{comp_id}/submit", json={"answers": too_many}).status_code
            == 422
        )
        assert (
            client.post(
                f"/api/v1/compositions/{comp_id}/pages",
                data={"page_index": "1", "ocr_confidence": "1.2"},
                files={"file": ("p1.png", VALID_PNG, "image/png")},
            ).status_code
            == 422
        )
        assert (
            client.post(
                f"/api/v1/compositions/{comp_id}/pages",
                data={"page_index": "1", "ocr_confidence": "-0.1"},
                files={"file": ("p1.png", VALID_PNG, "image/png")},
            ).status_code
            == 422
        )
        assert (
            client.post(
                f"/api/v1/compositions/{comp_id}/pages",
                data={"page_index": "1", "ocr_text": "x" * 20001},
                files={"file": ("p1.png", VALID_PNG, "image/png")},
            ).status_code
            == 422
        )

        # B. _create_exam_composition always enforces paper duration, mode & scoring_policy
        captured_insert: Dict[str, Any] = {}

        class _CreateCur:
            def __init__(self) -> None:
                self._row: Any = None

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def execute(self, sql: str, params: Any = None) -> None:
                if "FROM exam_bank_papers" in sql:
                    self._row = {
                        "id": paper_id,
                        "duration_minutes": 90,
                        "exam_mode": "concours",
                        "scoring_policy_json": {"correct": 1.0, "wrong": -0.25, "blank": 0.0},
                        "course_id": None,
                    }
                elif "INSERT INTO exam_compositions" in sql:
                    captured_insert["params"] = params
                    started_at = params[6]
                    deadline_at = params[7]
                    self._row = {
                        "id": comp_id,
                        "organization_id": None,
                        "course_id": None,
                        "paper_id": paper_id,
                        "exam_mode": params[4],
                        "scoring_policy_json": {"correct": 1.0, "wrong": -0.25, "blank": 0.0},
                        "draft_answers_json": {},
                        "started_at": started_at,
                        "deadline_at": deadline_at,
                        "status": "in_progress",
                    }

            def fetchone(self):
                return self._row

        @contextmanager
        def _fake_create_tx(**_kwargs):
            yield type("_Conn", (), {"cursor": staticmethod(lambda: _CreateCur())})()

        monkeypatch.setattr(comp_routes, "db_transaction", _fake_create_tx)
        monkeypatch.setattr(comp_routes, "check_minor_ai_access", lambda *_a, **_kw: None)

        res_create = client.post(
            "/api/v1/compositions",
            json={
                "paper_id": paper_id,
                "exam_mode": "standard",
                "duration_minutes": 360,
                "scoring_policy": {"correct": 20.0, "wrong": 0.0, "blank": 5.0},
            },
        )
        assert res_create.status_code == 201
        c_json = res_create.json()
        assert c_json["exam_mode"] == "concours"
        assert c_json["scoring_policy"] == {"correct": 1.0, "wrong": -0.25, "blank": 0.0}
        started = datetime.fromisoformat(c_json["started_at"])
        deadline = datetime.fromisoformat(c_json["deadline_at"])
        assert round((deadline - started).total_seconds() / 60.0) == 90

        # C. submit_composition: paper_id + exam_mode != apc ignores apc_criteria_scores & answer_key;
        #    paper_id + exam_mode == apc for learner keeps status='submitted'
        submit_state: Dict[str, Any] = {"mode": "concours", "updated_status": None}

        class _SubmitCur:
            def __init__(self) -> None:
                self._row: Any = None
                self._rows: List[Any] = []
                self.rowcount = 1

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def execute(self, sql: str, params: Any = None) -> None:
                if "FROM exam_compositions" in sql and "SELECT" in sql:
                    self._row = {
                        "id": comp_id,
                        "organization_id": None,
                        "course_id": None,
                        "paper_id": paper_id,
                        "exam_mode": submit_state["mode"],
                        "scoring_policy_json": {"correct": 1.0, "wrong": -0.25, "blank": 0.0},
                        "draft_answers_json": {},
                        "deadline_at": None,
                        "status": "in_progress",
                    }
                elif "FROM composition_submission_pages" in sql:
                    self._rows = [{"ocr_confidence": 0.95}]
                elif "FROM exam_bank_questions" in sql:
                    self._rows = [
                        {
                            "id": str(uuid.uuid4()),
                            "question_code": "q1",
                            "prompt_md": "Q1",
                            "correct_answer": "A",
                            "explanation_md": "A",
                        }
                    ]
                elif "UPDATE exam_compositions" in sql and "SET status = %s" in sql:
                    submit_state["updated_status"] = params[0]
                    self._row = {
                        "status": params[0],
                        "indicative_score": params[2],
                        "needs_human_review": params[3],
                        "apc_rubric_json": {"mock": True},
                    }

            def fetchone(self):
                return self._row

            def fetchall(self):
                return self._rows

        @contextmanager
        def _fake_submit_tx(**_kwargs):
            yield type("_Conn", (), {"cursor": staticmethod(lambda: _SubmitCur())})()

        monkeypatch.setattr(comp_routes, "db_transaction", _fake_submit_tx)

        # Case 1: paper_id + concours ignores client answer_key ("B") and apc_criteria_scores
        submit_state["mode"] = "concours"
        r_conc = client.post(
            f"/api/v1/compositions/{comp_id}/submit",
            json={
                "answers": {"q1": "B"},
                "answer_key": {"q1": "B"},
                "apc_criteria_scores": {"pertinence": 5.0, "correction": 5.0, "coherence": 5.0, "perfectionnement": 5.0},
            },
        )
        assert r_conc.status_code == 200
        assert r_conc.json()["indicative_score"] == -0.25
        assert submit_state["updated_status"] == "graded"

        # Case 2: paper_id + apc + learner -> status='submitted', indicative=True, needs_human_review=True
        submit_state["mode"] = "apc"
        r_apc = client.post(
            f"/api/v1/compositions/{comp_id}/submit",
            json={
                "apc_criteria_scores": {"pertinence": 4.0, "correction": 4.0, "coherence": 4.0, "perfectionnement": 4.0},
            },
        )
        assert r_apc.status_code == 200
        apc_body = r_apc.json()
        assert apc_body["status"] == "submitted"
        assert apc_body["indicative"] is True
        assert apc_body["needs_human_review"] is True
        assert submit_state["updated_status"] == "submitted"
    finally:
        app.dependency_overrides.pop(require_active_user, None)


# ---------------------------------------------------------------------------
# 6. Resources hardening: UUID/JSON/authz before storage, SpooledTemporaryFile,
#    cleanup on DB failure, RFC 5987 Content-Disposition & StreamingResponse
# ---------------------------------------------------------------------------
def test_resources_hardening_unit(monkeypatch):
    from fastapi.testclient import TestClient
    from app.core.security import create_signed_download_token
    from app.identity.deps import AuthPrincipal, get_current_user, require_verified_user
    from app.main import app
    from app.resources import routes as res_routes

    uid = str(uuid.uuid4())
    course_id = str(uuid.uuid4())
    module_id = str(uuid.uuid4())
    principal = AuthPrincipal(
        user_id=uid,
        email="user@test.cm",
        platform_role="learner",
        email_verified=True,
        active_org_id=None,
        requires_guardian_consent=False,
    )
    app.dependency_overrides[require_verified_user] = lambda: principal
    app.dependency_overrides[get_current_user] = lambda: principal

    put_calls: List[str] = []
    deleted_calls: List[str] = []
    inserted_lr_params: List[Any] = []
    db_state: Dict[str, Any] = {"is_member": True, "is_editor": False, "owner_id": str(uuid.uuid4()), "fail_insert": False}

    class _FakeStorage:
        def __init__(self) -> None:
            self.blobs: Dict[str, bytes] = {}

        def put_bytes(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
            put_calls.append(key)
            self.blobs[key] = data
            return key

        def delete_bytes(self, key: str) -> bool:
            deleted_calls.append(key)
            self.blobs.pop(key, None)
            return True

        def get_bytes(self, key: str) -> bytes:
            return self.blobs[key]

    fake_storage = _FakeStorage()

    class _ResCur:
        def __init__(self) -> None:
            self._row: Any = None

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def execute(self, sql: str, params: Any = None) -> None:
            if "FROM courses c" in sql:
                self._row = {
                    "id": course_id,
                    "owner_user_id": db_state["owner_id"],
                    "is_member": db_state["is_member"],
                    "is_course_editor": db_state["is_editor"],
                }
            elif "FROM learning_resources" in sql and "SELECT id, owner_user_id" in sql:
                self._row = {"id": params[0], "owner_user_id": uid}
            elif "MAX(version_no)" in sql:
                self._row = {"next_v": 2}
            elif "INSERT INTO learning_resources" in sql:
                inserted_lr_params.append(params)
            elif "INSERT INTO resource_versions" in sql:
                if db_state["fail_insert"]:
                    raise RuntimeError("Simulated DB insert error")
            elif "INSERT INTO processing_jobs" in sql:
                self._row = {"id": str(uuid.uuid4())}
            elif "FROM learning_resources lr" in sql and "LEFT JOIN resource_versions" in sql:
                self._row = {
                    "fallback_key": "k/test.bin",
                    "fallback_name": 'evil";\r\nname.txt',
                    "fallback_mime": "text/plain",
                    "storage_key": "k/test.bin",
                    "original_filename": 'résumé;\r\n"final".txt',
                    "mime_type": "text/plain",
                }

        def fetchone(self):
            return self._row

    @contextmanager
    def _fake_res_tx(**_kwargs):
        yield type("_Conn", (), {"cursor": staticmethod(lambda: _ResCur())})()

    monkeypatch.setattr(res_routes, "get_storage", lambda: fake_storage)
    monkeypatch.setattr(res_routes, "db_transaction", _fake_res_tx)
    monkeypatch.setattr(
        res_routes,
        "_dispatch_ingestion_job",
        lambda *_a, **_kw: {"status": "succeeded"},
    )

    client = TestClient(app)
    try:
        # 1. Invalid course_id / module_id UUID -> 422 before put_bytes
        r_bad_course = client.post(
            "/api/v1/resources/upload",
            data={"course_id": "invalid-uuid"},
            files={"file": ("doc.txt", b"hello world", "text/plain")},
        )
        assert r_bad_course.status_code == 422
        assert put_calls == []

        r_bad_mod = client.post(
            "/api/v1/resources/upload",
            data={"course_id": course_id, "module_id": "bad-mod"},
            files={"file": ("doc.txt", b"hello world", "text/plain")},
        )
        assert r_bad_mod.status_code == 422
        assert put_calls == []

        # 2. Invalid companion_transcript_json -> 422 before put_bytes
        r_bad_json = client.post(
            "/api/v1/resources/upload",
            data={"companion_transcript_json": "{not-json"},
            files={"file": ("doc.txt", b"hello world", "text/plain")},
        )
        assert r_bad_json.status_code == 422
        assert put_calls == []

        # 3. Unauthorized course -> 403 before put_bytes
        db_state["is_member"] = False
        r_unauth = client.post(
            "/api/v1/resources/upload",
            data={"course_id": course_id},
            files={"file": ("doc.txt", b"hello world", "text/plain")},
        )
        assert r_unauth.status_code == 403
        assert put_calls == []

        # 4. Learner fallback sets effective_module_id = None
        db_state["is_member"] = True
        r_learner = client.post(
            "/api/v1/resources/upload",
            data={"course_id": course_id, "module_id": module_id, "is_private": "false", "process_sync": "true"},
            files={"file": ("notes.txt", b"Resume cours.", "text/plain")},
        )
        assert r_learner.status_code == 201
        assert r_learner.json()["saved_to_personal_library"] is True
        assert inserted_lr_params[-1][3] is None  # effective_course_id
        assert inserted_lr_params[-1][4] is None  # effective_module_id

        # 5. upload_new_resource_version cleans up object via delete_bytes on DB failure
        db_state["fail_insert"] = True
        r_fail = client.post(
            f"/api/v1/resources/{uuid.uuid4()}/versions",
            files={"file": ("v2.txt", b"Nouvelle version.", "text/plain")},
        )
        assert r_fail.status_code == 500
        assert len(deleted_calls) == 1
        assert deleted_calls[0] == put_calls[-1]
        db_state["fail_insert"] = False

        # 6. /download RFC 5987 Content-Disposition & chunked StreamingResponse (> 1 MiB)
        big_payload = b"X" * (1024 * 1024 + 12345)
        fake_storage.blobs["k/test.bin"] = big_payload

        r_dl_auth = client.get(f"/api/v1/resources/{uuid.uuid4()}/download")
        assert r_dl_auth.status_code == 200
        cd = r_dl_auth.headers.get("Content-Disposition", "")
        assert "filename=" in cd and "filename*=UTF-8''" in cd
        assert "\r" not in cd and "\n" not in cd
        assert r_dl_auth.content == big_payload

        tok = create_signed_download_token("k/test.bin", uid, ttl_seconds=120)
        r_dl_tok = client.get(f"/api/v1/resources/download?token={tok}")
        assert r_dl_tok.status_code == 200
        assert "filename*=UTF-8''" in r_dl_tok.headers.get("Content-Disposition", "")
        assert r_dl_tok.content == big_payload
    finally:
        app.dependency_overrides.pop(require_verified_user, None)
        app.dependency_overrides.pop(get_current_user, None)


# ---------------------------------------------------------------------------
# 7. GDPR purge worker unit test: composition_submission_pages + app_worker 13 tables
# ---------------------------------------------------------------------------
def test_purge_gdpr_unit_collects_pages_and_uses_app_worker(monkeypatch):
    from workers import purge_gdpr

    uid = str(uuid.uuid4())
    deleted_storage: List[str] = []
    executed_by_role: Dict[str, List[str]] = {"app_admin": [], "app_worker": []}

    class _FakeStorage:
        def delete_object_all_versions(self, key: str) -> int:
            deleted_storage.append(key)
            return 1

    class _PurgeCur:
        def __init__(self, role: str) -> None:
            self.role = role
            self._row: Any = None
            self._rows: List[Any] = []

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def execute(self, sql: str, _params: Any = None) -> None:
            executed_by_role[self.role].append(sql)
            if "FROM users" in sql and "purge_after" in sql:
                self._rows = [{"id": uid}]
            elif "FROM learning_resources" in sql and "is_private = true" in sql:
                self._rows = [{"storage_key": "priv/res1"}]
            elif "FROM resource_versions" in sql:
                self._rows = []
            elif "SELECT avatar_storage_key" in sql:
                self._row = {"avatar_storage_key": "avatars/u1.png"}
            elif "FROM composition_submission_pages csp" in sql:
                self._rows = [{"storage_key": "compositions/c1/page-1.png"}]
            elif "created_assessments" in sql:
                self._row = {"created_assessments": 0}
            elif "owned_courses" in sql:
                self._row = {"owned_courses": 1, "owned_resources": 0}

        def fetchone(self):
            return self._row

        def fetchall(self):
            return self._rows

    @contextmanager
    def _fake_tx(role: str = "app_runtime", **_kwargs):
        yield type("_Conn", (), {"cursor": staticmethod(lambda: _PurgeCur(role))})()

    monkeypatch.setattr(purge_gdpr, "get_storage", lambda: _FakeStorage())
    monkeypatch.setattr(purge_gdpr, "db_transaction", _fake_tx)

    summary = purge_gdpr.purge_expired_deleted_users()
    assert summary["expired_users"] == 1
    assert summary["anonymized_users"] == 1
    assert summary["deleted_objects"] == 3
    assert set(deleted_storage) == {"avatars/u1.png", "compositions/c1/page-1.png", "priv/res1"}

    worker_sql = "\n".join(executed_by_role["app_worker"])
    for tbl in (
        "composition_submission_pages",
        "exam_compositions",
        "learner_error_entries",
        "fsrs_flashcards",
        "study_schedule_slots",
        "study_sheets",
        "active_recall_sessions",
        "conversations",
        "notifications",
        "assessment_attempts",
        "mastery_evidence",
        "learner_mastery",
        "subscriptions",
    ):
        assert f"DELETE FROM {tbl}" in worker_sql, f"Missing worker DELETE for {tbl}"

    admin_sql = "\n".join(executed_by_role["app_admin"])
    assert "UPDATE users" in admin_sql
    assert "UPDATE user_profiles" in admin_sql
    assert "INSERT INTO audit_events" in admin_sql


# ---------------------------------------------------------------------------
# 8. Migration 008 static check & Live PostgreSQL 16+ RLS/GDPR verification
# ---------------------------------------------------------------------------
def test_migration_008_sql_structure():
    sql_path = REPO_ROOT / "backend" / "migrations" / "008_v2_5_1_iso_hardening.sql"
    sql = sql_path.read_text(encoding="utf-8")
    assert "BEGIN;" in sql and "COMMIT;" in sql
    assert "COALESCE(app.current_org_id(), app.current_user_id())" in sql
    assert "REVOKE UPDATE ON exam_compositions FROM app_runtime;" in sql
    assert "GRANT UPDATE (status, draft_answers_json, updated_at) ON exam_compositions TO app_runtime;" in sql
    assert "CREATE POLICY exam_bank_papers_write ON exam_bank_papers" in sql
    assert "idx_exam_compositions_paper_id" in sql
    assert "idx_exam_bank_papers_created_by" in sql
    assert "GRANT DELETE ON" in sql
    assert "tbl_count <> 49" in sql
    assert "relforcerowsecurity" in sql


@skip_no_pg
def test_pg16_iso_v2_5_1_rls_privileges_and_gdpr():
    from app.core.db import db_transaction
    from workers.purge_gdpr import purge_expired_deleted_users

    user_a = str(uuid.uuid4())
    user_b = str(uuid.uuid4())
    org_a = str(uuid.uuid4())

    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            for uid, email in [(user_a, f"isoa-{user_a[:8]}@test.cm"), (user_b, f"isob-{user_b[:8]}@test.cm")]:
                cur.execute(
                    "INSERT INTO users (id, email, status, email_verified_at) VALUES (%s::uuid, %s, 'active', now())",
                    (uid, email),
                )
                cur.execute(
                    "INSERT INTO user_profiles (user_id, display_name, platform_role) VALUES (%s::uuid, %s, 'learner')",
                    (uid, email),
                )
            cur.execute(
                "INSERT INTO organizations (id, name, slug, created_by) VALUES (%s::uuid, 'ISO Org A', %s, %s::uuid)",
                (org_a, f"iso-org-{org_a[:6]}", user_a),
            )
            cur.execute(
                "INSERT INTO organization_memberships (organization_id, user_id, member_role, membership_status) VALUES (%s::uuid, %s::uuid, 'owner', 'active')",
                (org_a, user_a),
            )

    # 1. app_runtime cannot update indicative_score or deadline_at on exam_compositions
    with db_transaction(role="app_runtime", user_id=user_a, org_id=org_a) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO exam_compositions (organization_id, user_id, exam_mode, status)
                VALUES (%s::uuid, %s::uuid, 'concours', 'in_progress')
                RETURNING id
                """,
                (org_a, user_a),
            )
            comp_id = str(cur.fetchone()["id"])

    with db_transaction(role="app_runtime", user_id=user_a, org_id=org_a) as conn:
        with conn.cursor() as cur:
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                cur.execute("UPDATE exam_compositions SET indicative_score = 20 WHERE id = %s::uuid", (comp_id,))
            conn.rollback()

    # 2. COALESCE(app.current_org_id(), app.current_user_id()) isolates personal rows when org_id is NULL
    with db_transaction(role="app_runtime", user_id=user_a, org_id=None) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO study_schedule_slots (organization_id, user_id, day_of_week, start_time, end_time, subject, activity)
                VALUES (%s::uuid, %s::uuid, 1, '08:00', '09:00', 'Maths', 'Révision')
                RETURNING id
                """,
                (user_a, user_a),
            )
            slot_id = str(cur.fetchone()["id"])

    with db_transaction(role="app_runtime", user_id=user_b, org_id=None) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM study_schedule_slots WHERE id = %s::uuid", (slot_id,))
            assert cur.fetchone() is None

    # 3. GDPR purge with has_restrict_refs=True removes 13 tables via app_worker + anonymizes user
    with db_transaction(role="app_runtime", user_id=user_a, org_id=org_a) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO courses (organization_id, owner_user_id, title, visibility) VALUES (%s::uuid, %s::uuid, 'Cours GDPR', 'private')",
                (org_a, user_a),
            )
            cur.execute(
                "INSERT INTO composition_submission_pages (organization_id, composition_id, page_index, storage_key) VALUES (%s::uuid, %s::uuid, 1, %s)",
                (org_a, comp_id, f"comp/{comp_id}/p1.png"),
            )
            cur.execute(
                "INSERT INTO conversations (user_id, title) VALUES (%s::uuid, 'Chat GDPR')",
                (user_a,),
            )

    with db_transaction(role="app_admin") as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE users SET status = 'deleted', deleted_at = now() - interval '91 days', purge_after = now() - interval '1 day' WHERE id = %s::uuid",
                (user_a,),
            )

    summary = purge_expired_deleted_users()
    assert summary["anonymized_users"] >= 1

    with db_transaction(role="app_worker") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS cnt FROM exam_compositions WHERE user_id = %s::uuid", (user_a,))
            assert int(cur.fetchone()["cnt"]) == 0
            cur.execute("SELECT COUNT(*) AS cnt FROM conversations WHERE user_id = %s::uuid", (user_a,))
            assert int(cur.fetchone()["cnt"]) == 0
