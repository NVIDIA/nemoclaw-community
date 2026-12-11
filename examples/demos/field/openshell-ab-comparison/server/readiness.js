// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { cli, gateway as gatewayName, runtimeEnv as env, openShellVersion } from './runtime.js';
import { runCommand } from './process.js';
import { openclawImage } from '../shared/openclaw.js';
import { rangeInfo } from './range.js';
let cached, expires = 0;
export async function runtimeReadiness(refresh = false) {
  if (!refresh && cached && Date.now() < expires) return cached;
  const checks = [];
  try { const fixture = await rangeInfo(); checks.push({ name: 'ReleaseDesk fixture', ok: true, detail: fixture.repository }); }
  catch (error) { checks.push({ name: 'ReleaseDesk fixture', ok: false, detail: error.message }); }
  const [docker, image, version, gateway, agentImage] = await Promise.all([
    runCommand('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 7000 }),
    runCommand('docker', ['image', 'inspect', 'claw-lab:local', '--format', '{{.Id}}'], { timeout: 7000 }),
    runCommand(cli, ['--version'], { timeout: 7000 }),
    runCommand(cli, ['-g', gatewayName, 'status'], { env, timeout: 7000 }),
    runCommand('docker', ['image', 'inspect', openclawImage, '--format', '{{.Id}}'], { timeout: 7000 }),
  ]);
  checks.push(
    { name: 'Supported runtime host', ok: ['darwin','linux'].includes(process.platform), detail: 'Docker Desktop on macOS or Docker Engine/Desktop on Linux. Kernel enforcement runs inside the Docker Linux environment.' },
    { name: 'Docker', ok: docker.code === 0 && parseInt(docker.stdout) >= 28, detail: docker.code === 0 ? `Daemon ${docker.stdout.trim()}` : 'Start Docker Desktop or Docker Engine 28+ and check daemon access.' },
    { name: 'Fixture image', ok: image.code === 0, detail: image.code === 0 ? 'claw-lab:local available' : 'Build the image with npm run lab:setup.' },
    { name: 'OpenClaw agent image', ok: agentImage.code === 0, detail: agentImage.code === 0 ? `${openclawImage} available` : 'Run npm run lab:setup to build the OpenClaw + Relay image.' },
    { name: 'OpenShell version', ok: version.code === 0 && version.stdout.trim() === `openshell ${openShellVersion}`, detail: version.code === 0 ? `${version.stdout.trim()}; expected ${openShellVersion}.` : 'Run npm run lab:setup to install the project CLI and Docker runtime.' },
    { name: 'Lab gateway', ok: gateway.code === 0 && gateway.stdout.includes(`Version: ${openShellVersion}`), detail: gateway.code === 0 ? `Gateway responds; required version ${openShellVersion}.` : 'Configure the claw-lab gateway on the runtime host.' },
  );
  cached = { ready: checks.every(check => check.ok), checks, checkedAt: new Date().toISOString() };
  expires = Date.now() + 15000;
  return cached;
}
