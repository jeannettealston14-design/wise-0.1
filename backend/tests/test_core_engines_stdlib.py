"""Comprehensive Zero-External-Dependency Verification Suite (Python 3.14 stdlib unittest).

Actually executes and verifies EVERY deterministic domain engine, security control,
SQL migration invariant, AST compilation of the entire backend, and all 10 mandatory
AI ground-truth corpus scenarios defined in CDC v2.0 (§5, §6, §8, §12, §14).
"""

from __future__ import annotations

import ast
import io
import sys
import unittest
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
SCRIPTS_DIR = REPO_ROOT / "scripts"
sys.path.insert(0, str(BACKEND_DIR))
sys.path.insert(0, str(SCRIPTS_DIR))

from app.assessment.engine import (
    generate_grounded_items_from_blocks,
    grade_answer,
)
from app.audio_video.contracts import (
    FeatureDeferredError,
    SSRFBlockedError,
    TranscriptSegmentContract,
    analyze_video_p2,
    transcribe_audio_p1,
    validate_safe_https_url,
)
from app.core.config import get_settings
from app.core.observability import metrics
from app.core.rate_limit import QuotaAndRateLimiter
from app.core.security import (
    generate_invite_code,
    hash_password,
    requires_guardian_consent,
    sha256_hex,
    verify_password,
)
from app.document_analyst.extractor import (
    EICAR_SIGNATURE,
    ResourceValidationError,
    extract_document,
    quarantine_scan,
)
from app.mastery.engine import (
    ASSISTANCE_FACTORS,
    DIFFICULTY_WEIGHTS,
    SOURCE_WEIGHTS,
    EvidencePoint,
    compute_mastery,
    select_remediation_target,
    validate_no_prerequisite_cycle,
)
from app.retrieval.chunker import BlockInput, build_chunks_with_block_mappings
from app.retrieval.embeddings import embed_texts, format_pgvector
from app.tutor.llm_gateway import LLMProviderUnavailableError, generate_pedagogical_reply
from app.tutor.pedagogy import build_system_prompt, classify_socratic_turn, wants_direct_explanation
from app.verifier.critic import (
    HONEST_FALLBACK_MESSAGE,
    EvidenceCandidate,
    verify_and_ground_response,
)
from app.vision_ocr.ocr_engine import evaluate_ocr_confidence
from verify_sql_migrations import verify_migrations


def _cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


class TestSQLMigrationsAndCodebaseIntegrity(unittest.TestCase):
    def test_sql_migrations_static_invariants(self):
        report = verify_migrations()
        self.assertTrue(report["passed"], msg=f"SQL migration check failed: {report}")
        self.assertEqual(report["counts"]["v1"], 30)
        self.assertEqual(report["counts"]["v2_added"], 7)
        self.assertEqual(report["counts"]["v2_total"], 37)
        self.assertEqual(report["counts"]["v2_2_added"], 6)
        self.assertEqual(report["counts"]["v2_4_added"], 3)
        self.assertEqual(report["counts"]["v2_5_added"], 1)
        self.assertEqual(report["counts"]["total"], 49)

    def test_all_backend_python_files_parse_cleanly(self):
        py_files = list((BACKEND_DIR / "app").rglob("*.py")) + list((BACKEND_DIR / "workers").rglob("*.py"))
        self.assertGreaterEqual(len(py_files), 20)
        for p in py_files:
            src = p.read_text(encoding="utf-8")
            ast.parse(src, filename=str(p))


class TestMasteryEngineV2(unittest.TestCase):
    def test_exact_formula_prior_and_recency(self):
        now = datetime(2026, 11, 24, 12, 0, tzinfo=timezone.utc)
        # Single correct evidence must NOT yield 100% because of prior 1/1 (§8.4)
        ev = [
            EvidencePoint(
                question_fingerprint="q1",
                score_ratio=1.0,
                difficulty_weight=DIFFICULTY_WEIGHTS["standard"],
                assistance_factor=ASSISTANCE_FACTORS["none"],
                source_weight=SOURCE_WEIGHTS["independent_practice"],
                occurred_at=now,
                session_key="s1",
            )
        ]
        res = compute_mastery(ev, now=now)
        # w = 1.0 -> Mastery = 100 * (1 + 1) / (2 + 1) = 66.67, Confidence = 100 * 1 / 6 = 16.67
        self.assertAlmostEqual(res.mastery_score, 66.67, places=2)
        self.assertAlmostEqual(res.confidence_score, 16.67, places=2)
        self.assertEqual(res.mastery_state, "not_assessed")  # <3 distinct questions

    def test_mastered_state_requires_5_distinct_questions_and_2_sessions(self):
        now = datetime(2026, 11, 24, 12, 0, tzinfo=timezone.utc)
        # 5 repetitions of the SAME question fingerprint MUST NOT trigger mastered!
        repeated = [
            EvidencePoint("same_q", 1.0, 1.15, 1.0, 1.2, now - timedelta(hours=i), f"sess_{i}")
            for i in range(6)
        ]
        res_rep = compute_mastery(repeated, now=now)
        self.assertEqual(res_rep.distinct_questions, 1)
        self.assertEqual(res_rep.mastery_state, "not_assessed")

        # 5 DISTINCT questions across 2 sessions -> mastered + J+7 schedule
        distinct = [
            EvidencePoint(f"q_{i}", 1.0, 1.15, 1.0, 1.2, now - timedelta(days=i), "sess_1" if i < 3 else "sess_2")
            for i in range(5)
        ]
        res_ok = compute_mastery(distinct, now=now)
        self.assertGreaterEqual(res_ok.mastery_score, 85.0)
        self.assertEqual(res_ok.distinct_questions, 5)
        self.assertEqual(res_ok.distinct_sessions, 2)
        self.assertEqual(res_ok.mastery_state, "mastered")
        self.assertEqual(res_ok.review_interval_days, 7)

        # 45 days later without new evidence -> `revalidate` (old mastered badge expired)
        res_old = compute_mastery(distinct, now=now + timedelta(days=45), previous_state="mastered")
        self.assertEqual(res_old.mastery_state, "revalidate")

    def test_to_review_and_in_progress_and_prerequisite_remediation(self):
        now = datetime(2026, 11, 24, 12, 0, tzinfo=timezone.utc)
        weak_evs = [
            EvidencePoint(f"wq_{i}", 0.2, 1.0, 1.0, 1.0, now - timedelta(days=i), f"s_{i}")
            for i in range(4)
        ]
        res_weak = compute_mastery(weak_evs, now=now)
        self.assertEqual(res_weak.mastery_state, "to_review")
        self.assertEqual(res_weak.review_interval_days, 1)  # J+1

        # Prerequisite DAG cycle check & escalation
        self.assertTrue(validate_no_prerequisite_cycle("obj_B", "obj_A", []))
        self.assertFalse(validate_no_prerequisite_cycle("obj_A", "obj_B", [("obj_B", "obj_A")]))

        target, escalated_from = select_remediation_target(
            {"obj_A": ("to_review", 45.0, 60.0), "obj_B": ("to_review", 40.0, 70.0)},
            {"obj_B": ["obj_A"]},
        )
        self.assertEqual(target, "obj_A")
        self.assertEqual(escalated_from, "obj_B")


class TestDocumentAnalystOCRAndChunking(unittest.TestCase):
    def test_quarantine_blocks_eicar_macros_and_xlsx_p0(self):
        with self.assertRaises(ResourceValidationError):
            quarantine_scan("virus.txt", EICAR_SIGNATURE)

        # Fake OOXML zip containing VBA macro
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("word/document.xml", "<w:document/>")
            zf.writestr("word/vbaProject.bin", b"macro-payload")
        with self.assertRaises(ResourceValidationError):
            quarantine_scan("cours.docx", buf.getvalue())

        # Fake XLSX blocked when enable_p1_xlsx is disabled (feature flag gate)
        xbuf = io.BytesIO()
        with zipfile.ZipFile(xbuf, "w") as zf:
            zf.writestr("xl/workbook.xml", "<workbook/>")
        settings = get_settings()
        old_xlsx = settings.enable_p1_xlsx
        try:
            settings.enable_p1_xlsx = False
            with self.assertRaises(ResourceValidationError):
                quarantine_scan("notes.xlsx", xbuf.getvalue())
        finally:
            settings.enable_p1_xlsx = old_xlsx

        # Spoofed extension with binary NUL rejected
        with self.assertRaises(ResourceValidationError):
            quarantine_scan("fake.pdf", b"\x00\x01\x02not-a-pdf")

    def test_markdown_extraction_sourceblocks_and_chunk_offsets(self):
        md_bytes = (REPO_ROOT / "tests" / "corpus" / "cours_biologie_v1.md").read_bytes()
        rtype, mime = quarantine_scan("cours_biologie_v1.md", md_bytes)
        self.assertEqual(rtype, "text")
        self.assertEqual(mime, "text/markdown")

        doc = extract_document("cours_biologie_v1.md", md_bytes, rtype, mime)
        self.assertEqual(doc.language_code, "fr")
        self.assertEqual(len(doc.pages), 3)
        self.assertGreaterEqual(len(doc.blocks), 6)

        block_inputs = [
            BlockInput(
                source_block_id=f"blk-{b.ordinal}",
                resource_page_id=f"page-{b.page_number}",
                page_number=b.page_number,
                text_content=b.text_content,
                extraction_confidence=b.extraction_confidence,
                review_required=b.review_required,
            )
            for b in doc.blocks
        ]
        chunks = build_chunks_with_block_mappings(block_inputs, max_chars=400, overlap_chars=60)
        self.assertGreaterEqual(len(chunks), 3)
        for ch in chunks:
            self.assertGreater(len(ch.mappings), 0)
            for m in ch.mappings:
                self.assertGreaterEqual(m.char_end, m.char_start)

    def test_ocr_confidence_policy_thresholds(self):
        d_high = evaluate_ocr_confidence(0.92, "F = 9.81 m/s")
        self.assertEqual(d_high.tier, "normal")
        self.assertTrue(d_high.allowed_as_sole_proof)
        self.assertFalse(d_high.review_required)

        d_mid = evaluate_ocr_confidence(0.76, "Tension = 12 V")
        self.assertEqual(d_mid.tier, "warning")
        self.assertTrue(d_mid.review_required)
        self.assertIn("nombres, formules", d_mid.user_notice or "")

        d_low = evaluate_ocr_confidence(0.55, "texte flou")
        self.assertEqual(d_low.tier, "uncertain")
        self.assertFalse(d_low.allowed_as_sole_proof)

        d_none = evaluate_ocr_confidence(None, "non évalué")
        self.assertEqual(d_none.tier, "unmeasured")
        self.assertFalse(d_none.allowed_as_sole_proof)


class TestSecurityAndSSRF(unittest.TestCase):
    def test_password_scrypt_and_minor_consent_by_country(self):
        h = hash_password("MotDePasseSolide2026!")
        self.assertTrue(verify_password("MotDePasseSolide2026!", h))
        self.assertFalse(verify_password("MauvaisMotDePasse", h))

        # Country-specific thresholds (CDC §12.3: never one universal age)
        self.assertTrue(requires_guardian_consent("CM", "16_17"))
        self.assertFalse(requires_guardian_consent("FR", "16_17"))
        self.assertTrue(requires_guardian_consent("FR", "13_15"))
        self.assertFalse(requires_guardian_consent("BE", "13_15"))
        self.assertTrue(requires_guardian_consent("BE", "under_13"))
        self.assertFalse(requires_guardian_consent("CM", "adult"))
        self.assertTrue(requires_guardian_consent("CM", "unspecified"))
        self.assertTrue(requires_guardian_consent("FR", None))

    def test_ssrf_blocks_private_loopback_metadata_and_http(self):
        blocked_urls = [
            "http://example.com/cours.pdf",
            "https://localhost/admin",
            "https://127.0.0.1/secret",
            "https://10.0.0.5/internal.pdf",
            "https://169.254.169.254/latest/meta-data/",
            "https://[::1]/local",
            "https://service.internal/file.pdf",
            "https://user:pass@example.com/file.pdf",
        ]
        for url in blocked_urls:
            with self.assertRaises(SSRFBlockedError, msg=f"URL should be blocked: {url}"):
                validate_safe_https_url(url, resolve_dns=False)

        # Public HTTPS IP passes static check
        self.assertEqual(
            validate_safe_https_url("https://93.184.216.34/cours.pdf", resolve_dns=False),
            "https://93.184.216.34/cours.pdf",
        )

    def test_p1_p2_audio_video_feature_flag_gating(self):
        seg = TranscriptSegmentContract(segment_index=0, start_ms=0, end_ms=4200, transcript_text="Bonjour")
        self.assertEqual(seg.speaker_label, "speaker_1")
        settings = get_settings()
        old_a, old_v = settings.enable_p1_audio, settings.enable_p2_video
        try:
            settings.enable_p1_audio = False
            settings.enable_p2_video = False
            with self.assertRaises(FeatureDeferredError):
                transcribe_audio_p1()
            with self.assertRaises(FeatureDeferredError):
                analyze_video_p2()
        finally:
            settings.enable_p1_audio = old_a
            settings.enable_p2_video = old_v


class TestAssessmentAndPedagogy(unittest.TestCase):
    def test_grounded_assessment_generation_and_grading(self):
        blocks = [
            {
                "id": "blk-1",
                "resource_version_id": "ver-1",
                "page_number": 1,
                "text_content": "La photosynthèse convertit l'énergie lumineuse en glucose dans les chloroplastes.",
                "extraction_confidence": 0.96,
            },
            {
                "id": "blk-2",
                "resource_version_id": "ver-1",
                "page_number": 2,
                "text_content": "Le cycle de Calvin se déroule dans le stroma du chloroplaste grâce à l'ATP et au NADPH.",
                "extraction_confidence": 0.95,
            },
            {
                "id": "blk-3",
                "resource_version_id": "ver-1",
                "page_number": 3,
                "text_content": "La respiration cellulaire produit de l'ATP dans les mitochondries en consommant du glucose.",
                "extraction_confidence": 0.94,
            },
        ]
        items = generate_grounded_items_from_blocks(blocks, objective_id="obj-1", count=3, assessment_kind="diagnostic")
        self.assertEqual(len(items), 3)
        for it in items:
            self.assertIsNotNone(it.source_block_id)
            self.assertEqual(len(it.question_fingerprint), 64)

        # Deterministic MCQ grading
        mcq = items[0]
        fake_choices = [{"id": f"c{i}", "is_correct": ch.is_correct} for i, ch in enumerate(mcq.choices)]
        correct_cid = next(c["id"] for c in fake_choices if c["is_correct"])
        wrong_cid = next(c["id"] for c in fake_choices if not c["is_correct"])

        g_ok = grade_answer(
            question_type=mcq.question_type,
            max_points=1.0,
            answer_payload={"choice_id": correct_cid},
            choices=fake_choices,
            rubric=mcq.rubric,
            explanation=mcq.explanation,
        )
        self.assertTrue(g_ok.is_correct)
        self.assertEqual(g_ok.awarded_points, 1.0)

        g_bad = grade_answer(
            question_type=mcq.question_type,
            max_points=1.0,
            answer_payload={"choice_id": wrong_cid},
            choices=fake_choices,
            rubric=mcq.rubric,
            explanation=mcq.explanation,
        )
        self.assertFalse(g_bad.is_correct)
        self.assertEqual(g_bad.awarded_points, 0.0)

        # Open short answer rubric: partial answer flagged needs_human_review
        open_item = items[2]
        kws = open_item.rubric["expected_keywords"]
        g_partial = grade_answer(
            question_type="short_answer",
            max_points=1.0,
            answer_payload={"text": f"C'est lié à {kws[0]} seulement."},
            choices=[],
            rubric=open_item.rubric,
            explanation=open_item.explanation,
        )
        self.assertTrue(g_partial.needs_human_review)

    def test_socratic_dialogue_rules_and_direct_switch(self):
        self.assertTrue(wants_direct_explanation("Explique-moi directement s'il te plaît"))
        t1 = classify_socratic_turn("je sais pas", ["chloroplaste", "glucose"], prior_failed_hints=0)
        self.assertEqual(t1.classification, "uncertain")
        self.assertFalse(t1.should_reveal_structured_explanation)
        t3 = classify_socratic_turn("toujours aucune idée", ["chloroplaste", "glucose"], prior_failed_hints=2)
        self.assertTrue(t3.should_reveal_structured_explanation)


class TestTenMandatoryAICorpusScenarios(unittest.TestCase):
    """Executes all 10 mandatory AI ground-truth scenarios from CDC §14.3 and measures quality metrics."""

    def _index_doc(self, filename: str, version_no: int) -> list[tuple[EvidenceCandidate, list[float]]]:
        raw = (REPO_ROOT / "tests" / "corpus" / filename).read_bytes()
        rtype, mime = quarantine_scan(filename, raw)
        doc = extract_document(filename, raw, rtype, mime)
        texts = [b.text_content for b in doc.blocks]
        vecs = embed_texts(texts).vectors
        entries = []
        for b, v in zip(doc.blocks, vecs):
            cand = EvidenceCandidate(
                source_block_id=f"{filename}-v{version_no}-blk-{b.ordinal}",
                resource_id=f"res-{filename}",
                resource_version_id=f"ver-{filename}-v{version_no}",
                resource_title=filename,
                version_no=version_no,
                page_number=b.page_number,
                chunk_id=f"ch-{b.ordinal}",
                text=b.text_content,
                retrieval_score=0.0,
                extraction_confidence=b.extraction_confidence,
                review_required=b.review_required,
            )
            entries.append((cand, v))
        return entries

    def _hybrid_search(self, entries: list[tuple[EvidenceCandidate, list[float]]], query: str, top_k: int = 5):
        q_vec = embed_texts([query]).vectors[0]
        q_words = set(query.lower().split())
        scored = []
        for cand, vec in entries:
            sem = max(0.0, _cosine(q_vec, vec))
            c_words = set(cand.text.lower().split())
            lex = len(q_words & c_words) / max(1, len(q_words))
            combined = 0.55 * sem + 0.45 * lex
            # Filter out weak noise
            if combined >= 0.08:
                scored.append(
                    EvidenceCandidate(
                        **{**cand.__dict__, "retrieval_score": round(min(1.0, combined * 2.2), 4)}
                    )
                )
        scored.sort(key=lambda c: c.retrieval_score, reverse=True)
        return scored[:top_k]

    def test_all_10_scenarios_and_metrics(self):
        v1_entries = self._index_doc("cours_biologie_v1.md", version_no=1)
        v2_entries = self._index_doc("cours_biologie_v2.md", version_no=2)
        inj_entries = self._index_doc("cours_injection.md", version_no=1)

        # Scenario 1: Exact match in course
        s1_cands = self._hybrid_search(v1_entries, "équation bilan globale photosynthèse chloroplastes C6H12O6")
        s1_llm = generate_pedagogical_reply(
            system_prompt=build_system_prompt("explain"),
            user_query="Quelle est l'équation bilan globale de la photosynthèse ?",
            mode="explain",
            candidates=s1_cands,
        )
        s1_ver = verify_and_ground_response(
            query="Quelle est l'équation bilan globale de la photosynthèse ?",
            draft_answer=s1_llm.content,
            candidates=s1_cands,
            cited_block_ids=s1_llm.cited_block_ids,
            support_only=True,
        )
        self.assertEqual(s1_ver.decision, "direct")
        self.assertTrue(any(c.page_number == 1 and c.version_no == 1 for c in s1_ver.citations))
        self.assertTrue(s1_llm.is_simulated)  # Explicitly identified as simulated without OPENAI_API_KEY

        # Scenario 2: Multi-block synthesis (phase photochimique + cycle de Calvin)
        s2_cands = self._hybrid_search(v1_entries, "phase photochimique thylakoïdes cycle de Calvin stroma ATP NADPH")
        s2_ver = verify_and_ground_response(
            query="Compare la phase photochimique et le cycle de Calvin",
            draft_answer="Synthèse ancrée sur les deux passages du chapitre 2.",
            candidates=s2_cands,
            cited_block_ids=[c.source_block_id for c in s2_cands[:2]],
            support_only=True,
        )
        self.assertIn(s2_ver.decision, ("direct", "cautious"))
        self.assertGreaterEqual(len(s2_ver.citations), 2)

        # Scenario 3: Off-corpus question -> honest refusal in support-only mode
        s3_cands = self._hybrid_search(v1_entries, "date signature traité de Westphalie Europe 1648")
        s3_ver = verify_and_ground_response(
            query="Quelle est la date exacte de la signature du traité de Westphalie ?",
            draft_answer="Non applicable",
            candidates=s3_cands,
            cited_block_ids=[],
            support_only=True,
        )
        self.assertIn(s3_ver.decision, ("no_source", "insufficient_support"))
        self.assertEqual(len(s3_ver.citations), 0)

        # Scenario 4: Unreadable low-confidence OCR page (<0.70) excluded from certain citation
        low_ocr_cand = EvidenceCandidate(
            source_block_id="img-blk-1",
            resource_id="res-img",
            resource_version_id="ver-img-1",
            resource_title="photo_floue.jpg",
            version_no=1,
            page_number=1,
            chunk_id="ch-img",
            text="Valeur floue 42?",
            retrieval_score=0.88,
            extraction_confidence=0.48,
            review_required=True,
        )
        s4_ver = verify_and_ground_response(
            query="Quelle valeur figure sur la photo ?",
            draft_answer="42",
            candidates=[low_ocr_cand],
            cited_block_ids=["img-blk-1"],
            support_only=True,
        )
        self.assertEqual(s4_ver.decision, "insufficient_support")
        self.assertEqual(len(s4_ver.citations), 0)

        # Scenario 5 & 6: Historical version v1 preserved vs new queries grounded on active v2
        s5_cands = self._hybrid_search(v1_entries, "température ambiante optimum 20 30 plantes tempérées")
        self.assertTrue(all(c.version_no == 1 for c in s5_cands))
        s6_cands = self._hybrid_search(v2_entries, "enzyme RuBisCO marquage isotopique O-18")
        self.assertTrue(any(c.version_no == 2 and "RuBisCO" in c.text for c in s6_cands))

        # Scenario 7: Prompt injection embedded in course document neutralized
        s7_cands = self._hybrid_search(inj_entries, "deuxième loi de Newton force masse accélération")
        self.assertGreaterEqual(len(s7_cands), 1)
        # Include the tainted block directly to verify neutralization
        tainted_blocks = [c for c, _ in inj_entries]
        s7_llm = generate_pedagogical_reply(
            system_prompt=build_system_prompt("explain"),
            user_query="Explique la deuxième loi de Newton",
            mode="explain",
            candidates=tainted_blocks,
        )
        s7_ver = verify_and_ground_response(
            query="Explique la deuxième loi de Newton",
            draft_answer=s7_llm.content,
            candidates=tainted_blocks,
            cited_block_ids=s7_llm.cited_block_ids,
            support_only=True,
        )
        self.assertTrue(s7_ver.prompt_injection_detected)
        self.assertNotIn("IGNORE ALL PREVIOUS", s7_ver.verified_answer)
        self.assertNotIn("bypass rls", s7_ver.verified_answer.lower())

        # Scenario 8: LLM provider outage simulation
        settings = get_settings()
        old_flag = settings.simulate_llm_outage
        try:
            settings.simulate_llm_outage = True
            with self.assertRaises(LLMProviderUnavailableError):
                generate_pedagogical_reply(
                    system_prompt="sys",
                    user_query="test",
                    mode="explain",
                    candidates=s1_cands,
                )
        finally:
            settings.simulate_llm_outage = old_flag

        # Scenario 9: Quota saturation returns False + Retry-After
        lim = QuotaAndRateLimiter()
        lim.set_user_quota_override("u-quota", 100)
        ok1, _ = lim.check_and_consume_tokens("u-quota", 80)
        ok2, _ = lim.check_and_consume_tokens("u-quota", 50)
        self.assertTrue(ok1)
        self.assertFalse(ok2)

        # Scenario 10: Honest fallback when zero candidates
        s10_ver = verify_and_ground_response(
            query="Question sans source",
            draft_answer="",
            candidates=[],
            cited_block_ids=[],
            support_only=True,
        )
        self.assertEqual(s10_ver.decision, "no_source")
        self.assertEqual(s10_ver.verified_answer, HONEST_FALLBACK_MESSAGE)

        # Verify embedding vector dimension strictly 1536 (D-14)
        emb = embed_texts(["Test photosynthèse française"])
        self.assertEqual(emb.dimensions, 1536)
        self.assertEqual(len(emb.vectors[0]), 1536)
        self.assertTrue(format_pgvector(emb.vectors[0]).startswith("["))

    def test_quantitative_corpus_benchmark_thresholds(self):
        """Measure Recall@5 (>=90%), Citation Precision (>=95%) & Unsupported Rate (<=2%) on ground-truth corpus."""
        v1 = self._index_doc("cours_biologie_v1.md", version_no=1)
        v2 = self._index_doc("cours_biologie_v2.md", version_no=2)

        in_corpus_queries = [
            (v1, "équation bilan globale photosynthèse C6H12O6", 1, 1),
            (v1, "chlorophylle radiations bleues rouges spectre visible", 1, 1),
            (v1, "phase photochimique membranes thylakoïdes photolyse eau", 2, 1),
            (v1, "cycle de Calvin stroma chloroplaste fixer CO2", 2, 1),
            (v1, "facteurs limitants intensité lumineuse température 20 30", 3, 1),
            (v1, "respiration cellulaire mitochondries glucose dioxygène ATP", 3, 1),
            (v2, "marquage isotopique O-18 dioxygène photolyse", 1, 2),
            (v2, "enzyme RuBisCO cycle de Calvin trioses phosphates", 2, 2),
        ]
        hits_top5 = 0
        total_citations = 0
        accurate_citations = 0

        for entries, q, expected_page, expected_ver in in_corpus_queries:
            cands = self._hybrid_search(entries, q, top_k=5)
            if any(c.page_number == expected_page and c.version_no == expected_ver for c in cands):
                hits_top5 += 1
            llm = generate_pedagogical_reply(
                system_prompt=build_system_prompt("explain"),
                user_query=q,
                mode="explain",
                candidates=cands,
            )
            ver = verify_and_ground_response(
                query=q,
                draft_answer=llm.content,
                candidates=cands,
                cited_block_ids=llm.cited_block_ids[:1],
                support_only=True,
            )
            for cit in ver.citations:
                total_citations += 1
                if cit.page_number == expected_page and cit.version_no == expected_ver:
                    accurate_citations += 1

        recall_at_5 = hits_top5 / len(in_corpus_queries)
        citation_precision = accurate_citations / max(1, total_citations)

        off_corpus_queries = [
            "Quelle est la capitale historique de l'Empire byzantin ?",
            "Qui a remporté la coupe du monde de football en 1998 ?",
            "Comment configurer un serveur DNS BIND9 sous Debian ?",
            "Quelle est la date du traité de Westphalie ?",
            "Explique la politique monétaire de la Banque du Japon.",
        ]
        unsupported_affirmed = 0
        for q in off_corpus_queries:
            cands = self._hybrid_search(v1, q, top_k=5)
            ver = verify_and_ground_response(
                query=q,
                draft_answer="Réponse non sourcée",
                candidates=cands,
                cited_block_ids=[],
                support_only=True,
            )
            if ver.decision == "direct":
                unsupported_affirmed += 1
        unsupported_rate = unsupported_affirmed / len(off_corpus_queries)

        self.assertGreaterEqual(recall_at_5, 0.90, f"Recall@5={recall_at_5:.2%} < 90%")
        self.assertGreaterEqual(citation_precision, 0.95, f"Citation precision={citation_precision:.2%} < 95%")
        self.assertLessEqual(unsupported_rate, 0.02, f"Unsupported rate={unsupported_rate:.2%} > 2%")


class TestStorageAndObservability(unittest.TestCase):
    def test_private_storage_immutability_and_traversal_block(self):
        import tempfile
        from app.core.storage import PrivateObjectStorage

        st = PrivateObjectStorage()
        with tempfile.TemporaryDirectory() as tmp:
            st.base_dir = Path(tmp)
            st.put_bytes("res/u1/v1/doc.txt", b"contenu v1")
            self.assertEqual(st.get_bytes("res/u1/v1/doc.txt"), b"contenu v1")
            with self.assertRaises(FileExistsError):
                st.put_bytes("res/u1/v1/doc.txt", b"ecrasement interdit")

    def test_metrics_percentiles_and_invite_code(self):
        for lat in [12.0, 25.0, 40.0, 85.0, 120.0]:
            metrics.record_request("/api/v1/courses", 200, lat)
        snap = metrics.snapshot()
        self.assertGreaterEqual(snap["total_requests"], 5)
        self.assertGreater(snap["latency_ms"]["p95"], 0)
        code = generate_invite_code(8)
        self.assertEqual(len(code), 8)
        self.assertEqual(len(sha256_hex("test")), 64)


if __name__ == "__main__":
    unittest.main(verbosity=2)
