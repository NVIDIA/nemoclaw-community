# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Cost and performance of each route of a routing/run.sh sweep.

    python3 routing/analyze.py OUT [ROUTING_LOG]      (default log: OUT/routing.jsonl)

OUT holds one folder per route with the Harbor jobs train, val and test. Each run's model calls
are the records of switchyard-server's routing log that carry the run's session ID
(agent/outcome.json); their tokens are priced with routing/prices.json. A judge's or advisor's
calls (tier "classifier") are the routing overhead. Runs lost to the gateway (VOID) are left out.
Writes OUT/results.json (one row per route and split, and per run) and prints a table.
"""
import collections
import glob
import json
import os
import sys
import tomllib

HERE = os.path.dirname(os.path.abspath(__file__))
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


def runs_of(job: str, calls: dict) -> list[dict]:
    rows = []
    for trial in sorted(glob.glob(job + '/*__*')):
        try:
            outcome = json.load(open(trial + '/agent/outcome.json'))
        except (OSError, ValueError):
            continue
        if outcome.get('ended') == 'gateway':  # VOID
            continue
        try:
            reward = float(open(trial + '/verifier/reward.txt').read())
        except (OSError, ValueError):
            reward = 0.0
        mine = calls.get(outcome.get('session'), [])
        answers = [c for c in mine if c['tier'] != 'classifier']
        row = {'run': os.path.basename(trial), 'task': os.path.basename(trial).split('__')[0], 'reward': reward,
               'passed': reward == 1.0, 'ended': outcome.get('ended'), 'calls': len(answers),
               'judge_calls': len(mine) - len(answers), 'cost': sum(map(cost, mine)),
               'judge_cost': sum(cost(c) for c in mine if c['tier'] == 'classifier'),
               'tokens': sum(c['prompt_tokens'] + c['completion_tokens'] for c in mine),
               'by_model': {}}
        for c in answers:
            row['by_model'][c['model']] = row['by_model'].get(c['model'], 0) + 1
        if mine:
            row['seconds'] = round(seconds(mine))
        rows.append(row)
    return rows


def seconds(calls: list[dict]) -> float:
    from datetime import datetime
    stamps = [datetime.fromisoformat(c['ts'].replace('Z', '+00:00')) for c in calls]
    return (max(stamps) - min(stamps)).total_seconds()


def summary(rows: list[dict], capable: str) -> dict:
    n, passed = len(rows), sum(r['passed'] for r in rows)
    total = sum(r['cost'] for r in rows)
    calls = sum(r['calls'] for r in rows)
    on_capable = sum(r['by_model'].get(capable, 0) for r in rows)
    return {'runs': n, 'passed': passed, 'pass_rate': round(passed / n, 3) if n else None,
            'mean_reward': round(sum(r['reward'] for r in rows) / n, 3) if n else None,
            'cost_per_run': round(total / n, 4) if n else None,
            'cost_per_passed_run': round(total / passed, 4) if passed else None,
            'judge_cost_share': round(sum(r['judge_cost'] for r in rows) / total, 3) if total else None,
            'capable_share_of_calls': round(on_capable / calls, 3) if calls else None,
            'tokens_per_run': round(sum(r['tokens'] for r in rows) / n) if n else None,
            'stopped_by_limit': sum(r['ended'] == 'timeout' for r in rows),
            'runs_without_calls': sum(r['calls'] == 0 for r in rows)}


def main(out: str, log: str) -> None:
    calls = collections.defaultdict(list)
    for line in open(log):
        record = json.loads(line)
        if record.get('model'):  # a model call; Switchyard also logs each routing decision
            calls[record['session_id']].append(record)
    capable = tomllib.load(open(os.path.join(HERE, 'routes.toml'), 'rb'))['targets']['capable']['id']
    results = {'prices': PRICES, 'routes': {}, 'runs': {}}
    for route in sorted(os.path.basename(p) for p in glob.glob(out + '/*') if os.path.isdir(p + '/train')):
        results['routes'][route], results['runs'][route] = {}, {}
        every = []
        for split in SPLITS:
            rows = runs_of(f'{out}/{route}/{split}', calls)
            if rows:
                results['routes'][route][split] = summary(rows, capable)
                results['runs'][route][split] = rows
                every += rows
        results['routes'][route]['all'] = summary(every, capable)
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
