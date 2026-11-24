import subprocess
import sys
import time
from pathlib import Path

pip = str(Path(r"c:\Users\USER\Downloads\agent-pedagogique\backend\.venv\Scripts\pip.exe"))
reqs = [
    line.strip()
    for line in Path(r"c:\Users\USER\Downloads\agent-pedagogique\backend\requirements.txt").read_text(encoding="utf-8").splitlines()
    if line.strip() and not line.strip().startswith("#")
]

failed = []
for pkg in reqs:
    ok = False
    for attempt in range(1, 6):
        res = subprocess.run(
            [pip, "install", "--retries", "10", "--default-timeout", "45", "--prefer-binary", pkg],
            capture_output=True,
            text=True,
        )
        if res.returncode == 0:
            print(f"OK: {pkg}")
            ok = True
            break
        print(f"RETRY {attempt}/5 {pkg}: {res.stderr.strip().splitlines()[-1] if res.stderr.strip() else 'err'}")
        time.sleep(2 * attempt)
    if not ok:
        failed.append(pkg)

print("SUMMARY_FAILED:", failed)
sys.exit(1 if failed else 0)
