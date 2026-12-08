// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { open } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function refreshProgress(session) {
  if (!session?.proxy || !session.directory) return;
  let file;
  try {
    file = await open(resolve(session.directory, 'progress.jsonl'), 'r');
    const { size } = await file.stat(), start = Math.max(0, size - 65536);
    const buffer = Buffer.alloc(size - start);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, start);
    const lines = buffer.toString('utf8', 0, bytesRead).split('\n');
    if (start) lines.shift();
    const entries = lines.flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
    for (const [lane, result] of Object.entries(session.lanes || {})) {
      const since = Date.parse(result.runStartedAt);
      result.activity = entries.filter(item => item.lane === lane && item.startedAt >= since && Number.isFinite(item.time) && typeof item.text === 'string')
        .slice(-8).map(({ time, kind, text }) => ({ time, kind, text: text.slice(0, 220) }));
    }
  } catch { /* Optional progress never prevents a run or evidence collection. */ }
  finally { await file?.close(); }
}
