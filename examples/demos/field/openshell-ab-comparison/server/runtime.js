// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
export const openShellVersion = '0.1.8';
export const cli = process.env.CLAW_OPENSHELL_BIN || (existsSync(resolve('.lab-state/bin/openshell')) ? resolve('.lab-state/bin/openshell') : resolve(homedir(), '.local/bin/openshell'));
const settingsPath = resolve('.lab-state/runtime.json');
const local = existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, 'utf8')) : {};
function port(value, fallback) {
  const number = Number(value ?? fallback);
  if (!Number.isInteger(number) || number < 1024 || number > 65535) throw new Error('Lab ports must be integers between 1024 and 65535.');
  return number;
}
export const gatewayPort = port(process.env.CLAW_GATEWAY_PORT || local.gatewayPort, 18781);
export const healthPort = port(process.env.CLAW_HEALTH_PORT || local.healthPort, 18782);
if (gatewayPort === healthPort) throw new Error('Gateway and health ports must differ.');
export const gatewayEndpoint = `http://127.0.0.1:${gatewayPort}`;
export const gateway = process.env.CLAW_GATEWAY || local.gateway || 'claw-lab';
export const runtimeEnv = { ...process.env, XDG_CONFIG_HOME: process.env.CLAW_CONFIG_HOME || resolve(local.configHome || '.lab-state/config'), NO_COLOR: '1' };
