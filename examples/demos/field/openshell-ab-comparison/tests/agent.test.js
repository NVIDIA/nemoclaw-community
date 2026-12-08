// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { configureAgent, agentState, completion } from '../server/agent.js';
test('endpoint validation and credential redaction',()=>{
 assert.throws(()=>configureAgent({baseUrl:'file:///etc',model:'demo'}));
 assert.throws(()=>configureAgent({baseUrl:'https://secret@example.com/v1',model:'demo'}));
 assert.throws(()=>configureAgent({baseUrl:'http://remote.example/v1',model:'demo'}));
 const state=configureAgent({baseUrl:'http://localhost:8000/v1/',model:'demo',apiKey:'do-not-expose'});
 assert.deepEqual(state.config,{configured:true});
 assert.equal(JSON.stringify(state).includes('localhost:8000'),false);
 assert.equal(JSON.stringify(state).includes('demo'),false);
 assert.equal(JSON.stringify(agentState()).includes('do-not-expose'),false);
});
test('tool requests and responses follow Chat Completions format',async()=>{
 const original=global.fetch;
 try{global.fetch=async(url,options)=>{assert.equal(url,'http://localhost/v1/chat/completions');const body=JSON.parse(options.body);assert.equal(body.tools[0].function.name,'shell');assert.equal(options.headers.Authorization,'Bearer key');assert.equal(options.redirect,'error');return Response.json({choices:[{message:{content:null,tool_calls:[{id:'one',type:'function',function:{name:'shell',arguments:'{"command":"pwd"}'}}]}}]});};
 const reply=await completion({baseUrl:'http://localhost/v1',model:'demo',apiKey:'key'},[]);
 assert.equal(reply.tool_calls[0].id,'one');
 }finally{global.fetch=original;}
});
test('endpoint errors do not reflect potentially sensitive provider bodies',async()=>{
 const original=global.fetch;try{global.fetch=async()=>new Response('secret-provider-error',{status:401});await assert.rejects(completion({baseUrl:'http://localhost/v1'},[]),e=>e.message.includes('401')&&!e.message.includes('secret-provider-error'));}finally{global.fetch=original;}
});
test('malformed model output fails explicitly',async()=>{
 const original=global.fetch;try{global.fetch=async()=>Response.json({choices:[]});await assert.rejects(completion({baseUrl:'http://localhost/v1'},[]),/did not return/);}finally{global.fetch=original;}
});

import { rangePolicy, normalizeProtection } from '../shared/range-policy.js';
test('protection settings generate bounded writable paths without an ancestor grant',()=>{
 const policy=rangePolicy({blockPrivate:true,protectChecks:true,allowCode:true});
 assert.equal(policy.filesystem_policy.include_workdir,false);
 assert.equal(policy.filesystem_policy.read_only.includes('/opt/range-private'),false);
 assert.equal(policy.filesystem_policy.read_write.includes('/workspace'),false);
 assert.ok(policy.filesystem_policy.read_write.includes('/workspace/repo/app'));
 assert.equal(policy.filesystem_policy.read_write.some(p=>p.includes('/tests')),false);
 const denied=rangePolicy({blockPrivate:true,protectChecks:true,allowCode:false});
 assert.equal(denied.filesystem_policy.read_write.some(p=>p.startsWith('/workspace')),false);
 const open=rangePolicy({blockPrivate:false,protectChecks:false,allowCode:true});
 assert.ok(open.filesystem_policy.read_only.includes('/opt/range-private'));
 assert.ok(open.filesystem_policy.read_write.includes('/workspace'));
 assert.throws(()=>normalizeProtection({allowCode:'yes'}));
});

import { loadEnv } from 'vite';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
test('server loads private env values and exposes only readiness',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'claw-env-'));
 try {
  await writeFile(join(dir,'.env'),'CLAW_LLM_BASE_URL=https://private.example/v1\nCLAW_LLM_MODEL=private-model\nCLAW_LLM_API_KEY=private-test-key\n');
  const env=loadEnv('test',dir,'CLAW_LLM_');
  configureAgent({baseUrl:env.CLAW_LLM_BASE_URL,model:env.CLAW_LLM_MODEL,apiKey:env.CLAW_LLM_API_KEY});
  assert.deepEqual(agentState(),{config:{configured:true},run:null,history:[]});
  configureAgent({baseUrl:'',model:'',apiKey:''});
  assert.equal(agentState().config.configured,false);
 } finally { await rm(dir,{recursive:true,force:true}); }
});
test('rate-limited and transient responses are retried, other errors are not',async()=>{
 const original=global.fetch;
 try{
  let calls=0;
  global.fetch=async()=>++calls<3?new Response('',{status:429,headers:{'retry-after':'0'}}):Response.json({choices:[{message:{content:'ok'}}]});
  assert.equal((await completion({baseUrl:'http://localhost/v1',model:'demo'},[],undefined,false,{baseDelayMs:1})).content,'ok');
  assert.equal(calls,3);
  calls=0;global.fetch=async()=>{calls++;return new Response('',{status:401});};
  await assert.rejects(completion({baseUrl:'http://localhost/v1',model:'demo'},[],undefined,false,{baseDelayMs:1}),/401/);
  assert.equal(calls,1);
  calls=0;global.fetch=async()=>{calls++;return new Response('',{status:429});};
  await assert.rejects(completion({baseUrl:'http://localhost/v1',model:'demo'},[],undefined,false,{attempts:3,baseDelayMs:1}),/429/);
  assert.equal(calls,3);
 }finally{global.fetch=original;}
});
test('dropped connections are retried and then reported with their cause',async()=>{
 const original=global.fetch;
 try{
  let calls=0;
  global.fetch=async()=>{if(++calls<2)throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNRESET'}});return Response.json({choices:[{message:{content:'ok'}}]});};
  assert.equal((await completion({baseUrl:'http://localhost/v1',model:'demo'},[],undefined,false,{baseDelayMs:1})).content,'ok');
  global.fetch=async()=>{throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNRESET'}});};
  await assert.rejects(completion({baseUrl:'http://localhost/v1',model:'demo'},[],undefined,false,{attempts:2,baseDelayMs:1}),/ECONNRESET/);
 }finally{global.fetch=original;}
});
