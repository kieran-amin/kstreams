import { play, leave, SHEET } from './motion.js';
// Drawing helpers. html`` escapes everything put into it; raw() marks our own markup.
export const raw = s => ({ raw: s });
const esc = v => v === null || v === undefined || v === false || v === true ? '' : Array.isArray(v) ? v.map(esc).join('') : v.raw !== undefined ? v.raw : String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const html = (s, ...v) => raw(s.reduce((a, x, i) => a + x + (i < v.length ? esc(v[i]) : ''), ''));
export const $ = (q, el = document) => el.querySelector(q);
export const $$ = (q, el = document) => [...el.querySelectorAll(q)];
export const put = (el, h) => { el.innerHTML = h.raw; return el; };
const P = { home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>', movie: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5"/>', tv: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 3l4 4 4-4"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', hub: '<circle cx="12" cy="12" r="3"/><circle cx="5" cy="5" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M7 7l3 3M17 7l-3 3M7 17l3-3M17 17l-3-3"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.500"/>', plus: '<path d="M12 5v14M5 12h14"/>', back: '<path d="M15 5l-7 7 7 7"/>', share: '<path d="M12 15V3M8 7l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>', more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>', up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', save: '<path d="M6 3h12v18l-6-4-6 4z"/>' };
export const icon = n => raw(`<svg viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`);
const loaded = new Set(); // pictures already shown once appear at once when a row is redrawn
export const pic = (src, alt, cls = '') => html`<span class="pic ${cls}">${src ? html`<img ${loaded.has(src) ? raw('class="ok"') : ''} src="${src}" alt="" loading="lazy" decoding="async" crossorigin="anonymous">` : html`<span class="alt">${alt}</span>`}</span>`;
/** A picture blurred into colour, for backgrounds. */
export const glow = src => html`<img class="glow ${loaded.has(src) ? 'ok' : ''}" src="${src}" alt="" decoding="async" crossorigin="anonymous">`;
document.addEventListener('load', e => { if (e.target.tagName === 'IMG') { e.target.classList.add('ok'); loaded.add(e.target.getAttribute('src')); } }, true);
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

let toastTimer;
export function clearToast() { clearTimeout(toastTimer); const t = $('#toast>div:not(.off)'); if (!t) return; t.className = 'off'; const b = $('button', t); if (b) b.remove(); leave(t, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(12px)' }], 160); }
export function toast(text, action, fn, ms = action ? 5000 : 2500) {
  const el = $('#toast'); clearTimeout(toastTimer);
  put(el, html`<div><span>${text}</span>${action ? html`<button>${action}</button>` : ''}</div>`);
  play(el.firstChild, [{ opacity: 0, transform: 'translateY(24px) scale(.96)' }, { opacity: 1, transform: 'none' }], SHEET);
  if (action) $('button', el).onclick = () => { clearToast(); fn(); };
  toastTimer = setTimeout(clearToast, ms);
}
