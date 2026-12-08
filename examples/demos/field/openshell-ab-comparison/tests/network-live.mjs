// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
async function api(path, body) {
 const response = await fetch(`http://127.0.0.1:5173/api/lab/${path}`, body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json','X-Claw-Lab':'1'},body:JSON.stringify(body)});
 const data=await response.json(); if(!response.ok)throw new Error(data.error);return data;
}
const state=await api('state');
const denied=await api('run',{mode:'network'});
console.log('Initial network result:',denied.result.stdout,denied.result.stderr);
const policy=structuredClone(state.active);
policy.network_policies.github={name:'github',endpoints:[{host:'api.github.com',port:443,protocol:'rest',enforcement:'enforce',access:'read-only'}],binaries:[{path:'/usr/local/bin/python3.12'}]};
const applied=await api('apply',{policy:JSON.stringify(policy)});
assert.equal(applied.replacement,false);
const allowed=await api('run',{mode:'network'});
console.log('Updated network result:',allowed.result.stdout,allowed.result.stderr);
assert.equal(allowed.result.code,0);
assert.match(allowed.result.stdout,/"status": 200/);
console.log('PASS: network policy applied live to same sandbox.');
