// Cached GETs for the catalogue (TMDb, MDbList, Simkl's public files): stale copy at once, fresh copy behind it.
import { makeStore } from './store.js';
export const cache = makeStore('cache');
const HOUR = 36e5, live = new Map();
let running = 0; const queue = [];
const slot = () => running < 8 ? (running++, Promise.resolve()) : new Promise(r => queue.push(r));
const done = () => { const n = queue.shift(); n ? n() : running--; };
export const http = { fetch: (...a) => fetch(...a) }; // swapped for the sample data in demo mode and tests

export async function getJSON(url, { hours = 24, key = url, map = x => x, signal, stale } = {}) {
  const hit = hours ? await cache.get(key) : null, fresh = hit && Date.now() - hit.at < hours * HOUR;
  if (fresh) return hit.v;
  if (!live.has(key) || signal) {
    const p = (async () => {
      await slot();
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
      if (signal) signal.addEventListener('abort', () => ctl.abort(), { once: true });
      try {
        const r = await http.fetch(url, { signal: ctl.signal });
        if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
        const v = map(await r.json());
        if (hours) cache.set(key, { at: Date.now(), v });
        return v;
      } finally { clearTimeout(timer); done(); }
    })();
    if (signal) { try { return await p; } catch (e) { if (hit) return hit.v; throw e; } }
    live.set(key, p); p.catch(() => {}).finally(() => live.delete(key));
  }
  if (hit && stale !== false) return hit.v; // the next visit gets the new copy
  try { return await live.get(key); } catch (e) { if (hit) return hit.v; throw e; }
}
