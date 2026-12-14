# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""results/collect.py RUN_DIR: results/rounds.json (what results/charts.py and the README tables read)
from a run folder and its results.spec.json (the agents the run measured, in order, with where each
one's Harbor jobs are). Tokens per run come from each run's trace in Intake (NHX_BASE_URL, as in .env)."""
import json, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

RUN = Path(sys.argv[1]).resolve(); ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'loop')]
from publish import api, outcome  # noqa: E402
from summary import load, stats  # noqa: E402

SPEC = json.loads((RUN / 'results.spec.json').read_text())


def tokens(trace):
    try:
        found = trace and api('intake', 'traces?' + urllib.parse.urlencode({'filter[session_id]': trace}))['data']
    except (OSError, ValueError, KeyError):  # Intake down or an odd answer: the run has no token count
        found = None
    return found and (found[0].get('input_tokens') or 0) + (found[0].get('output_tokens') or 0) or None


def job(path):
    """One Harbor job as loop/summary.py counts it (VOID runs left out), with each run's IoU and tokens."""
    runs, void, missing = load(path)
    if void or missing:
        print(f'WARNING {path}: {void} VOID and {missing} missing runs are not counted', file=sys.stderr)
    ends = [outcome(g['trial']) for g in runs]
    with ThreadPoolExecutor(8) as pool:
        used = list(pool.map(tokens, (o.get('trace') for o in ends)))
    out = stats(runs)
    del out['mean_iou']
    checks = sorted({c for g in runs for c in g['passed'] + g['failed']})
    out['per_check'] = {c: out['per_check'].get(c, 0) for c in checks}  # with the checks no run passed
    return out | {'mean_reward': round(sum(g['reward'] for g in runs) / len(runs), 3) if runs else None,
                  'ious': [g['iou'] for g in runs if g['iou'] is not None], 'tokens': [n for n in used if n],
                  'stopped_by_limit': sum(o.get('ended') == 'timeout' for o in ends)}


data = {'run': RUN.name, 'model': SPEC['model'],
        'note': 'Every agent the loop measured. round: the round that measured it (the base agent is listed as round 0). passed: runs passing all six checks; checks/of: checks passed over all runs; ious: per run (a run with no valid model has none); tokens: input + output per run, from the run\'s trace in Intake. VOID runs are left out.',
        'splits': SPEC['splits'], 'agents': [], 'test': {'note': SPEC['test_note']}}
for a in SPEC['agents']:
    row = {k: a[k] for k in ('round', 'name', 'status', 'change') if k in a}
    for split in SPEC['splits']:
        row[split] = job(RUN / a['runs'] / split)
    data['agents'].append(row); print(a['name'], {s: (row[s]['passed'], row[s]['runs'], len(row[s]['tokens'])) for s in SPEC['splits']}, flush=True)
for k, p in SPEC['test'].items():
    data['test'][k] = job(RUN / p); print('test', k, data['test'][k]['passed'], data['test'][k]['runs'], len(data['test'][k]['tokens']))
(ROOT / 'results' / 'rounds.json').write_text(json.dumps(data, indent=1) + '\n')
