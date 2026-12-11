// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { validateModelConfig } from '../shared/providers.js';

// Discovery must not save a draft profile or send a saved key to a new endpoint.
export async function fetchModelCatalog(body, profiles, fetchImpl = fetch) {
  const previous = profiles[body.provider];
  const sameEndpoint = previous?.baseUrl === body.baseUrl?.replace(/\/$/, '');
  const config = validateModelConfig({ ...body, model: 'catalog-discovery', apiKey: body.apiKey || (sameEndpoint ? previous?.apiKey : '') || '' });
  const models = new Set(), cursors = new Set();
  const signal = AbortSignal.timeout(15000);
  let cursor;
  for (let page = 0; page < 100; page++) {
    const url = new URL(`${config.baseUrl}/models`);
    if (cursor) url.searchParams.set('after', cursor);
    let response;
    try {
      response = await fetchImpl(url.href, {
        headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
        redirect: 'error', signal,
      });
    } catch { throw new Error('Could not load models. Check the endpoint and connection, then refresh the catalog.'); }
    if (!response.ok) throw new Error(`Model discovery failed (HTTP ${response.status}). Check the API key and model-list permissions, then refresh the catalog.`);
    let data;
    try { data = await response.json(); } catch { throw new Error('The provider returned an invalid model list. Check the endpoint and refresh the catalog.'); }
    if (!Array.isArray(data?.data)) throw new Error('The provider did not return a model list. Check the endpoint and refresh the catalog.');
    for (const item of data.data) {
      const id = item?.id;
      if (typeof id === 'string' && id.trim() && id.length <= 200 && !/[\r\n]/.test(id)) models.add(id);
    }
    if (data.has_more !== true) return { models: [...models].sort() };
    // Follow cursor pagination only on this exact endpoint, never a returned URL.
    cursor = data.last_id || data.data.at(-1)?.id;
    if (typeof cursor !== 'string' || !cursor || cursor.length > 500 || cursors.has(cursor)) break;
    cursors.add(cursor);
  }
  throw new Error('The provider returned an incomplete paginated model list. Refresh the catalog to retry discovery.');
}
