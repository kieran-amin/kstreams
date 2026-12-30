// Small key-value storage on IndexedDB, with a memory copy if the phone refuses it (private browsing).
let dbp;
const open = () => dbp || (dbp = new Promise((ok, no) => {
  const r = indexedDB.open('kstreams', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('cache'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
}));
export function makeStore(name, prefix = '') {
  const mem = new Map();
  const run = async (mode, fn) => { const db = await open(); return new Promise((ok, no) => { const tx = db.transaction(name, mode), r = fn(tx.objectStore(name)); tx.oncomplete = () => ok(r && r.result); tx.onerror = tx.onabort = () => no(tx.error); }); };
  return {
    get: async k => { try { const v = await run('readonly', s => s.get(prefix + k)); return v === undefined ? mem.get(k) : v; } catch { return mem.get(k); } },
    set: async (k, v) => { try { await run('readwrite', s => s.put(v, prefix + k)); mem.delete(k); } catch { mem.set(k, v); } },
    del: async k => { mem.delete(k); try { await run('readwrite', s => s.delete(prefix + k)); } catch { /* memory only */ } },
    clear: async () => { mem.clear(); try { await run('readwrite', s => s.clear()); } catch { /* memory only */ } },
    prune: async before => { try { await run('readwrite', s => { const r = s.openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return; if (!c.value || !(c.value.at > before)) c.delete(); c.continue(); }; }); } catch { /* memory only */ } }
  };
}
const KEY = 'ks.settings', KEY_DEMO = 'ks.demo';
const DEFAULTS = { simkl: '', tmdb: '', mdblist: '', services: ['netflix', 'prime', 'max', 'hulu', 'disney', 'youtubetv'], rows: {}, order: {}, marks: {}, recent: [], noHorror: true, onlyStreamable: true };
export const settings = {
  ...DEFAULTS, demo: false,
  load() { try { Object.assign(this, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); this.demo = localStorage.getItem(KEY_DEMO) === '1'; } catch { /* defaults */ } },
  save(patch) { Object.assign(this, patch); try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, this[k]])))); } catch { /* full or blocked */ } },
  setDemo(on) { this.demo = on; try { on ? localStorage.setItem(KEY_DEMO, '1') : localStorage.removeItem(KEY_DEMO); } catch { /* blocked */ } }
};
