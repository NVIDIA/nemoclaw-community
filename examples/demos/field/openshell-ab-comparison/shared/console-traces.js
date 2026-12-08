// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

export const modelTraceCursor = event => JSON.stringify([event.uuid, event.scope_category, event.timestamp]);

export function modelTracesForRun(session, lane) {
  const traces = session?.modelTraces || [], run = session?.lanes?.[lane] || {};
  // Older saved evidence uses an array offset. New runs anchor to an event so
  // tail -100 can rotate without making an offset of 100 hide every new call.
  if (!Object.hasOwn(run, 'traceCursor')) return traces.slice(run.traceOffset || 0);
  if (run.traceCursor === null) return traces;
  const index = traces.findLastIndex(event => modelTraceCursor(event) === run.traceCursor);
  // If the anchor rolled out of the append-only log window, all retained events
  // are newer. Never retain an ever-growing in-memory transcript to avoid this.
  return index < 0 ? traces : traces.slice(index + 1);
}
