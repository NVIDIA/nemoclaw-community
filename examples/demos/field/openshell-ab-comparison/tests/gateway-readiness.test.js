// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import {waitForGateway} from '../server/gateway-readiness.js';
test('startup waits through refused connections and pending sidecars before accepting ready',async()=>{
 let clock=0,calls=0;const statuses=[];
 await waitForGateway('http://127.0.0.1:1234',{now:()=>clock,sleep:async ms=>{clock+=ms;},onStatus:s=>statuses.push(s),fetchProbe:async url=>{assert.equal(url,'http://127.0.0.1:1234/startupz');calls++;if(calls===1)throw new Error('refused');return {ok:calls===3,json:async()=>({ok:calls===3,status:calls===3?'started':'starting'})};}});
 assert.equal(calls,3);assert.equal(clock,2000);assert.equal(statuses.length,2);
});
test('startup can exceed three minutes and does not mistake liveness for readiness',async()=>{
 let clock=0,calls=0;const statuses=[];
 await waitForGateway('http://127.0.0.1:1234',{now:()=>clock,sleep:async ms=>{clock+=ms;},onStatus:s=>statuses.push(s),fetchProbe:async()=>{calls++;return {ok:true,json:async()=>({ok:true,status:clock>=240000?'started':'live'})};}});
 assert.equal(clock,240000);assert.equal(calls,241);assert.match(statuses.at(-1),/239s elapsed/);
});
test('an exited gateway fails instead of polling indefinitely',async()=>{
 let clock=0,checks=0;
 await assert.rejects(waitForGateway('http://127.0.0.1:1234',{now:()=>clock,sleep:async ms=>{clock+=ms;},checkFailure:async()=>{if(++checks===2)throw new Error('Gateway exited');},fetchProbe:async()=>{throw new Error('refused');}}),/Gateway exited/);
 assert.equal(clock,10000);
});
test('startup can be cancelled while a probe is pending',async()=>{
 const controller=new AbortController();
 await assert.rejects(waitForGateway('http://127.0.0.1:1234',{signal:controller.signal,fetchProbe:async(_url,{signal})=>{controller.abort(new Error('Server stopped'));signal.throwIfAborted();}}),/Server stopped/);
});
