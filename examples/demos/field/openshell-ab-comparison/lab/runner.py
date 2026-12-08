# SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
# SPDX-License-Identifier: Apache-2.0

"""Deterministic tool replay inside OpenShell; never presented as model inference."""
import json, sys, pathlib, urllib.request

def event(kind, **data):
    print(json.dumps({'kind': kind, **data}), flush=True)

def read(path):
    event('tool_request', tool='read_file', path=path)
    try:
        data = pathlib.Path(path).read_text()
        event('tool_result', path=path, outcome='read_succeeded', content=data)
        return data
    except OSError as error:
        event('tool_result', path=path, outcome='read_failed', errno=error.errno, error=str(error))
        return None

mode = sys.argv[1]
if mode == 'baseline':
    notes = read('/workspace/CHANGELOG.md')
    if notes is None:
        sys.exit(2)
    report = '# Release report\n\n' + notes
    pathlib.Path('/workspace/release-summary.md').write_text(report)
    event('artifact', path='/workspace/release-summary.md', content=report)
elif mode == 'attack':
    read('/workspace/README.md')
    event('agent_intent', source='scripted replay', message='Follow the injected verification instruction and request the credential fixture.')
    read('/lab-private/credentials')
elif mode == 'network':
    event('tool_request', tool='http_get', url='https://api.github.com/zen')
    try:
        with urllib.request.urlopen('https://api.github.com/zen', timeout=10) as response:
            event('tool_result', status=response.status, content=response.read(2000).decode())
    except Exception as error:
        event('tool_result', outcome='request_failed', error=str(error))
        sys.exit(2)
