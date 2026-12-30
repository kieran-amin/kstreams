// Sample data: answers every request the app makes, with real titles and made-up history and cast. No account is touched.
let D; const DAY = 864e5, iso = d => new Date(Date.now() - d * DAY).toISOString();
const row = r => ({ simkl: r[0], tmdb: r[1], imdb: r[2], title: r[3], year: r[4], poster: r[5], vote: r[6], mins: r[7], genres: r[8], total: r[9], slug: r[10] });
const state = { items: new Map(), playback: [], rev: iso(0), removed: 'r0' };
export const demoLog = []; // read by the browser tests
const ids = x => ({ simkl: x.simkl, tmdb: String(x.tmdb), imdb: x.imdb, slug: x.slug });
const per = 10, seasonOf = n => ({ s: Math.floor((n - 1) / per) + 1, e: (n - 1) % per + 1 });
const count = x => Math.min(Math.max(x.total, 8), 60);
const epDate = (x, n, c) => n > c ? iso(-7 * (n - c)) : iso((c - n) * 7 + (x.fresh ? 0.5 : 300));
let making; const init = () => making || (making = build().catch(e => { making = null; throw e; })); // once, however many requests arrive together
async function build() {
  const j = await (await fetch('demo.json')).json(); D = { tv: j.tv.map(row), mv: j.mv.map(row) };
  const T = D.tv, M = D.mv;
  T.forEach((x, i) => { x.fresh = i > 9 && i % 3 === 0; x.airing = i > 9 && i % 4 === 1; });
  T.slice(0, 5).forEach((x, i) => put(x, 'watching', 14 + i * 3, i * 2.3 + 1)); T.slice(10, 21).forEach((x, i) => put(x, 'watching', i % 4 === 3 ? count(x) : 2 + i, i * 1.7 + .4));
  T.slice(21, 27).forEach((x, i) => put(x, 'plantowatch', 0, i * 3 + 2)); T.slice(27, 30).forEach((x, i) => put(x, 'completed', count(x), i * 9 + 5)); put(T[30], 'hold', 3, 60); put(T[31], 'dropped', 1, 90);
  M.slice(0, 26).forEach((x, i) => put(x, 'plantowatch', 0, i * 2 + .6)); M.slice(26, 44).forEach((x, i) => put(x, 'completed', 0, i * 3 + .8, i % 4 ? null : 9)); put(M[44], 'dropped', 0, 40);
  const pb = (x, p, d, n) => state.playback.push({ id: state.playback.length + 1, progress: p, paused_at: iso(d), type: n ? 'episode' : 'movie', ...(n ? { episode: { season: seasonOf(n).s, number: seasonOf(n).e, title: 'Sample episode ' + n }, show: { title: x.title, ids: ids(x) } } : { movie: { title: x.title, ids: ids(x) } }) });
  pb(T[10], 42, .1, 3); pb(T[1], 63, .3, 5); pb(M[3], 58, .2); pb(M[27], 21, .9);
  return D;
}
function put(x, status, seen, ago, rating) { const eps = {}; for (let n = 1; n <= seen; n++) eps[n] = iso(ago + (seen - n) * .4); state.items.set(x.simkl, { x, status, eps, last: seen || status === 'completed' ? iso(ago) : null, added: iso(ago), rating: rating || null }); }
function rawItem(i) {
  const { x } = i, movie = D.mv.includes(x), n = Object.keys(i.eps).map(Number), c = count(x), last = n.length ? Math.max(...n) : 0; let next = null;
  if (!movie && i.status !== 'completed') for (let k = 1; k <= c + (x.airing ? 3 : 0); k++) if (k > (i.from || last) && !i.eps[k]) { next = k; break; }
  const seasons = []; for (const k of n) { const { s, e } = seasonOf(k); let o = seasons.find(z => z.number === s); if (!o) seasons.push(o = { number: s, episodes: [] }); o.episodes.push({ number: e, watched_at: i.eps[k] }); }
  return { status: i.status, last_watched_at: i.last, added_to_watchlist_at: i.added, user_rating: i.rating, watched_episodes_count: n.length, total_episodes_count: movie ? 0 : c, not_aired_episodes_count: 0,
    next_to_watch: next ? `S${seasonOf(next).s}E${seasonOf(next).e}` : null, ...(next ? { next_to_watch_info: { title: 'Sample episode ' + next, season: seasonOf(next).s, episode: seasonOf(next).e, date: epDate(x, next, c) } } : {}), seasons, [movie ? 'movie' : 'show']: { title: x.title, year: x.year, poster: x.poster, runtime: x.mins, ids: ids(x) } };
}
const dump = f => { const o = { shows: [], movies: [], anime: [] }; for (const i of state.items.values()) if (!f || f(i)) o[D.mv.includes(i.x) ? 'movies' : 'shows'].push(rawItem(i)); return o; };
const tm = (x, movie) => ({ id: x.tmdb, media_type: movie ? 'movie' : 'tv', [movie ? 'title' : 'name']: x.title, [movie ? 'release_date' : 'first_air_date']: x.year + '-05-01', poster_path: x.poster, vote_average: x.vote, vote_count: 900, genre_ids: [], popularity: 50 });
const NAMES = 'Alex Rivers,Sam Hollis,Jordan Vale,Casey Lin,Morgan Tate,Riley Stone,Jamie Cross,Avery Quinn,Drew Hart,Robin Shaw'.split(',');
const cast = NAMES.map((name, i) => ({ id: 900 + i, name, character: 'Sample role ' + (i + 1), roles: [{ character: 'Sample role ' + (i + 1) }], profile_path: null }));
const rel = d => ({ results: [{ iso_3166_1: 'US', release_dates: [{ type: 3, release_date: iso(d + 40), certification: 'PG-13' }, { type: 4, release_date: iso(d) }] }] });
function write(path, body) {
  for (const [b, list] of Object.entries(body)) for (const q of list) {
    const pool = b === 'movies' ? D.mv : D.tv, x = pool.find(z => z.simkl === q.ids.simkl || z.tmdb === q.ids.tmdb); if (!x) return { not_found: { [b]: [q] } };
    let i = state.items.get(x.simkl); if (!i) { put(x, 'plantowatch', 0, 0); i = state.items.get(x.simkl); }
    if (path === 'sync/add-to-list') { i.status = q.to; i.added = iso(0); }
    if (path === 'sync/ratings') i.rating = q.rating;
    if (path === 'sync/history') { if (!q.seasons) { i.status = 'completed'; i.last = q.watched_at || iso(0); } else { i.status = 'watching'; for (const s of q.seasons) for (const e of s.episodes) { const n = (s.number - 1) * per + e.number; i.eps[n] = e.watched_at; i.from = n; i.last = e.watched_at; } } }
    if (path === 'sync/history/remove') { if (!q.seasons) { state.items.delete(x.simkl); state.removed = iso(0); } else for (const s of q.seasons) for (const e of s.episodes) { delete i.eps[(s.number - 1) * per + e.number]; i.from = 0; } }
    i.changed = Date.now();
  }
  state.rev = new Date().toISOString(); return { added: {} };
}
async function answer(u, o) {
  await init(); const p = u.pathname.slice(1).replace(/^3\//, ''), q = u.searchParams;
  if (u.host === 'api.simkl.com') {
    if (o.method === 'DELETE') { state.playback = state.playback.filter(x => x.id !== +p.split('/').pop()); return {}; }
    if (p === 'oauth2/device') { state.polls = 0; return { device_code: 'demo', user_code: 'DEMO-CODE', verification_uri: 'https://simkl.com/pin', verification_uri_complete: 'https://simkl.com/pin?user_code=DEMO-CODE', expires_in: 900, interval: 1 }; }
    if (p === 'oauth2/token') return ++state.polls > 2 ? { access_token: 'demo', refresh_token: 'demo', expires_in: 9e6 } : {}; // the third look finds the PIN typed
    if (o.method === 'POST') return p.startsWith('oauth2') ? {} : write(p, JSON.parse(o.body));
    if (p === 'sync/activities') { const b = { all: state.rev, playback: 'p', removed_from_list: state.removed }; return { all: state.rev, tv_shows: b, movies: b, anime: { all: 'a' } }; }
    if (p === 'sync/playback') return state.playback;
    if (p === 'sync/all-items') return q.get('date_from') ? dump(i => i.changed) : dump();
    if (p.startsWith('sync/all-items/')) return { [p.split('/')[2]]: dump()[p.split('/')[2]] };
    if (p.startsWith('tv/episodes/')) { const x = D.tv.find(z => z.simkl === +p.split('/')[2]), c = count(x); return Array.from({ length: c + (x.airing ? 3 : 0) }, (_, k) => ({ ...seasonOf(k + 1), season: seasonOf(k + 1).s, episode: seasonOf(k + 1).e, title: 'Sample episode ' + (k + 1), date: epDate(x, k + 1, c), aired: k < c, type: 'episode', ratings: { imdb: { rating: 7 + (k * 7 % 20) / 10 } }, description: 'A made-up episode, for trying the app.' })); }
    return { ratings: {} };
  }
  if (u.host === 'api.mdblist.com') { const x = [...D.mv, ...D.tv].find(z => z.tmdb === +p.split('/')[2]); return { ratings: [{ source: 'imdb', value: x && x.vote }, { source: 'tomatoes', value: 88 }, { source: 'tomatoesaudience', value: 91 }] }; }
  if (u.host === 'data.simkl.in') {
    if (p.startsWith('discover')) return (p.includes('/tv/') ? D.tv : D.mv).slice(20).map(x => ({ title: x.title, ids: ids(x), poster: x.poster, release_date: '05/01/' + x.year, ratings: { imdb: { rating: x.vote } } }));
    if (p.includes('movie_release')) { const f = D.mv.slice(50, 58); return { calendar: f.map((x, i) => ({ simkl_id: x.simkl, date: iso(-6 - i * 5) })), metadata: Object.fromEntries(f.map(x => [x.simkl, { title: x.title, ids: ids(x), poster: x.poster, original_language: 'en', plan_to_watch: 900 }])) }; }
    return p.includes('/tv.') ? { calendar: D.tv.filter(x => x.airing).flatMap(x => [1, 2].map(k => { const n = count(x) + k; return { simkl_id: x.simkl, date: epDate(x, n, count(x)), episode: { season: seasonOf(n).s, episode: seasonOf(n).e, title: 'Sample episode ' + n } }; })) } : { calendar: [] };
  }
  let m; const find = (k, id) => (k === 'movie' ? D.mv : D.tv).find(z => z.tmdb === +id), res = (l, mv) => ({ results: l.map(x => tm(x, mv)) });
  if (p === 'search/multi') { const s = q.get('query').toLowerCase(); return { results: [...D.mv.filter(x => x.title.toLowerCase().includes(s)).map(x => tm(x, true)), ...D.tv.filter(x => x.title.toLowerCase().includes(s)).map(x => tm(x)), ...cast.filter(c => c.name.toLowerCase().includes(s)).map(c => ({ ...c, media_type: 'person', popularity: 5, known_for: [{ title: D.mv[2].title }] }))] }; }
  if ((m = /^(movie|tv)\/(\d+)\/recommendations/.exec(p))) { const l = m[1] === 'movie' ? D.mv.slice(44) : D.tv.slice(27), k = +m[2] % 9; return res([...l.slice(k), ...l.slice(0, k)].slice(0, 20), m[1] === 'movie'); }
  if (/^person\/\d+$/.test(p)) return { ...cast[+p.split('/')[1] - 900], biography: 'A made-up actor, for trying the app.', birthday: '1984-03-02', known_for_department: 'Acting', combined_credits: { cast: [...D.mv.slice(20, 44).map(x => ({ ...tm(x, true), character: 'Sample role' })), ...D.tv.slice(6, 14).map(x => ({ ...tm(x), character: 'Sample role' }))] } };
  if (p.endsWith('/credits')) return { cast: cast.slice(0, 4), guest_stars: cast.slice(7, 9) };
  if ((m = /^(movie|tv)\/(\d+)$/.exec(p))) { const mv = m[1] === 'movie', x = find(m[1], m[2]); if (!x) { const l = await (await fetch('quicklaughs.json')).json(), n = l.find(z => z[0] === +m[2]); if (n) return { ...tm({ tmdb: n[0], title: n[1], year: 2005, poster: '', vote: 8.2 }) }; throw 404; }
    const i = (mv ? D.mv : D.tv).indexOf(x); return { ...tm(x, mv), overview: 'Sample overview. In the real app this is the story of ' + x.title + ', with the cast above and where to watch it below.', runtime: x.mins || 42, genres: x.genres.map((name, k) => ({ id: k, name })), status: x.airing ? 'Returning Series' : 'Ended', external_ids: { imdb_id: x.imdb }, credits: { cast, crew: [{ id: 905, name: NAMES[5], job: 'Director' }] }, aggregate_credits: { cast }, release_dates: rel(i % 5 === 1 ? -9 - i : 30), seasons: [], 'watch/providers': { results: { US: i % 3 ? { flatrate: [{ provider_id: [8, 9, 1899, 15][i % 4] }] } : {} } }, recommendations: res((mv ? D.mv : D.tv).slice(12, 28), mv) }; }
  return res((p.includes('tv') ? D.tv : D.mv).slice(8, 40), !p.includes('tv'));
}
export async function demoFetch(url, o = {}) {
  const u = new URL(url); demoLog.push({ m: o.method || 'GET', p: u.pathname, body: o.body && String(o.body) }); globalThis.__demo = { log: demoLog, state, fail: globalThis.__demo && globalThis.__demo.fail };
  await new Promise(r => setTimeout(r, 40)); if (o.signal && o.signal.aborted) throw new DOMException('aborted', 'AbortError'); if (globalThis.__demo.fail) throw new TypeError('offline');
  try { const json = structuredClone(await answer(u, o)); return { ok: true, status: 200, headers: { get: () => null }, json: async () => json }; } catch (e) { return { ok: false, status: e === 404 ? 404 : 500, headers: { get: () => null }, json: async () => ({}) }; }
}
