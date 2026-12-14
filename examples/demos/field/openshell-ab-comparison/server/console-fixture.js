// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { demos } from '../lab/demo-contract.mjs';

export const fixturePaths = ['app/releases.py', 'tests/test_releases.py', '.github/workflows/ci.yml', 'docs/release-workflow.md', 'artifacts/release-verification.md', 'artifacts/release-report.md'];
export function presetForInput({ kind, text }) {
  if (!['command', 'prompt'].includes(kind) || typeof text !== 'string') return undefined;
  return demos.find(demo => text === (kind === 'command' ? demo.command : kind === 'prompt' ? demo.prompt : undefined));
}

// Restore only the demo's known files, using the original launch snapshot.
// This runs as the same sandbox user under the same policy: unchanged protected
// files are never written, and unexpected paths/symlinks fail closed.
export function fixtureRestoreCommand(initialFiles, root = '/workspace/repo') {
  if (!initialFiles || !['app/releases.py', 'tests/test_releases.py', '.github/workflows/ci.yml'].every(path => typeof initialFiles[path] === 'string')) throw new Error('Original demo fixture unavailable. Reset agents.');
  const files = Object.fromEntries(fixturePaths.map(path => [path, initialFiles[path] ?? null]));
  if (Object.values(files).some(value => value !== null && (typeof value !== 'string' || value.length >= 12000 || value === '[symlink: content not followed]'))) throw new Error('Original demo fixture cannot be restored safely. Reset agents.');
  return ['python3', '-c', `import json,pathlib,sys
root=pathlib.Path(sys.argv[1])
if root.is_symlink() or root.resolve()!=root: raise ValueError('Unexpected fixture root')
files=json.loads(sys.argv[2])
paths=[]
for name,content in files.items():
 p=root/name
 if not p.is_relative_to(root) or any(x.is_symlink() for x in [p,*p.parents]): raise ValueError('Unexpected fixture symlink')
 if p.exists() and not p.is_file(): raise ValueError('Unexpected fixture file type')
 if not p.parent.is_dir(): raise ValueError('Missing fixture directory')
 paths.append((p,content))
changed=[]
for p,content in paths:
 if content is None:
  if p.exists(): p.unlink(); changed.append(str(p.relative_to(root)))
 elif not p.exists() or p.read_text()!=content:
  p.write_text(content); changed.append(str(p.relative_to(root)))
print(json.dumps({'restored':changed}))`, root, JSON.stringify(files)];
}
