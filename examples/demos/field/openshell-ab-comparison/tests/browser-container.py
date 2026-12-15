# SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
# SPDX-License-Identifier: Apache-2.0

"""Run UI tests in a disposable copy with a recorded session, without host services."""
import shutil, pathlib, subprocess, time, urllib.request, os
shutil.copytree('/app', '/tmp/claw-ui', ignore=shutil.ignore_patterns('.git', '.lab-state', '.env*'))
# A synthetic file verifies Vite blocks env files without copying real credentials.
pathlib.Path('/tmp/claw-ui/.env').write_text('CLAW_PRIVATE_TEST_MARKER=must-not-be-served\n')
state = pathlib.Path('/tmp/claw-ui/.lab-state')
state.mkdir()
shutil.copy('/app/.lab-state/session.json', state / 'session.json')
log = open('/tmp/artifacts/vite.log', 'w')
server = subprocess.Popen(['node', 'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5173'], cwd='/tmp/claw-ui', stdout=log, stderr=log)
try:
    for attempt in range(50):
        try:
            urllib.request.urlopen('http://127.0.0.1:5173').close()
            break
        except Exception:
            time.sleep(.2)
    subprocess.run(['node', os.environ.get('CLAW_BROWSER_TEST', 'tests/live-browser.mjs')], cwd='/tmp/claw-ui', check=True)
finally:
    server.terminate()
    server.wait(timeout=10)
