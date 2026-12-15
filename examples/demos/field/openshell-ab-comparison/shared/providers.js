// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

export const providers = [
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', portal: 'https://platform.openai.com/api-keys', hint: 'Use a Chat Completions model with function calling.', tokenParameter: 'max_completion_tokens' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', portal: 'https://openrouter.ai/settings/keys', hint: 'Use the exact provider/model ID from OpenRouter and a route that supports tools.', tokenParameter: 'max_tokens' },
  { id: 'nvidia-build', name: 'NVIDIA Build', baseUrl: 'https://integrate.api.nvidia.com/v1', portal: 'https://build.nvidia.com', hint: 'Use the model ID and API key from build.nvidia.com. The catalog website is not the API endpoint.', tokenParameter: 'max_tokens' },
  { id: 'nvidia-inference', name: 'NVIDIA Inference', baseUrl: 'https://inference-api.nvidia.com/v1', portal: 'https://inference.nvidia.com', hint: 'Use the exact model ID and key from inference.nvidia.com. Account access or VPN may be required. Model IDs differ from NVIDIA Build.', tokenParameter: 'max_tokens', defaultModel: 'nvidia/nvidia/nemotron-3.5-super-vl' },
  { id: 'custom', name: 'Custom / local endpoint', baseUrl: '', hint: 'Enter your OpenAI-compatible API base URL (including /v1) and model name. Leave the key blank unless your server requires one. Localhost endpoints are forwarded automatically to the agents. The model server must support function calling and named tool selection.', tokenParameter: 'max_tokens' },
];
export function validateModelConfig(body) {
  const provider = body.provider || 'custom';
  const preset = providers.find(item => item.id === provider);
  if (!preset) throw new Error('Unknown provider.');
  let url;
  try { url = new URL(body.baseUrl); } catch { throw new Error('Enter a valid API base URL including /v1.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Use an HTTP(S) base URL without credentials or query parameters.');
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use HTTPS for remote endpoints; HTTP is supported on localhost.');
  const baseUrl = url.href.replace(/\/$/, '');
  if (/\/(chat\/completions|responses)$/.test(baseUrl)) throw new Error('Use the base URL only; remove /chat/completions or /responses.');
  if (provider !== 'custom' && baseUrl !== preset.baseUrl) throw new Error('Use this provider’s API endpoint, or select Custom for a different deployment.');
  if (typeof body.model !== 'string' || !body.model.trim() || body.model.length > 200 || /[\r\n]/.test(body.model)) throw new Error('Enter a model identifier of at most 200 characters.');
  if (typeof body.apiKey !== 'string' || body.apiKey.length > 4096 || /[\r\n]/.test(body.apiKey)) throw new Error('Enter a valid single-line API key.');
  if (provider !== 'custom' && !body.apiKey.trim()) throw new Error('This provider requires an API key.');
  const tokenParameter = body.tokenParameter || preset.tokenParameter;
  if (!['max_tokens', 'max_completion_tokens'].includes(tokenParameter)) throw new Error('Unknown token limit parameter.');
  return { provider, baseUrl, model: body.model.trim(), apiKey: body.apiKey.trim(), tokenParameter };
}
