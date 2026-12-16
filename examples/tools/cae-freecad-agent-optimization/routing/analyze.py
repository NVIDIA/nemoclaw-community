# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Cost and performance of each route of a routing/run.sh sweep.

    python3 routing/analyze.py OUT [ROUTING_LOG]      (default log: OUT/routing.jsonl)

OUT holds one folder per route with its Harbor jobs (train, val, test: those that ran). Each run's model calls
are the records of switchyard-server's routing log that carry the run's session ID
(agent/outcome.json); their tokens are priced with routing/prices.json. A judge's or advisor's
calls (tier "classifier") are the routing overhead. Runs of tasks no longer in the splits are left out.
Writes OUT/results.json (one row per route and split, and per run) and prints a table. A job with
VOID or missing runs, or a run with no calls in the log, stops it first: OUT/results.json is left as it was.
"""
import collections
import glob
import json
import os
import sys
import tomllib
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from publish import outcome  # noqa: E402
from loop.summary import load  # noqa: E402

PRICES = json.load(open(os.path.join(HERE, 'prices.json')))['models']
SPLITS = ('train', 'val', 'test')


def cost(record: dict) -> float:
    """One model call in USD: cached input and cache writes at their own rates, the rest of the
    prompt at the input rate."""
    price = PRICES[record['model']]
    cached, written = record.get('cached_tokens') or 0, record.get('cache_creation_tokens') or 0
    return ((record['prompt_tokens'] - cached - written) * price['input']
            + cached * (price['cached_input'] or price['input']) + written * (price.get('cache_write') or price['input'])
            + record['completion_tokens'] * price['output'])


def runs_of(job: str, calls: dict, capable: str) -> list[dict]:
    runs, void, missing = load(job)
    if void or missing:
        sys.exit(f'INCOMPLETE: re-run the {void} VOID and {missing} missing runs of {job} first')
    rows = []
    for g in runs:
        ended = outcome(g['trial'])
        mine = calls.get(ended.get('session'), [])
        answers = [c for c in mine if c['tier'] != 'classifier']
        total, served = sum(map(cost, mine)), sum(map(cost, answers))
        rows.append({'task': g['task'], 'reward': g['reward'], 'passed': g['reward'] == 1.0,
                     'ended': ended.get('ended'), 'calls': len(answers), 'cost': total, 'judge_cost': total - served,
                     'on_capable': sum(c['model'] == capable for c in answers)})
    return rows


def summary(rows: list[dict]) -> dict:
    n, passed = len(rows), sum(r['passed'] for r in rows)
    total = sum(r['cost'] for r in rows)
    calls = sum(r['calls'] for r in rows)
    return {'runs': n, 'tasks': len({r['task'] for r in rows}), 'passed': passed,
            'pass_rate': round(passed / n, 3) if n else None,
            'mean_reward': round(sum(r['reward'] for r in rows) / n, 3) if n else None,
            'cost_per_run': round(total / n, 4) if n else None,
            'cost_per_passed_run': round(total / passed, 4) if passed else None,
            'judge_cost_share': round(sum(r['judge_cost'] for r in rows) / total, 3) if total else None,
            'capable_share_of_calls': round(sum(r['on_capable'] for r in rows) / calls, 3) if calls else None,
            'stopped_by_limit': sum(r['ended'] == 'timeout' for r in rows),
            'runs_without_calls': sum(r['calls'] == 0 for r in rows)}


def main(out: str, log: str) -> None:
    calls = collections.defaultdict(list)
    for line in Path(log).read_text().splitlines():
        record = json.loads(line)
        if record.get('model') and record.get('session_id'):  # a run's model call; Switchyard also logs each routing decision
            calls[record['session_id']].append(record)
    targets = tomllib.loads(Path(HERE, 'routes.toml').read_text())['targets']
    capable = targets['capable']['id']
    names = {tier: {k: PRICES[targets[tier]['id']][k] for k in ('name', 'short')} for tier in ('super', 'capable')}
    results = {'models': names, 'routes': {}, 'runs': {}}
    for route in sorted(os.path.basename(p) for p in glob.glob(out + '/*') if any(os.path.isdir(f'{p}/{s}') for s in SPLITS)):
        results['routes'][route], results['runs'][route] = {}, {}
        every = []
        for split in SPLITS:
            if os.path.isdir(f'{out}/{route}/{split}'):
                rows = runs_of(f'{out}/{route}/{split}', calls, capable)
                results['routes'][route][split] = summary(rows)
                results['runs'][route][split] = rows
                every += rows
        results['routes'][route]['all'] = summary(every)
    unpriced = [route for route, splits in results['routes'].items() if splits['all']['runs_without_calls']]
    if unpriced:  # such a run counts as $0, so its route looks cheaper than it was
        sys.exit(f'no model calls in {log} for some runs of {", ".join(unpriced)}: is this the log of these runs?')
    json.dump(results, open(out + '/results.json', 'w'), indent=1)
    head = ('route', 'split', 'runs', 'passed', 'rate', 'reward', '$/run', '$/pass', 'judge', 'capable', 'limit')
    print(' | '.join(head))
    for route, splits in results['routes'].items():
        for split, s in splits.items():
            print(' | '.join(str(v) for v in (
                route, split, s['runs'], s['passed'], s['pass_rate'], s['mean_reward'], s['cost_per_run'],
                s['cost_per_passed_run'], s['judge_cost_share'], s['capable_share_of_calls'], s['stopped_by_limit'])))


if __name__ == '__main__':
    main(sys.argv[1].rstrip('/'), sys.argv[2] if len(sys.argv) > 2 else sys.argv[1].rstrip('/') + '/routing.jsonl')
