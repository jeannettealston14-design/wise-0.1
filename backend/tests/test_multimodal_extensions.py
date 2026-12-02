"""Executable Real-Media Verification Suite for Activated Multimodal Extensions (Decision D-30):
- F-021: Structured Excel (.xlsx) reader (sheets, A1 cell refs, uncomputed formulas, zero-macro security)
- F-022: Real FFmpeg audio processing & diarized timestamped transcript_segments
- F-024: Real FFmpeg video processing & extracted JPEG keyframes with temporal provenance
- F-025: Real-time bidirectional Live Voice Tutor (Gemini 3.8 Live config + grounded fallback)
"""

from __future__ import annotations

import io
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.audio_video.processor import (
    _find_binary,
    extract_audio_resource,
    extract_video_resource,
    format_timestamp_ms,
    probe_media_bytes,
)
from app.document_analyst.extractor import (
    ResourceValidationError,
    extract_document,
    quarantine_scan,
)
from app.live_voice.service import (
    LIVE_VOICE_RAG_TOOL_DECLARATION,
    build_live_system_instruction,
    create_live_session_state,
    get_live_voice_provider_info,
    process_grounded_live_turn,
)
from app.retrieval.chunker import BlockInput, build_chunks_with_block_mappings
from app.verifier.critic import EvidenceCandidate, HONEST_FALLBACK_MESSAGE


def _build_sample_xlsx_bytes(*, with_vba_macro: bool = False) -> bytes:
    """Create a valid minimal OOXML .xlsx workbook with 2 sheets, shared strings, cached & uncomputed formulas, and merged cells."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            "</Types>",
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            "<sheets>"
            '<sheet name="Notes_Physique" sheetId="1" r:id="rId1"/>'
            '<sheet name="Bareme" sheetId="2" r:id="rId2"/>'
            "</sheets></workbook>",
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "xl/sharedStrings.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">'
            "<si><t>Chapitre</t></si>"
            "<si><t>Score</t></si>"
            "<si><t>Optique</t></si>"
            "<si><t>Thermodynamique</t></si>"
            "</sst>",
        )
        zf.writestr(
            "xl/worksheets/sheet1.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            "<sheetData>"
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
            '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>16</v></c></row>'
            '<row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3"><v>18</v></c></row>'
            '<row r="4"><c r="A4" t="inlineStr"><is><t>Total</t></is></c><c r="B4"><f>SUM(B2:B3)</f><v>34</v></c></row>'
            '<row r="5"><c r="A5" t="inlineStr"><is><t>Moyenne</t></is></c><c r="B5"><f>AVERAGE(B2:B3)</f></c></row>'
            "</sheetData>"
            '<mergeCells count="1"><mergeCell ref="A6:B6"/></mergeCells>'
            "</worksheet>",
        )
        zf.writestr(
            "xl/worksheets/sheet2.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            "<sheetData>"
            '<row r="1"><c r="A1" t="inlineStr"><is><t>Seuil maitrise</t></is></c><c r="B1"><v>85</v></c></row>'
            "</sheetData></worksheet>",
        )
        if with_vba_macro:
            zf.writestr("xl/vbaProject.bin", b"malicious-vba-macro")
    return buf.getvalue()


class TestExcelStructuredIngestionF021(unittest.TestCase):
    def test_xlsx_structured_values_references_and_formula_warnings(self):
        xlsx_bytes = _build_sample_xlsx_bytes(with_vba_macro=False)
        rtype, mime = quarantine_scan("resultats.xlsx", xlsx_bytes)
        self.assertEqual(rtype, "xlsx")
        self.assertIn("spreadsheetml", mime)

        doc = extract_document("resultats.xlsx", xlsx_bytes, rtype, mime)
        self.assertEqual(len(doc.pages), 2)
        self.assertEqual(doc.pages[0].metadata["sheet"], "Notes_Physique")
        self.assertEqual(doc.pages[1].metadata["sheet"], "Bareme")
        self.assertGreaterEqual(len(doc.blocks), 6)

        # Exact A1 cell references & values present
        all_text = "\n".join(b.text_content for b in doc.blocks)
        self.assertIn("A2=Optique", all_text)
        self.assertIn("B4=34 (formule =SUM(B2:B3))", all_text)
        self.assertIn("B5=[FORMULE:=AVERAGE(B2:B3)]", all_text)

        # Uncomputed formula, cached formula, and merged cells explicitly flagged
        warn_codes = {w["code"] for w in doc.warnings}
        self.assertIn("uncomputed_formula", warn_codes)
        self.assertIn("formula_cached_value_not_recalculated", warn_codes)
        self.assertIn("xlsx_merged_cells", warn_codes)

        # Row with uncomputed formula requires human review
        row5 = next(b for b in doc.blocks if "AVERAGE" in b.text_content)
        self.assertTrue(row5.review_required)
        self.assertEqual(row5.locator["sheet"], "Notes_Physique")
        self.assertIn("B5", row5.locator["cells"])

        # Chunk mapping works cleanly
        chunks = build_chunks_with_block_mappings(
            [
                BlockInput(f"sb-{b.ordinal}", f"p-{b.page_number}", b.page_number, b.text_content, b.extraction_confidence, b.review_required)
                for b in doc.blocks
            ]
        )
        self.assertGreaterEqual(len(chunks), 2)

    def test_xlsx_with_vba_macro_blocked_in_quarantine(self):
        bad_xlsx = _build_sample_xlsx_bytes(with_vba_macro=True)
        with self.assertRaises(ResourceValidationError):
            quarantine_scan("classeur_macro.xlsx", bad_xlsx)


class TestRealFFmpegAudioAndVideoF022F024(unittest.TestCase):
    def setUp(self):
        self.ffmpeg = _find_binary("ffmpeg")
        if not self.ffmpeg:
            self.skipTest("ffmpeg non disponible sur cet hôte")

    def _generate_wav_bytes(self, duration_sec: int = 2) -> bytes:
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "sample.wav"
            subprocess.run(
                [self.ffmpeg, "-y", "-f", "lavfi", "-i", f"sine=frequency=440:duration={duration_sec}", "-ar", "16000", "-ac", "1", str(out)],
                check=True,
                capture_output=True,
                timeout=30,
            )
            return out.read_bytes()

    def _generate_mp4_bytes(self, duration_sec: int = 3) -> bytes:
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "cours.mp4"
            subprocess.run(
                [
                    self.ffmpeg, "-y",
                    "-f", "lavfi", "-i", f"testsrc=duration={duration_sec}:size=320x240:rate=10",
                    "-f", "lavfi", "-i", f"sine=frequency=520:duration={duration_sec}",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest",
                    str(out),
                ],
                check=True,
                capture_output=True,
                timeout=45,
            )
            return out.read_bytes()

    def test_real_audio_ffmpeg_ingestion_and_diarized_segments(self):
        wav_bytes = self._generate_wav_bytes(2)
        rtype, mime = quarantine_scan("cours_audio.wav", wav_bytes)
        self.assertEqual(rtype, "audio")
        self.assertEqual(mime, "audio/wav")

        # Without ASR key: honest unmeasured confidence (NULL, never fabricated)
        res_no_asr = extract_audio_resource("cours_audio.wav", wav_bytes, mime)
        self.assertGreaterEqual(res_no_asr.duration_ms, 1500)
        self.assertGreaterEqual(len(res_no_asr.transcript_segments), 1)
        self.assertEqual(res_no_asr.transcript_segments[0].speaker_label, "speaker_1")
        self.assertIsNone(res_no_asr.transcript_segments[0].transcription_confidence)
        self.assertTrue(any(w["code"] == "asr_unconfigured_unmeasured" for w in res_no_asr.document.warnings))

        # With calibrated companion transcript: preserves timestamps & technical speaker labels
        res_trans = extract_audio_resource(
            "cours_audio.wav",
            wav_bytes,
            mime,
            companion_transcript=[
                {"start_ms": 0, "end_ms": 1000, "speaker_index": 0, "text": "La mitose assure la division cellulaire.", "confidence": 0.93, "diarization_confidence": 0.85},
                {"start_ms": 1000, "end_ms": 2000, "speaker_index": 1, "text": "Combien de phases compte la mitose ?", "confidence": 0.91, "diarization_confidence": 0.82},
            ],
        )
        self.assertEqual(len(res_trans.transcript_segments), 2)
        self.assertEqual(res_trans.transcript_segments[1].speaker_label, "speaker_2")
        self.assertEqual(res_trans.document.blocks[0].locator["timecode"], "00:00-00:01")
        self.assertAlmostEqual(res_trans.document.extraction_confidence_avg or 0.0, 0.92, places=2)

    def test_real_video_ffmpeg_extracts_timestamped_keyframes_and_transcript(self):
        mp4_bytes = self._generate_mp4_bytes(3)
        rtype, mime = quarantine_scan("lecon_optique.mp4", mp4_bytes)
        self.assertEqual(rtype, "video")
        self.assertEqual(mime, "video/mp4")

        probe = probe_media_bytes(mp4_bytes, suffix=".mp4")
        self.assertTrue(probe.has_video)
        self.assertTrue(probe.has_audio)
        self.assertEqual(probe.width, 320)
        self.assertEqual(probe.height, 240)
        self.assertGreaterEqual(probe.duration_ms, 2500)

        media = extract_video_resource(
            "lecon_optique.mp4",
            mp4_bytes,
            mime,
            companion_transcript=[
                {"start_ms": 0, "end_ms": 2800, "speaker_index": 0, "text": "La loi de Snell-Descartes relie les angles d'incidence et de réfraction.", "confidence": 0.94}
            ],
            companion_frame_notes={1: "Schéma optique : rayon incident n1*sin(i1) = n2*sin(i2)"},
        )
        # Verify REAL JPEG keyframes were actually extracted by ffmpeg
        self.assertGreaterEqual(len(media.keyframes), 2)
        self.assertEqual(len(media.keyframe_bytes), len(media.keyframes))
        for jpg in media.keyframe_bytes.values():
            self.assertTrue(jpg.startswith(b"\xff\xd8\xff"), "Keyframe must be a real JPEG image")

        # Verify temporal provenance on pages & blocks
        self.assertEqual(media.document.pages[0].metadata["frame_number"], 1)
        self.assertIn("start_ms", media.document.pages[0].metadata)
        self.assertTrue(any(b.block_type == "image_region" and "Snell-Descartes" not in b.text_content for b in media.document.blocks))
        self.assertTrue(any(b.block_type == "transcript_segment" and "Snell-Descartes" in b.text_content for b in media.document.blocks))
        self.assertEqual(format_timestamp_ms(65000), "01:05")


class TestLiveVoiceTutorF025(unittest.TestCase):
    def test_live_voice_capabilities_and_non_blocking_rag_tool(self):
        from app.core.config import get_settings

        prev_key = os.environ.get("GEMINI_API_KEY")
        os.environ["GEMINI_API_KEY"] = ""
        get_settings.cache_clear()
        try:
            info = get_live_voice_provider_info()
            self.assertTrue(info["enabled"])
            self.assertEqual(info["input_audio_mime"], "audio/pcm;rate=16000")
            self.assertEqual(info["output_audio_rate_hz"], 24000)
            self.assertTrue(info["supports_non_blocking_rag_tools"])
            self.assertEqual(LIVE_VOICE_RAG_TOOL_DECLARATION["behavior"], "NON_BLOCKING")
            # Without GEMINI_API_KEY configured in this env, MUST explicitly report simulated mode
            self.assertTrue(info["is_simulated"])
            self.assertEqual(info["provider"], "mock-live-voice-v2")
        finally:
            if prev_key is None:
                os.environ.pop("GEMINI_API_KEY", None)
            else:
                os.environ["GEMINI_API_KEY"] = prev_key
            get_settings.cache_clear()

    def test_grounded_live_voice_turns_citations_socratic_and_fallback(self):
        state = create_live_session_state(
            user_id="user-1",
            course_id="course-1",
            tutor_mode="socratic",
            support_only=True,
        )
        sys_inst = build_live_system_instruction(tutor_mode="socratic", course_title="Optique & Physique")
        self.assertIn("search_course_evidence", sys_inst)

        video_cand = EvidenceCandidate(
            source_block_id="vid-blk-1",
            resource_id="res-vid-1",
            resource_version_id="ver-vid-1",
            resource_title="lecon_optique.mp4",
            version_no=1,
            page_number=1,
            chunk_id="ch-vid-1",
            text="[00:00–00:03 | speaker_1] La loi de Snell-Descartes relie les angles d'incidence et de réfraction : n1*sin(i1) = n2*sin(i2).",
            retrieval_score=0.92,
            extraction_confidence=0.94,
        )

        # Turn 1: Socratic mode guides without giving everything away immediately + cites real block
        t1 = process_grounded_live_turn(state, user_transcript="Explique la loi de Snell-Descartes", candidates=[video_cand])
        self.assertEqual(t1.mode_used, "socratic")
        self.assertEqual(t1.decision, "direct")
        self.assertEqual(len(t1.citations), 1)
        self.assertEqual(t1.citations[0].source_block_id, "vid-blk-1")

        # Turn 2: Learner asks for direct explanation mid-call -> switches cleanly to explain
        t2 = process_grounded_live_turn(
            state,
            user_transcript="Explique-moi directement la loi de Snell-Descartes",
            candidates=[video_cand],
        )
        self.assertEqual(t2.mode_used, "explain")
        self.assertIn("Snell-Descartes", t2.agent_spoken_text)

        # Turn 3: Off-corpus question during live voice call -> honest refusal (no hallucination)
        t3 = process_grounded_live_turn(
            state,
            user_transcript="Quel est le cours de la bourse aujourd'hui ?",
            candidates=[],
        )
        self.assertEqual(t3.decision, "no_source")
        self.assertEqual(t3.agent_spoken_text, HONEST_FALLBACK_MESSAGE)


if __name__ == "__main__":
    unittest.main(verbosity=2)
