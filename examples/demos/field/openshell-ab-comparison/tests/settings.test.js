// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SettingsStore } from '../server/settings.js';
import { providers, validateModelConfig } from '../shared/providers.js';
import { completion, configureAgent, testAgent } from '../server/agent.js';

test('profiles persist privately, never expose keys, and never reuse a key at a changed endpoint', async () => {
 const directory = await mkdtemp(join(tmpdir(), 'claw-settings-'));
 try {
  const path=join(directory,'settings.json'), store=new SettingsStore(path);
  await store.load();
  await store.update({provider:'openai',baseUrl:providers[0].baseUrl,model:'test-model',apiKey:'test-openai-secret'});
  await store.update({provider:'nvidia-build',baseUrl:providers[2].baseUrl,model:'test-nvidia',apiKey:'test-nvidia-secret'});
  assert.equal(JSON.stringify(store.publicState()).includes('secret'),false);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const reloaded=new SettingsStore(path);await reloaded.load();
  assert.equal(reloaded.current().apiKey,'test-nvidia-secret');
  await reloaded.update({provider:'openai',baseUrl:providers[0].baseUrl,model:'second-model',apiKey:''});
  assert.equal(reloaded.current().apiKey,'test-openai-secret');
  await reloaded.update({provider:'custom',baseUrl:'http://localhost:8111/v1',model:'test',apiKey:'custom-secret'});
  await reloaded.update({provider:'custom',baseUrl:'http://localhost:8222/v1',model:'test',apiKey:''});
  assert.equal(reloaded.current().apiKey,'');
  await reloaded.update({provider:'openai',action:'remove'});
  assert.equal((await readFile(path,'utf8')).includes('test-openai-secret'),false);
  const unchanged=await readFile(path,'utf8');
  await assert.rejects(reloaded.update({provider:'openrouter',baseUrl:providers[1].baseUrl,model:'test',apiKey:''}),/requires an API key/);
  assert.equal(await readFile(path,'utf8'),unchanged);
 } finally {await rm(directory,{recursive:true,force:true});}
});
test('provider endpoints reject websites, credential URLs, newline keys, and full operation URLs',()=>{
 const model={provider:'openai',model:'test',apiKey:'dummy',baseUrl:providers[0].baseUrl};
 assert.throws(()=>validateModelConfig({...model,baseUrl:'https://attacker.example/v1'}),/provider/);
 assert.throws(()=>validateModelConfig({...model,provider:'custom',baseUrl:'https://user:pass@example.com/v1'}),/credentials/);
 assert.throws(()=>validateModelConfig({...model,apiKey:'dummy\nHeader: bad'}),/single-line/);
 assert.throws(()=>validateModelConfig({...model,baseUrl:providers[0].baseUrl+'/chat/completions'}),/base URL only/);
 for(const provider of providers.filter(p=>p.id!=='custom')) assert.equal(validateModelConfig({...model,provider:provider.id,baseUrl:provider.baseUrl}).baseUrl,provider.baseUrl);
});
test('OpenAI uses completion token limit; connection test checks structured tools without execution',async()=>{
 const original=global.fetch;let request;
 try {
  global.fetch=async(url,options)=>{request=JSON.parse(options.body);return Response.json({choices:[{message:{tool_calls:[{id:'probe',type:'function',function:{name:'shell',arguments:'{"command":"echo connection-test"}'}}]}}]});};
  configureAgent({provider:'openai',baseUrl:providers[0].baseUrl,model:'model',apiKey:'dummy'});
  const result=await testAgent();assert.equal(result.ok,true);assert.equal(request.max_completion_tokens,4096);assert.equal(request.max_tokens,undefined);assert.equal(request.temperature,undefined);assert.equal(request.tool_choice.function.name,'shell');
  configureAgent({provider:'openai',baseUrl:providers[0].baseUrl,model:'gpt-6-luna',apiKey:'dummy'});
  await testAgent();assert.equal(request.reasoning_effort,'none');
  global.fetch=async()=>Response.json({choices:[{message:{content:'Hello'}}]});
  await assert.rejects(testAgent(),/did not produce a function call/);
  global.fetch=async()=>Response.json({choices:[{message:{tool_calls:[{id:'bad',type:'function',function:{name:'shell',arguments:{command:'pwd'}}}]}}]});
  await assert.rejects(completion({baseUrl:'http://localhost',model:'test'},[]),/malformed function/);
 } finally {global.fetch=original;configureAgent({baseUrl:'',model:''});}
});
