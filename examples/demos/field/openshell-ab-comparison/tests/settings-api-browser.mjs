// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// End-to-end local test with disposable settings and a fake model endpoint; no provider calls.
import assert from 'node:assert/strict';
import { createServer as httpServer } from 'node:http';
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
const root=process.cwd(), temp=await mkdtemp(join(tmpdir(),'claw-settings-e2e-'));
let vite,browser,testPage;let modelRequests=0;
const stub=httpServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);assert.equal(req.headers.authorization,'Bearer fixture-key');assert.equal(body.tool_choice.function.name,'shell');modelRequests++;res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{message:{tool_calls:[{id:'probe',type:'function',function:{name:'shell',arguments:'{"command":"echo connection-test"}'}}]}}]}));});
await new Promise(resolve=>stub.listen(0,'127.0.0.1',resolve));
process.chdir(temp);
try {
 vite=await createServer({root,configFile:join(root,'vite.config.js'),server:{host:'127.0.0.1',port:5191,strictPort:true,watch:{ignored:['**/*']}},logLevel:'error'});await vite.listen();
 const base='http://127.0.0.1:5191';
 const range=await fetch(base+'/api/lab/range');assert.equal(range.status,200);assert.equal((await range.json()).fixtureSource,'bundled');
 const reject=await fetch(base+'/api/lab/settings',{method:'POST',headers:{origin:'https://attacker.invalid','Content-Type':'application/json'},body:'{}'});assert.equal(reject.status,403);
 browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 const page=testPage=await browser.newPage({viewport:{width:1440,height:1050}});const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://fonts.googleapis.com/**',route=>route.abort());
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:'OpenShell lab',exact:true}).waitFor();
 assert.equal(await page.getByText(/ENOENT/).count(),0);
 await page.getByText('Connect a model before running a live experiment',{exact:true}).waitFor();
 assert.equal((await fetch(base+'/favicon.svg')).status,200);
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();
 await page.getByLabel('Provider',{exact:true}).waitFor();
 for(const [id,url] of [['openai','https://api.openai.com/v1'],['openrouter','https://openrouter.ai/api/v1'],['nvidia-build','https://integrate.api.nvidia.com/v1'],['nvidia-inference','https://inference-api.nvidia.com/v1']]){
  await page.getByLabel('Provider',{exact:true}).selectOption(id);assert.equal(await page.getByLabel('API base URL',{exact:true}).inputValue(),url);
 }
 await page.getByLabel('Provider',{exact:true}).selectOption('custom');
 await page.getByLabel('API base URL',{exact:true}).fill(`http://127.0.0.1:${stub.address().port}/v1`);
 await page.getByLabel('Model ID',{exact:true}).fill('fixture-model');
 await page.getByLabel('API key',{exact:true}).fill('fixture-key');
 await page.getByRole('button',{name:'Save settings',exact:true}).click();
 await page.getByText('Settings saved and active. Test the connection to verify model access.',{exact:true}).waitFor();
 assert.equal(await page.locator('input[type=password]').inputValue(),'');
 const settingsText=await(await fetch(base+'/api/lab/settings')).text();assert.equal(settingsText.includes('fixture-key'),false);
 assert.equal((await stat(join(temp,'.lab-state/model-settings.json'))).mode&0o777,0o600);
 const secretFile=await fetch(base+'/.lab-state/model-settings.json');assert.notEqual(secretFile.status,200);assert.equal((await secretFile.text()).includes('fixture-key'),false);
 await page.getByRole('button',{name:'Test connection',exact:true}).click();
 await page.getByText('Connection and tool calling verified. No command was executed.',{exact:true}).waitFor();assert.equal(modelRequests,1);
 assert.equal(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}).includes('fixture-key')),false);
 await page.reload({waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'Remove profile',exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelector('input[placeholder="Exact model ID from your provider"]')?.value==='fixture-model');
 assert.equal(await page.getByLabel('Model ID',{exact:true}).inputValue(),'fixture-model');
 await page.screenshot({path:'/tmp/claw-settings-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:'/tmp/claw-settings-mobile.png',fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Settings mobile overflow');
 await page.getByRole('button',{name:'Remove profile',exact:true}).click();
 await page.getByText('Provider profile and its saved API key removed.',{exact:true}).waitFor();
 assert.equal((await readFile(join(temp,'.lab-state/model-settings.json'),'utf8')).includes('fixture-key'),false);
 await page.getByRole('button',{name:'Lab',exact:true}).click();
 await page.getByRole('heading',{name:'OpenShell lab',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Run experiment',exact:true}).isDisabled(),true);
 await page.screenshot({path:'/tmp/claw-lab-mobile.png',fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Lab mobile overflow');
 assert.deepEqual(errors,[]);
 console.log('PASS: real fixture API, all provider presets, save/reload/remove, secret redaction and file access denial, local tool-call probe, no browser key storage, navigation, mobile layout.');
} catch(error) { if(testPage) console.error((await testPage.locator('main').innerText()).slice(-3500)); throw error; } finally {await browser?.close();await vite?.close();stub.close();process.chdir(root);await rm(temp,{recursive:true,force:true});}
