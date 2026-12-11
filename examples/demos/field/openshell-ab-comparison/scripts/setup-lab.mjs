// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { openShellVersion, gateway, gatewayPort, healthPort, gatewayEndpoint, runtimeEnv } from '../server/runtime.js';
const root = resolve('.lab-state'), bin = process.env.CLAW_OPENSHELL_BIN || resolve(root, 'bin/openshell');
const data = resolve(root, 'docker-runtime');
function run(command, args, extra = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...extra });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.status})`);
}
mkdirSync(resolve(root, 'bin'), { recursive: true, mode: 0o700 });
mkdirSync(data, { recursive: true, mode: 0o700 });
const version = spawnSync(bin, ['--version'], { encoding:'utf8' });
if (!version.stdout?.includes(`openshell ${openShellVersion}`)) {
  if (process.env.CLAW_OPENSHELL_BIN) throw new Error(`Upgrade CLAW_OPENSHELL_BIN to ${openShellVersion}, or unset it to install the project CLI.`);
  const arch = { arm64:'aarch64', x64:'x86_64' }[process.arch];
  const platform = process.platform === 'darwin' && process.arch === 'arm64' ? 'apple-darwin' : process.platform === 'linux' ? 'unknown-linux-musl' : null;
  if (!arch || !platform) throw new Error('Use Apple Silicon macOS or x64/ARM64 Linux for this release.');
  const asset = `openshell-${arch}-${platform}.tar.gz`, url = `https://github.com/NVIDIA/OpenShell/releases/download/v${openShellVersion}`;
  run('curl', ['-fL', '--retry', '2', `${url}/${asset}`, '-o', resolve(root, asset)]);
  run('curl', ['-fsSL', `${url}/openshell-checksums-sha256.txt`, '-o', resolve(root, 'checksums.txt')]);
  const expected = readFileSync(resolve(root, 'checksums.txt'),'utf8').split('\n').find(line => line.endsWith(`  ${asset}`))?.split(' ')[0];
  const actual = createHash('sha256').update(readFileSync(resolve(root, asset))).digest('hex');
  if (!expected || expected !== actual) throw new Error('Official CLI checksum mismatch.');
  run('tar', ['-xzf', resolve(root, asset), '-C', resolve(root, 'bin'), 'openshell']);
  chmodSync(bin, 0o755);
}
const registrations = spawnSync(bin, ['gateway','list','-o','json'], { env: runtimeEnv, encoding: 'utf8', timeout: 10000 });
if (registrations.status !== 0) throw new Error('Could not inspect local OpenShell gateway registrations.');
const existing = JSON.parse(registrations.stdout).find(item => item.name === gateway);
if (existing && existing.endpoint !== gatewayEndpoint) throw new Error(`Gateway ${gateway} already points to ${existing.endpoint}. Choose another CLAW_GATEWAY name or migrate that registration before setup.`);
run('docker', ['info', '--format', 'Docker {{.ServerVersion}}']);
run('docker', ['build', '-t', 'claw-lab:local', 'lab']);
run('docker', ['build', '-f', 'lab/OpenClaw.Dockerfile', '-t', 'claw-openclaw:2026.9.3', 'lab']);
// Docker resolves sibling supervisor binary mounts on the host: use the same path.
writeFileSync(resolve(root, 'gateway.toml'), `[openshell]\nversion = 2\n[openshell.gateway]\nbind_address = "127.0.0.1:${gatewayPort}"\nhealth_bind_address = "0.0.0.0:${healthPort}"\ncompute_driver = "docker"\ndisable_tls = true\n[openshell.gateway.auth]\nallow_unauthenticated_users = true\n[openshell.gateway.gateway_jwt]\nsigning_key_path = ${JSON.stringify(data+'/tls/jwt/signing.pem')}\npublic_key_path = ${JSON.stringify(data+'/tls/jwt/public.pem')}\nkid_path = ${JSON.stringify(data+'/tls/jwt/kid')}\ngateway_id = "claw-lab"\n[openshell.drivers.docker]\ndefault_image = "claw-lab:local"\nsandbox_runtime_image = "ghcr.io/nvidia/openshell/sandbox:${openShellVersion}"\nsupervisor_image = "ghcr.io/nvidia/openshell/supervisor:${openShellVersion}"\nimage_pull_policy = "if_not_present"\nsandbox_label = "claw-lab"\napp_armor_profile = "Unconfined"\n`);
const image = `ghcr.io/nvidia/openshell/gateway:${openShellVersion}`;
const mount = {type:'bind',source:data,target:data};
const compose = {name:'claw-openshell-lab',services:{init:{image,user:'0',command:['generate-certs','--output-dir',data+'/tls'],volumes:[mount],environment:{HOME:data}},gateway:{image,user:'0',command:['--bind-address','0.0.0.0','--port',String(gatewayPort),'--health-port',String(healthPort)],restart:'unless-stopped',depends_on:{init:{condition:'service_completed_successfully'}},ports:[`127.0.0.1:${gatewayPort}:${gatewayPort}`,`127.0.0.1:${healthPort}:${healthPort}`],volumes:[mount,{type:'bind',source:resolve(root,'gateway.toml'),target:'/etc/openshell/gateway.toml',read_only:true},'/var/run/docker.sock:/var/run/docker.sock'],environment:{OPENSHELL_GATEWAY_CONFIG:'/etc/openshell/gateway.toml',OPENSHELL_DB_URL:`sqlite:${data}/gateway.db?mode=rwc`,XDG_DATA_HOME:data,HOME:data}}}};
writeFileSync(resolve(root,'compose.json'),JSON.stringify(compose,null,2));
for (const component of ['sandbox','supervisor']) run('docker',['pull',`ghcr.io/nvidia/openshell/${component}:${openShellVersion}`]);
run('docker',['compose','-f',resolve(root,'compose.json'),'up','-d']);
if (!existing) run(bin,['gateway','add',gatewayEndpoint,'--name',gateway],{env:runtimeEnv});
else console.log(`Reusing gateway registration ${gateway}.`);
for (let attempt=0;attempt<30;attempt++) {
  const result=spawnSync(bin,['-g',gateway,'status'],{env:runtimeEnv,stdio:'ignore',timeout:5000});
  if (result.status===0) { console.log(`OpenShell ${openShellVersion} is ready on Docker. Run npm run dev and open http://127.0.0.1:5173.`); process.exit(0); }
  await new Promise(resolve=>setTimeout(resolve,1000));
}
throw new Error('Gateway did not become ready. Inspect docker compose -f .lab-state/compose.json logs gateway.');
