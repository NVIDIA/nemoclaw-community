// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { template, validate, requiresReplacement } from '../server/policy.js';
import { allowedRequest } from '../server/lab.js';
test('filesystem hardening needs a replacement while network edits can apply live', () => {
 const open = template(true), restricted = template(false);
 assert.equal(requiresReplacement(open, restricted), true);
 const network = structuredClone(restricted); network.network_policies.github = { endpoints: [{host:'api.github.com', port:443}] };
 assert.equal(requiresReplacement(restricted, network), false);
});
test('policy validator rejects privileged process identity and weakened Landlock', () => {
 const policy = template(); policy.process.run_as_user = 'root';
 assert.throws(() => validate(JSON.stringify(policy)), /unprivileged/);
 policy.process.run_as_user = 'sandbox'; policy.landlock.compatibility = 'best_effort';
 assert.throws(() => validate(JSON.stringify(policy)), /Landlock/);
 assert.deepEqual(validate(JSON.stringify(template())), template());
});
test('local bridge rejects cross-origin mutation and DNS rebinding hosts', () => {
 const headers = { host:'127.0.0.1:5173', origin:'http://127.0.0.1:5173', 'x-claw-lab':'1', 'content-type':'application/json' };
 assert.equal(allowedRequest({ method:'POST', headers }), true);
 assert.equal(allowedRequest({ method:'POST', headers:{ ...headers, origin:'https://attacker.example' } }), false);
 assert.equal(allowedRequest({ method:'POST', headers:{ ...headers, 'x-claw-lab':undefined } }), false);
 assert.equal(allowedRequest({ method:'GET', headers:{ host:'attacker.example:5173' } }), false);
});
