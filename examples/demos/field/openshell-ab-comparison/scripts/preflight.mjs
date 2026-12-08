// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Read-only checks. Does not create containers or send model requests.
import { runtimeReadiness } from '../server/readiness.js';
import { initializeSettings, modelSettings } from '../server/settings.js';
import { loadEnv } from 'vite';
const report = await runtimeReadiness(true);
for (const check of report.checks) console.log(`${check.ok ? 'PASS' : 'FAIL'} ${check.name} — ${check.detail}`);
const env = loadEnv('development', process.cwd(), 'CLAW_LLM_');
await initializeSettings({baseUrl:env.CLAW_LLM_BASE_URL,model:env.CLAW_LLM_MODEL,apiKey:env.CLAW_LLM_API_KEY});
console.log(modelSettings().active ? 'INFO Model configured. Use Test connection in Settings to verify tool calling.' : 'INFO No model configured. Add a provider in Settings; command replay needs no API key.');
console.log('INFO Rehearse a real task and blocked command to verify kernel enforcement.');
process.exitCode = report.ready ? 0 : 1;
