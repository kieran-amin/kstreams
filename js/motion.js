// Movement. Only transform and opacity are animated, so the phone's graphics chip does the work and a busy
// script cannot make it stutter. Nothing waits for an animation: the app has already changed when it starts.
import { spring } from './spring.js';
const quiet = matchMedia('(prefers-reduced-motion: reduce)');
export const still = () => quiet.matches;
const OUT = 'cubic-bezier(.2,.9,.25,1)', springs = typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0,1)');
/** A spring for play(). iPhones before iOS 17.2 get a plain curve of the same length. */
export const bouncy = (seconds, bounce, speed) => { const s = spring(seconds, bounce, speed); return springs ? s : { duration: s.duration, easing: OUT }; };
export const PAGE = bouncy(.26, 0), SHEET = bouncy(.27, .1), TILE = bouncy(.25, .18), LENS = bouncy(.24, .24);
{ const r = document.documentElement.style; for (const [n, s] of [['lens', LENS], ['tile', TILE]]) { r.setProperty(`--${n}`, `${s.duration}ms ${s.easing}`); } }
/** `how` is a spring, or milliseconds for a plain fade. */
export const play = (el, frames, how = 200, more = {}) => still() || !el ? null : el.animate(frames, { ...(typeof how === 'number' ? { duration: how, easing: OUT } : how), ...more });
/** Plays a goodbye, then removes the element. Does not rely on the animation ending (it may not, in the background). */
export function leave(el, frames, ms = 200) { if (!play(el, frames, ms, { fill: 'forwards' })) return el.remove(); setTimeout(() => el.remove(), ms); }

// ---- redraw in place ----
// Keeps the elements that are still there, so pictures do not blink, scroll positions stay, and colours and switches can glide.
const kind = n => n.nodeType !== 1 ? n.nodeType : n.dataset.key || n.dataset.id ? n.tagName + (n.dataset.key || '') + '/' + (n.dataset.id || '') + '/' + (n.dataset.act || '') : n.tagName + '.' + (n.classList[0] || '') + '/' + (n.dataset.act || '');
function attrs(a, b) {
  for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
}
function node(a, b) {
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return a; }
  if (a.isEqualNode(b)) return a;
  if (a.tagName === 'IMG' && a.getAttribute('src') !== b.getAttribute('src')) { a.replaceWith(b); return b; } // or the old picture would show under the new title
  attrs(a, b); kids(a, b); return a;
}
function kids(a, b) {
  const old = new Map(); for (const n of a.childNodes) { const k = kind(n); old.has(k) ? old.get(k).push(n) : old.set(k, [n]); }
  let at = a.firstChild;
  for (const n of [...b.childNodes]) {
    const same = old.get(kind(n)), was = same && same.shift(); if (!was) { a.insertBefore(n, at); continue; }
    if (was === at) at = at.nextSibling; else a.insertBefore(was, at);
    node(was, n);
  }
  for (const rest of old.values()) for (const n of rest) n.remove();
}
const box = document.createElement('template');
export function morph(el, h) { box.innerHTML = (h && h.raw) || ''; kids(el, box.content); return el; }

// ---- things that trade places ----
const MOVES = '.rail>[data-key],.stack>[data-key],.grid>[data-key],.hit[data-key],.set>[data-key]';
const onScreen = r => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
/** morph(), after which cards slide from where they were, and new ones fade in. */
export function shift(el, h) {
  if (still() || !el.firstChild) return morph(el, h);
  const was = new Map(); for (const n of el.querySelectorAll(MOVES)) was.set(n, n.getBoundingClientRect());
  morph(el, h);
  const now = [...el.querySelectorAll(MOVES)].slice(0, 60).map(n => [n, n.getBoundingClientRect()]);
  for (const [n, r] of now) {
    const o = was.get(n); if (!onScreen(r)) continue;
    if (!o || !onScreen(o)) { if (!o || o.x !== r.x || o.y !== r.y) play(n, [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], 220); }
    else if (Math.abs(o.x - r.x) + Math.abs(o.y - r.y) > 1) play(n, [{ transform: `translate(${o.x - r.x}px,${o.y - r.y}px)` }, { transform: 'none' }], TILE);
  }
  return el;
}
/** The frame that puts `el` exactly over the rectangle `r`. */
export function over(el, r) { const o = el.getBoundingClientRect(); return `translate(${r.x - o.x}px,${r.y - o.y}px) scale(${r.width / o.width},${r.height / o.height})`; }
export const visible = r => r.width > 0 && onScreen(r);

// ---- finger ----
/** A sheet can be pulled down by its handle or heading. */
export function pullDown(root, close) {
  let el = null, y0 = 0, dy = 0, last = 0, speed = 0, at = 0;
  root.addEventListener('pointerdown', e => { const s = e.target.closest('.sheet'); if (!s || !e.target.closest('.grab,h2')) return; el = s; y0 = last = e.clientY; dy = speed = 0; at = e.timeStamp; });
  document.addEventListener('pointermove', e => {
    if (!el) return; dy = e.clientY - y0; const dt = e.timeStamp - at; if (dt > 0) speed = (e.clientY - last) / dt; last = e.clientY; at = e.timeStamp;
    el.style.transform = `translateY(${dy > 0 ? dy : dy / 8}px)`;
  }, { passive: true });
  const end = e => {
    if (!el) return; const s = el, from = s.style.transform, fast = speed > .5 && e.timeStamp - at < 60; el = null;
    if (e.type === 'pointerup' && dy > 12 && (fast || dy > Math.min(140, s.offsetHeight / 3))) return close(dy);
    s.style.transform = ''; if (from) play(s, [{ transform: from }, { transform: 'none' }], bouncy(.25, .15, dy ? -speed * 1000 / dy : 0)); // keeps the speed of the finger
  };
  for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, end);
}

/** The glass lens on the tab bar: jumps to a touch, follows a drag, and settles on a tab. It holds its own bright copy of the
 *  tabs, moved the opposite way, so it looks as if it magnifies them. Only two transforms change. */
export function lens(bar, count, current, choose) {
  const pill = bar.querySelector('.pill'), copy = bar.querySelector('.copy'); let id = null, x0 = 0, on = false, at = 0, dragged = 0;
  const show = (p, big) => { pill.style.transform = `translateX(${p * 100}%) scale(${big ? 1.14 : 1})`; copy.style.transform = `translateX(${-p * 100 / count}%)`; };
  const rest = () => { bar.classList.remove('drag'); show(current(), false); };
  const under = x => { const r = bar.getBoundingClientRect(), w = (r.width - 10) / count; return Math.max(0, Math.min(count - 1, (x - r.x - 5) / w - .5)); };
  bar.addEventListener('pointerdown', e => { if (e.button) return; id = e.pointerId; x0 = e.clientX; on = false; at = Math.round(under(x0)); show(at, true); });
  document.addEventListener('pointermove', e => { if (id !== e.pointerId || (!on && Math.abs(e.clientX - x0) < 8)) return; on = true; bar.classList.add('drag'); at = under(e.clientX); show(at, true); }, { passive: true });
  const up = e => { if (id !== e.pointerId) return; id = null; if (on && e.type === 'pointerup') { dragged = Date.now(); bar.classList.remove('drag'); const n = Math.round(at); if (n !== current()) choose(n); rest(); } else setTimeout(rest, 0); };
  for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, up);
  bar.addEventListener('click', e => { if (Date.now() - dragged < 350 && e.isTrusted) e.stopPropagation(); }, true); // the end of a drag is not a tap
  return rest;
}
