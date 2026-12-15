// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// GPT-6 Luna/Sol require non-reasoning mode for Chat Completions function tools.
// https://developers.openai.com/api/docs/models/gpt-6-luna
// Keep this narrow: other models (including GPT-6.1/6.2 Sol) reject `none`.
export function chatToolOptions({ provider, model } = {}) {
  return provider === 'openai' && /^gpt-6-(luna|sol)(?:-\d{4}-\d{2}-\d{2})?$/.test(model || '')
    ? { reasoning_effort: 'none' }
    : {};
}

// Classify errors without reflecting arbitrary provider content or credentials.
export async function modelEndpointError(response, settings) {
  let detail = '';
  const reader = response.body?.getReader();
  try {
    while (reader && detail.length < 8192) {
      const { done, value } = await reader.read();
      if (done) break;
      detail += new TextDecoder().decode(value).slice(0, 8192 - detail.length);
    }
  } finally { await reader?.cancel(); }
  const prefix = `LLM endpoint returned HTTP ${response.status}.`;
  if (settings.provider === 'custom' && [400, 422].includes(response.status)) {
    if (/tool.call.parser|enable.auto.tool.choice/i.test(detail)) return `${prefix} Enable tool calling in your local model server. For vLLM, start it with --enable-auto-tool-choice and --tool-call-parser using the parser recommended for your model.`;
    if (/tool_choice|tools.*(support|allow)|function.*(support|allow)/i.test(detail)) return `${prefix} This demo needs function calling with named tool selection. Enable those capabilities in your model server or choose a compatible model.`;
    if (/context|maximum.*token|max_model_len/i.test(detail)) return `${prefix} The request exceeds the local model server's token or context limit. Increase its context window or use a model with a larger context.`;
    return `${prefix} Check the model name and local server logs. The server must support Chat Completions with function calling and named tool selection.`;
  }
  return `${prefix} Check URL, model, credentials, and tool-calling support.`;
}
