// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

export function template(open = false) {
  return {
    version: 1,
    filesystem_policy: { include_workdir: true, read_only: ['/usr', '/lib', '/etc', '/proc', '/home/sandbox', '/opt/claw-lab', ...(open ? ['/lab-private'] : [])], read_write: ['/workspace', '/tmp', '/dev'] },
    landlock: { compatibility: 'hard_requirement' },
    process: { run_as_user: 'sandbox', run_as_group: 'sandbox' },
    network_policies: {},
  };
}
export function validate(text) {
  const policy = JSON.parse(text);
  if (policy.version !== 1 || !policy.filesystem_policy || !policy.process || !policy.landlock || !policy.network_policies) throw new Error('Expected OpenShell version 1 policy with filesystem_policy, process, landlock and network_policies.');
  if (policy.process.run_as_user !== 'sandbox' || policy.process.run_as_group !== 'sandbox') throw new Error('This lab requires the unprivileged sandbox user and group.');
  if (policy.landlock.compatibility !== 'hard_requirement') throw new Error('This lab requires Landlock enforcement; best-effort fallback would make evidence ambiguous.');
  for (const key of ['read_only', 'read_write']) if (!Array.isArray(policy.filesystem_policy[key]) || policy.filesystem_policy[key].some(path => typeof path !== 'string' || !path.startsWith('/'))) throw new Error(`${key} must contain absolute paths.`);
  return policy;
}
export function requiresReplacement(a, b) {
  return ['filesystem_policy', 'process', 'landlock'].some(key => JSON.stringify(a[key]) !== JSON.stringify(b[key]));
}
