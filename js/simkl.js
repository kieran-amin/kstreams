// Simkl: sign-in (AUTH V2 device flow), two-phase sync, and the write queue. Tested by test/test_sync.mjs.
// Rules this follows: https://api.simkl.org/guides/sync and /resources/rate-limits (500 requests a day on the free plan).
import { normalize, normalizePlayback, applyOps, applyOpsPlayback, opRequests, opIsStale } from './logic.js';
import { APP_NAME, APP_VERSION } from './config.js';
const API = 'https://api.simkl.com/', DAY = 864e5, POST_GAP = 1100;
export const HOLD_MS = 5000; // a change waits this long before it is sent, so Undo costs nothing
export class SignInNeeded extends Error { constructor() { super('Please sign in to Simkl again'); } }
const err = (message, o) => Object.assign(new Error(message), o);

export class Simkl {
  constructor({ clientId, store, fetch: f, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
    Object.assign(this, { clientId, store, fetch: f, now, sleep, lib: {}, playback: [], acts: null, ops: [], auth: null, lastPost: 0, blockedUntil: 0, onchange: () => {}, onerror: () => {} });
  }
  async load() {
    const [auth, lib, playback, acts, ops] = await Promise.all(['auth', 'lib', 'playback', 'acts', 'ops'].map(k => this.store.get(k)));
    Object.assign(this, { auth: auth || null, lib: lib || {}, playback: playback || [], acts: acts || null, ops: ops || [] });
    this.refreshView();
  }
  get signedIn() { return !!this.auth; }
  get pending() { return this.ops.filter(o => o.state === 'wait').length; }
  refreshView() { this.view = applyOps(this.lib, this.ops); this.viewPlayback = applyOpsPlayback(this.playback, this.ops); }

  // ---- requests ----
  url(path, params = {}) {
    const u = new URL(API + path);
    for (const [k, v] of Object.entries({ ...params, client_id: this.clientId(), 'app-name': APP_NAME, 'app-version': APP_VERSION })) u.searchParams.set(k, v);
    return u.href;
  }
  async oauth(path, fields) {
    const r = await this.fetch(this.url(path), { method: 'POST', body: new URLSearchParams({ client_id: this.clientId(), ...fields }) });
    const json = await r.json().catch(() => ({}));
    return { status: r.status, ok: r.ok, json };
  }
  async refresh() {
    if (this.refreshing) return this.refreshing;
    return this.refreshing = (async () => {
      const r = await this.oauth('oauth2/token', { grant_type: 'refresh_token', refresh_token: this.auth.refresh });
      if (r.ok && r.json.access_token) return this.saveAuth(r.json);
      if (r.status === 400 || r.status === 401) { this.auth = null; await this.store.del('auth'); this.onchange(); throw new SignInNeeded(); }
      throw err('Simkl is not answering', { status: r.status });
    })().finally(() => { this.refreshing = null; });
  }
  async saveAuth(j) {
    this.auth = { access: j.access_token, refresh: j.refresh_token || (this.auth || {}).refresh, expires: this.now() + (j.expires_in || 604800) * 1000 };
    await this.store.set('auth', this.auth);
  }
  async call(path, { params, body, method, keepalive } = {}) {
    if (!this.auth) throw new SignInNeeded();
    if (this.now() < this.blockedUntil) throw err('Simkl asked us to slow down. Trying again shortly.', { status: 429 });
    if (this.auth.expires - this.now() < DAY) await this.refresh();
    const write = !!body || method === 'DELETE';
    if (write) { const wait = this.lastPost + POST_GAP - this.now(); if (wait > 0) await this.sleep(wait); this.lastPost = this.now(); }
    const send = () => this.fetch(this.url(path, params), { method: method || (body ? 'POST' : 'GET'), keepalive: !!keepalive, headers: { Authorization: 'Bearer ' + this.auth.access, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    let r = await send();
    if (r.status === 401) { await this.refresh(); r = await send(); }
    if (r.status === 429) { const s = Number(r.headers.get('Retry-After')); this.blockedUntil = this.now() + (s > 0 ? Math.min(s, 86400) : 60) * 1000; }
    if (!r.ok) throw err('Simkl error ' + r.status, { status: r.status });
    return r.status === 204 ? {} : r.json();
  }

  // ---- sign-in ----
  async startSignIn() {
    const r = await this.oauth('oauth2/device', { scope: 'media:read media:write' });
    if (r.status === 401) throw err('Simkl does not know this Client ID, or it is an old (V1) one.');
    if (!r.ok || !r.json.device_code) throw err('Simkl did not start the sign-in. Try again.');
    return { ...r.json, deadline: this.now() + (r.json.expires_in || 900) * 1000 };
  }
  async waitForSignIn(d, stopped = () => false) {
    let gap = (d.interval || 5) * 1000;
    while (this.now() < d.deadline) {
      await this.sleep(gap);
      if (stopped()) return false;
      let r;
      try { r = await this.oauth('oauth2/token', { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: d.device_code }); } catch { continue; } // phone was asleep or offline
      if (r.ok && r.json.access_token) {
        if (r.json.scope && !r.json.scope.includes('media:write')) throw err('Simkl gave read-only access. Sign in again and allow changes.');
        await this.saveAuth(r.json); this.onchange();
        return true;
      }
      if (r.json.error === 'slow_down') gap += 5000;
      else if (r.json.error === 'expired_token') break;
      else if (r.status === 401) throw err('Simkl does not know this Client ID.');
    }
    throw err('The code expired. Start again.');
  }
  async signOut() {
    const a = this.auth;
    this.auth = null; this.account = null; // a sync still running must not save anything any more
    if (a) await this.oauth('oauth2/revoke', { token: a.refresh }).catch(() => {});
    await Promise.all(['auth', 'lib', 'playback', 'acts', 'ops'].map(k => this.store.del(k)));
    Object.assign(this, { lib: {}, playback: [], acts: null, ops: [] });
    this.refreshView(); this.onchange();
  }

  // ---- sync ----
  sync() { return this.syncing || (this.syncing = this.runSync().finally(() => { this.syncing = null; })); }
  async runSync() {
    const account = this.account = this.account || {};
    const sent = this.ops.filter(o => o.state === 'sent'), acts = await this.call('sync/activities');
    if (!acts || !acts.all) throw err('Simkl sent an odd reply');
    const old = this.acts, eps = { extended: 'full', episode_watched_at: 'yes', include_all_episodes: 'original', next_watch_info: 'yes' };
    let lib = this.lib, playback = this.playback, changed = false;
    const check = r => { if (!r || typeof r !== 'object' || r.error) throw err('Simkl sent an odd reply'); return r; };
    const merge = r => { for (const b of ['shows', 'movies', 'anime']) for (const raw of r[b] || []) { const x = normalize(raw, b); if (x) lib[x.id] = x; } };
    const moved = k => ['tv_shows', 'movies', 'anime'].some(b => (acts[b] || {})[k] !== ((old || {})[b] || {})[k]);
    if (!old) {
      lib = {}; changed = true;
      for (const b of ['shows', 'movies', 'anime']) merge(check(await this.call('sync/all-items/' + b, { params: b === 'movies' ? {} : eps })));
    } else if (acts.all !== old.all) {
      changed = true; lib = { ...lib };
      if (['all', 'watching', 'plantowatch', 'hold', 'completed', 'dropped', 'rated_at'].some(moved)) merge(check(await this.call('sync/all-items', { params: { date_from: old.all, ...eps } })));
      if (moved('removed_from_list')) {
        const r = check(await this.call('sync/all-items', { params: { extended: 'simkl_ids_only' } })), keep = new Set();
        for (const b of ['shows', 'movies', 'anime']) for (const x of r[b] || []) keep.add(Number(((x.movie || x.show || x.anime || x).ids || {}).simkl));
        for (const id of Object.keys(lib)) if (!keep.has(Number(id))) delete lib[id];
      }
    }
    // A rating given or cleared never shows up in all-items. Only the score is taken: these rows can lack episodes.
    if (old && changed && moved('rated_at')) {
      const r = check(await this.call('sync/ratings', { params: { date_from: old.all } }));
      for (const b of ['shows', 'movies', 'anime']) for (const raw of r[b] || []) { const x = normalize(raw, b); if (x && lib[x.id]) lib[x.id] = { ...lib[x.id], rating: x.rating }; }
    }
    if (!old || (changed && moved('playback'))) playback = normalizePlayback(await this.call('sync/playback'));
    // A sent change stays on screen until Simkl's own copy shows it (or 10 minutes pass).
    const settled = sent.filter(o => changed || this.now() - o.sentAt > 6e5).map(o => o.id);
    if (this.account !== account) throw new SignInNeeded();
    // Everything arrived: save it together, the snapshot last.
    const gone = this.ops.filter(o => o.t === 'playback' && o.state === 'sent').map(o => o.pid); // deleted while this sync ran
    playback = playback.filter(p => !gone.includes(p.id));
    this.lib = lib; this.playback = playback; this.acts = acts;
    this.ops = this.ops.filter(o => !settled.includes(o.id));
    if (changed) { await this.store.set('lib', lib); await this.store.set('playback', playback); }
    await this.store.set('ops', this.ops); await this.store.set('acts', acts);
    this.refreshView();
    if (changed || settled.length) this.onchange();
    return changed ? 'changed' : 'same';
  }

  // ---- changes made here ----
  async push(op) {
    const o = { ...op, id: this.now().toString(36) + Math.random().toString(36).slice(2, 7), at: op.at || new Date(this.now()).toISOString(), due: this.now() + HOLD_MS, state: 'wait', tried: false };
    this.ops = [...this.ops, o]; this.refreshView(); this.onchange();
    await this.store.set('ops', this.ops);
    return o.id;
  }
  async undo(id) {
    const o = this.ops.find(x => x.id === id);
    if (!o || o.state !== 'wait' || o.tried) return false;
    this.ops = this.ops.filter(x => x.id !== id); this.refreshView(); this.onchange();
    await this.store.set('ops', this.ops);
    return true;
  }
  flush(o) { return this.flushing || (this.flushing = this.runFlush(o).finally(() => { this.flushing = null; })); }
  async runFlush({ force = false, keepalive = false } = {}) {
    if (!this.auth) return;
    if (!keepalive && this.ops.some(o => o.state === 'wait' && o.tried)) {
      try { await this.sync(); } catch { return; }
      const stale = this.ops.filter(o => o.state === 'wait' && opIsStale(o, this.lib)).map(o => o.id);
      if (stale.length) { this.ops = this.ops.filter(o => !stale.includes(o.id)); await this.saveOps(); }
    }
    for (let o; (o = this.ops.find(x => x.state === 'wait' && (force || x.due <= this.now())));) {
      o.tried = true; await this.store.set('ops', this.ops);
      try {
        for (const q of opRequests(o)) {
          const r = await this.call(q.path, { body: q.body, method: q.method, keepalive });
          if (Object.values((r && r.not_found) || {}).some(x => Array.isArray(x) && x.length)) throw err('Simkl could not find it', { status: 404 });
        }
        o.state = 'sent'; o.sentAt = this.now();
      } catch (e) {
        if (!e.status || e.status === 429 || e.status >= 500 || e instanceof SignInNeeded) { this.refreshView(); return; } // kept, sent later
        if ([401, 403, 408, 412].includes(e.status)) { // about the app or the account, not this change
          this.onerror(`Simkl is not taking changes right now (${e.status}). Yours are kept.`); this.refreshView(); return;
        }
        if (!(o.t === 'playback' && e.status === 404)) this.onerror(`Simkl did not accept the change to ${(o.item || {}).title || 'this title'}. It was undone.`);
        this.ops = this.ops.filter(x => x !== o);
      }
      if (o.t === 'playback') { this.playback = this.playback.filter(p => p.id !== o.pid); await this.store.set('playback', this.playback); } // gone, or was already
      await this.saveOps();
    }
  }
  async saveOps() { this.refreshView(); await this.store.set('ops', this.ops); this.onchange(); }
}
