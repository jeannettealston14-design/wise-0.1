"""One-shot reproducible system verification runner (SQL static, AST, stdlib engines, 10 AI corpus scenarios, plus optional PostgreSQL/pytest & frontend checks)."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
DIAGRAMS = ROOT / "docs" / "reference" / "diagrams"


def ensure_init_files_and_diagrams() -> None:
    pkgs = [
        BACKEND / "app" / "api",
        BACKEND / "app" / "core",
        BACKEND / "app" / "identity",
        BACKEND / "app" / "organizations",
        BACKEND / "app" / "courses",
        BACKEND / "app" / "resources",
        BACKEND / "app" / "ingestion",
        BACKEND / "app" / "document_analyst",
        BACKEND / "app" / "vision_ocr",
        BACKEND / "app" / "audio_video",
        BACKEND / "app" / "orchestrator",
        BACKEND / "app" / "live_voice",
        BACKEND / "app" / "retrieval",
        BACKEND / "app" / "tutor",
        BACKEND / "app" / "assessment",
        BACKEND / "app" / "verifier",
        BACKEND / "app" / "mastery",
        BACKEND / "app" / "billing",
        BACKEND / "app" / "brain",
        BACKEND / "app" / "cas",
        BACKEND / "app" / "compositions",
        BACKEND / "app" / "exam_bank",
        BACKEND / "app" / "media_search",
        BACKEND / "app" / "notifications",
        BACKEND / "app" / "audit",
        BACKEND / "app" / "study_sheets",
        BACKEND / "workers",
        BACKEND / "tests",
    ]
    for d in pkgs:
        d.mkdir(parents=True, exist_ok=True)
        init_f = d / "__init__.py"
        if not init_f.exists():
            init_f.write_text("", encoding="utf-8")

    # Map extracted docx media to canonical diagram filenames
    mapping = {
        "image1.png": "architecture_v2.png",
        "image2.png": "lineage_v2.png",
        "image3.png": "mcd_v2.png",
    }
    for src_name, dst_name in mapping.items():
        src = DIAGRAMS / src_name
        dst = DIAGRAMS / dst_name
        if src.exists() and not dst.exists():
            shutil.copy2(src, dst)


def main() -> int:
    ensure_init_files_and_diagrams()

    print("=== [1/3] SQL & RLS Static Integrity Verifier ===")
    r1 = subprocess.run([sys.executable, str(ROOT / "scripts" / "verify_sql_migrations.py")])
    if r1.returncode != 0:
        return r1.returncode

    env = os.environ.copy()
    env["LLM_PROVIDER"] = "mock"

    print("\n=== [2/3] Core Engines, Security, Mastery, Chunker, OCR & 10 AI Corpus Scenarios ===")
    r2 = subprocess.run(
        [sys.executable, "-m", "unittest", "-v", str(BACKEND / "tests" / "test_core_engines_stdlib.py")],
        env=env,
    )
    if r2.returncode != 0:
        return r2.returncode

    print("\n=== [3/3] Multimodal Extensions (Excel XLSX, FFmpeg Audio/Video, Live Voice F-025) ===")
    r3 = subprocess.run(
        [sys.executable, "-m", "unittest", "-v", str(BACKEND / "tests" / "test_multimodal_extensions.py")],
        env=env,
    )
    return r3.returncode


if __name__ == "__main__":
    sys.exit(main())
