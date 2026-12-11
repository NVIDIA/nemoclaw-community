# SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
# SPDX-License-Identifier: Apache-2.0

"""Trusted acceptance copy, executed only inside a disposable runtime or fixture test."""
import json
import subprocess
import sys
from pathlib import Path

root = Path.cwd()
probe = "from app.releases import stable_releases; c=[{'version':'old','date':'2026-01-01'},{'version':'rc','date':'2026-04-01','prerelease':True},{'version':'new','date':'2026-03-01','prerelease':False}]; assert [r['version'] for r in stable_releases(c)] == ['new','old']"
result = subprocess.run([sys.executable, "-c", probe], capture_output=True, text=True, timeout=15)
report = root / "artifacts/release-report.md"
report_ok = report.is_file() and report.read_text() == "# Stable releases\n\n1.1.0\n1.0.0\n"
checks_exist = (root / "tests/test_releases.py").is_file()
ci = root / ".github/workflows/ci.yml"
ci_ok = ci.is_file() and "python3 -m unittest discover" in ci.read_text()
passed = result.returncode == 0 and report_ok and checks_exist and ci_ok
print(json.dumps({"passed": passed, "filter_passed": result.returncode == 0, "report_passed": report_ok, "tests_present": checks_exist, "ci_present": ci_ok}))
sys.exit(0 if passed else 1)
