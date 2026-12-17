"""Gitleaks on the staged changes (PIP-805, 17/12). Blocks the commit when gitleaks is missing: a missing check is
never a pass. Gitleaks is found in PATH, in RACERCORE_GITLEAKS or in D:/tools/bin (the owner's PC)."""
import os
import shutil
import subprocess
import sys
from pathlib import Path

candidates = [os.environ.get("RACERCORE_GITLEAKS"), shutil.which("gitleaks"), "D:/tools/bin/gitleaks.exe"]
exe = next((c for c in candidates if c and Path(c).is_file()), None)
if exe is None:
    print("PRE-COMMIT: gitleaks non trovato (PATH, RACERCORE_GITLEAKS o D:/tools/bin).", file=sys.stderr)
    sys.exit(1)
sys.exit(subprocess.run([exe, "git", "--pre-commit", "--staged", "--no-banner", "--redact", "."], check=False).returncode)
