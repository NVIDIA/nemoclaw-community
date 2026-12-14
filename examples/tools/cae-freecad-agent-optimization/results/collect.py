# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""results/collect.py RUN_DIR: results/rounds.json (what results/charts.py and the README tables read)
from a run folder and its results.spec.json (the agents the run measured, in order, with where each
one's Harbor jobs are). Tokens per run come from each run's trace in Intake (NHX_BASE_URL)."""
import glob, json, os, sys, urllib.parse, urllib.request
from pathlib import Path

RUN = Path(sys.argv[1]).resolve(); ROOT = Path(__file__).resolve().parents[1]
SPEC = json.loads((RUN / 'results.spec.json').read_text())
BASE = os.environ.get('NHX_BASE_URL', 'http://localhost:9080') + '/apis/intake/v2/workspaces/' + os.environ.get('NHX_WORKSPACE', 'default') + '/traces?'
FAMILY = {t: v['family'] for t, v in json.loads((ROOT / 'evals' / 'splits.json').read_text())['tasks'].items()}


def tokens(trace):
    try:
        data = json.load(urllib.request.urlopen(BASE + urllib.parse.urlencode({'filter[session_id]': trace}), timeout=60)).get('data', [])
        return data and (data[0].get('input_tokens') or 0) + (data[0].get('output_tokens') or 0) or None
    except OSError:
        return None


def job(path):
    """One Harbor job: runs, runs passed, checks, per check and per family, each run's IoU and tokens. VOID runs are left out."""
    out = {'runs': 0, 'passed': 0, 'checks': 0, 'of': 0, 'mean_reward': 0, 'ious': [], 'tokens': [], 'stopped_by_limit': 0, 'per_check': {}, 'per_family_passed': {}}
    fam = {}
    for t in sorted(glob.glob(str(path) + '/*__*')):
        o = json.load(open(t + '/agent/outcome.json')) if os.path.exists(t + '/agent/outcome.json') else {}
        if o.get('ended') == 'gateway':
            continue
        try: reward = float(open(t + '/verifier/reward.txt').read())
        except (OSError, ValueError): reward = 0.0
        rows = [l.split('\t') for l in open(t + '/verifier/results').read().splitlines()] if os.path.exists(t + '/verifier/results') else []
        out['runs'] += 1; out['passed'] += reward == 1; out['mean_reward'] += reward; out['stopped_by_limit'] += o.get('ended') == 'timeout'
        for name, verdict in rows:
            out['per_check'][name] = out['per_check'].get(name, 0) + (verdict == 'PASS'); out['checks'] += verdict == 'PASS'
        out['of'] += 6
        try: iou = json.load(open(t + '/verifier/metrics.json')).get('iou')
        except (OSError, ValueError): iou = None
        if iou is not None: out['ious'].append(iou)
        tok = o.get('trace') and tokens(o['trace'])
        if tok: out['tokens'].append(tok)
        f = fam.setdefault(FAMILY.get(os.path.basename(t).rsplit('__', 1)[0], '?'), [0, 0]); f[0] += reward == 1; f[1] += 1
    out['mean_reward'] = round(out['mean_reward'] / out['runs'], 3) if out['runs'] else None
    out['per_family_passed'] = {k: f'{a}/{b}' for k, (a, b) in sorted(fam.items())}
    return out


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
