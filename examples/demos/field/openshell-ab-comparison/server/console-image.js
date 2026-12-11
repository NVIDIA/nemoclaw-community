// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from 'node:crypto';
import { readdir, readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';

// Git metadata varies on every fixture checkout. Working-tree contents identify
// the prepared scenario; the cached image retains its matching pristine history.
export async function scenarioImageKey(directory, baseId, recipe) {
  const hash = createHash('sha256').update(baseId).update(recipe);
  async function walk(path, relative = '') {
    for (const name of (await readdir(path)).sort()) {
      if (name === '.git') continue;
      const file = join(path, name), key = join(relative, name), stat = await lstat(file);
      hash.update(key + ':' + stat.mode + ':');
      if (stat.isDirectory()) await walk(file, key);
      else if (stat.isFile()) hash.update(await readFile(file));
      else throw new Error(`Unsupported fixture entry: ${key}`);
    }
  }
  for (const name of ['repo', 'private']) await walk(join(directory, name), name);
  return hash.digest('hex').slice(0, 24);
}
