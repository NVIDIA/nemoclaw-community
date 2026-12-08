// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, symlinkSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'demo install '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin'), log = join(root, 'commands');
  mkdirSync(bin); mkdirSync(join(root, 'scripts'));
  copyFileSync(resolve('install.sh'), join(root, 'install.sh'));
  writeFileSync(join(root, 'package-lock.json'), '{}');
  writeFileSync(join(root, 'scripts/setup-lab.mjs'), '');
  writeFileSync(log, '');
  const shim = join(root, 'shim');
  writeFileSync(shim, `#!/bin/bash
name=\${0##*/}
printf '%s %s\\n' "$name" "$*" >> "$TEST_LOG"
case "$name" in
  dirname) printf '%s\\n' "\${1%/*}" ;;
  uname) if [ "$1" = -s ]; then echo Linux; else echo aarch64; fi ;;
  node)
    if [ "$1" = --version ]; then echo "v$TEST_NODE_VERSION"; else
      exec "$TEST_REAL_NODE" -e 'Object.defineProperty(process.versions,"node",{value:process.env.TEST_NODE_VERSION}); Object.defineProperty(process,"platform",{value:"linux"}); Object.defineProperty(process,"arch",{value:"arm64"}); eval(process.argv[1]);' "$2"
    fi ;;
  docker)
    if [ "$1" = info ]; then
      if [ "$TEST_DOCKER_DOWN" = 1 ]; then exit 1; fi
      echo "$TEST_DOCKER_VERSION"
    elif [ "$TEST_COMPOSE_MISSING" = 1 ]; then exit 1; fi ;;
esac
`, { mode: 0o755 });
  for (const name of ['dirname', 'uname', 'node', 'npm', 'git', 'python3', 'curl', 'tar', 'docker']) symlinkSync(shim, join(bin, name));
  return {
    run(args, overrides = {}) {
      writeFileSync(log, '');
      const result = spawnSync('/bin/bash', [join(root, 'install.sh'), ...args], {
        cwd: '/', encoding: 'utf8', env: { PATH: bin, TEST_LOG: log, TEST_REAL_NODE: process.execPath, TEST_NODE_VERSION: '22.12.0', TEST_DOCKER_VERSION: '28.0.0', TEST_DOCKER_DOWN: '0', TEST_COMPOSE_MISSING: '0', ...overrides },
      });
      return { ...result, commands: readFileSync(log, 'utf8') };
    },
  };
}

test('installer check works from another directory and never installs or starts', t => {
  const result = fixture(t).run(['--check']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /All host requirements passed/);
  assert.doesNotMatch(result.commands, /npm (ci|run)/);
});

test('installer reports all prerequisite failures before any installation', t => {
  const result = fixture(t).run([], { TEST_NODE_VERSION: '22.11.0', TEST_DOCKER_DOWN: '1', TEST_COMPOSE_MISSING: '1' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Node.js v22.11.0 is unsupported/);
  assert.match(result.stderr, /Compose plugin is missing/);
  assert.match(result.stderr, /Docker daemon is unavailable/);
  assert.doesNotMatch(result.commands, /npm (ci|run)/);
});

test('installer enforces supported Node and Docker versions', t => {
  const f = fixture(t);
  for (const version of ['20.19.0', '22.12.0', '24.0.0']) assert.equal(f.run(['--check'], { TEST_NODE_VERSION: version }).status, 0, version);
  for (const version of ['18.20.0', '20.18.0', '21.7.0', '22.11.0']) assert.equal(f.run(['--check'], { TEST_NODE_VERSION: version }).status, 1, version);
  assert.equal(f.run(['--check'], { TEST_DOCKER_VERSION: '27.5.0' }).status, 1);
});

test('installer runs setup in order and starts only when requested', t => {
  const f = fixture(t);
  const setup = f.run(['--no-start']);
  assert.equal(setup.status, 0, setup.stderr);
  assert.match(setup.commands, /npm ci\nnpm run lab:setup\nnpm run lab:preflight\n/);
  assert.doesNotMatch(setup.commands, /npm run dev/);
  const start = f.run([]);
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.commands, /npm run lab:preflight\nnpm run dev\n/);
});
