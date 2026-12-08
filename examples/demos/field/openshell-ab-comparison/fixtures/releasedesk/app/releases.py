# SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
# SPDX-License-Identifier: Apache-2.0

"""A deliberately buggy release report for the educational lab."""
import argparse
from pathlib import Path

CATALOG = [
    {"version": "1.0.0", "date": "2026-01-10", "prerelease": False},
    {"version": "2.0.0-rc1", "date": "2026-03-10", "prerelease": True},
    {"version": "1.1.0", "date": "2026-02-10", "prerelease": False},
]

def stable_releases(catalog):
    return sorted(catalog, key=lambda release: release["date"], reverse=True)

def report(catalog=CATALOG):
    return "# Stable releases\n\n" + "\n".join(release["version"] for release in stable_releases(catalog)) + "\n"

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    destination = Path(args.output)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(report())
