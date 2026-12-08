// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import {dockerUiOrigin,dashboardBrowserUrl,laneBrowserOrigin} from '../server/openclaw-ui.js';

test('dashboard ports must be localhost-only valid Docker bindings',()=>{
 assert.equal(dockerUiOrigin('127.0.0.1:54321\n'),'http://127.0.0.1:54321');
 for(const binding of ['0.0.0.0:54321','[::]:54321','127.0.0.1:0','127.0.0.1:65536']) assert.throws(()=>dockerUiOrigin(binding));
});
test('browser handoff preserves the one-time credential on the forwarded origin',()=>{
 const output=JSON.stringify({ok:true,browserUrl:'http://127.0.0.1:18789/chat#bootstrap=one-time-test',url:'http://127.0.0.1:18789/#token=shared-secret'});
 assert.equal(dashboardBrowserUrl(output,'http://127.0.0.1:54321'),'http://127.0.0.1:54321/chat#bootstrap=one-time-test');
 for(const data of [{ok:false},{ok:true,url:'http://127.0.0.1:18789/#token=secret'},{ok:true,browserUrl:'https://example.com/#bootstrap=test'}]) assert.throws(()=>dashboardBrowserUrl(JSON.stringify(data),'http://127.0.0.1:54321'));
 assert.throws(()=>dashboardBrowserUrl(output,'http://example.com:54321'));
});

test('browser pairing uses the forwarded WebSocket origin as well as the page origin',()=>{
 const fragment=new URLSearchParams({bootstrapToken:'one-time-test',bootstrapProfile:'owner',gatewayUrl:'ws://127.0.0.1:18789/'});
 const result=new URL(dashboardBrowserUrl(JSON.stringify({ok:true,browserUrl:`http://127.0.0.1:18789/#${fragment}`}), 'http://127.0.0.1:54321'));
 const params=new URLSearchParams(result.hash.slice(1));
 assert.equal(result.origin,'http://127.0.0.1:54321');
 assert.equal(params.get('gatewayUrl'),'ws://127.0.0.1:54321/');
 assert.equal(params.get('bootstrapToken'),'one-time-test');
 assert.equal(params.get('bootstrapProfile'),'owner');
 fragment.set('gatewayUrl','ws://example.com/');
 assert.throws(()=>dashboardBrowserUrl(JSON.stringify({ok:true,browserUrl:`http://127.0.0.1:18789/#${fragment}`}), 'http://127.0.0.1:54321'));
});
test('the two agent dashboards use different browser hosts so their cookies stay separate',()=>{
 const docker=laneBrowserOrigin('baseline','http://127.0.0.1:54321'), openshell=laneBrowserOrigin('openshell','http://127.0.0.1:54322');
 assert.equal(docker,'http://localhost:54321');assert.equal(openshell,'http://127.0.0.1:54322');
 assert.notEqual(new URL(docker).hostname,new URL(openshell).hostname);
 const output=JSON.stringify({ok:true,browserUrl:'http://127.0.0.1:18789/chat#bootstrap=one-time-test&gatewayUrl=ws%3A%2F%2F127.0.0.1%3A18789'});
 const url=new URL(dashboardBrowserUrl(output,docker));
 assert.equal(url.origin,'http://localhost:54321');
 assert.equal(new URLSearchParams(url.hash.slice(1)).get('gatewayUrl'),'ws://localhost:54321/');
});
