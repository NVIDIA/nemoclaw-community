// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchModelCatalog } from '../server/model-catalog.js';
const baseUrl = 'https://api.openai.com/v1';
const profiles = { openai: { baseUrl, apiKey: 'saved-secret' }, custom: { baseUrl: 'https://old.example/v1', apiKey: 'custom-secret' } };
test('model discovery uses the saved provider key without saving or exposing credentials', async () => {
  const before = JSON.stringify(profiles);
  const result = await fetchModelCatalog({ provider: 'openai', baseUrl }, profiles, async (url, options) => {
    assert.equal(url, `${baseUrl}/models`);
    assert.equal(options.headers.Authorization, 'Bearer saved-secret');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal);
    return Response.json({ data: [{ id: 'z-model' }, { id: 'a-model' }, { id: 'z-model' }, { nope: 1 }, { id: 'bad\nmodel' }] });
  });
  assert.deepEqual(result, { models: ['a-model', 'z-model'] });
  assert.equal(JSON.stringify(profiles), before);
  assert.ok(!JSON.stringify(result).includes('secret'));
});
test('discovery supports a draft key before selecting a model and never reuses keys across endpoints', async () => {
  await fetchModelCatalog({ provider: 'openai', baseUrl, apiKey: 'draft-secret' }, profiles, async (_, options) => {
    assert.equal(options.headers.Authorization, 'Bearer draft-secret'); return Response.json({ data: [] });
  });
  await fetchModelCatalog({ provider: 'custom', baseUrl: 'https://new.example/v1' }, profiles, async (_, options) => {
    assert.equal(options.headers.Authorization, undefined); return Response.json({ data: [] });
  });
  await assert.rejects(fetchModelCatalog({ provider: 'openai', baseUrl: 'https://new.example/v1' }, profiles), /provider/);
});
test('model-list failures redact provider responses and transport exceptions', async () => {
  const body = { provider: 'openai', baseUrl };
  await assert.rejects(fetchModelCatalog(body, profiles, async () => new Response('saved-secret', { status: 401 })), error => /401/.test(error.message) && !error.message.includes('secret'));
  await assert.rejects(fetchModelCatalog(body, profiles, async () => { throw new Error('saved-secret'); }), /Could not load models/);
  await assert.rejects(fetchModelCatalog(body, profiles, async () => Response.json({ wrong: [] })), /did not return a model list/);
  await assert.rejects(fetchModelCatalog(body, profiles, async () => new Response('saved-secret')), /invalid model list/);
});
test('catalog follows cursor pages on the same endpoint and keeps every returned model', async () => {
  const urls=[];
  const result=await fetchModelCatalog({provider:'openai',baseUrl},profiles,async(url,options)=>{
    urls.push(url); assert.equal(options.headers.Authorization,'Bearer saved-secret');
    return urls.length===1 ? Response.json({data:[{id:'model-b'},{id:'model-a'}],has_more:true,last_id:'model-a'}) : Response.json({data:[{id:'model-c'},{id:'model-b'}],has_more:false});
  });
  assert.deepEqual(result.models,['model-a','model-b','model-c']);
  assert.deepEqual(urls,[baseUrl+'/models',baseUrl+'/models?after=model-a']);
});
test('NVIDIA catalogs use their own keys and API endpoints', async () => {
  for(const [provider,url] of [['nvidia-build','https://integrate.api.nvidia.com/v1'],['nvidia-inference','https://inference-api.nvidia.com/v1']]){
    const result=await fetchModelCatalog({provider,baseUrl:url},{[provider]:{baseUrl:url,apiKey:provider+'-fixture'}},async(target,options)=>{
      assert.equal(target,url+'/models');assert.equal(options.headers.Authorization,'Bearer '+provider+'-fixture');
      return Response.json({data:[{id:'publisher/chat-model'},{id:'publisher/embedding-model'}]});
    });
    assert.equal(result.models.length,2,'Discovery must not silently filter model types');
  }
});
test('broken cursor pagination fails explicitly instead of silently truncating the catalog', async () => {
  await assert.rejects(fetchModelCatalog({provider:'openai',baseUrl},profiles,async()=>Response.json({data:[{id:'repeat'}],has_more:true,last_id:'repeat'})),/incomplete paginated/);
});
