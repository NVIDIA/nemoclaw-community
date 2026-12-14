# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Publish eval results and Compass findings to NeMo Helix.

  python publish.py scores JOB_DIR          # verifier results -> each run's Intake trace
  uv run --with pyyaml python publish.py insights insights.yml [--agent cad-agent]

scores: for every trial of a Harbor job, attaches the verifier's reward, IoU, failed
checks and model complexity (features, sketches, faces, ...) to the run's trace (its ID
from agent/outcome.json, else the first line of agent/run.log), so NeMo Compass sees how
each run was graded.
insights: Compass finding -> Helix Insight (name -> title, with its evidence, severity and confidence);
Helix has no CLI command for this yet. Creates new findings and writes their IDs back to
the file; updates the ones that have an ID (creates them again if Studio no longer has them).

Reads NHX_BASE_URL and NHX_WORKSPACE like the Helix CLI. Re-running scores is safe:
Intake keeps one result per trace and name.
"""

import argparse
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BASE = os.environ.get('NHX_BASE_URL', 'http://localhost:8080').rstrip('/')
WORKSPACE = os.environ.get('NHX_WORKSPACE', 'default')
LEVELS = {'medium': 'med'}  # Compass's word -> Helix's


def api(service: str, path: str, body: dict | None = None, method: str | None = None) -> dict:
    url = f'{BASE}/apis/{service}/v2/workspaces/{WORKSPACE}/{path}'
    request = urllib.request.Request(url, data=body and json.dumps(body).encode(), method=method,
                                     headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request) as response:
        return json.loads(response.read() or '{}')  # an update may answer with no body


def grade(trial: Path) -> dict:
    """The verifier's reward, IoU, checks passed of total, the passed and failed checks and
    complexity counts for one trial."""
    verifier = trial / 'verifier'
    rows = (verifier / 'results').read_text().splitlines() if (verifier / 'results').exists() else []
    stats = verifier / 'metrics.json'
    metrics = json.loads(stats.read_text()) if stats.exists() else {}
    return {'reward': float((verifier / 'reward.txt').read_text()),
            'iou': metrics.pop('iou', None),  # not measured: no valid solid
            'checks': sum(row.endswith('\tPASS') for row in rows), 'of': len(rows),
            'passed': [row.split('\t')[0] for row in rows if row.endswith('\tPASS')],
            'failed': [row.split('\t')[0] for row in rows if row.endswith('\tFAIL')],
            'complexity': metrics}


def outcome(trial: Path) -> dict:
    """How the run ended (harness/run_agent.py): trace, ended, trace_delivered; {} if unknown."""
    path = trial / 'agent' / 'outcome.json'
    return json.loads(path.read_text()) if path.exists() else {}


# The agent's own outcome: it ran out of time, or exited non-zero (its own crash).
AGENT_EXCEPTIONS = {None, 'AgentTimeoutError', 'NonZeroAgentExitCodeError'}


def void_reason(trial: Path) -> str | None:
    """Why a run is VOID (lost to the infrastructure, so not counted), else None: a Harbor
    exception other than the agent's own (container, verifier time-out, GatewayLost), no
    grade, or the run lost to the model gateway (outcome.json `ended: gateway`)."""
    result, ended = trial / 'result.json', outcome(trial).get('ended')
    if result.exists():
        error = (json.loads(result.read_text()).get('exception_info') or {}).get('exception_type')
        # Harbor names some agent exits by their output (e.g. ApiRateLimitError); outcome.json
        # says whether the run itself crashed, which is the agent's own failure.
        if error not in AGENT_EXCEPTIONS and ended != 'crash':
            return error
    if not (trial / 'verifier' / 'reward.txt').exists() or not (trial / 'verifier' / 'results').exists():
        return 'no grade'
    return 'gateway' if ended == 'gateway' else None


def trace_id(trial: Path) -> str | None:
    """The run's Intake trace ID: from outcome.json, else the `trace` line run_agent.py prints."""
    found, log = outcome(trial).get('trace'), trial / 'agent' / 'run.log'
    if not found and log.exists():
        line = re.search(r'^trace (\S+)$', log.read_text(errors='replace'), re.MULTILINE)
        found = line and line.group(1)
    return found


def scores(job: Path) -> None:
    for log in sorted(job.glob('*/agent/run.log')):
        trial = log.parent.parent
        session = trace_id(trial)
        if not session or not (trial / 'verifier' / 'reward.txt').exists():
            continue
        void = void_reason(trial)
        if void:  # not counted, so no grade on its trace: Compass does not judge it
            print(trial.name, session, 'skipped: void', void)
            continue
        # Helix 0.10 gives a trace its own ID; the ID NeMo Relay prints is its session_id.
        found = api('intake', 'traces?' + urllib.parse.urlencode({'filter[session_id]': session}))['data']
        if not found:  # e.g. a run killed before its trace was sent
            print(trial.name, session, 'skipped: no trace in Intake')
            continue
        span = found[0]['root_span_id']
        result = grade(trial)
        target = {'session_id': session, 'span_id': span}
        numbers = {'reward': result['reward'], 'iou': result['iou'],
                   **{f'complexity.{k}': v for k, v in result['complexity'].items()}}
        for name, value in numbers.items():
            if value is None:  # IoU the verifier could not measure
                continue
            api('intake', 'evaluator-results', {**target, 'name': name, 'data_type': 'NUMERIC',
                                                'value': value})
        api('intake', 'evaluator-results', {**target, 'name': 'failed-checks', 'data_type': 'TEXT',
                                            'string_value': ', '.join(result['failed']) or 'none'})
        print(trial.name, session, result)


def insights(path: Path, agent: str) -> None:
    import yaml

    found = yaml.safe_load(path.read_text()) or []
    try:
        for insight in found:
            # Helix serves Insights from its compass service. Compass names a trace by its session;
            # Studio opens it by its Intake ID, which each of its span IDs starts with.
            evidence = [{**e, 'trace_id': e['spans'][0]['span_id'].split('/')[0]}
                        if e.get('spans') and '/' in e['spans'][0]['span_id'] else e for e in insight['evidence']]
            body = {'title': insight['name'], 'agent': agent, 'description': insight['description'],
                    'evidence': evidence,
                    **{k: LEVELS.get(insight[k], insight[k]) for k in ('severity', 'confidence') if insight.get(k)}}
            if insight.get('id'):
                try:
                    api('compass', f"insights/{insight['id']}", body, 'PATCH')
                except urllib.error.HTTPError as error:
                    if error.code != 404:
                        raise
                    insight['id'] = None  # gone from Studio: create it again
            if not insight.get('id'):
                insight['id'] = api('compass', 'insights', body)['id']
            print(insight['id'], insight['name'])
    finally:  # keep the IDs of the ones created, even if a later one fails
        path.write_text(yaml.safe_dump(found, sort_keys=False, allow_unicode=True))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('scores').add_argument('job', type=Path, help='a Harbor job folder')
    found = commands.add_parser('insights')
    found.add_argument('insights', type=Path, help='insights.yml written by compass')
    found.add_argument('--agent', default='cad-agent')
    args = parser.parse_args()
    if args.command == 'scores':
        scores(args.job)
    else:
        insights(args.insights, args.agent)


if __name__ == '__main__':
    main()
