// Everything the app decides, with no network, storage or DOM. Tested by test/test_logic.mjs.
const DAY = 864e5;
const t = v => { const n = v ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : 0; };
const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
export const epKey = (s, e) => s + '-' + e;

// ---- Simkl library -------------------------------------------------------------------------------------------------
export function cleanIds(ids = {}) {
  const out = {}, simkl = num(ids.simkl ?? ids.simkl_id), tmdb = num(ids.tmdb);
  if (simkl) out.simkl = simkl;
  if (tmdb) out.tmdb = tmdb;
  if (/^tt\d+$/.test(ids.imdb || '')) out.imdb = ids.imdb;
  if (num(ids.tvdb)) out.tvdb = num(ids.tvdb);
  if (ids.slug) out.slug = String(ids.slug);
  return out;
}
const parseNext = v => { const m = /^(?:S(\d+))?E(\d+)$/i.exec(v || ''); return m ? { s: m[1] ? +m[1] : 1, e: +m[2], title: '', date: null } : null; };

export function normalize(raw, bucket) {
  const node = raw && (raw.movie || raw.show || raw.anime);
  if (!node) return null;
  const ids = cleanIds(node.ids);
  if (!ids.simkl) return null;
  const type = bucket === 'movies' ? 'movie' : bucket === 'anime' ? 'anime' : 'show', eps = {};
  for (const s of raw.seasons || []) for (const e of s.episodes || []) if (e.watched_at) eps[epKey(s.number, e.number)] = e.watched_at;
  let next = parseNext(raw.next_to_watch);
  const info = raw.next_to_watch_info;
  if (info && info.episode) next = { s: info.season ?? 1, e: info.episode, title: info.title || '', date: info.date || null };
  return { id: ids.simkl, type, ids, title: node.title || 'Untitled', year: node.year || null, poster: node.poster || null, runtime: node.runtime || null, status: raw.status,
    watched: raw.watched_episodes_count || 0, total: raw.total_episodes_count || 0, notAired: raw.not_aired_episodes_count || 0,
    next, lastAt: raw.last_watched_at || null, addedAt: raw.added_to_watchlist_at || null, rating: raw.user_rating || null, eps };
}

export function normalizePlayback(list) {
  return (Array.isArray(list) ? list : []).map(p => {
    const node = p.movie || p.show || p.anime, id = node && cleanIds(node.ids).simkl;
    if (!id) return null;
    const base = { id: p.id, progress: Number(p.progress) || 0, at: p.paused_at || null };
    if (p.movie) return { ...base, movie: id, node };
    const ep = p.episode || {};
    if (!num(ep.number)) return null;
    return { ...base, show: id, s: ep.season ?? 1, e: ep.number, title: ep.title || '', node };
  }).filter(Boolean);
}

// ---- Continue watching ---------------------------------------------------------------------------------------------
const underway = p => p.progress >= 2 && p.progress <= 95;
const aired = (next, now) => !next.date || t(next.date) <= now;

export function isRewatch(item, pause, { comfort = new Set(), marks = {}, now = Date.now() } = {}) {
  if (marks[item.id]) return marks[item.id] === 'rewatch';
  if (pause && (item.status === 'completed' || (item.eps[epKey(pause.s, pause.e)] && t(item.eps[epKey(pause.s, pause.e)]) < t(pause.at)))) return true;
  if (!comfort.has(item.ids.tmdb)) return false;
  const date = item.next && item.next.date;
  return !(date && now - t(date) < 365 * DAY); // a comfort show with a recent episode next is being followed, not rewatched
}

export function continueTv(lib, playback, now = Date.now(), opt = {}) {
  const pauses = {}, rows = [];
  for (const p of playback) if (p.show && underway(p) && (!pauses[p.show] || t(p.at) > t(pauses[p.show].at))) pauses[p.show] = p;
  for (const item of Object.values(lib)) {
    if (item.type === 'movie') continue;
    let p = pauses[item.id];
    if (p && t(p.at) < t(item.lastAt)) p = null;
    const tags = [], rewatch = isRewatch(item, p, { ...opt, now });
    if (rewatch) tags.push('rewatch');
    if (p) { rows.push({ item, kind: 'progress', s: p.s, e: p.e, title: p.title, progress: p.progress, pid: p.id, sort: t(p.at), tags }); continue; }
    if (item.status === 'plantowatch') {
      if (item.total && item.notAired >= item.total) continue;
      const n = item.next || { s: 1, e: 1, title: '', date: null };
      if (!aired(n, now)) continue;
      rows.push({ item, kind: 'watchlist', s: n.s, e: n.e, title: n.title, date: n.date, sort: t(item.addedAt), tags: [...tags, 'watchlist'] });
      continue;
    }
    if (item.status !== 'watching' || !item.next || !aired(item.next, now)) continue;
    const n = item.next, fresh = n.date && now - t(n.date) < 14 * DAY;
    if (fresh) tags.push('fresh');
    const last = t(item.lastAt) || t(item.addedAt);
    rows.push({ item, kind: 'next', s: n.s, e: n.e, title: n.title, date: n.date, sort: fresh ? Math.max(last, t(n.date)) : last, tags });
  }
  return rows.sort((a, b) => b.sort - a.sort);
}

export function waitingTv(lib, now = Date.now()) {
  return Object.values(lib).filter(i => i.type !== 'movie' && (i.status === 'watching' ? !i.next || !aired(i.next, now) : i.status === 'plantowatch' && ((i.total && i.notAired >= i.total) || (i.next && !aired(i.next, now)))))
    .map(item => ({ item, kind: 'waiting', s: item.next && item.next.s, e: item.next && item.next.e, title: item.next ? item.next.title : '', date: item.next && item.next.date, tags: ['waiting'] }))
    .sort((a, b) => (t(a.date) || Infinity) - (t(b.date) || Infinity) || t(b.item.lastAt) - t(a.item.lastAt));
}

export function filterTv(rows, f) {
  if (f === 'rewatch') return rows.filter(r => r.tags.includes('rewatch'));
  if (f === 'new') return rows.filter(r => !r.tags.includes('rewatch'));
  if (f === 'fresh' || f === 'watchlist') return rows.filter(r => r.tags.includes(f));
  if (f === 'progress') return rows.filter(r => r.kind === 'progress');
  if (f === 'short') return rows.filter(r => r.item.runtime && r.item.runtime <= 35);
  return rows;
}

export function continueMovies(lib, playback) {
  const pauses = {}, rows = [];
  for (const p of playback) if (p.movie && underway(p) && (!pauses[p.movie] || t(p.at) > t(pauses[p.movie].at))) pauses[p.movie] = p;
  for (const item of Object.values(lib)) {
    if (item.type !== 'movie') continue;
    let p = pauses[item.id];
    if (p && t(p.at) < t(item.lastAt)) p = null;
    if (p) rows.push({ item, kind: 'progress', progress: p.progress, pid: p.id, sort: t(p.at), tags: item.status === 'completed' ? ['rewatch'] : [] });
    else if (item.status === 'plantowatch') rows.push({ item, kind: 'watchlist', sort: t(item.addedAt), tags: ['watchlist'] });
  }
  return rows.sort((a, b) => b.sort - a.sort);
}

// ---- Moving your place in a show -----------------------------------------------------------------------------------
const regular = list => list.filter(x => x.s > 0 && x.e > 0).sort((a, b) => a.s - b.s || a.e - b.e);
const isOut = (x, now) => x.aired !== false && (!x.date || t(x.date) <= now);

// Fen's "Last Watched" rule (nextep.method 1): the first unwatched episode after the one just watched.
export function nextAfter(list, eps, s, e) {
  return regular(list).find(x => (x.s > s || (x.s === s && x.e > e)) && !eps[epKey(x.s, x.e)]) || null;
}

export function planJump(item, list, s, e, now = Date.now()) {
  const all = regular(list), before = all.filter(x => (x.s < s || (x.s === s && x.e < e)) && isOut(x, now)), from = all.filter(x => x.s > s || (x.s === s && x.e >= e));
  const missing = before.filter(x => !item.eps[epKey(x.s, x.e)]);
  // One second apart, so Kodi can tell which episode was watched last.
  const mark = missing.map((x, i) => ({ s: x.s, e: x.e, at: new Date(now - (missing.length - i) * 1000).toISOString() }));
  const unmark = from.filter(x => item.eps[epKey(x.s, x.e)]).map(x => ({ s: x.s, e: x.e }));
  const next = all.find(x => x.s === s && x.e === e) || null;
  return { kind: !mark.length && !unmark.length ? 'same' : unmark.length ? 'back' : 'forward', mark, unmark, next };
}

// ---- Changes made on the phone -------------------------------------------------------------------------------------
// ops: {t:'eps',item,mark,unmark,next} {t:'list',item,to,at} {t:'remove',item} {t:'rate',item,rating} {t:'playback',pid}
export function applyOps(lib, ops) {
  if (!ops.length) return lib;
  const out = { ...lib };
  for (const op of ops) {
    if (op.t === 'playback') continue;
    const id = op.item.id;
    if (op.t === 'remove') { delete out[id]; continue; }
    const x = { eps: {}, ...(out[id] || { ...op.item, status: null }) };
    if (op.t === 'rate') { x.rating = op.rating; if (!x.status) x.status = x.type === 'movie' ? 'completed' : 'watching'; }
    if (op.t === 'list') { x.status = op.to; if (op.to === 'completed') { x.lastAt = op.at; if (x.type !== 'movie') x.next = null; } else if (op.to === 'plantowatch') x.addedAt = op.at; }
    if (op.t === 'eps') {
      x.eps = { ...x.eps };
      for (const m of op.mark || []) { if (!x.eps[epKey(m.s, m.e)]) x.watched = (x.watched || 0) + 1; x.eps[epKey(m.s, m.e)] = m.at; if (t(m.at) > t(x.lastAt)) x.lastAt = m.at; }
      for (const m of op.unmark || []) if (x.eps[epKey(m.s, m.e)]) { delete x.eps[epKey(m.s, m.e)]; x.watched = Math.max(0, (x.watched || 0) - 1); }
      if (op.next !== undefined) x.next = op.next;
      if (x.status !== 'watching') x.status = 'watching';
    }
    out[id] = x;
  }
  return out;
}

export function applyOpsPlayback(playback, ops) {
  return playback.filter(p => !ops.some(o => o.t === 'playback' ? o.pid === p.id
    : p.movie ? o.item.id === p.movie && (o.t === 'remove' || (o.t === 'list' && o.to !== 'plantowatch') )
      : o.item.id === p.show && (o.t === 'remove' || (o.t === 'eps' && (o.mark || []).some(m => m.s === p.s && m.e === p.e)))));
}

const bucketOf = item => item.type === 'movie' ? 'movies' : item.type === 'anime' ? 'anime' : 'shows';
const nodeOf = item => { const { slug, ...ids } = item.ids; return { title: item.title, ...(item.year ? { year: item.year } : {}), ids }; };
// A show not in the library yet has its episode list from TMDb, which can number seasons differently.
const epNode = item => ({ ...nodeOf(item), ...(item.ids.simkl ? {} : { use_tmdb_seasons: true }) });
function seasonsOf(list, dated) {
  const by = new Map();
  for (const x of list) { if (!by.has(x.s)) by.set(x.s, []); by.get(x.s).push(dated ? { number: x.e, watched_at: x.at } : { number: x.e }); }
  return [...by].map(([number, episodes]) => ({ number, episodes }));
}
export function opRequests(op) {
  if (op.t === 'playback') return [{ path: 'sync/playback/' + op.pid, method: 'DELETE' }];
  const b = bucketOf(op.item), node = nodeOf(op.item);
  if (op.t === 'eps') {
    // An empty episode list must never be sent: without seasons Simkl removes the whole show.
    const r = [];
    if (op.unmark && op.unmark.length) r.push({ path: 'sync/history/remove', body: { shows: [{ ...epNode(op.item), seasons: seasonsOf(op.unmark) }] } });
    if (op.mark && op.mark.length) r.push({ path: 'sync/history', body: { shows: [{ ...epNode(op.item), seasons: seasonsOf(op.mark, true) }] } });
    return r;
  }
  if (op.t === 'remove') return [{ path: 'sync/history/remove', body: { [b]: [node] } }];
  if (op.t === 'rate') return op.rating ? [{ path: 'sync/ratings', body: { [b]: [{ ...node, rating: op.rating }] } }] : [{ path: 'sync/ratings/remove', body: { [b === 'movies' ? b : 'shows']: [node] } }];
  if (op.to === 'completed') return [{ path: 'sync/history', body: b === 'movies' ? { movies: [{ ...node, watched_at: op.at }] } : { shows: [{ ...node, status: 'completed' }] } }];
  return [{ path: 'sync/add-to-list', body: { [b]: [{ ...node, to: op.to }] } }];
}

// A write that may already have reached Simkl (the app was closed mid-send) must not undo something newer.
export function opIsStale(op, lib) {
  if (!op.tried || op.t === 'playback' || op.t === 'rate') return false;
  const x = lib[op.item.id] || Object.values(lib).find(i => i.type === op.item.type && i.ids.tmdb && i.ids.tmdb === op.item.ids.tmdb);
  if (!x) return op.t === 'remove';
  if (op.t === 'list') return x.status === op.to || t(x.lastAt) > t(op.at);
  if (op.t === 'eps') return (op.unmark || []).length ? t(x.lastAt) > t(op.at) : (op.mark || []).every(m => x.eps[epKey(m.s, m.e)]);
  return t(x.lastAt) > t(op.at) || t(x.addedAt) > t(op.at);
}

// ---- Finding things ------------------------------------------------------------------------------------------------
export function recommend(seeds, exclude, { noGenres = [], limit = 40 } = {}) {
  const by = new Map();
  for (const seed of seeds) seed.recs.forEach((r, i) => {
    if (exclude.has(r.id) || (r.genre_ids || []).some(g => noGenres.includes(g))) return;
    const votes = r.vote_count || 0, quality = (votes * (r.vote_average || 0) + 150 * 6.5) / (votes + 150);
    const x = by.get(r.id) || { ...r, score: 0, because: [] };
    x.score += seed.w * (1 - i / 60) * (quality / 10) ** 2; x.because.push(seed.title);
    by.set(r.id, x);
  });
  return [...by.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

const dates = rd => ((rd && rd.results) || []).flatMap(c => (c.release_dates || []).map(d => ({ c: c.iso_3166_1, type: d.type, date: d.release_date })));
export function digitalDate(rd) {
  const d = dates(rd).filter(x => x.type === 4 || x.type === 5 || x.type === 6).sort((a, b) => t(a.date) - t(b.date));
  return ((d.find(x => x.c === 'US') || d[0]) || {}).date || null;
}
// Same rule as the Kodi rows (plan 25, onn_streamable.py).
export function streamable(rd, first, now = Date.now()) {
  const all = dates(rd), home = all.filter(x => x.type >= 4);
  if (home.length) return home.some(x => t(x.date) <= now);
  const start = Math.min(...all.map(x => t(x.date)).filter(Boolean), t(first) || Infinity);
  return Number.isFinite(start) && now - start >= 90 * DAY;
}

export function upcomingEpisodes(cal, lib, now = Date.now()) {
  const out = [];
  for (const c of (cal && cal.calendar) || []) {
    const item = lib[c.simkl_id], ep = c.episode || {};
    if (!item || !['watching', 'plantowatch'].includes(item.status) || (ep.season ?? 1) < 1 || !ep.episode) continue;
    if (t(c.date) < now - DAY / 2 || (item.eps || {})[epKey(ep.season ?? 1, ep.episode)]) continue;
    out.push({ item, s: ep.season ?? 1, e: ep.episode, title: ep.title || '', date: c.date, hasTime: c.has_time !== false });
  }
  return out.sort((a, b) => t(a.date) - t(b.date));
}

// ---- Sharing -------------------------------------------------------------------------------------------------------
export function history(lib, since = 0) {
  const out = [];
  for (const item of Object.values(lib)) {
    if (item.type === 'movie') { if (item.status === 'completed' && t(item.lastAt) >= since && item.lastAt) out.push({ item, at: item.lastAt }); continue; }
    const eps = Object.entries(item.eps || {}).filter(([, at]) => t(at) >= since).map(([k, at]) => { const [s, e] = k.split('-').map(Number); return { s, e, at }; }).sort((a, b) => t(b.at) - t(a.at) || b.s - a.s || b.e - a.e);
    if (eps.length) out.push({ item, at: eps[0].at, s: eps[0].s, e: eps[0].e, eps });
  }
  return out.sort((a, b) => t(b.at) - t(a.at));
}
export const shareText = (rows, heading) => [heading, ...rows.map(r => `• ${r.item.title}${r.e ? ` (S${r.s} E${r.e})` : r.item.year ? ` (${r.item.year})` : ''}`)].join('\n');

export function dayLabel(iso, now = Date.now()) {
  const d = new Date(iso), a = new Date(d.getFullYear(), d.getMonth(), d.getDate()), n = new Date(now), b = new Date(n.getFullYear(), n.getMonth(), n.getDate()), diff = Math.round((a - b) / DAY);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return d.toLocaleDateString('en-US', { weekday: 'long' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== n.getFullYear() ? { year: 'numeric' } : {}) });
}

// ---- Setup code (made on the Mac by tools/make_setup_code.py) -------------------------------------------------------
const SETUP = ['simkl', 'tmdb', 'mdblist'];
export const encodeSetup = o => 'KS1.' + btoa(JSON.stringify(Object.fromEntries(SETUP.filter(k => o[k]).map(k => [k, o[k]]))));
export function decodeSetup(text) {
  const m = /KS1\.([A-Za-z0-9+/=_-]+)/.exec(text || '');
  if (!m) return null;
  try { const o = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))), r = Object.fromEntries(SETUP.filter(k => typeof o[k] === 'string' && /^[\w.-]+$/.test(o[k])).map(k => [k, o[k]])); return Object.keys(r).length ? r : null; } catch { return null; }
}
