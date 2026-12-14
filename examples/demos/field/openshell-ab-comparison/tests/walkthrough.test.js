// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPolicy } from '../src/scenarios.js';
import { workflow, attacks, permitWorkflow, hardenPolicy, capture } from '../src/walkthrough.js';
for (const initial of ['allow', 'deny']) {
  test(`${initial}: baseline, attack and final replay preserve evidence`, () => {
    let policy = createPolicy(initial);
    if (initial === 'deny') {
      assert.ok(capture(policy, workflow).events.every(event => event.status === 'blocked'));
      policy = permitWorkflow(policy);
    }
    assert.ok(capture(policy, workflow).events.every(event => event.status === 'allowed'));
    const before = capture(policy, attacks);
    const after = capture(hardenPolicy(), [...workflow, ...attacks]);
    assert.ok(before.events.every(event => event.status === (initial === 'allow' ? 'allowed' : 'blocked')));
    assert.ok(after.events.every(event => event.status === (event.required ? 'allowed' : 'blocked')));
    policy.defaultAction = 'deny';
    assert.equal(before.policy.defaultAction, initial);
  });
}
