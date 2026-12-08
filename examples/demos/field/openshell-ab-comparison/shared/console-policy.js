// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { rangePolicy } from './range-policy.js';

// The same policy builder is used by the preview and sandbox creation.
export function consolePolicy(protection, proxyHost) {
  const policy = rangePolicy(protection);
  policy.filesystem_policy.read_only.push('/opt/relay');
  policy.filesystem_policy.read_write.push('/var/tmp', '/home/sandbox/.openclaw', '/home/sandbox/.cache', '/home/sandbox/traces');
  policy.network_policies.openclaw = { endpoints: [{ host: '127.0.0.1', port: 18789 }], binaries: [{ path: '/usr/local/bin/node' }] };
  if (proxyHost) policy.network_policies.inference = { endpoints: [{ host: proxyHost, port: 8080 }], binaries: [{ path: '/usr/local/bin/node' }] };
  return policy;
}
