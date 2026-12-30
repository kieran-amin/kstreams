// Where films, shows, cast and lists come from. Everything returns "cards": {type, tmdb, title, year, poster, vote, date}
import { getJSON } from './net.js';
import { settings } from './store.js';
import { APP_NAME, APP_VERSION, SIMKL_CLIENT_ID } from './config.js';
import { cleanIds, streamable } from './logic.js';
const TMDB = 'https://api.themoviedb.org/3/', DAY = 864e5;
export const clientId = () => settings.simkl || SIMKL_CLIENT_ID;
export const hasTmdb = () => settings.demo || !!settings.tmdb;
const T = type => type === 'movie' ? 'movie' : 'tv';
export function tmdb(path, params = {}, opt) {
  if (!hasTmdb()) return Promise.reject(Object.assign(new Error('Add a TMDb key in Hub'), { setup: true }));
  const q = new URLSearchParams({ language: 'en-US', ...params }), key = 'tmdb:' + path + '?' + q; // the key itself is not kept in the cache name
  q.set('api_key', settings.tmdb);
  return getJSON(TMDB + path + '?' + q, { key, ...opt });
}
const simklPublic = path => `https://api.simkl.com/${path}${path.includes('?') ? '&' : '?'}client_id=${encodeURIComponent(clientId())}&app-name=${APP_NAME}&app-version=${APP_VERSION}`;
const simklData = path => `https://data.simkl.in/${path}?client_id=${encodeURIComponent(clientId())}&app-name=${APP_NAME}&app-version=${APP_VERSION}`;

// ---- pictures ----
export const img = (p, w = 342) => p ? `https://image.tmdb.org/t/p/w${w}${p}` : '';
export const simklPoster = p => p ? `https://wsrv.nl/?url=https://simkl.in/posters/${p}_m.webp&q=90` : '';
export const posterOf = x => typeof x.poster !== 'string' || !x.poster ? '' : x.poster.startsWith('http') ? x.poster : x.poster[0] === '/' ? img(x.poster) : simklPoster(x.poster);

export function card(r, type) {
  type = type || (r.media_type === 'tv' ? 'show' : r.media_type) || (r.title ? 'movie' : 'show');
  const date = r.release_date || r.first_air_date || '';
  return { type, tmdb: r.id, title: r.title || r.name || 'Untitled', year: +date.slice(0, 4) || null, date, poster: r.poster_path || '', vote: r.vote_average || 0, votes: r.vote_count || 0, genres: r.genre_ids || (r.genres || []).map(g => g.id) };
}
const list = (r, type) => (r.results || []).map(x => card(x, type));

// ---- one title ----
const trim = (r, type) => ({
  ...card(r, type), id: r.id, overview: r.overview || '', tagline: r.tagline || '', backdrop: r.backdrop_path || '', runtime: r.runtime || (r.episode_run_time || [])[0] || (r.last_episode_to_air || {}).runtime || null, genreNames: (r.genres || []).map(g => g.name),
  imdb: (r.external_ids || {}).imdb_id || r.imdb_id || null, tvdb: (r.external_ids || {}).tvdb_id || null, state: r.status || '', network: ((r.networks || [])[0] || {}).name || '', releaseDates: type === 'movie' ? { results: ((r.release_dates || {}).results || []).map(c => ({ iso_3166_1: c.iso_3166_1, release_dates: c.release_dates.map(d => ({ type: d.type, release_date: d.release_date })) })) } : null,
  cert: type === 'movie' ? ((((r.release_dates || {}).results || []).find(c => c.iso_3166_1 === 'US') || {}).release_dates || []).map(d => d.certification).find(Boolean) || '' : (((r.content_ratings || {}).results || []).find(c => c.iso_3166_1 === 'US') || {}).rating || '',
  seasons: (r.seasons || []).filter(s => s.season_number > 0).map(s => ({ s: s.season_number, count: s.episode_count })), nextAir: r.next_episode_to_air ? { s: r.next_episode_to_air.season_number, e: r.next_episode_to_air.episode_number, date: r.next_episode_to_air.air_date } : null,
  cast: castOf(r, type), directors: type === 'movie' ? ((r.credits || {}).crew || []).filter(c => c.job === 'Director').map(c => ({ id: c.id, name: c.name })) : (r.created_by || []).map(c => ({ id: c.id, name: c.name })),
  trailer: (((r.videos || {}).results || []).find(v => v.site === 'YouTube' && v.type === 'Trailer') || {}).key || '', where: ((r['watch/providers'] || {}).results || {}).US || null, similar: ((r.recommendations || {}).results || []).map(x => card(x, type))
});
function castOf(r, type) {
  const c = (type === 'movie' ? r.credits : r.aggregate_credits) || {};
  return (c.cast || []).slice(0, 40).map(p => ({ id: p.id, name: p.name, photo: p.profile_path || '', role: p.character || (p.roles || []).map(x => x.character).filter(Boolean).slice(0, 2).join(' / '), eps: p.total_episode_count || 0 }));
}
export const details = (type, id) => tmdb(`${T(type)}/${id}`, { append_to_response: type === 'movie' ? 'credits,external_ids,release_dates,videos,watch/providers,recommendations' : 'aggregate_credits,external_ids,content_ratings,videos,watch/providers,recommendations' }, { hours: 24, key: `d1:${T(type)}:${id}`, map: r => trim(r, type === 'movie' ? 'movie' : 'show') });
export const basics = (type, id) => tmdb(`${T(type)}/${id}`, {}, { hours: 24 * 14, key: `b1:${T(type)}:${id}`, map: r => card(r, type === 'movie' ? 'movie' : 'show') });
export const episodeCast = (id, s, e) => tmdb(`tv/${id}/season/${s}/episode/${e}/credits`, {}, { hours: 24 * 7, map: r => [...(r.cast || []), ...(r.guest_stars || [])].map(p => ({ id: p.id, name: p.name, photo: p.profile_path || '', role: p.character || '' })) });
export const person = id => tmdb(`person/${id}`, { append_to_response: 'combined_credits' }, { hours: 24 * 7, key: 'p1:' + id, map: r => ({ id: r.id, name: r.name, bio: r.biography || '', photo: r.profile_path || '', born: r.birthday, died: r.deathday, known: r.known_for_department, credits: credits(r) }) });
function credits(r) {
  const seen = new Set(), cc = r.combined_credits || {}, main = r.known_for_department === 'Directing' ? (cc.crew || []).filter(c => c.job === 'Director') : cc.cast || [];
  return main.filter(c => !(c.media_type === 'tv' && (c.genre_ids || []).some(g => g === 10767 || g === 10763)) && !seen.has(c.media_type + c.id) && seen.add(c.media_type + c.id)).sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0)).slice(0, 80).map(c => ({ ...card(c), role: c.character || c.job || '' }));
}
export async function ratings(type, x) {
  // MDbList has IMDb, Rotten Tomatoes and Metacritic in one call; Simkl's public page has IMDb without a key.
  const out = {}, simkl = x.ids && x.ids.simkl;
  if (settings.mdblist || settings.demo) {
    try {
      const r = await getJSON(`https://api.mdblist.com/tmdb/${type === 'movie' ? 'movie' : 'show'}/${x.tmdb}?apikey=${encodeURIComponent(settings.mdblist)}`, { hours: 24 * 3, key: `mr1:${type}:${x.tmdb}` });
      for (const v of r.ratings || []) if (v.value != null) out[v.source] = v.value;
      return out;
    } catch { /* fall through */ }
  }
  if (simkl && clientId()) try { const r = await getJSON(simklPublic(`${type === 'movie' ? 'movies' : type === 'anime' ? 'anime' : 'tv'}/${simkl}`), { hours: 24 * 3, key: `sr1:${simkl}`, map: r => r.ratings || {} }); if (r.imdb) out.imdb = r.imdb.rating; if (r.simkl) out.simkl = r.simkl.rating; } catch { /* no extra ratings */ }
  return out;
}

// ---- episodes, in Simkl's numbering for shows in the library ----
export async function episodes(item, full) {
  // No TMDb list for these, even when Simkl fails: its numbers can differ from the ones in the library.
  if (item.ids.simkl && (clientId() || settings.demo)) return await getJSON(simklPublic(`${item.type === 'anime' ? 'anime' : 'tv'}/episodes/${item.ids.simkl}`), { hours: 12, key: 'e1:' + item.ids.simkl, map: r => (Array.isArray(r) ? r : []).filter(e => e.type !== 'special' && e.episode).map(e => ({ s: e.season ?? 1, e: e.episode, title: e.title || '', date: e.date || null, aired: e.aired !== false, rating: ((e.ratings || {}).imdb || {}).rating || null, about: e.description || '' })) });
  const id = item.ids.tmdb;
  if (!id) return [];
  const d = full || await details('show', id), today = new Date().toISOString().slice(0, 10);
  const all = await Promise.all(d.seasons.map(s => tmdb(`tv/${id}/season/${s.s}`, {}, { hours: 12, map: r => (r.episodes || []).map(e => ({ s: e.season_number, e: e.episode_number, title: e.name || '', date: e.air_date || null, aired: !!e.air_date && e.air_date <= today, rating: e.vote_average || null, about: e.overview || '' })) }).catch(() => [])));
  return all.flat();
}

// ---- search ----
export const search = (q, signal) => tmdb('search/multi', { query: q, include_adult: 'false' }, { hours: 1, signal, map: r => (r.results || []).filter(x => x.media_type !== 'person' || x.profile_path || x.popularity > 1).map(x => x.media_type === 'person' ? { type: 'person', id: x.id, name: x.name, photo: x.profile_path || '', known: (x.known_for || []).map(k => k.title || k.name).filter(Boolean).slice(0, 3).join(', '), pop: x.popularity || 0 } : { ...card(x), pop: x.popularity || 0 }) });

// ---- lists ----
async function mdb(id, type, { limit = 40, sort, order } = {}) {
  const q = new URLSearchParams({ apikey: settings.mdblist, limit, ...(sort ? { sort, order } : {}) }), key = `ml1:${id}:${type}:${sort || ''}`;
  const rows = await getJSON(`https://api.mdblist.com/lists/${id}/items?${q}`, { hours: 24, key, map: r => ((type === 'movie' ? r.movies : r.shows) || []).filter(x => x.id).map(x => ({ tmdb: x.id, title: x.title, year: x.release_year || null })) });
  return (await Promise.all(rows.slice(0, 30).map(x => basics(type, x.tmdb).catch(() => ({ type, poster: '', vote: 0, genres: [], ...x }))))).filter(x => x.poster);
}
const discover = (type, params) => async () => list(await tmdb('discover/' + T(type), { sort_by: 'popularity.desc', include_adult: 'false', 'vote_count.gte': 80, ...params }, { hours: 24 }), type);
const service = (type, ...ids) => discover(type, { watch_region: 'US', with_watch_monetization_types: 'flatrate', with_watch_providers: ids.join('|') });
const simklTrend = type => async () => getJSON(simklData(`discover/trending/${type === 'movie' ? 'movies' : 'tv'}/week_100.json`), { hours: 6, key: 'st1:' + type, map: r => r.slice(0, 40).map(x => ({ type, tmdb: cleanIds(x.ids).tmdb, title: x.title, year: +(/\d{4}$/.exec(x.release_date || '') || [])[0] || null, poster: x.poster, vote: ((x.ratings || {}).imdb || {}).rating || 0, genres: [] })).filter(x => x.tmdb) });
const L = (id, type, opt, fallback) => async () => { if (settings.mdblist && !settings.demo) try { const r = await mdb(id, type, opt); if (r.length) return r; } catch { /* use the fallback */ } return fallback(); };
const pop = { sort: 'imdbpopular', order: 'asc' };
export async function onlyStreamable(cards) {
  const ok = await Promise.all(cards.map(async c => { try { const d = await details('movie', c.tmdb); return streamable(d.releaseDates, d.date); } catch { return true; } }));
  return cards.filter((_, i) => ok[i]);
}
const day = n => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
export const rows = {
  topStreaming: { title: 'Top streaming this week', run: L('official/justwatch-streaming-charts', 'movie', { sort: 'rank', order: 'asc' }, service('movie', 8, 9, 15, 337, 1899)) },
  rising: { title: 'Rising', run: L('recommended/rising', 'movie', {}, async () => list(await tmdb('trending/movie/day', {}, { hours: 6 }), 'movie')) },
  favorites: { title: 'Favorite movies', shuffle: true, run: L('18099', 'movie', pop, discover('movie', { sort_by: 'vote_count.desc' })) },
  funny: { title: 'Funny', shuffle: true, run: L('2854', 'movie', pop, discover('movie', { with_genres: 35, 'vote_average.gte': 6.5, with_original_language: 'en', 'vote_count.gte': 1500 })) },
  feelgood: { title: 'Feel good', shuffle: true, run: L('2857', 'movie', pop, discover('movie', { with_genres: '35,10751', 'vote_average.gte': 6.5, with_original_language: 'en', 'vote_count.gte': 1500 })) },
  visual: { title: 'Visually pleasing', shuffle: true, run: L('2902', 'movie', pop, discover('movie', { with_genres: '878|14|12', 'vote_average.gte': 7.4, 'vote_count.gte': 4000 })) },
  christmas: { title: 'Christmas movies', run: L('8113', 'movie', pop, discover('movie', { with_keywords: '207317', 'vote_count.gte': 200 })) },
  trending: { title: 'Trending movies on Simkl', streamable: true, run: simklTrend('movie') },
  topMovies: { title: 'Top watched this week', streamable: true, run: L('14', 'movie', {}, async () => list(await tmdb('trending/movie/week', {}, { hours: 12 }), 'movie')) },
  latest: { title: 'Latest releases', run: L('86934', 'movie', {}, () => discover('movie', { region: 'US', with_release_type: '4|5', 'release_date.gte': day(-60), 'release_date.lte': day(0), 'vote_count.gte': 20 })()) },
  action: { title: 'Action', shuffle: true, run: L('3106', 'movie', pop, discover('movie', { with_genres: 28, 'vote_average.gte': 6.8, 'vote_count.gte': 3000 })) },
  heist: { title: 'Heist', shuffle: true, run: L('6030', 'movie', pop, discover('movie', { with_keywords: '10051', 'vote_count.gte': 300 })) },
  romcom: { title: 'Romantic comedies', shuffle: true, run: L('5139', 'movie', pop, discover('movie', { with_genres: '35,10749', 'vote_average.gte': 6.4, 'vote_count.gte': 1500, with_original_language: 'en' })) },
  mustsee: { title: '1001 movies to see before you die', shuffle: true, run: L('160257', 'movie', pop, discover('movie', { sort_by: 'vote_average.desc', 'vote_count.gte': 8000 })) },
  topTv: { title: 'Trending TV on Simkl', run: simklTrend('show') },
  hulu: { title: 'Hulu', shuffle: true, run: L('3089', 'show', pop, service('show', 15)) },
  prime: { title: 'Prime Video', shuffle: true, run: L('3088', 'show', pop, service('show', 9)) },
  max: { title: 'HBO', shuffle: true, run: L('3086', 'show', pop, service('show', 1899)) },
  disney: { title: 'Disney+', shuffle: true, run: L('3090', 'show', pop, service('show', 337)) },
  paramount: { title: 'Paramount+', shuffle: true, run: service('show', 2303, 2616, 531) },
  netflix: { title: 'Netflix', shuffle: true, run: service('show', 8, 1796) },
  apple: { title: 'Apple TV', shuffle: true, run: L('59036', 'show', pop, service('show', 350)) }
};
export const recsFor = (type, id) => tmdb(`${T(type)}/${id}/recommendations`, {}, { hours: 24 * 7, map: r => (r.results || []).map(x => ({ ...card(x, type), id: x.id, vote_average: x.vote_average, vote_count: x.vote_count, genre_ids: x.genre_ids })) });

// ---- releasing soon (Simkl's calendar files, public; only the parts used are kept) ----
export const calendar = feed => getJSON(simklData(`calendar/v2/${feed}.json`), { hours: 6, key: 'cal1:' + feed, map: r => ({ calendar: (r.calendar || []).map(c => ({ simkl_id: c.simkl_id, date: c.date, has_time: c.has_time, episode: c.episode && { season: c.episode.season, episode: c.episode.episode, title: c.episode.title } })) }) });
export const comingMovies = () => getJSON(simklData('calendar/v2/movie_release.json'), { hours: 12, key: 'cm1', map: r => (r.calendar || []).map(c => ({ ...r.metadata[c.simkl_id], date: c.date })).filter(m => m.original_language === 'en' && (m.plan_to_watch || 0) > 150).sort((a, b) => b.plan_to_watch - a.plan_to_watch).slice(0, 25).sort((a, b) => a.date < b.date ? -1 : 1).map(m => ({ type: 'movie', tmdb: cleanIds(m.ids).tmdb, title: m.title, year: +m.date.slice(0, 4), poster: m.poster, date: m.date, vote: 0, genres: [] })).filter(m => m.tmdb) });

// ---- opening a title in another app (iPhone opens the app when it is installed) ----
const Q = encodeURIComponent;
export const SERVICES = {
  netflix: { name: 'Netflix', ids: [8, 1796], home: 'https://www.netflix.com/browse', find: q => 'https://www.netflix.com/search?q=' + Q(q) },
  prime: { name: 'Prime Video', ids: [9, 2100, 119], home: 'https://www.primevideo.com/', find: q => 'https://www.primevideo.com/search?phrase=' + Q(q) },
  max: { name: 'HBO Max', ids: [1899, 1825], home: 'https://play.hbomax.com/', find: q => 'https://play.hbomax.com/search/result?q=' + Q(q) },
  hulu: { name: 'Hulu', ids: [15], home: 'https://www.hulu.com/hub/home', find: q => 'https://www.hulu.com/search?q=' + Q(q) },
  disney: { name: 'Disney+', ids: [337], home: 'https://www.disneyplus.com/home', find: q => 'https://www.disneyplus.com/browse/search?q=' + Q(q) },
  apple: { name: 'Apple TV', ids: [350], home: 'https://tv.apple.com/', find: q => 'https://tv.apple.com/us/search?term=' + Q(q) },
  paramount: { name: 'Paramount+', ids: [2303, 2616, 531], home: 'https://www.paramountplus.com/', find: q => 'https://www.paramountplus.com/search/?q=' + Q(q) },
  peacock: { name: 'Peacock', ids: [386, 387], home: 'https://www.peacocktv.com/watch/home', find: q => 'https://www.peacocktv.com/watch/search?q=' + Q(q) },
  youtubetv: { name: 'YouTube TV', ids: [2528], home: 'https://tv.youtube.com/', find: q => 'https://tv.youtube.com/search?q=' + Q(q) },
  stremio: { name: 'Stremio', ids: [], home: 'stremio://', find: q => 'stremio:///search?search=' + Q(q), direct: x => x.imdb ? `stremio:///detail/${x.type === 'movie' ? 'movie' : 'series'}/${x.imdb}` : '' }
};
