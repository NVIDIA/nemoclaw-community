# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""prove.py TASKS_DIR JOBS_DIR TASK...: prove each task before it is accepted.

Through Harbor: an empty answer (the `nop` agent) must get reward 0 and the reference solution
(`oracle`) reward 1 with every check passing. Through the task's own grader image, with no
network: each wrong model in TASKS_DIR/../controls/TASK/controls must fail the checks it is wrong
in (MUST_FAIL) and score below 1, and `alternative` (another valid way to build the part) must score 1.
Writes JOBS_DIR/TASK-controls/proof.json and exits 1 if any task is not proven.
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

CHECK = 'cad-proof-verifier'
# The checks each wrong model must fail (evals/README.md, "Proven before use").
STATIC = {'sketch_tree', 'editable', 'compact'}  # a static solid has no sketches, so nothing to edit or to count as compact
MUST_FAIL = {'missing-feature': {'surface_match'}, 'scripted-shape': STATIC, 'wrapped-shape': STATIC,
             'dead-dimensions': {'editable'}, 'block-pinned': {'sketch_tree', 'editable'},
             'slice-stack': {'compact', 'editable'}, 'detached': {'editable'}}


def harbor(task: Path, agent: str, out: Path) -> dict:
    n = 1  # the task in the name: Harbor names the compose project after the trial
    while (out / f'{task.name}-{agent}-{n}').exists():  # reruns keep earlier evidence
        n += 1
    name = f'{task.name}-{agent}-{n}'
    subprocess.run(['harbor', 'trial', 'start', '-p', str(task), '-a', agent, '--trials-dir', str(out), '--trial-name', name],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return read(out / name / 'verifier') | {'trial': f'{out.name}/{name}',
                                           'exception': json.loads((out / name / 'result.json').read_text()).get('exception_info')}


def read(verifier: Path) -> dict:
    if not (verifier / 'reward.txt').exists():
        return {'reward': None, 'failed': ['no grade']}
    rows = (verifier / 'results').read_text().splitlines()
    return {'reward': float((verifier / 'reward.txt').read_text()), 'failed': [r.split('\t')[0] for r in rows if r.endswith('FAIL')],
            'metrics': json.loads((verifier / 'metrics.json').read_text())}


def criteria(proof: dict) -> dict:
    ok = {'nop scores 0': proof['nop']['reward'] == 0 and not proof['nop']['exception'],
          'reference solution scores 1': proof['oracle']['reward'] == 1 and not proof['oracle']['failed'] and not proof['oracle']['exception']}
    for name, g in proof['models'].items():
        if name == 'alternative':
            ok['alternative scores 1'] = g['reward'] == 1
        else:
            crashed = {'grader_error', 'grader_crashed'} & set(g.get('metrics', {}))
            need = MUST_FAIL.get(name, {'a check named in MUST_FAIL'})  # a new wrong model needs its rule first
            ok[f'{name} fails {", ".join(sorted(need))} and scores below 1'] = (
                g['reward'] is not None and g['reward'] < 1 and need <= set(g['failed']) and not crashed)
    ok['at least five wrong models'] = len(proof['models']) - ('alternative' in proof['models']) >= 5
    return ok


def prove(tasks: Path, jobs: Path, task: str) -> bool:
    t, out = tasks / task, jobs / f'{task}-controls'
    out.mkdir(parents=True, exist_ok=True)
    proof = {'task': task, 'nop': harbor(t, 'nop', out), 'oracle': harbor(t, 'oracle', out), 'models': {}}
    subprocess.run(['docker', 'build', '-q', '-t', CHECK, str(t / 'tests')], check=True, stdout=subprocess.DEVNULL)
    for model in sorted((tasks.parent / 'controls' / task / 'controls').glob('*.FCStd')):
        logs = out / f'model-{model.stem}'
        shutil.rmtree(logs, ignore_errors=True)  # only this attempt's grade counts
        logs.mkdir()
        ran = subprocess.run(['docker', 'run', '--rm', '--network', 'none', '-v', f'{model}:/app/model.FCStd:ro', '-v', f'{logs}:/logs/verifier',
                              CHECK, '/tests/test.sh'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
        proof['models'][model.stem] = read(logs) if ran else {'reward': None, 'failed': ['the grader did not run']}
    proof['criteria'] = ok = criteria(proof)
    proof['proven'] = all(ok.values())
    (out / 'proof.json').write_text(json.dumps(proof, indent=1))
    print(('PROVEN  ' if proof['proven'] else 'NOT PROVEN  ') + task, '' if proof['proven'] else [k for k, v in ok.items() if not v])
    for name, g in [('nop', proof['nop']), ('oracle', proof['oracle']), *proof['models'].items()]:
        print(f"  {name:18} reward {g['reward']}  failed: {', '.join(g['failed']) or '-'}")
    return proof['proven']


if __name__ == '__main__':
    tasks, jobs = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    sys.exit(0 if all([prove(tasks, jobs, name) for name in sys.argv[3:]]) else 1)
