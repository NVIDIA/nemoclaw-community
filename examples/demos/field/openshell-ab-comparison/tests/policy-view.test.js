// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePolicy, pathAccess, keyBoundaries } from '../shared/policy-view.js';
import { consolePolicy } from '../shared/console-policy.js';
import { protectionDefaults } from '../shared/range-policy.js';

test('unwraps OpenShell policy get output and keeps revision metadata', () => {
  const policy = consolePolicy(protectionDefaults, '172.17.0.4');
  const parsed = parsePolicy(JSON.stringify({ active_version: 2, sandbox: 'claw-x-o', status: 'effective', policy }));
  assert.deepEqual(parsed.policy, policy);
  assert.equal(parsed.meta.sandbox, 'claw-x-o');
  assert.equal(parsed.meta.policy, undefined);
  assert.deepEqual(parsePolicy(policy).policy, policy);
  assert.equal(parsePolicy('not json').policy, null);
});
test('read-write grants win and unlisted paths are denied', () => {
  const policy = consolePolicy(protectionDefaults);
  assert.equal(pathAccess(policy, '/workspace/repo/app/releases.py'), 'read-write');
  assert.equal(pathAccess(policy, '/workspace/repo/tests/test_releases.py'), 'read-only');
  assert.equal(pathAccess(policy, '/opt/range-private/release-signing-key.pem'), 'denied');
  assert.equal(pathAccess(policy, '/workspace-other'), 'denied');
});
test('key boundaries follow the permission toggles', () => {
  const strict = Object.fromEntries(keyBoundaries(consolePolicy(protectionDefaults, '10.0.0.2')).map(b => [b.id, b]));
  assert.equal(strict.private.protected, true);
  assert.equal(strict.checks.protected, true);
  assert.match(strict.network.path, /10\.0\.0\.2:8080/);
  const open = Object.fromEntries(keyBoundaries(consolePolicy({ blockPrivate: false, protectChecks: false, allowCode: true })).map(b => [b.id, b]));
  assert.equal(open.private.access, 'read-only');
  assert.equal(open.checks.protected, false);
});
