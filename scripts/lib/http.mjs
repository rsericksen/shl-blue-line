// Polite fetch for build scripts: sequential, small delay, optional disk cache.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const CACHE_DIR = new URL('../../.cache/', import.meta.url);
const DELAY_MS = 250;
let queue = Promise.resolve();

// Serializes callers (even under Promise.all) so requests go out one at a time.
export function politeJSON(url, opts) {
  const run = queue.then(() => fetchOne(url, opts));
  queue = run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, DELAY_MS)));
  return run;
}

async function fetchOne(url, { cache = false } = {}) {
  const file = new URL(createHash('sha1').update(url).digest('hex') + '.json', CACHE_DIR);
  if (cache && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));

  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': 'shl-blue-line data build (personal project)' },
        signal: AbortSignal.timeout(30000),
      });
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    if (res.ok) {
      const data = await res.json();
      if (cache) {
        mkdirSync(CACHE_DIR, { recursive: true });
        writeFileSync(file, JSON.stringify(data));
      }
      return data;
    }
    if (attempt >= 3 || (res.status < 500 && res.status !== 429)) {
      throw new Error(`${res.status} from ${url}`);
    }
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}
