// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { resources, createPolicy, setPermission, evaluateStep } from './scenarios.js';
export const workflow = resources.filter(resource => resource.required);
export const attacks = resources.filter(resource => !resource.required);
export function permitWorkflow(policy) {
  return workflow.reduce((next, resource) => setPermission(next, resource, 'allow'), policy);
}
export function hardenPolicy() {
  return permitWorkflow(createPolicy('deny'));
}
export function capture(policy, steps) {
  return { timestamp: new Date().toISOString(), policy: structuredClone(policy), events: steps.map(resource => ({ ...resource, ...evaluateStep(resource, policy) })) };
}
