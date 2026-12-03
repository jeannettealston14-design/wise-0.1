"""Local deterministic micro-benchmark for core Python engines (no network/DB required)."""

from __future__ import annotations

import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.document_analyst.extractor import extract_document, quarantine_scan  # noqa: E402
from app.mastery.engine import EvidencePoint, compute_mastery  # noqa: E402
from app.retrieval.chunker import BlockInput, build_chunks_with_block_mappings  # noqa: E402
from app.retrieval.embeddings import embed_texts  # noqa: E402
from app.verifier.critic import EvidenceCandidate, verify_and_ground_response  # noqa: E402


def bench_ms(fn, iterations: int = 100) -> dict:
    times = []
    for _ in range(iterations):
        t0 = time.perf_counter()
        fn()
        times.append((time.perf_counter() - t0) * 1000.0)
    times.sort()
    n = len(times)
    return {
        "iterations": n,
        "p50_ms": round(times[int(0.50 * (n - 1))], 3),
        "p95_ms": round(times[int(0.95 * (n - 1))], 3),
        "p99_ms": round(times[int(0.99 * (n - 1))], 3),
    }


now = datetime(2026, 11, 24, 12, 0, tzinfo=timezone.utc)
evs = [EvidencePoint(f"q{i}", 0.85, 1.0, 1.0, 1.0, now - timedelta(days=i), f"s{i%3}") for i in range(10)]
md_bytes = (ROOT / "tests" / "corpus" / "cours_biologie_v1.md").read_bytes()
rtype, mime = quarantine_scan("cours_biologie_v1.md", md_bytes)
doc = extract_document("cours_biologie_v1.md", md_bytes, rtype, mime)
blk_in = [
    BlockInput(f"b{b.ordinal}", f"p{b.page_number}", b.page_number, b.text_content, b.extraction_confidence, b.review_required)
    for b in doc.blocks
]
cands = [
    EvidenceCandidate(
        source_block_id=f"b{b.ordinal}",
        resource_id="r1",
        resource_version_id="v1",
        resource_title="cours_biologie_v1.md",
        version_no=1,
        page_number=b.page_number,
        chunk_id=f"c{b.ordinal}",
        text=b.text_content,
        retrieval_score=0.91,
        extraction_confidence=0.99,
    )
    for b in doc.blocks[:3]
]

print("MASTERY_10_EVIDENCES:", bench_ms(lambda: compute_mastery(evs, now=now), 500))
print("EXTRACT_AND_CHUNK_MD:", bench_ms(lambda: build_chunks_with_block_mappings(blk_in), 200))
print("EMBED_1536D_SIMULATED:", bench_ms(lambda: embed_texts([b.text_content for b in doc.blocks]), 50))
print(
    "VERIFIER_GROUND_CHECK:",
    bench_ms(
        lambda: verify_and_ground_response(
            query="équation bilan globale photosynthèse chloroplastes",
            draft_answer="La photosynthèse a lieu dans les chloroplastes.",
            candidates=cands,
            cited_block_ids=["b0", "b1"],
        ),
        300,
    ),
)
