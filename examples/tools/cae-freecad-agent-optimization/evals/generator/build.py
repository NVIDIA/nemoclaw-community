# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""build.py DEST TASK...: generate the named tasks of suite.json as Harbor tasks under DEST.

For each task: the part (gen.py in the agent's image), then a task directory scaffolded by
`harbor task init` and filled in: the mesh for the agent, the reference solution, and the
grader's copy of the mesh with the reference's counts. The wrong models go to
DEST/../controls/TASK (they are proof material, not part of a task). Needs Docker and the
`cad-env` image (docker build -t cad-env -f harness/Dockerfile harness).
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SUITE = json.loads((HERE / 'suite.json').read_text())
INSTRUCTION = ('Reconstruct the part in /app/reference.obj as a parametric FreeCAD model. Build it in a new '
               'document named Model and save it as /app/model.FCStd.\n')
TOML = '''schema_version = "1.4"
artifacts = ["/app/model.FCStd"]

[task]
name = "nvidia/{task}"
version = "1.0.0"
description = "Turn the mesh of one part into an editable parametric FreeCAD model"
keywords = ["cad", "freecad", "{family}"]
[[task.authors]]
name = "NVIDIA"

[metadata]
split = "{split}"
family = "{family}"

# Graded from the saved model alone, in its own container (cad-verifier) with no network.
[verifier]
timeout_sec = 300.0
environment_mode = "separate"
network_mode = "{verifier_network}"
collect = []

[verifier.env]

[verifier.environment]
network_mode = "{verifier_network}"
memory_mb = 3072

# The harness stops the agent itself after CAD_AGENT_TIMEOUT seconds; Harbor's limit is the backstop.
[agent]
timeout_sec = 660.0
{agent_network}

[environment]
network_mode = "{environment_network}"
build_timeout_sec = 600.0
os = "linux"
memory_mb = 3072
mcp_servers = []

[environment.env]
CAD_AGENT_TIMEOUT = "600"
CAD_HELIX_URL = "${{CAD_HELIX_URL:-http://host.docker.internal:8080}}"
NHX_WORKSPACE = "${{NHX_WORKSPACE:-default}}"

[solution.env]
'''
# Network policy per phase; `--open` builds tasks for a Docker that cannot enforce it.
CLOSED = {'verifier_network': 'no-network', 'environment_network': 'no-network',
          'agent_network': 'network_mode = "allowlist"\nallowed_hosts = ["host.docker.internal"]'}
OPEN = {'verifier_network': 'public', 'environment_network': 'public', 'agent_network': 'network_mode = "public"'}

WHAT = {
    'revolved': 'a revolved part: a stepped body with a flange and an axial bore',
    'prismatic': 'a prismatic part: a plate or block with pockets and through holes',
    'shell': 'a thin-walled open housing with a constant wall and floor thickness',
    'lofted': 'a lofted part: a transition between two different cross-sections',
    'swept': 'a swept part: a section carried along a curved path',
    'handmade': 'a hand-made real part',
}
HARD = {
    'revolved': ', with a bolt circle of holes and a keyway',
    'prismatic': ', stepped, with a raised boss, a rib, a slot and holes',
    'shell': ', with internal bosses and a side opening',
    'lofted': ', with a mounting flange and a through bore',
}


def run(*cmd, **kw):
    subprocess.run(cmd, check=True, **kw)


def build(dest: Path, task: str, network: dict) -> None:
    spec = SUITE[task]
    work = dest.parent / 'controls' / task
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    if spec['family'] == 'handmade':  # its own mesh and reference solution; the counts are read from it
        part = ROOT / spec['part']
        shutil.copy(part / 'reference.obj.gz', work)
        if spec.get('solution'):  # the part's own model does not meet the Ethos: a script rebuilds the reference solution
            run('docker', 'run', '--rm', '--network', 'none', '-v', f'{ROOT}:/w', '-w', '/w', '-e',
                f'OUT=/w/{work.relative_to(ROOT)}/reference-solution.FCStd', 'cad-env',
                'timeout', '280', 'freecadcmd', spec['solution'], stdout=subprocess.DEVNULL)
        else:
            shutil.copy(part / 'reference-solution.FCStd', work)
    gen = json.dumps({**spec, 'out': f'/w/{work.relative_to(ROOT)}'})
    run('docker', 'run', '--rm', '--network', 'none', '-v', f'{ROOT}:/w', '-w', '/w', '-e', f'GEN={gen}', 'cad-env',
        'timeout', '280', 'freecadcmd', 'evals/generator/gen.py', stdout=subprocess.DEVNULL)
    if not (work / 'expected.json').exists():
        sys.exit(f'{task}: the generator wrote no part (run it by hand to see why)')
    t = dest / task
    shutil.rmtree(t, ignore_errors=True)
    run('harbor', 'task', 'init', f'nvidia/{task}', '--tasks-dir', str(dest), '--author', 'NVIDIA', '--no-pytest',
        '--verifier-mode', 'separate', '--description', 'cad', stdout=subprocess.DEVNULL)
    (t / 'instruction.md').write_text(INSTRUCTION)
    (t / 'task.toml').write_text(TOML.format(task=task, **spec, **network))
    (t / 'environment' / 'Dockerfile').write_text(
        '# The agent\'s image (harness/Dockerfile, built as cad-env) with this task\'s mesh.\n'
        'FROM cad-env\nCOPY reference.obj.gz /tmp/\n'
        'RUN gunzip -c /tmp/reference.obj.gz > /app/reference.obj && rm /tmp/reference.obj.gz\n')
    shutil.copy(work / 'reference.obj.gz', t / 'environment')
    (t / 'tests' / 'Dockerfile').write_text(
        '# The grader\'s image (evals/verifier, built as cad-verifier) with this task\'s mesh and counts.\n'
        'FROM cad-verifier\nCOPY . /tests/\n')
    (t / 'tests' / 'test.sh').write_text('#!/bin/bash\nexec /verifier/grade.sh\n')
    shutil.copy(work / 'reference.obj.gz', t / 'tests')
    shutil.copy(work / 'expected.json', t / 'tests')
    (t / 'solution' / 'solve.sh').write_text(
        '#!/bin/bash\n# The reference solution' + ('' if spec.get('solution') else ': the model this task\'s mesh was exported from') + '.\n'
        'cp "$(dirname "$0")/reference-solution.FCStd" /app/model.FCStd\n')
    shutil.copy(work / 'reference-solution.FCStd', t / 'solution')
    expected = json.loads((work / 'expected.json').read_text())
    family, hard = spec['family'], spec.get('hard')
    what = WHAT[family] + (HARD[family] if hard else '')
    pose = {'aligned': 'turned by quarter turns and moved off the origin', 'free': 'freely rotated and moved off the origin'}.get(
        expected.get('pose'), 'as it was drawn')
    reference = (f"The reference solution, [solution/reference-solution.FCStd](solution/reference-solution.FCStd), is rebuilt from\n"
                 f"the mesh by `{spec['solution']}`, because the model that came with the part does not meet the Ethos."
                 if spec.get('solution') else
                 'The model the mesh was exported from is the reference solution,\n'
                 '[solution/reference-solution.FCStd](solution/reference-solution.FCStd).')
    origin = '' if family == 'handmade' else f", generated by `evals/generator/gen.py` from seed {spec['seed']}" + (
        f", size class `{spec['size']}` (outside the train range)" if spec.get('size') else '') + (', harder variant' if hard else '')
    (t / 'README.md').write_text((HERE / 'task-readme.md').read_text().format(
        task=task, title=what.split(':')[0].split(',')[0], split=spec['split'].capitalize(), family=family, origin=origin, what=what, pose=pose, reference=reference))
    for script in ('tests/test.sh', 'solution/solve.sh'):
        (t / script).chmod(0o755)
    (t / '.gitignore').unlink(missing_ok=True)
    for extra in ('reference.obj.gz', 'reference-solution.FCStd'):
        (work / extra).unlink()
    print(f'built {t.relative_to(ROOT)}')


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if a != '--open']
    for name in args[1:]:
        build(Path(args[0]).resolve(), name, OPEN if '--open' in sys.argv else CLOSED)
