// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { initializeSettings } from './server/settings.js';
import { labPlugin } from './server/lab.js';
export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'CLAW_LLM_');
  await initializeSettings({ baseUrl: env.CLAW_LLM_BASE_URL || '', model: env.CLAW_LLM_MODEL || '', apiKey: env.CLAW_LLM_API_KEY || '' });
  return { plugins: [react(), labPlugin()], server: { watch: { ignored: ['**/.lab-state/**'] }, fs: { deny: ['**/.lab-state/**', '**/.git/**', '**/.env*', '**/*.{crt,pem,key}'] } } };
});
