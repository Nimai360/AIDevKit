// Cache do index (data-model §4): .deviakit/state/index-cache.json.
import fs from 'node:fs';
import path from 'node:path';

export const cacheFile = (root) => path.join(root, '.deviakit', 'state', 'index-cache.json');
const empty = () => ({ version: 1, adapters: {}, merge: null });

export function readCache(root) {
  try {
    const c = JSON.parse(fs.readFileSync(cacheFile(root), 'utf8'));
    if (c?.version !== 1 || typeof c.adapters !== 'object' || c.adapters === null) return empty();
    return { version: 1, adapters: c.adapters, merge: c.merge ?? null };
  } catch {
    return empty();
  }
}

export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

export function writeCache(root, cache) {
  writeAtomic(cacheFile(root), JSON.stringify(cache, null, 2) + '\n');
}
