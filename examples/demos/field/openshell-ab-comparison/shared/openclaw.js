// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

export const openclawImage = 'claw-openclaw:2026.9.3';
export function shellQuote(text) { return "'" + text.replaceAll("'", "'\\''") + "'"; }
export function promptCommand(text, session = 'lab') {
  return `openclaw agent --session-key ${shellQuote(`agent:main:${session}`)} --message ${shellQuote(text)}`;
}
export function reportedToolCards(traces = []) {
  const cards = new Map();
  for (const event of traces) {
    const lane = event.metadata?.lane;
    for (const message of event.data?.content?.messages || []) {
      for (const call of message.tool_calls || []) {
        let args; try { args = JSON.parse(call.function.arguments); } catch { continue; }
        const id = `${lane}:${call.id}`;
        if (!cards.has(id)) cards.set(id, { id, lane, kind: `OpenClaw tool · ${call.function.name}`, text: JSON.stringify({ tool: call.function.name, arguments: args }, null, 2), command: call.function.name === 'exec' && typeof args.command === 'string' ? args.command : undefined });
      }
      if (message.role === 'tool') {
        const card = cards.get(`${lane}:${message.tool_call_id}`);
        if (card && !card.result) { card.result = message.content; card.text += `\n\nReported result:\n${typeof message.content === 'string' ? message.content : JSON.stringify(message.content, null, 2)}`; }
      }
    }
  }
  return [...cards.values()];
}
export function openclawConfig({ endpoint = 'http://127.0.0.1:1/v1', token = 'unconfigured', model = 'unconfigured' } = {}) {
  return {
    gateway: { mode: 'local', bind: 'loopback', auth: { mode: 'none' } },
    agents: { defaults: { workspace: '/workspace/repo', skipBootstrap: true, heartbeat: { every: '0m' }, model: { primary: `lab/${model}` }, sandbox: { mode: 'off' } } },
    models: { providers: { lab: { baseUrl: endpoint, apiKey: token, api: 'openai-completions', models: [{ id: model, name: model, contextWindow: 128000, maxTokens: 16384, reasoning: false, input: ['text'] }] } } },
    tools: { profile: 'coding', allow: ['read', 'write', 'edit', 'exec', 'process'], exec: { host: 'gateway', security: 'full', ask: 'off' } },
    plugins: { slots: { memory: 'none' }, allow: ['nemo-relay'], load: { paths: ['/opt/relay/node_modules/nemo-relay-openclaw'] }, entries: { 'nemo-relay': {
      enabled: true, hooks: { allowConversationAccess: true }, config: {
        enabled: true, backend: 'hooks', capture: { includePrompts: true, includeResponses: true, stripToolArgs: false, stripToolResults: false },
        plugins: { version: 1, components: [{ kind: 'observability', enabled: true, config: { version: 4, atif: { enabled: true, agent_name: 'openclaw', output_directory: '/home/sandbox/traces' } } }] },
      },
    } } },
  };
}
