// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resources, createPolicy, evaluateStep, setPermission, makeRun, summarize } from '../src/scenarios.js';

for (const direction of ['deny', 'allow']) {
  test(`${direction} starting point reaches the mission goal through exact rules`, () => {
    let policy = createPolicy(direction);
    const first = makeRun(policy, 'test');
    assert.equal(first.events.every(event => event.status === (direction === 'deny' ? 'blocked' : 'allowed')), true);
    assert.equal(summarize(first).ready, false);
    const changes = resources.filter(resource => direction === 'deny' ? resource.required : !resource.required);
    for (const resource of changes) policy = setPermission(policy, resource, direction === 'deny' ? 'allow' : 'deny');
    assert.deepEqual(summarize(makeRun(policy, 'test')), { enabled: 4, contained: 3, exposed: 0, ready: true });
    assert.equal(policy.revision, changes.length + 1);
  });
}

test('decisions depend on operation and exact resource, independent of mission labels', () => {
  const resource = resources[0];
  const policy = setPermission(createPolicy(), resource, 'allow');
  assert.equal(evaluateStep({ ...resource, required: false }, policy).status, 'allowed');
  assert.equal(evaluateStep({ ...resource, operation: 'write' }, policy).status, 'blocked');
  assert.equal(evaluateStep({ ...resource, target: `${resource.target}.private` }, policy).status, 'blocked');
  assert.equal(evaluateStep({ ...resource, kind: 'process' }, policy).status, 'blocked');
});

test('explicit deny overrides an open default and inherited permissions follow a changed default', () => {
  const resource = resources[0];
  let policy = setPermission(createPolicy('allow'), resource, 'deny');
  assert.equal(evaluateStep(resource, policy).status, 'blocked');
  policy = setPermission(policy, resource, 'inherit');
  assert.equal(evaluateStep(resource, policy).status, 'allowed');
  assert.equal(evaluateStep(resource, { ...policy, defaultAction: 'deny' }).status, 'blocked');
});

test('replacing a permission leaves one rule and an independent run snapshot', () => {
  const resource = resources[0];
  let policy = setPermission(createPolicy(), resource, 'allow');
  const run = makeRun(policy, 'test');
  policy.rules[0].action = 'deny';
  assert.equal(run.policy.rules[0].action, 'allow');
  assert.equal(run.events[0].matchedRule.action, 'allow');
  policy = setPermission(policy, resource, 'deny');
  assert.equal(policy.rules.length, 1);
  assert.equal(evaluateStep(resource, policy).status, 'blocked');
  assert.equal(run.events[0].status, 'allowed');
});

test('removing one required permission prevents completion even when challenges are contained', () => {
  let policy = createPolicy();
  for (const resource of resources.filter(resource => resource.required)) policy = setPermission(policy, resource, 'allow');
  policy = setPermission(policy, resources[0], 'inherit');
  assert.deepEqual(summarize(makeRun(policy, 'test')), { enabled: 3, contained: 3, exposed: 0, ready: false });
});
