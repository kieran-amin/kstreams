import * as C from './catalog.js';
import * as L from './logic.js';
import { Simkl, HOLD_MS } from './simkl.js';
import { makeStore, settings } from './store.js';
import { cache, http } from './net.js';
import { APP_VERSION } from './config.js';
import { html, raw, $, $$, put, icon, pic, glow, toast, clearToast } from './ui.js';
import { morph, shift, play, leave, over, visible, still, pullDown, lens, PAGE, SHEET, TILE } from './motion.js';

settings.load();
const DAY = 864e5, simkl = new Simkl({ clientId: C.clientId, store: makeStore('kv', settings.demo ? 'demo:' : ''), fetch: (...a) => http.fetch(...a) });
// "Comfort" shows from the Kodi Quick Laughs row: rewatched rather than followed.
let laughs = [], comfort = new Set(), byTmdb = new Map(), tab = 'home', tvFilter = 'all', picked = null;
const shown = new Map(); // key -> card or library item behind each thing on screen
const views = {}, seed = Math.floor(Math.random() * 1e9);

// ---- the library, as cards ----
const kindOf = x => x.type === 'movie' ? 'm' : 't';
const lib = () => simkl.view || {};
const inLib = c => (c.tmdb && byTmdb.get(kindOf(c) + c.tmdb)) || null;
const itemOf = c => c.ids ? lib()[c.id] || c : inLib(c) || { id: `${kindOf(c)}-${c.tmdb}`, type: c.type, ids: { tmdb: c.tmdb, ...(c.imdb ? { imdb: c.imdb } : {}) }, title: c.title, year: c.year, poster: c.poster, eps: {}, status: null };
const tmdbOf = x => x.tmdb || (x.ids || {}).tmdb;
const keyOf = x => { const k = x.ids && x.ids.simkl ? 's' + x.ids.simkl : kindOf(x) + tmdbOf(x); shown.set(k, x); return k; };
function reindex() { byTmdb = new Map(); for (const i of Object.values(lib())) if (i.ids.tmdb) byTmdb.set(kindOf(i) + i.ids.tmdb, i); }
const seen = i => i && (i.status === 'completed' || (i.type !== 'movie' && i.status === 'watching'));
const opts = () => ({ comfort, marks: settings.marks });
const tvRows = () => L.continueTv(lib(), simkl.viewPlayback, Date.now(), opts());
const movieRows = () => L.continueMovies(lib(), simkl.viewPlayback);

// ---- small pieces ----
const epName = (s, e) => `S${s} E${e}`;
function poster(c, note) {
  const it = inLib(c) || (c.ids ? itemOf(c) : null), k = keyOf(c), mark = it && (it.status === 'plantowatch' ? icon('save') : seen(it) ? icon('check') : '');
  return html`<button class="poster ${picked && picked.has(k) ? 'picked' : ''}" data-act="open" data-hold data-key="${k}" aria-label="${c.title}${c.year ? ', ' + c.year : ''}">${pic(C.posterOf(c), c.title)}${mark ? html`<span class="mark">${mark}</span>` : ''}<span class="t">${c.title}</span><span class="m">${note || [c.vote ? c.vote.toFixed(1) : '', c.year].filter(Boolean).join(' · ')}</span></button>`;
}
const TAG = { fresh: 'New episode', rewatch: 'Rewatching', watchlist: 'Watchlist' };
function nowCard(r) {
  const x = r.item, k = keyOf(x), left = r.tags.includes('fresh') ? 'fresh' : r.tags[0];
  const sub = r.kind === 'waiting' ? (r.date ? `${epName(r.s, r.e)} · ${L.dayLabel(r.date)}` : 'Caught up') : x.type === 'movie' ? [x.year, x.runtime ? x.runtime + ' min' : ''].filter(Boolean).join(' · ') : `${epName(r.s, r.e)}${r.title ? ' · ' + r.title : ''}`;
  const state = [r.kind === 'progress' ? `${Math.round(r.progress)}% watched` : '', TAG[left] && !(r.kind === 'progress' && left === 'watchlist') ? TAG[left] : ''].filter(Boolean).join(' · ');
  return html`<div class="now ${picked && picked.has(k) ? 'picked' : ''}" data-key="${k}"><button class="go" data-act="open" data-hold data-key="${k}">${pic(C.posterOf(x), '')}<span class="w"><b>${x.title}</b><span>${sub}</span>${state ? html`<span class="tag ${left || ''}">${state}</span>` : ''}${r.kind === 'progress' ? html`<span class="bar"><i style="transform:scaleX(${(r.progress / 100).toFixed(3)})"></i></span>` : ''}</span></button>${r.kind === 'waiting' ? '' : html`<button class="ck" data-act="tick" data-key="${k}" data-s="${r.s || ''}" data-e="${r.e || ''}" aria-label="Mark ${x.title} ${r.e ? epName(r.s, r.e) : ''} watched"><i>${icon('check')}</i></button>`}</div>`;
}
const skeleton = n => html`<div class="rail pulse">${Array.from({ length: n || 5 }, () => html`<span class="poster"><span class="pic sk"></span></span>`)}</div>`;
function shuffle(a, key) { let x = seed; for (const c of key) x = (x * 31 + c.charCodeAt(0)) >>> 0; a = [...a]; for (let i = a.length - 1; i > 0; i--) { x = (x * 1103515245 + 12345) & 0x7fffffff; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---- rows ----
// mine: drawn from the library, redrawn on every change. The rest load when they come near the screen.
const clock = d => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
async function recommended(type) {
  const movie = type === 'movie', all = Object.values(lib()).filter(i => (i.type === 'movie') === movie && i.ids.tmdb);
  const recent = all.filter(i => i.lastAt && i.status !== 'dropped').sort((a, b) => a.lastAt < b.lastAt ? 1 : -1).slice(0, 9), loved = all.filter(i => i.rating >= 8 && !recent.includes(i)).sort((a, b) => b.rating - a.rating).slice(0, 6);
  const seeds = await Promise.all([...recent.map((i, n) => [i, 1 - n * .06]), ...loved.map(i => [i, .8])].map(async ([i, w]) => ({ w, title: i.title, recs: await C.recsFor(i.type, i.ids.tmdb).catch(() => []) })));
  const out = L.recommend(seeds, new Set(all.map(i => i.ids.tmdb)), { noGenres: settings.noHorror ? [27] : [], limit: 36 });
  return movie && settings.onlyStreamable ? C.onlyStreamable(out) : out;
}
async function soon() {
  const [tv, anime, films] = await Promise.all([C.calendar('tv').catch(() => null), Object.values(lib()).some(i => i.type === 'anime') ? C.calendar('anime').catch(() => null) : null, C.comingMovies().catch(() => [])]);
  const first = new Map();
  for (const e of [...L.upcomingEpisodes(tv, lib()), ...L.upcomingEpisodes(anime, lib())]) if (!first.has(e.item.id)) first.set(e.item.id, { card: e.item, date: e.date, note: `${epName(e.s, e.e)} · ${L.dayLabel(e.date)}` });
  const saved = Object.values(lib()).filter(i => i.type === 'movie' && i.status === 'plantowatch' && i.ids.tmdb && (i.year || 9999) >= new Date().getFullYear() - 1);
  const mine = (await Promise.all(saved.map(async i => { try { const d = await C.details('movie', i.ids.tmdb), home = L.digitalDate(d.releaseDates), date = home || d.date; return date && Date.parse(date) > Date.now() - DAY ? { card: i, date, note: `${home ? 'Home' : 'Cinemas'} · ${L.dayLabel(date.slice(0, 10) + 'T12:00')}` } : null; } catch { return null; } }))).filter(Boolean);
  const have = new Set(mine.map(m => m.card.ids.tmdb));
  return [...[...first.values(), ...mine].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)), ...films.filter(f => !have.has(f.tmdb) && Date.parse(f.date) > Date.now()).map(card => ({ card, date: card.date, note: `Cinemas · ${L.dayLabel(card.date)}` }))];
}
async function because() {
  const recent = Object.values(lib()).filter(i => i.type === 'movie' && i.status === 'completed' && i.ids.tmdb && i.lastAt).sort((a, b) => a.lastAt < b.lastAt ? 1 : -1).slice(0, 5);
  if (!recent.length) return [];
  const pick = recent[seed % recent.length], r = (await C.recsFor('movie', pick.ids.tmdb)).filter(c => !seen(inLib(c)));
  return Object.assign(r, { title: 'Because you watched ' + pick.title });
}
const quick = async () => (await Promise.all(shuffle(laughs, 'q').slice(0, 14).map(async ([tmdb, , eps], n) => { const [s, e] = eps[(seed + n) % eps.length], c = await C.basics('show', tmdb).catch(() => null); return c && { card: c, note: epName(s, e) }; }))).filter(Boolean);
const SHELF = {
  tv: { title: 'Continue watching', mine: tvShelf }, films: { title: 'Movies: continue and watchlist', mine: filmShelf },
  quick: { title: 'Quick laughs', run: quick }, forYou: { title: 'Recommended for you', run: () => recommended('movie') }, soon: { title: 'Releasing soon', run: soon },
  tvForYou: { title: 'Recommended shows', run: () => recommended('show') }, because: { title: 'Because you watched', run: because }, waiting: { title: 'Waiting for the next episode', mine: waitShelf }, ...C.rows
};
const m = new Date().getMonth(), xmas = m === 11 ? ['christmas'] : [];
const DEFAULT_ROWS = { home: ['tv', 'films', 'quick', ...xmas, 'forYou', 'soon', 'topStreaming', 'rising', 'favorites', 'funny', 'feelgood', 'visual'],
  movies: ['films', 'trending', 'topMovies', 'latest', 'because', 'forYou', 'action', 'heist', 'romcom', 'mustsee'], tv: ['tv', 'waiting', 'quick', 'tvForYou', 'topTv', 'hulu', 'prime', 'max', 'disney', 'paramount', 'netflix', 'apple'] };
const rowsFor = v => { const all = DEFAULT_ROWS[v], order = (settings.order[v] || []).filter(k => all.includes(k)); return [...order, ...all.filter(k => !order.includes(k))]; };
const FILTERS = [['all', 'All'], ['new', 'New'], ['rewatch', 'Rewatching'], ['fresh', 'New episodes'], ['progress', 'Part-watched'], ['short', 'Half-hour'], ['watchlist', 'Watchlist']];
const chips = (rows, on, act) => html`<div class="chips" role="group" aria-label="Filter">${FILTERS.map(([f, n]) => { const c = L.filterTv(rows, f).length; return c || f === on || f === 'all' ? html`<button class="chip ${f === on ? 'on' : ''}" aria-pressed="${String(f === on)}" data-act="${act}" data-f="${f}">${n} <b>${c}</b></button>` : ''; })}</div>`;
const signIn = html`<div class="empty">Connect Simkl to see what you are watching. <button class="link" data-act="tab" data-tab="hub">Set up</button></div>`;
function tvShelf() {
  if (!simkl.signedIn) return tab === 'home' && !C.hasTmdb() ? '' : signIn;
  const all = tvRows(), rows = L.filterTv(all, tvFilter);
  return html`${chips(all, tvFilter, 'filter')}${rows.length ? html`<div class="rail ${rows.length > 1 ? 'two' : 'one'}">${rows.slice(0, 20).map(nowCard)}</div>` : html`<div class="empty">Nothing here right now.</div>`}`;
}
function filmShelf() {
  if (!simkl.signedIn) return tab === 'movies' ? signIn : '';
  const rows = movieRows(), going = rows.filter(r => r.kind === 'progress'), rest = rows.filter(r => r.kind !== 'progress');
  return rows.length ? html`${going.length ? html`<div class="rail ${going.length > 1 ? 'two' : 'one'}" style="margin-bottom:12px">${going.map(nowCard)}</div>` : ''}<div class="rail">${rest.slice(0, 25).map(r => poster(r.item))}</div>` : html`<div class="empty">Films you save show up here. <button class="link" data-act="tab" data-tab="search">Find one</button></div>`;
}
function waitShelf() { const r = L.waitingTv(lib()); return r.length ? html`<div class="rail ${r.length > 1 ? 'two' : 'one'}">${r.slice(0, 16).map(nowCard)}</div>` : ''; }

const rowData = new Map();
function drawView(v) {
  const el = views[v]; el.dataset.stale = '';
  if (v === 'search') return drawSearch(); if (v === 'hub') return drawHub();
  put(el, html`<div class="aura"></div><div class="head"><h1>${{ home: 'KStreams', movies: 'Movies', tv: 'TV' }[v]}</h1><button class="sync" data-act="sync"></button></div>${!C.hasTmdb() && !simkl.signedIn ? welcome() : ''}${rowsFor(v).filter(k => !settings.rows[v + '.' + k]).map(k => html`<section class="shelf" data-row="${k}"><header><h2>${SHELF[k].title}</h2><button data-act="all" data-row="${k}">See all</button></header><div class="body">${SHELF[k].mine ? '' : skeleton()}</div></section>`)}`);
  for (const s of $$('.shelf', el)) SHELF[s.dataset.row].mine ? drawMine(s) : near.observe(s);
  syncLabel(); aura(el);
}
// A soft glow behind the heading, in the colours of the first thing to continue.
function aura(el) { const a = $('.aura', el), card = $('.now .pic img, .poster .pic img', el), src = card && card.getAttribute('src'); if (a) morph(a, src ? glow(src) : raw('')); }
function drawMine(s) { const b = $('.body', s), rail = $('.rail', b), x = rail && rail.scrollLeft, ch = $('.chips', b), cx = ch && ch.scrollLeft, h = SHELF[s.dataset.row].mine(); const was = episodes(b); s.hidden = !h.raw; shift(b, h.raw ? h : raw('')); if (x) $('.rail', b) && ($('.rail', b).scrollLeft = x); if (cx) $('.chips', b) && ($('.chips', b).scrollLeft = cx); movedOn(b, was); }
// The words of a card that went to its next episode slide in.
const episodes = b => still() ? null : new Map($$('.now .ck', b).map(c => [c.dataset.key, c.dataset.s + '-' + c.dataset.e]));
const movedOn = (b, was) => { if (was) for (const c of $$('.now .ck', b)) if (was.has(c.dataset.key) && was.get(c.dataset.key) !== c.dataset.s + '-' + c.dataset.e) play($('.w', c.parentNode), [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 300); };
const near = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { near.unobserve(e.target); fillRow(e.target); } }, { rootMargin: '500px 0px' });
async function loadRow(k) {
  if (!rowData.has(k)) {
    const r = SHELF[k], p = (async () => { let x = await r.run(); const t = x.title; if (r.streamable && settings.onlyStreamable) x = await C.onlyStreamable(x); if (r.shuffle) x = shuffle(x, k); return Object.assign(x, { title: t }); })();
    rowData.set(k, p); const drop = () => { if (rowData.get(k) === p) rowData.delete(k); }; p.then(x => { if (!x.length) drop(); }, drop);
  }
  return rowData.get(k);
}
const drawCard = x => x.card ? poster(x.card, x.note) : poster(x);
async function fillRow(s) {
  const k = s.dataset.row, b = $('.body', s), turn = s.turn = (s.turn || 0) + 1; // a later fill or refill wins over this one
  try { const x = await loadRow(k); if (s.turn !== turn) return; if (x.title) $('h2', s).textContent = x.title; if (!x.length) { s.hidden = true; return; } put(b, html`<div class="rail">${x.slice(0, 20).map(drawCard)}</div>`); play(b, [{ opacity: 0 }, { opacity: 1 }], 200); }
  catch (e) { if (s.turn !== turn) return; put(b, html`<div class="empty">${e.setup ? 'Needs a TMDb key.' : navigator.onLine === false ? 'You are offline.' : 'Could not load this row.'} <button class="link" data-act="${e.setup ? 'tab' : 'retry'}" data-tab="hub">${e.setup ? 'Add it' : 'Try again'}</button></div>`); }
}
const welcome = () => html`<div class="welcome"><h2>Your Kodi rows, on your phone</h2><p>Connect Simkl once and this shows what you are watching, your watchlist and what is coming up.</p><button class="btn on" data-act="tab" data-tab="hub">Set up</button><button class="btn" data-act="demo">Look around with sample data</button></div>`;

function syncLabel(text, warn) {
  for (const b of $$('.sync')) { b.textContent = text || (settings.demo ? 'Sample data' : !simkl.signedIn ? '' : simkl.pending && navigator.onLine === false ? `${simkl.pending} waiting to send` : lastSync ? 'Synced ' + clock(lastSync) : ''); b.classList.toggle('warn', !!warn); }
}
let changeFrame = 0;
simkl.onchange = () => { reindex(); if (!changeFrame) changeFrame = setTimeout(() => { changeFrame = 0; redraw(); }); };
simkl.onerror = msg => toast(msg, '', null, 7000);
function redraw() {
  for (const v in views) if (v !== tab) views[v].dataset.stale = '1';
  if (tab === 'search') markHits(); else if (tab === 'hub') drawHub(); else { for (const s of $$('.shelf', views[tab])) if (SHELF[s.dataset.row].mine) drawMine(s); refreshMarks(views[tab]); aura(views[tab]); }
  for (const p of $$('.page')) if (p.redraw) p.redraw();
  syncLabel();
}
function refreshMarks(el) { for (const p of $$('.poster[data-key]', el)) { const c = shown.get(p.dataset.key); if (!c) continue; const it = inLib(c) || (c.ids && lib()[c.id]), h = it ? it.status === 'plantowatch' ? icon('save').raw : seen(it) ? icon('check').raw : '' : '', now = $('.mark', p); if (now) now.remove(); if (h) $('.pic', p).insertAdjacentHTML('afterend', `<span class="mark">${h}</span>`); } }

// ---- tabs, pages, history (so the iPhone's edge swipe goes back) ----
const TABS = [['home', 'Home', 'home'], ['movies', 'Movies', 'movie'], ['tv', 'TV', 'tv'], ['search', 'Search', 'search'], ['hub', 'Hub', 'hub']];
function goTab(t) {
  if ($('.page')) closePages();
  if (t === tab && views[t].classList.contains('on')) { views[t].scrollTo({ top: 0, behavior: 'smooth' }); if (t === 'search') $('input', views.search).focus(); return; }
  const way = Math.sign(TABS.findIndex(x => x[0] === t) - TABS.findIndex(x => x[0] === tab)); tab = t; for (const v in views) views[v].classList.toggle('on', v === t); movePill(); shade(); mini(false); y0 = views[t].scrollTop;
  for (const b of $$('#tabs button')) { const on = b.dataset.tab === t; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }
  if (!views[t].firstChild || (views[t].dataset.stale && ['hub'].includes(t))) drawView(t); else if (views[t].dataset.stale) { views[t].dataset.stale = ''; redraw(); }
  if (way) play(views[t], [{ opacity: .3, transform: `translateX(${way * 14}px)` }, { opacity: 1, transform: 'none' }], 200);
  if (t === 'search') $('input', views.search).focus({ preventScroll: true }); // inside the tap, or iPhone will not open the keyboard
}
// Shade behind the clock, only while something is scrolled under it.
const shade = () => document.body.classList.toggle('down', ($$('.page').pop() || views[tab]).scrollTop > 24);
// The tab bar steps back while you read down a list and returns as soon as you go up, as in iOS 26.
let y0 = 0, movePill = () => {}; const mini = on => document.body.classList.toggle('mini', on);
document.addEventListener('scroll', e => {
  if (!e.target.matches || !e.target.matches('.view,.page')) return; shade(); if (e.target !== views[tab]) return;
  const y = e.target.scrollTop, by = y - y0, end = e.target.scrollHeight - e.target.clientHeight; if (y < 40) mini(false); else if (y < end && Math.abs(by) > 8) mini(by > 0); y0 = y;
}, { capture: true, passive: true });
function openPage(cls, draw) {
  const p = document.createElement('section'); p.className = 'page ' + cls; $('#pages').append(p); history.pushState({ n: $$('.page').length }, ''); draw(p); shade();
  if (!p.from) play(p, [{ transform: 'translateX(100%)' }, { transform: 'none' }], PAGE);
  return p;
}
// A title grows out of the poster that was tapped, and goes back into it.
const HIDE = [{ opacity: 1 }, { opacity: 0 }];
function grow(p, from) {
  const r = from && !still() && from.getBoundingClientRect(), pic = $('.lead .pic', p); if (!r || !visible(r)) return; p.from = from.closest('[data-key]').dataset.key;
  play(p, [{ opacity: 0 }, { opacity: 1 }], 160); play(pic, [{ transform: over(pic, r) }, { transform: 'none' }], TILE);
  for (const el of [$('.lead>div', p), $('.scores', p), $('.acts', p)]) play(el, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 240);
}
function shrink(p, at) {
  p.className = p.className.replace('page', 'gone'); const own = $('.lead .pic', p), under = $$('.page').pop() || views[tab], home = p.from && $(`.poster[data-key="${CSS.escape(p.from)}"] .pic,.now[data-key="${CSS.escape(p.from)}"] .pic,.hit[data-key="${CSS.escape(p.from)}"] .pic`, under), r = home && home.getBoundingClientRect();
  if (at) return p.remove(); // the iPhone has already slid the page away itself
  if (!p.from) return leave(p, [{ transform: 'none' }, { transform: 'translateX(100%)' }], 220);
  if (r && visible(r) && visible(own.getBoundingClientRect())) play(own, [{ transform: 'none' }, { transform: over(own, r) }], 220, { fill: 'forwards' });
  leave(p, HIDE, 200);
}
const backBtn = html`<button class="back" data-act="back" aria-label="Back">${icon('back')}</button>`;
const closePages = () => { const n = $$('.page').length; $('#pages').innerHTML = ''; if (n) { skipPop = true; history.go(-n); } };
let skipPop = false;
addEventListener('popstate', e => { if (skipPop) { skipPop = false; return; } if ($('#sheets').firstChild) { closeSheet(); } if (picked) endPick(); const p = $$('.page').pop(); if (p) shrink(p, e.hasUAVisualTransition || Date.now() - edgeAt < 1200); shade(); });
// Safari may not say that its own swipe from the edge did the moving, so remember a touch that began there.
let edgeAt = 0; document.addEventListener('touchstart', e => { edgeAt = e.touches[0].clientX < 28 ? Date.now() : 0; }, { passive: true });

// ---- one title ----
function titlePage(c, from) {
  const type = c.type, id = tmdbOf(c); let d = null, eps = null, season = null, score = {}, castMode = 'show', epCast = null, failed = '', art = '', full = false;
  if (type === 'person') return personPage(c.id);
  openPage('', p => {
    const item = () => itemOf(d ? { ...c, imdb: d.imdb } : c);
    const cur = () => { const i = item(), r = type !== 'movie' && tvRows().find(r => r.item.id === i.id); return r ? { s: r.s, e: r.e, title: r.title, kind: r.kind, progress: r.progress } : i.next ? { ...i.next, kind: 'waiting' } : null; };
    p.redraw = () => {
      if (!p.isConnected) return;
      const i = item(), n = cur(), top = p.scrollTop, rails = $$('.rail', p).map(r => r.scrollLeft), pick = d || c;
      if (d && d.imdb && !i.ids.imdb) i.ids = { ...i.ids, imdb: d.imdb };
      if (season === null) season = n ? n.s : 1;
      const saved = i.status === 'plantowatch', done = i.status === 'completed', cast = castMode === 'ep' && epCast ? epCast : d ? d.cast : null;
      const where = d && d.where, ids = where ? [...(where.flatrate || []), ...(where.free || []), ...(where.ads || [])].map(x => x.provider_id) : [];
      const on = Object.entries(C.SERVICES).filter(([, s]) => s.ids.some(x => ids.includes(x))), others = Object.entries(C.SERVICES).filter(([k]) => settings.services.includes(k) && !on.some(o => o[0] === k));
      const link = ([k, s], cls) => html`<a class="${cls}" href="${(s.direct && s.direct({ type, imdb: d && d.imdb })) || s.find(pick.title)}" target="_blank" rel="noopener">${s.name}</a>`;
      const mins = pick.runtime || i.runtime; art = art || C.posterOf(i.poster ? i : pick); // the first poster stays: changing it would blink
      morph(p, html`${backBtn}<div class="hero">${art ? glow(art) : ''}${d && d.backdrop ? html`<img class="art" src="${C.img(d.backdrop, 780)}" alt="" decoding="async" crossorigin="anonymous">` : ''}</div>
<div class="lead">${pic(art, pick.title)}<div><h1>${pick.title}</h1><p>${[pick.year, mins ? (mins > 59 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} min`) : '', d && d.cert, d && type !== 'movie' ? d.state : ''].filter(Boolean).join(' · ')}</p><p>${d ? d.genreNames.slice(0, 3).join(', ') : ''}</p></div></div>
<div class="scores">${[['IMDb', score.imdb], ['Tomatoes', score.tomatoes && score.tomatoes + '%'], ['Audience', (score.tomatoesaudience || score.popcorn) && (score.tomatoesaudience || score.popcorn) + '%'], ['Metacritic', score.metacritic], ['TMDb', d && d.vote ? d.vote.toFixed(1) : ''], ['You', i.rating]].filter(x => x[1]).map(([n, v]) => html`<span><b>${v}</b>${n}</span>`)}</div>
<div class="acts"><button class="btn ${saved ? 'on' : ''}" data-act="save">${icon(saved ? 'check' : 'plus')}Watchlist</button><button class="btn ${done ? 'on' : ''}" data-act="done">${icon('check')}${type === 'movie' ? 'Watched' : 'Seen all'}</button><button class="btn" data-act="share1" aria-label="Share">${icon('share')}</button><button class="btn" data-act="more" aria-label="More">${icon('more')}</button></div>
${type !== 'movie' && n && simkl.signedIn ? html`<div class="upnext"><p>${n.kind === 'waiting' ? 'Next episode' + (n.date ? ' · ' + L.dayLabel(n.date) : '') : n.kind === 'progress' ? `Part-watched · ${Math.round(n.progress)}%` : 'Up next'}</p><b>${epName(n.s, n.e)}${n.title ? ' · ' + n.title : ''}</b><div>${n.kind === 'waiting' ? '' : html`<button class="btn on" data-act="tick" data-key="${keyOf(i)}" data-s="${n.s}" data-e="${n.e}">${icon('check')}Watched it</button>`}<button class="btn" data-act="toeps">Change episode</button></div></div>` : ''}
${failed ? html`<div class="empty">${failed} <button class="link" data-act="reload">Try again</button></div>` : ''}
<div class="sec"><h2>Cast</h2>${type !== 'movie' && n && id && C.hasTmdb() ? html`<button class="chip ${castMode === 'ep' ? 'on' : ''}" aria-pressed="${String(castMode === 'ep')}" data-act="epcast">Only ${epName(n.s, n.e)}</button>` : ''}</div>
${cast ? cast.length ? html`<div class="rail">${cast.map(a => html`<button class="person" data-act="person" data-id="${a.id}">${pic(C.img(a.photo, 185), a.name[0])}<b>${a.name}</b><span class="r">${a.role}</span></button>`)}</div>` : html`<div class="empty">No cast listed.</div>` : failed ? '' : html`<div class="rail pulse">${Array.from({ length: 5 }, () => html`<span class="person"><span class="pic sk"></span></span>`)}</div>`}
${d && d.directors.length ? html`<div class="empty">${type === 'movie' ? 'Directed by' : 'Created by'} ${d.directors.slice(0, 3).map((x, n) => html`${n ? ', ' : ''}<button class="link" data-act="person" data-id="${x.id}">${x.name}</button>`)}</div>` : ''}
${d ? html`<p class="about ${full ? '' : 'cut'}" data-act="uncut">${d.overview}</p><div class="sec"><h2>Where to watch</h2></div><div class="svc">${on.map(s => link(s, settings.services.includes(s[0]) ? 'have' : ''))}${!on.length ? html`<small>${type === 'movie' && !L.streamable(d.releaseDates, d.date) ? 'Not streaming yet.' : 'Not on a subscription service in the US.'} Search in:</small>` : ''}${others.map(s => link(s, 'quiet'))}</div>` : ''}
${type !== 'movie' ? html`<div class="sec" id="eps"><h2>Episodes</h2></div>${eps ? episodeList(i, n) : html`<div class="empty">Loading episodes</div>`}` : ''}
${d && d.similar.length ? html`<div class="sec"><h2>More like this</h2></div><div class="rail">${d.similar.slice(0, 20).map(x => poster(x))}</div>` : ''}
<div class="sec"><h2>Links</h2></div><div class="svc"><a class="quiet" target="_blank" rel="noopener" href="${i.ids.simkl ? `https://simkl.com/${type === 'movie' ? 'movies' : type === 'anime' ? 'anime' : 'tv'}/${i.ids.simkl}/${i.ids.slug || ''}` : 'https://simkl.com/search/?q=' + encodeURIComponent(pick.title)}">Simkl</a>${d && d.imdb ? html`<a class="quiet" target="_blank" rel="noopener" href="https://www.imdb.com/title/${d.imdb}/">IMDb</a>` : ''}${d && d.trailer ? html`<a class="quiet" target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=${d.trailer}">Trailer</a>` : ''}</div>`);
      p.scrollTop = top; $$('.rail', p).forEach((r, x) => { if (rails[x]) r.scrollLeft = rails[x]; });
    };
    const episodeList = (i, n) => {
      const ss = [...new Set(eps.map(e => e.s))].sort((a, b) => a - b); if (!ss.length) return html`<div class="empty">No episode list yet.</div>`; if (!ss.includes(season)) season = ss[ss.length - 1];
      return html`<div class="chips">${ss.map(s => html`<button class="chip ${s === season ? 'on' : ''}" data-act="season" data-s="${s}">Season ${s}</button>`)}</div>${eps.filter(e => e.s === season).map(e => { const w = i.eps[L.epKey(e.s, e.e)] || (i.status === 'completed' && e.aired), out = e.aired && (!e.date || Date.parse(e.date) <= Date.now()); return html`<div class="ep ${n && n.s === e.s && n.e === e.e ? 'cur' : ''} ${out ? '' : 'later'}"><button class="go" data-act="jump" data-s="${e.s}" data-e="${e.e}"><b>${e.e}. ${e.title || 'Episode ' + e.e}</b><small>${[e.date ? L.dayLabel(e.date) : 'No date yet', e.rating ? e.rating.toFixed(1) : ''].filter(Boolean).join(' · ')}</small></button>${out ? html`<button class="plus ${w ? 'on' : ''}" data-act="eptick" data-s="${e.s}" data-e="${e.e}" aria-pressed="${String(!!w)}" aria-label="Episode ${e.e} watched"><i>${icon('check')}</i></button>` : ''}</div>`; })}`;
    };
    const load = () => {
      failed = '';
      if (id) C.details(type, id).then(x => { d = x; p.redraw(); if (type !== 'movie') loadEps(); }, e => { failed = e.setup ? 'Cast needs a TMDb key (Hub).' : 'Could not load the details.'; p.redraw(); if (type !== 'movie') loadEps(); });
      else { failed = 'Simkl has no TMDb match for this title, so there is no cast.'; loadEps(); }
      if (id) C.ratings(type, { tmdb: id, ids: itemOf(c).ids }).then(x => { score = x; p.redraw(); }).catch(() => {});
    };
    const loadEps = () => type === 'movie' ? 0 : C.episodes(item(), d).then(x => { eps = x; p.redraw(); }, () => { eps = []; p.redraw(); });
    p.acts = {
      reload: load, save: () => toggleSave(item()),
      done: () => item().status === 'completed' ? moreSheet(item()) : type === 'movie' ? change(item(), 'completed') : confirmSheet(`Mark all of ${c.title} watched?`, 'Every aired episode is marked watched on Simkl and in Kodi.', 'Mark all watched', () => change(item(), 'completed')),
      share1: () => shareNow([{ item: item(), ...(cur() || {}) }], d), more: () => moreSheet(item(), d), uncut: () => { full = true; p.redraw(); }, season: el => { season = +el.dataset.s; p.redraw(); },
      toeps: () => { const n = cur(); if (n) season = n.s; p.redraw(); const e = $('#eps', p); p.scrollTo({ top: e.offsetTop - 60, behavior: 'smooth' }); },
      epcast: () => { const n = cur(); castMode = castMode === 'ep' ? 'show' : 'ep'; if (castMode === 'ep' && n) { epCast = null; C.episodeCast(id, n.s, n.e).then(x => { epCast = x; p.redraw(); }, () => { castMode = 'show'; toast('No cast listed for that episode'); p.redraw(); }); } p.redraw(); },
      jump: el => jumpSheet(item(), eps, +el.dataset.s, +el.dataset.e), eptick: el => { const s = +el.dataset.s, e = +el.dataset.e, i = item(); i.eps[L.epKey(s, e)] ? untick(i, eps, s, e) : tick(i, s, e, eps); }
    };
    p.redraw(); grow(p, from); load();
  });
}
async function personPage(id) {
  const p = openPage('plain', el => put(el, html`${backBtn}<div class="bar-title clear"></div><div class="empty">Loading</div>`)); let x;
  try { x = await C.person(id); } catch { put(p, html`${backBtn}<div class="bar-title clear"></div><div class="empty">Could not load this person.</div>`); return; }
  const age = x.born ? Math.floor(((x.died ? Date.parse(x.died) : Date.now()) - Date.parse(x.born)) / (365.25 * DAY)) : null;
  let f = 'all', full = false;
  p.redraw = () => {
    const mine = x.credits.filter(c => seen(inLib(c))), saved = x.credits.filter(c => (inLib(c) || {}).status === 'plantowatch'), sets = { all: x.credits, seen: mine, saved, movie: x.credits.filter(c => c.type === 'movie'), show: x.credits.filter(c => c.type !== 'movie') }, top = p.scrollTop;
    shift(p, html`${backBtn}<div class="bar-title clear"></div><div class="lead" style="margin-top:0;align-items:center">${pic(C.img(x.photo, 342), x.name)}<div><h1>${x.name}</h1><p>${age ? (x.died ? `Died at ${age}` : `Age ${age}`) : ''}</p><p>${mine.length ? `You have seen ${mine.length}` : ''}</p></div></div>${x.bio ? html`<p class="about ${full ? '' : 'cut'}" style="margin:14px 0" data-act="uncut">${x.bio}</p>` : raw('<div style="height:14px"></div>')}<div class="chips">${[['all', 'All'], ['seen', 'Seen'], ['saved', 'Watchlist'], ['movie', 'Movies'], ['show', 'TV']].filter(([k]) => sets[k].length).map(([k, n]) => html`<button class="chip ${k === f ? 'on' : ''}" data-act="pf" data-f="${k}">${n} <b>${sets[k].length}</b></button>`)}</div><div class="grid">${sets[f].map(c => poster(c, [c.year, c.role].filter(Boolean).join(' · ')))}</div>`); p.scrollTop = top;
  };
  p.acts = { uncut: () => { full = true; p.redraw(); }, pf: el => { f = el.dataset.f; p.redraw(); } }; p.redraw();
}

// ---- changes ----
let flushTimer = 0;
const later = () => { clearTimeout(flushTimer); flushTimer = setTimeout(async () => { await simkl.flush(); setTimeout(() => sync(true), 2500); }, HOLD_MS + 60); };
const needSimkl = () => { if (simkl.signedIn) return false; toast('Connect Simkl first', 'Set up', () => goTab('hub')); return true; };
async function send(ops, text) {
  if (needSimkl()) return;
  const ids = []; for (const o of ops) ids.push(await simkl.push(o));
  if (navigator.vibrate) navigator.vibrate(8);
  toast(text, 'Undo', async () => { let ok = true; for (const id of ids) ok = await simkl.undo(id) && ok; toast(ok ? 'Undone' : 'Already sent to Simkl. Change it from the title page.'); }); later();
}
// Finishing something already watched changes nothing on Simkl's free plan, so its saved position is cleared as well.
const pauseOf = (i, s, e) => simkl.viewPlayback.find(p => i.type === 'movie' ? p.movie === i.id && i.status === 'completed' : p.show === i.id && p.s === s && p.e === e && i.eps[L.epKey(s, e)]);
const clearPause = p => p ? [{ t: 'playback', pid: p.id }] : [];
// Off the watchlist means off Simkl, with its history and rating; onto it takes a title out of Watched or Watching. Ask when that loses something.
function toggleSave(i) {
  if (needSimkl()) return;
  if (i.status === 'plantowatch') return i.rating || i.lastAt || Object.keys(i.eps || {}).length ? confirmSheet(`Remove ${i.title}?`, 'You have watched or rated this. Its history and rating on Simkl are deleted too.', 'Remove', () => change(i, null)) : change(i, null);
  if (seen(i)) return confirmSheet('Move to your watchlist?', `${i.title} is under ${i.status === 'completed' ? 'Watched' : 'Watching'}. This moves it to your watchlist.`, 'Move it', () => change(i, 'plantowatch'));
  change(i, 'plantowatch');
}
const change = (i, to) => to === null ? send([{ t: 'remove', item: i }], `Removed ${i.title}`) : send([{ t: 'list', item: i, to }, ...clearPause(to === 'completed' ? pauseOf(i) : to === 'hold' || to === 'dropped' ? simkl.viewPlayback.find(p => (p.show || p.movie) === i.id) : null)], to === 'plantowatch' ? `Saved ${i.title}` : to === 'completed' ? `Watched ${i.title}` : `${i.title}: ${{ hold: 'on hold', dropped: 'dropped', watching: 'watching' }[to]}`);
const soonest = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms, null))]);
async function tick(i, s, e, eps) {
  if (needSimkl()) return;
  if (i.type === 'movie') return change(i, 'completed');
  const list = eps || await soonest(C.episodes(i).catch(() => null), 350), at = new Date().toISOString();
  const next = list && list.length ? L.nextAfter(list, { ...i.eps, [L.epKey(s, e)]: at }, s, e) : { s, e: e + 1, title: '', date: null };
  await send([{ t: 'eps', item: i, mark: [{ s, e, at }], next }, ...clearPause(pauseOf(i, s, e))], `Watched ${i.title} ${epName(s, e)}`);
}
function untick(i, eps, s, e) { const left = { ...i.eps }; delete left[L.epKey(s, e)]; const last = eps.filter(x => left[L.epKey(x.s, x.e)]).pop(); send([{ t: 'eps', item: i, mark: [], unmark: [{ s, e }], next: last ? L.nextAfter(eps, left, last.s, last.e) || { s, e, title: '', date: null } : eps[0] }], `${i.title} ${epName(s, e)} not watched`); }
function jumpSheet(i, eps, s, e) {
  if (needSimkl()) return;
  const p = L.planJump(i, eps, s, e), ep = eps.find(x => x.s === s && x.e === e), n = p.mark.length, u = p.unmark.length;
  sheet(html`<h2>${epName(s, e)}${ep.title ? ' · ' + ep.title : ''}</h2>${ep.about ? html`<p>${ep.about}</p>` : ''}${p.kind === 'same' ? html`<p>This is already your next episode.</p>` : html`<button class="btn on wide" data-act="go">Make this my next episode</button><p>${[n ? `Marks ${n} earlier episode${n > 1 ? 's' : ''} watched.` : '', u ? `Clears the watched mark and date from ${u} episode${u > 1 ? 's' : ''}, from this one on. The dates cannot be brought back after Undo closes.` : ''].filter(Boolean).join(' ')}</p>`}<button class="btn wide" data-act="one">Only mark this one watched</button>`,
    { go: () => { closeSheet(); send([{ t: 'eps', item: i, mark: p.mark, unmark: p.unmark, next: p.next }], `Next: ${i.title} ${epName(s, e)}`); }, one: () => { closeSheet(); tick(i, s, e, eps); } });
}

// ---- sheets ----
// A sheet drawn again while it is open changes in place.
function sheet(h, acts = {}) {
  if (!$('#toast button')) clearToast(); const el = $('#sheets'), body = html`<span class="grab"></span>${h}`, open = $('.sheet', el); el.acts = acts;
  if (open) return shift(open, body);
  put(el, html`<div class="scrim" data-act="close"></div><div class="sheet" role="dialog" aria-modal="true">${body}</div>`);
  play($('.scrim', el), [{ opacity: 0 }, { opacity: 1 }], 180); play($('.sheet', el), [{ transform: 'translateY(calc(100% + 40px))' }, { transform: 'none' }], SHEET);
}
function closeSheet(pulled = 0) {
  const el = $('#sheets'), s = $('.sheet', el); el.acts = null; stopSignIn = true; if (!s) return;
  if (still()) { el.innerHTML = ''; return; }
  const old = document.createElement('div'), top = s.scrollTop; old.className = 'gone sheets'; old.append(...el.childNodes); document.body.append(old); s.className = 'sheet-gone'; s.style.transform = ''; s.scrollTop = top;
  play($('.scrim', old), HIDE, 200, { fill: 'forwards' }); play(s, [{ transform: `translateY(${+pulled || 0}px)` }, { transform: 'translateY(calc(100% + 40px))' }], 220, { fill: 'forwards' }); setTimeout(() => old.remove(), 220);
}
pullDown($('#sheets'), dy => closeSheet(dy));
const confirmSheet = (t, d, b, fn) => sheet(html`<h2>${t}</h2><p>${d}</p><button class="btn on wide" data-act="yes">${b}</button><button class="btn wide" data-act="close">Cancel</button>`, { yes: () => { closeSheet(); fn(); } });
function moreSheet(i, d) {
  const show = i.type !== 'movie', re = L.isRewatch(i, null, opts());
  sheet(html`<h2>${i.title}</h2><p>Your rating</p><div class="stars">${Array.from({ length: 10 }, (_, n) => html`<button class="btn ${i.rating === n + 1 ? 'on' : ''}" data-act="rate" data-n="${n + 1}">${n + 1}</button>`)}</div>
${show ? html`<button class="btn wide" data-act="re">${re ? 'File under New, not Rewatching' : 'File under Rewatching'}</button>${i.status !== 'watching' ? html`<button class="btn wide" data-act="to" data-to="watching">Move to Watching</button>` : ''}${i.status !== 'hold' ? html`<button class="btn wide" data-act="to" data-to="hold">Put on hold</button>` : ''}` : ''}${i.status !== 'dropped' ? html`<button class="btn wide" data-act="to" data-to="dropped">Drop it</button>` : ''}${i.status ? html`<button class="btn wide bad" data-act="rm">Remove from Simkl</button>` : ''}`,
    { rate: el => { closeSheet(); send([{ t: 'rate', item: i, rating: +el.dataset.n }], `Rated ${i.title} ${el.dataset.n}`); }, re: () => { settings.save({ marks: { ...settings.marks, [i.id]: re ? 'new' : 'rewatch' } }); closeSheet(); redraw(); }, to: el => { closeSheet(); change(i, el.dataset.to); },
      rm: () => confirmSheet(`Remove ${i.title}?`, 'This also deletes its watch history and rating on Simkl.', 'Remove', () => change(i, null)) });
}

// ---- see all, with filters and picking ----
const SORTS = { added: 'Newest first', vote: 'Best rated', year: 'Release year', title: 'A to Z' };
function listPage(k) {
  let f = k === 'tv' ? tvFilter : 'all', sort = 'added', q = new Set(), info = new Map(), busy = '';
  const films = k === 'films', p = openPage('plain', () => {});
  const enrich = async rows => { const todo = rows.filter(r => r.item.ids.tmdb && !info.has(r.item.id)); let n = 0; await Promise.all(todo.map(r => C.details('movie', r.item.ids.tmdb).then(d => info.set(r.item.id, d), () => {}).then(() => { n++; if (p.isConnected && n % 10 === 0) { busy = `Checking ${n} of ${todo.length}`; p.redraw(); } }))); busy = ''; if (p.isConnected) p.redraw(); };
  p.redraw = async () => {
    const top = p.scrollTop, cx = ($('.chips', p) || {}).scrollLeft, title = html`${backBtn}<div class="bar-title"><span>${SHELF[k].title}</span><button data-act="pick">${picked ? 'Done' : 'Select'}</button></div>`; let body;
    if (k === 'tv') { const all = tvRows(); body = html`${chips(all, f, 'lf')}<div class="stack">${L.filterTv(all, f).map(nowCard)}</div>`; }
    else if (k === 'waiting') body = html`<div class="stack">${L.waitingTv(lib()).map(nowCard)}</div>`;
    else if (films) {
      let rows = movieRows(); const D = r => info.get(r.item.id);
      if (q.has('home')) rows = rows.filter(r => D(r) && L.streamable(D(r).releaseDates, D(r).date));
      if (q.has('short')) rows = rows.filter(r => D(r) && D(r).runtime && D(r).runtime <= 100);
      if (q.has('mine')) rows = rows.filter(r => D(r) && D(r).where && (D(r).where.flatrate || []).some(w => settings.services.some(s => C.SERVICES[s].ids.includes(w.provider_id))));
      if (sort === 'vote') rows.sort((a, b) => ((D(b) || {}).vote || 0) - ((D(a) || {}).vote || 0)); if (sort === 'year') rows.sort((a, b) => (b.item.year || 0) - (a.item.year || 0)); if (sort === 'title') rows.sort((a, b) => a.item.title.localeCompare(b.item.title));
      p.rows = rows;
      body = html`<div class="chips">${[['home', 'Can stream now'], ['short', 'Under 100 min'], ['mine', 'On my services']].map(([x, n]) => html`<button class="chip ${q.has(x) ? 'on' : ''}" aria-pressed="${String(q.has(x))}" data-act="q" data-q="${x}">${n}</button>`)}<button class="chip" data-act="sort">${SORTS[sort]}</button><button class="chip" data-act="luck">Pick for me</button></div>${busy ? html`<div class="empty">${busy}</div>` : ''}<div class="grid">${rows.map(r => poster({ ...r.item, tmdb: r.item.ids.tmdb, vote: (D(r) || {}).vote }, r.kind === 'progress' ? Math.round(r.progress) + '% watched' : [(D(r) || {}).vote ? D(r).vote.toFixed(1) : '', r.item.year].filter(Boolean).join(' · ')))}</div>${rows.length || busy ? '' : html`<div class="empty">No film matches.</div>`}`;
    } else { let x = []; try { x = await loadRow(k); } catch { body = html`<div class="empty">Could not load this list.</div>`; } body = body || html`<div class="grid">${x.map(drawCard)}</div>`; }
    const was = episodes(p); shift(p, html`${title}${body}`); movedOn(p, was); p.scrollTop = top; if (cx) $('.chips', p).scrollLeft = cx; p.classList.toggle('selecting', !!picked);
  };
  p.acts = { lf: el => { f = el.dataset.f; p.redraw(); }, q: el => { const x = el.dataset.q; q.has(x) ? q.delete(x) : q.add(x); p.redraw(); enrich(movieRows()); }, pick: () => { picked ? endPick() : startPick(); }, sort: () => { const ks = Object.keys(SORTS); sort = ks[(ks.indexOf(sort) + 1) % ks.length]; p.redraw(); if (sort === 'vote') enrich(movieRows()); }, luck: () => { const r = p.rows.filter(r => r.kind !== 'progress'); r.length ? titlePage(r[Math.floor(Math.random() * r.length)].item) : toast('No film matches'); } };
  p.redraw();
}
function startPick(k) { picked = new Set(k ? [k] : []); pickBar(); redrawPick(); }
function endPick() { picked = null; $('#selbar').hidden = true; redrawPick(); }
function redrawPick() { document.body.classList.toggle('selecting', !!picked); for (const el of $$('.poster[data-key],.now[data-key]')) el.classList.toggle('picked', !!picked && picked.has(el.dataset.key)); const b = $('.page:last-child .bar-title button'); if (b) b.textContent = picked ? 'Done' : 'Select'; }
function pickBar() { const n = picked.size, b = $('#selbar'), fresh = b.hidden; b.hidden = false; morph(b, html`<p>${n ? `${n} selected` : 'Tap titles to select them'}</p>${[['pw', 'Watchlist'], ['pd', 'Watched'], ['ps', 'Share'], ['px', 'Cancel']].map(([a, t]) => html`<button class="btn" data-act="${a}" ${!n && a !== 'px' ? raw('disabled') : ''}>${t}</button>`)}`); if (fresh) play(b, [{ transform: 'translateY(calc(100% + 40px))' }, { transform: 'none' }], SHEET); }
const pickedItems = () => [...picked].map(k => itemOf(shown.get(k)));

// ---- sharing ----
async function sharePicture(rows, heading) {
  const W = 1080, cv = document.createElement('canvas'), list = rows.slice(0, 9), cols = list.length < 3 ? list.length : list.length === 4 ? 2 : 3, lines = Math.ceil(list.length / cols);
  const gap = 28, ph = Math.min((1090 - lines * 96) / lines, ((W - 120 - gap * (cols - 1)) / cols) * 1.5), pw = ph / 1.5, x0 = (W - (cols * pw + (cols - 1) * gap)) / 2;
  const H = Math.round(210 + lines * (ph + 96)); cv.width = W; cv.height = H; const g = cv.getContext('2d'); // only as tall as it needs to be
  g.fillStyle = '#080b10'; g.fillRect(0, 0, W, H); g.fillStyle = '#eef3f7'; g.font = '700 68px -apple-system,system-ui,sans-serif'; g.fillText(heading, 60, 128);
  const pics = await Promise.all(list.map(r => new Promise(ok => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = () => ok(null); setTimeout(ok, 6000, null); im.src = C.posterOf(r.item) || 'data:,'; })));
  const fit = (t, w) => { if (g.measureText(t).width <= w) return t; while (t && g.measureText(t + '…').width > w) t = t.slice(0, -1); return t.trimEnd() + '…'; };
  list.forEach((r, i) => { const x = x0 + (i % cols) * (pw + gap), y = 190 + Math.floor(i / cols) * (ph + 96); g.fillStyle = '#1d2630'; g.fillRect(x, y, pw, ph); if (pics[i]) g.drawImage(pics[i], x, y, pw, ph); g.fillStyle = '#eef3f7'; g.font = '600 30px -apple-system,system-ui,sans-serif'; g.fillText(fit(r.item.title, pw), x, y + ph + 38); g.fillStyle = '#9dabb9'; g.font = '400 26px -apple-system,system-ui,sans-serif'; g.fillText(r.e ? epName(r.s, r.e) : String(r.item.year || ''), x, y + ph + 72); });
  return new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('no picture')), 'image/jpeg', .9));
}
const RANGES = { now: 'Watching now', week: 'This week', month: 'This month' };
function shareSheet(rows0) {
  let mode = rows0 ? 'pick' : 'now', blob = null, url = '', turn = 0;
  const rowsFor = () => mode === 'pick' ? rows0 : mode === 'now' ? tvRows().filter(r => r.kind !== 'watchlist').concat(movieRows().filter(r => r.kind === 'progress')).sort((a, b) => b.sort - a.sort).slice(0, 9) : L.history(lib(), Date.now() - (mode === 'week' ? 7 : 31) * DAY).slice(0, 9);
  const heading = () => mode === 'pick' ? (rows0.length > 1 ? 'Worth a watch' : rows0[0].item.title) : { now: 'What I’m watching', week: 'Watched this week', month: 'Watched this month' }[mode], text = () => L.shareText(rowsFor(), heading());
  const draw = () => sheet(html`<h2>Share</h2>${rows0 ? '' : html`<div class="chips" style="padding-left:0">${Object.entries(RANGES).map(([k, n]) => html`<button class="chip ${k === mode ? 'on' : ''}" data-act="m" data-m="${k}">${n}</button>`)}</div>`}${rowsFor().length ? html`${url ? html`<img class="prev" src="${url}" alt="Picture to share">` : raw('<div class="prev sk pulse"></div>')}<button class="btn on wide" data-act="pic" ${blob ? '' : raw('disabled')}>${icon('share')}Share picture</button><button class="btn wide" data-act="txt">Share as text</button>` : html`<p>Nothing watched in this time.</p>`}`,
    { m: el => { mode = el.dataset.m; go(); }, pic: async () => { const f = new File([blob], 'watching.jpg', { type: 'image/jpeg' }); if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); closeSheet(); } catch (e) { if (e.name !== 'AbortError') toast('Sharing did not open. Hold the picture to save it.'); } } else { const a = document.createElement('a'); a.href = url; a.download = 'watching.jpg'; a.click(); } }, txt: () => shareText(text()).then(() => closeSheet()) });
  const go = () => { const t = ++turn; blob = null; if (url) URL.revokeObjectURL(url); url = ''; draw(); if (rowsFor().length) sharePicture(rowsFor(), heading()).then(b => { if (t !== turn || !$('.sheet')) return; blob = b; url = URL.createObjectURL(b); draw(); }, () => toast('Could not draw the picture')); };
  go();
}
async function shareText(text, url) { try { if (navigator.share) return await navigator.share({ text, ...(url ? { url } : {}) }); await navigator.clipboard.writeText(url ? text + ' ' + url : text); toast('Copied'); } catch (e) { if (e.name !== 'AbortError') toast('Sharing did not open'); } }
const shareNow = ([r], d) => shareText(`${r.item.title}${r.item.year ? ` (${r.item.year})` : ''}`, d && d.imdb ? `https://www.imdb.com/title/${d.imdb}/` : r.item.ids.simkl ? `https://simkl.com/${r.item.type === 'movie' ? 'movies' : 'tv'}/${r.item.ids.simkl}/` : '');

// ---- search ----
let hits = [], sf = 'all', ctl = null, sTimer = 0;
function drawSearch() {
  put(views.search, html`<div class="search"><label>${icon('search')}<input type="search" placeholder="Movie, show or person" aria-label="Search" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"></label></div><div id="hits"></div>`);
  $('input', views.search).addEventListener('input', e => { clearTimeout(sTimer); sTimer = setTimeout(runSearch, 220, e.target.value); }); $('input', views.search).addEventListener('keydown', e => { if (e.key === 'Enter') { e.target.blur(); } }); drawHits('');
}
async function runSearch(q) {
  q = q.trim(); if (ctl) ctl.abort(); if (q.length < 2) { hits = []; return drawHits(''); }
  const mine = ctl = new AbortController(); if (!hits.length) put($('#hits'), html`${Array.from({ length: 5 }, () => html`<div class="hit pulse"><span class="pic sk"></span></div>`)}`);
  try { const r = await C.search(q, mine.signal); if (mine.signal.aborted) return; hits = r; sf = 'all'; drawHits(q); }
  catch (e) { if (!mine.signal.aborted) put($('#hits'), html`<div class="empty">${e.setup ? 'Search needs a TMDb key.' : 'Could not search. Check the connection.'} ${e.setup ? html`<button class="link" data-act="tab" data-tab="hub">Add it</button>` : ''}</div>`); }
}
const hitRow = x => {
  if (x.type === 'person') return html`<div class="hit"><button class="go" data-act="person" data-id="${x.id}">${pic(C.img(x.photo, 185), x.name[0], 'round')}<span><b>${x.name}</b><span>${x.known}</span></span></button></div>`;
  const i = inLib(x), on = i && i.status === 'plantowatch', k = keyOf(x), st = i ? { plantowatch: 'On your watchlist', completed: 'Watched', watching: 'Watching', hold: 'On hold', dropped: 'Dropped' }[i.status] : '';
  return html`<div class="hit" data-key="${k}"><button class="go" data-act="open" data-key="${k}">${pic(C.posterOf(x), x.title)}<span><b>${x.title}</b><span>${[x.year, x.type === 'movie' ? 'Movie' : 'TV', x.vote ? x.vote.toFixed(1) : ''].filter(Boolean).join(' · ')}</span>${st ? html`<span style="color:var(--ice)">${st}</span>` : ''}</span></button>${seen(i) ? '' : html`<button class="plus ${on ? 'on' : ''}" data-act="quick" data-key="${k}" aria-pressed="${String(!!on)}" aria-label="${on ? 'Remove from' : 'Add to'} watchlist"><i>${icon(on ? 'check' : 'plus')}</i></button>`}</div>`;
};
function drawHits(q) {
  const el = $('#hits'); if (!el) return;
  if (q === '' || (!q && !hits.length)) return put(el, settings.recent.length ? html`<div class="sec"><h2>Recent</h2><button class="link" data-act="clear">Clear</button></div>${settings.recent.map(r => html`<div class="hit" style="min-height:48px"><button class="go" data-act="again" data-q="${r}">${r}</button></div>`)}` : html`<div class="empty">Look up a film to see its cast and rating, or tap + to save it for later.</div>`);
  if (!hits.length) return put(el, html`<div class="empty">Nothing found for “${q}”.</div>`);
  const n = { all: hits.length, movie: hits.filter(x => x.type === 'movie').length, show: hits.filter(x => x.type === 'show').length, person: hits.filter(x => x.type === 'person').length };
  shift(el, html`<div class="chips">${[['all', 'All'], ['movie', 'Movies'], ['show', 'TV'], ['person', 'People']].filter(([k]) => n[k]).map(([k, t]) => html`<button class="chip ${k === sf ? 'on' : ''}" data-act="sf" data-f="${k}">${t} <b>${n[k]}</b></button>`)}</div>${hits.filter(x => sf === 'all' || x.type === sf).map(hitRow)}`);
}
const markHits = () => { if (hits.length) drawHits(); };
const remember = () => { const q = ($('input', views.search) || {}).value; if (tab === 'search' && q && q.trim().length > 1) settings.save({ recent: [q.trim(), ...settings.recent.filter(x => x.toLowerCase() !== q.trim().toLowerCase())].slice(0, 8) }); };

// ---- hub ----
let stopSignIn = true;
const sw = (act, on, label, data) => html`<button role="switch" aria-checked="${String(!!on)}" data-act="${act}" ${data || ''}>${label}<span class="sw"></span></button>`;
function drawHub() {
  const v = views.hub, top = v.scrollTop; if (v.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  const h = L.history(lib(), Date.now() - 31 * DAY), eps = h.reduce((n, x) => n + (x.eps ? x.eps.length : 0), 0);
  morph(v, html`<div class="head"><h1>Hub</h1><button class="sync" data-act="sync"></button></div>
${settings.demo ? html`<div class="set"><button data-act="undemo">Leave sample data<small>Nothing here is yours</small></button></div>` : ''}
${simkl.signedIn ? html`<div class="set"><button data-act="share">Share what I’m watching ${icon('share')}</button><button data-act="hist">Watch history<small>${eps} episode${eps === 1 ? '' : 's'}, ${h.length - h.filter(x => x.eps).length} films in 31 days</small></button></div>` : ''}
<div class="sec"><h2>Open</h2><button class="link" data-act="svc">Edit</button></div><div class="svc" style="padding-bottom:18px">${settings.services.map(k => C.SERVICES[k]).filter(Boolean).map(s => html`<a href="${s.home}" target="_blank" rel="noopener">${s.name}</a>`)}<a class="quiet" href="https://torbox.app/dashboard" target="_blank" rel="noopener">TorBox</a><a class="quiet" href="https://simkl.com/" target="_blank" rel="noopener">Simkl</a><a class="quiet" href="https://mdblist.com/" target="_blank" rel="noopener">MDbList</a></div>
<div class="sec"><h2>Connections</h2></div><div class="set"><button data-act="${simkl.signedIn ? 'signout' : 'signin'}">Simkl<small>${simkl.signedIn ? 'Connected' : C.clientId() ? 'Tap to connect' : 'Needs a Client ID'}</small></button><button data-act="keys">TMDb<small>${C.hasTmdb() ? 'Connected' : 'Needed for cast and search'}</small></button><button data-act="keys">MDbList<small>${settings.mdblist ? 'Connected' : 'Optional: your Kodi lists'}</small></button><button data-act="paste">Paste setup code<small>From your Mac</small></button></div>
<div class="sec"><h2>Rows</h2></div><div class="set">${['home', 'movies', 'tv'].map(x => html`<button data-act="rows" data-v="${x}">${{ home: 'Home', movies: 'Movies', tv: 'TV' }[x]} rows<small>${rowsFor(x).filter(k => !settings.rows[x + '.' + k]).length} shown</small></button>`)}${sw('opt', settings.onlyStreamable, 'Only films you can stream', raw('data-k="onlyStreamable"'))}${sw('opt', settings.noHorror, 'Leave out horror picks', raw('data-k="noHorror"'))}</div>
<div class="empty">Version ${APP_VERSION}. Watch data from <a href="https://simkl.com" target="_blank" rel="noopener">Simkl</a>. Uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability by JustWatch.</div>`); v.scrollTop = top; syncLabel();
}
function keysSheet() {
  sheet(html`<h2>Keys</h2><p>Kept on this phone only.</p><div class="set" style="margin:0;background:var(--s2)">${[['simkl', 'Simkl ID'], ['tmdb', 'TMDb key'], ['mdblist', 'MDbList key']].map(([k, n]) => html`<label>${n}<input type="${k === 'simkl' ? 'text' : 'password'}" name="${k}" value="${settings[k]}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste"></label>`)}</div><button class="btn on wide" data-act="keep">Save</button>`,
    { keep: () => { settings.save(Object.fromEntries($$('.sheet input').map(i => [i.name, i.value.trim()]))); closeSheet(); fresh(); } });
}
function fresh() { rowData.clear(); for (const v in views) if (v !== tab) views[v].innerHTML = ''; drawView(tab); }
async function pasteSetup() {
  let t = ''; try { t = await navigator.clipboard.readText(); } catch { /* typed below */ }
  const use = x => { const s = L.decodeSetup(x); if (!s) return false; settings.save(s); closeSheet(); fresh(); toast(`Added ${Object.keys(s).map(k => ({ simkl: 'Simkl ID', tmdb: 'TMDb', mdblist: 'MDbList' })[k]).join(', ')}`); return true; };
  if (!use(t)) sheet(html`<h2>Paste setup code</h2><p>Run make_setup_code.py on the Mac. It copies a code that starts with KS1, which you can paste here.</p><div class="set" style="margin:0;background:var(--s2)"><label>Code<input type="text" autocomplete="off" autocapitalize="off"></label></div><button class="btn on wide" data-act="use">Use it</button>`, { use: () => { if (!use($('.sheet input').value)) toast('That is not a setup code'); } });
}
async function signInFlow() {
  if (!C.clientId()) { keysSheet(); return toast('Add the Simkl Client ID first'); }
  let d; try { d = await simkl.startSignIn(); } catch (e) { return toast(e.message || 'No connection', '', null, 7000); }
  // The link never carries the PIN: each person signs in to their own Simkl and types it there.
  sheet(html`<h2>Connect your Simkl</h2><p>This is your PIN. Open Simkl, sign in to your own account, type the PIN and allow access. Then come back here.</p><div class="code">${d.user_code}</div><a class="btn on wide" href="https://simkl.com/pin" target="_blank" rel="noopener">Open Simkl</a><button class="btn wide" data-act="pin">Copy PIN</button><button class="btn wide" data-act="close">Cancel</button>`,
    { pin: () => navigator.clipboard.writeText(d.user_code).then(() => toast('PIN copied'), () => toast('Could not copy. Type the PIN instead.')) }); stopSignIn = false;
  try { if (await simkl.waitForSignIn(d, () => stopSignIn)) { closeSheet(); toast('Simkl connected'); await sync(true); fresh(); } } catch (e) { closeSheet(); toast(e.message, '', null, 7000); }
}
function rowsSheet(v) {
  const draw = () => sheet(html`<h2>Rows</h2><div class="set" style="margin:0;background:var(--s2)">${rowsFor(v).map((k, n, all) => html`<div data-key="${k}">${html`<button role="switch" aria-checked="${String(!settings.rows[v + '.' + k])}" data-act="vis" data-k="${k}" style="display:flex;gap:12px;align-items:center;flex:1;min-height:44px"><span class="sw"></span>${SHELF[k].title}</button>`}<span class="mv"><button data-act="mv" data-k="${k}" data-d="-1" aria-label="Move up" ${n ? '' : raw('disabled style="opacity:.3"')}>${icon('up')}</button><button data-act="mv" data-k="${k}" data-d="1" aria-label="Move down" ${n < all.length - 1 ? '' : raw('disabled style="opacity:.3"')}>${icon('down')}</button></span></div>`)}</div><button class="btn on wide" data-act="ok">Done</button>`,
    { vis: el => { const r = { ...settings.rows }, k = v + '.' + el.dataset.k; r[k] ? delete r[k] : r[k] = 1; settings.save({ rows: r }); keep(); }, mv: el => { const o = rowsFor(v), i = o.indexOf(el.dataset.k), j = i + +el.dataset.d; [o[i], o[j]] = [o[j], o[i]]; settings.save({ order: { ...settings.order, [v]: o } }); keep(); }, ok: () => { closeSheet(); views[v].innerHTML = ''; drawHub(); } });
  const keep = draw; draw();
}
function servicesSheet() { sheet(html`<h2>My services</h2><p>Used for the Open links and the “On my services” filter.</p><div class="set" style="margin:0;background:var(--s2)">${Object.entries(C.SERVICES).map(([k, s]) => sw('sv', settings.services.includes(k), s.name, raw(`data-k="${k}"`)))}</div><button class="btn on wide" data-act="ok">Done</button>`, { sv: el => { const k = el.dataset.k, s = settings.services; settings.save({ services: s.includes(k) ? s.filter(x => x !== k) : [...s, k] }); el.setAttribute('aria-checked', String(settings.services.includes(k))); }, ok: () => { closeSheet(); drawHub(); } }); }
function historyPage() {
  const p = openPage('plain', () => {});
  p.redraw = () => {
    const h = L.history(lib(), Date.now() - 120 * DAY), top = p.scrollTop; let day = '';
    const line = r => !r.eps ? r.item.year || 'Movie' : r.eps.length > 1 ? `${r.eps.length} episodes, last ${epName(r.s, r.e)}` : epName(r.s, r.e);
    morph(p, html`${backBtn}<div class="bar-title"><span>Watch history</span></div>${h.length ? h.map(r => { const l = L.dayLabel(r.at), head = l !== day ? html`<div class="sec"><h2>${l}</h2></div>` : '', k = keyOf(r.item); day = l; return html`${head}<div class="stack" style="margin-bottom:10px"><div class="now" data-key="${k}"><button class="go" data-act="open" data-hold data-key="${k}">${pic(C.posterOf(r.item), '')}<span class="w"><b>${r.item.title}</b><span>${line(r)}</span></span></button></div></div>`; }) : html`<div class="empty">Nothing in the last 120 days.</div>`}`); p.scrollTop = top;
  };
  p.redraw();
}

// ---- sync ----
let lastSync = 0;
async function sync(force) {
  if (!simkl.signedIn || (!force && Date.now() - lastSync < 6e4)) return;
  syncLabel('Syncing'); const first = !Object.keys(lib()).length;
  try { await simkl.flush(); await simkl.sync(); if (first && Object.keys(lib()).length) refill(); lastSync = Date.now(); syncLabel(); prefetch(); } catch (e) { syncLabel(navigator.onLine === false || e instanceof TypeError ? 'Offline' : e.status === 429 ? 'Simkl is busy' : e.message === 'Please sign in to Simkl again' ? 'Sign in again' : 'Sync failed', true); }
}
// Rows picked from the library were empty until the first sync brought it.
function refill() { for (const k of ['forYou', 'tvForYou', 'soon', 'because']) { rowData.delete(k); for (const s of $$(`.shelf[data-row=${k}]`)) { s.turn = (s.turn || 0) + 1; s.hidden = false; put($('.body', s), skeleton()); near.unobserve(s); near.observe(s); } } }
// Episode lists for the first cards, so a tick knows the next episode at once.
const idle = window.requestIdleCallback || (f => setTimeout(f, 600));
const prefetch = () => idle(() => { for (const r of tvRows().slice(0, 8)) C.episodes(r.item).catch(() => {}); });

// ---- taps ----
const ACTS = {
  tab: el => { closeSheet(); goTab(el.dataset.tab); }, back: () => history.back(), sync: () => sync(true), close: () => closeSheet(),
  open: el => { if (Date.now() - heldAt < 700) return; const k = el.dataset.key; if (picked) { picked.has(k) ? picked.delete(k) : picked.add(k); pickBar(); return redrawPick(); } remember(); titlePage(shown.get(k), $('.pic', el)); },
  person: el => { remember(); personPage(+el.dataset.id); }, tick: el => { play($('i', el), [{ transform: 'scale(.8)' }, { transform: 'scale(1.18)', offset: .45 }, { transform: 'none' }], 320); tick(itemOf(shown.get(el.dataset.key)), +el.dataset.s, +el.dataset.e); }, all: el => listPage(el.dataset.row), retry: el => { const s = el.closest('.shelf'); put($('.body', s), skeleton()); fillRow(s); },
  filter: el => { tvFilter = el.dataset.f; for (const s of $$('.shelf[data-row=tv]', views[tab])) { drawMine(s); const r = $('.rail', s); if (r) r.scrollLeft = 0; } }, quick: el => { const i = itemOf(shown.get(el.dataset.key)); remember(); toggleSave(i); },
  sf: el => { sf = el.dataset.f; drawHits(); }, again: el => { const i = $('input', views.search); i.value = el.dataset.q; runSearch(i.value); }, clear: () => { settings.save({ recent: [] }); drawHits(''); },
  px: endPick, pw: () => { const x = pickedItems().filter(i => !seen(i)); endPick(); if (x.length) send(x.map(item => ({ t: 'list', item, to: 'plantowatch' })), `Saved ${x.length}`); else toast('You have already seen those'); }, ps: () => { const x = pickedItems().map(item => ({ item })); endPick(); shareSheet(x); },
  pd: () => { const x = pickedItems(), films = x.filter(i => i.type === 'movie'), shows = tvRows().filter(r => x.some(i => i.id === r.item.id)); endPick(); if (films.length + shows.length === 0) return toast('Nothing to mark'); Promise.all(shows.map(async r => { const at = new Date().toISOString(), l = await soonest(C.episodes(r.item).catch(() => null), 1500); return { t: 'eps', item: r.item, mark: [{ s: r.s, e: r.e, at }], next: l && l.length ? L.nextAfter(l, { ...r.item.eps, [L.epKey(r.s, r.e)]: at }, r.s, r.e) : { s: r.s, e: r.e + 1, title: '', date: null } }; })).then(o => send([...films.map(item => ({ t: 'list', item, to: 'completed' })), ...o, ...films.flatMap(i => clearPause(pauseOf(i))), ...shows.flatMap(r => clearPause(pauseOf(r.item, r.s, r.e)))], `Marked ${films.length + shows.length} watched`)); },
  share: () => shareSheet(), hist: historyPage, svc: servicesSheet, keys: keysSheet, paste: pasteSetup, signin: signInFlow, rows: el => rowsSheet(el.dataset.v), opt: el => { settings.save({ [el.dataset.k]: !settings[el.dataset.k] }); rowData.clear(); for (const v of ['home', 'movies', 'tv']) views[v].innerHTML = ''; drawHub(); },
  signout: () => confirmSheet('Disconnect Simkl?', 'This phone forgets your library. Nothing on Simkl or in Kodi changes.' + (simkl.pending ? ' Changes not sent yet are lost.' : ''), 'Disconnect', () => simkl.signOut().then(fresh)), demo: () => { settings.setDemo(true); location.reload(); }, undemo: () => { settings.setDemo(false); location.reload(); }
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const a = el.dataset.act, sheets = $('#sheets'), page = el.closest('.page');
  if (sheets.contains(el) && sheets.acts && sheets.acts[a]) return sheets.acts[a](el);
  if (page && page.acts && page.acts[a]) return page.acts[a](el);
  if (ACTS[a]) ACTS[a](el);
});
// A finger resting on a title starts fetching its details, so they are often there when it opens. A scroll does not.
let ahead = 0; const calm = () => clearTimeout(ahead);
document.addEventListener('pointerdown', e => { const el = e.target.closest('[data-act=open]'), c = el && !picked && shown.get(el.dataset.key); calm(); if (c && tmdbOf(c) && C.hasTmdb()) ahead = setTimeout(() => C.details(c.type, tmdbOf(c)).catch(() => {}), 45); }, { passive: true });
for (const n of ['pointermove', 'pointercancel']) document.addEventListener(n, e => { if (n === 'pointercancel' || Math.abs(e.movementY) > 3 || Math.abs(e.movementX) > 3) calm(); }, { passive: true });
// Hold a title to start selecting, as in Photos.
let hold = 0, heldAt = 0, hx = 0, hy = 0;
document.addEventListener('pointerdown', e => { const el = e.target.closest('[data-hold]'); clearTimeout(hold); if (!el || picked) return; hx = e.clientX; hy = e.clientY; hold = setTimeout(() => { heldAt = Date.now(); startPick(el.dataset.key); }, 480); });
document.addEventListener('pointermove', e => { if (Math.abs(e.clientX - hx) + Math.abs(e.clientY - hy) > 10) clearTimeout(hold); }, { passive: true });
for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, () => clearTimeout(hold)); document.addEventListener('scroll', () => clearTimeout(hold), { capture: true, passive: true });
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-hold]')) e.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); else simkl.flush({ force: true, keepalive: true }); });
addEventListener('online', () => sync(true)); addEventListener('offline', () => syncLabel('Offline', true));

// ---- start ----
async function start() {
  if (settings.demo) http.fetch = (await import('./demo.js')).demoFetch;
  put($('#tabs'), html`${TABS.map(([k, n, i]) => html`<button data-act="tab" data-tab="${k}">${icon(i)}<span>${n}</span></button>`)}<span class="pill" aria-hidden="true"><span class="copy">${TABS.map(([, n, i]) => html`<span>${icon(i)}<span>${n}</span></span>`)}</span></span>`);
  movePill = lens($('#tabs'), TABS.length, () => TABS.findIndex(x => x[0] === tab), n => goTab(TABS[n][0]));
  for (const [k] of TABS) { const v = document.createElement('section'); v.className = 'view'; v.id = 'v-' + k; $('#views').append(v); views[k] = v; }
  const [, q] = await Promise.all([simkl.load(), fetch('quicklaughs.json').then(r => r.json()).catch(() => [])]);
  laughs = q; comfort = new Set(q.map(x => x[0])); if (settings.demo && !simkl.signedIn) await simkl.saveAuth({ access_token: 'demo', refresh_token: 'demo', expires_in: 9e6 }); reindex();
  drawSearch(); const want = new URLSearchParams(location.search).get('tab'); goTab(views[want] ? want : 'home'); performance.mark('ready'); sync(true);
  idle(() => cache.prune(Date.now() - 30 * DAY));
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
start();
