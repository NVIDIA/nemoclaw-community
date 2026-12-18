# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Keep a routing study tied to its inputs and report the models it measured."""
import hashlib
import json
import os
import re
import sys
import tomllib
from pathlib import Path


def routes() -> dict:
    path = Path(os.getenv('ROUTES') or Path(__file__).with_name('routes.toml'))
    if not path.is_file():
        sys.exit(f'STOP: missing routes file {path}')
    # Read once, including through a symlink. Keep credentials and endpoints out of the study.
    try:
        data = path.read_bytes()
        targets = tomllib.loads(data.decode('utf-8'))['targets']
        ids = {tier: targets[tier]['id'] for tier in ('super', 'capable')}
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit(f'STOP: cannot read routing targets from {path}: {error}')
    if any(not isinstance(model, str) or not model.strip() for model in ids.values()):
        sys.exit(f'STOP: invalid model ID in {path}')
    return {'routes_sha256': hashlib.sha256(data).hexdigest(), 'targets': ids}


def study_targets(out: Path) -> dict:
    stamp = out / 'study'
    if stamp.exists():
        saved = stamp.read_text()
        # Earlier studies stored only the cksum output and the run count.
        if not re.fullmatch(r'\d+\s+\d+ runs \d+\s*', saved):
            return json.loads(saved)['targets']
    return routes()['targets']


def prepare(out: Path, inputs: str, runs: str) -> None:
    study = routes() | {'inputs': inputs, 'runs': runs}
    saved = json.dumps(study, sort_keys=True) + '\n'
    stamp = out / 'study'
    out.mkdir(parents=True, exist_ok=True)
    if stamp.exists():
        if stamp.read_text() != saved:
            sys.exit(f'STOP: {out} holds runs of another agent, eval, routes or RUNS. Use a new OUT.')
    elif any(p.is_dir() for p in out.iterdir()):
        sys.exit(f'STOP: {out} holds runs with no study record. Use a new OUT.')
    else:
        with stamp.open('x') as f:
            f.write(saved)


if __name__ == '__main__':
    prepare(Path(sys.argv[1]), sys.argv[2], sys.argv[3])
