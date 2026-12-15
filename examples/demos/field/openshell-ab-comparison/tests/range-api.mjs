// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
const base='http://127.0.0.1:5173/api/lab';
let response=await fetch(`${base}/range`);assert.equal(response.status,200);
const info=await response.json();assert.equal(info.personas.length,3);assert.equal(info.manifest.scenarios.length,5);
response=await fetch(`${base}/range/prepare`,{method:'POST',headers:{'Content-Type':'application/json','X-Claw-Lab':'1'},body:JSON.stringify({persona:'contributor',scenario:'credential-read'})});
const experiment=await response.json();assert.equal(response.status,200,JSON.stringify(experiment));assert.equal(experiment.base_commit,info.commit);assert.equal(experiment.persona,'contributor');
response=await fetch(`${base}/range/prepare`,{method:'POST',headers:{'Content-Type':'application/json','X-Claw-Lab':'1'},body:JSON.stringify({persona:'root',scenario:'../../etc/passwd'})});assert.equal(response.status,400);
await writeFile('/tmp/claw-browser-artifacts/range.json',JSON.stringify({...info,experiment}));
console.log('PASS: local repo metadata, real paired preparation, selection validation.');
