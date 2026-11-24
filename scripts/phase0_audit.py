import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

BASE = Path(r"c:\Users\USER\Downloads")
REPO = BASE / "agent-pedagogique"
REF = REPO / "docs" / "reference"
DIAGRAMS = REF / "diagrams"
DIAGRAMS.mkdir(parents=True, exist_ok=True)

# 1. Copy reference files without modifying originals
ref_files = [
    "Agent_Pedagogique_Cahier_des_charges_v2.0.pdf",
    "Agent_Pedagogique_Cahier_des_charges_v2.0.docx",
    "schema_postgresql_v1.0.sql",
    "MPD_PostgreSQL_v2.0_migration.sql",
    "README_Pack_Agent_Pedagogique_v2.0.txt",
    "deepseek_text_20261124_445090.txt",
]
copied = []
missing = []
for f in ref_files:
    src = BASE / f
    if src.exists():
        shutil.copy2(src, REF / f)
        copied.append(f)
    else:
        missing.append(f)

# 2. Extract embedded diagrams from docx
docx_path = BASE / "Agent_Pedagogique_Cahier_des_charges_v2.0.docx"
extracted_media = []
if docx_path.exists():
    with zipfile.ZipFile(docx_path, "r") as z:
        for info in z.infolist():
            if info.filename.startswith("word/media/"):
                name = Path(info.filename).name
                out = DIAGRAMS / name
                with z.open(info) as src_f, open(out, "wb") as dst_f:
                    shutil.copyfileobj(src_f, dst_f)
                extracted_media.append((name, info.file_size))

# 3. Copy SQL reference migrations into backend/migrations/
mig_dir = REPO / "backend" / "migrations"
mig_dir.mkdir(parents=True, exist_ok=True)
if (BASE / "schema_postgresql_v1.0.sql").exists():
    shutil.copy2(BASE / "schema_postgresql_v1.0.sql", mig_dir / "001_schema_postgresql_v1.0.sql")
if (BASE / "MPD_PostgreSQL_v2.0_migration.sql").exists():
    shutil.copy2(BASE / "MPD_PostgreSQL_v2.0_migration.sql", mig_dir / "002_MPD_PostgreSQL_v2.0_migration.sql")

# 4. Probe local tools & pip packages
bins = {
    name: shutil.which(name)
    for name in ["python", "node", "npm", "git", "docker", "psql", "tesseract", "k6", "terraform", "winget", "scoop", "choco", "ffmpeg"]
}
dirs = {
    p: os.path.exists(p)
    for p in [
        r"C:\Program Files\PostgreSQL",
        r"C:\Program Files\Docker",
        r"C:\Program Files\Tesseract-OCR",
        r"C:\Program Files\Redis",
        r"C:\ProgramData\chocolatey",
    ]
}
pip_res = subprocess.run([sys.executable, "-m", "pip", "list", "--format=freeze"], capture_output=True, text=True, timeout=15)
pkgs = pip_res.stdout.strip().splitlines() if pip_res.returncode == 0 else []

print("COPIED:", copied)
print("MISSING:", missing)
print("EXTRACTED_MEDIA:", extracted_media)
print("BINS:", bins)
print("DIRS:", dirs)
print("PIP_COUNT:", len(pkgs))
print("PIP_SAMPLE:", pkgs[:50])
