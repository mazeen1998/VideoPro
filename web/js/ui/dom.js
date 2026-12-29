/* Small pieces every screen is made of */
import { svg } from './icons.js';
import { clamp, rgbOf, hexOf, hsv2rgb, rgb2hsv } from '../core/util.js';
import { pref } from '../core/store.js';

export function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(k => k != null && k !== false));
  return e;
}
export const icon = (n, size) => el('i', { class: 'ic', html: svg(n, size) });
/* a button with an icon, words or both. tip becomes its name for screen readers and its tooltip */
export function btn({ icon: i, text, tip, key, on, cls = '', off }) {
  const b = el('button', { class: 'btn ' + cls, type: 'button', title: tip ? tip + (key ? ` (${key})` : '') : null, 'aria-label': tip && !text ? tip : null, disabled: !!off, onclick: on }, i && icon(i), text && el('span', {}, text));
  return b;
}
export const vibrate = ms => { try { navigator.vibrate?.(ms); } catch { /* not on this device */ } };
const host = () => document.getElementById('layer') || document.body.appendChild(el('div', { id: 'layer' }));

/* ---------- messages ---------- */
let toastBox = null;
export function toast(text, { ms = 3200, kind = '', action } = {}) {
  if (!toastBox || !toastBox.isConnected) host().append(toastBox = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const t = el('div', { class: 'toast ' + kind }, el('span', {}, text), action && el('button', { class: 'btn link', onclick: () => { action.on(); gone(); } }, action.text)), gone = () => { t.classList.add('out'); setTimeout(() => t.remove(), 220); };
  toastBox.append(t); while (toastBox.children.length > 3) toastBox.firstChild.remove(); if (ms) setTimeout(gone, ms);
  return { text: s => { t.firstChild.textContent = s; }, close: gone };
}

/* ---------- dialogs ---------- */
export function dialog({ title, body, actions = [], cls = '', close = true, onclose }) {
  const before = document.activeElement, box = el('div', { class: 'dialog ' + cls, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' });
  const back = el('div', { class: 'backdrop' }, box); let open = true, answer;
  const wait = new Promise(r => { answer = r; });
  const shut = v => { if (!open) return; open = false; back.classList.add('out'); setTimeout(() => back.remove(), 160); removeEventListener('keydown', keys, true); before?.focus?.(); onclose?.(v); answer(v); };
  const keys = e => { if (host().lastElementChild !== back && [...host().querySelectorAll('.backdrop')].pop() !== back) return; if (e.key === 'Escape' && close) { e.stopPropagation(); e.preventDefault(); shut(null); } if (e.key === 'Tab') { const f = [...box.querySelectorAll('button, input, select, textarea, [tabindex="0"]')].filter(x => !x.disabled && x.offsetParent); if (!f.length) return; const i = f.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } } };
  const foot = el('div', { class: 'dfoot' }, actions.map(a => el('button', { class: 'btn ' + (a.main ? 'main ' : '') + (a.danger ? 'danger' : ''), type: 'button', onclick: async () => { if (!a.on) { shut(a.value); return; } const v = await a.on(); if (v !== false) shut(v === undefined ? a.value : v); } }, a.text)));
  box.append(...[title && el('div', { class: 'dhead' }, el('h2', {}, title), close && btn({ icon: 'x', tip: 'Close', on: () => shut(null) })), el('div', { class: 'dbody' }, body), actions.length && foot].filter(Boolean));
  back.addEventListener('pointerdown', e => { if (e.target === back && close) shut(null); });
  addEventListener('keydown', keys, true); host().append(back);
  requestAnimationFrame(() => (box.querySelector('[autofocus]') || box.querySelector('.dfoot .main') || box.querySelector('button'))?.focus());
  return { box, close: shut, done: wait };
}
export const ask = (title, text, yes, danger) => dialog({ title, body: el('p', {}, text), cls: 'small', actions: [{ text: 'Cancel', value: false }, { text: yes, main: !danger, danger, value: true }] }).done;
export function askText(title, value, yes = 'Save', hint = '') { const i = el('input', { class: 'field', value, autofocus: true, placeholder: hint, maxlength: '120' }), d = dialog({ title, body: i, cls: 'small', actions: [{ text: 'Cancel', value: null }, { text: yes, main: true, on: () => i.value.trim() }] }); i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); d.close(i.value.trim()); } }); requestAnimationFrame(() => i.select()); return d.done; }

/* ---------- menus ---------- */
let menuOpen = null;
export function closeMenu() { const m = menuOpen; if (m) { menuOpen = null; removeEventListener('pointerdown', outside, true); removeEventListener('keydown', menuKeys, true); if (m.contains(document.activeElement)) document.activeElement.blur(); m.remove(); } }       // blur first: a field that is still being typed in then tells its value
const outside = e => { if (menuOpen && !menuOpen.contains(e.target)) { closeMenu(); } };
const menuKeys = e => { const list = [...menuOpen.querySelectorAll('button:not(:disabled)')], i = list.indexOf(document.activeElement); if (e.key === 'Escape') closeMenu(); else if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus(); else if (e.key === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus(); else return; e.preventDefault(); e.stopPropagation(); };
/* items: { text, icon, key, on, off, danger, tick } or null for a line. at: an element or { x, y } */
export function menu(items, at) {
  closeMenu(); const list = items.filter((x, i, a) => x !== false && x !== undefined && !(x === null && (i === 0 || a[i - 1] === null)));
  const m = menuOpen = el('div', { class: 'menu', role: 'menu' }, list.map(x => (x === null ? el('hr') : el('button', { type: 'button', role: 'menuitem', class: x.danger ? 'danger' : '', disabled: !!x.off, onclick: () => { closeMenu(); x.on(); } }, el('i', { class: 'ic', html: x.icon ? svg(x.icon) : x.tick ? svg('check') : '' }), el('span', {}, x.text), x.key && el('kbd', {}, x.key)))));
  host().append(m); const r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y }, w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = clamp(at instanceof Element ? (r.left + w > innerWidth - 8 ? r.right - w : r.left) : at.x, 8, Math.max(8, innerWidth - w - 8)) + 'px'; m.style.top = (r.bottom + h + 6 > innerHeight && r.top - h - 6 > 0 ? r.top - h - 6 : clamp(r.bottom + 6, 8, Math.max(8, innerHeight - h - 8))) + 'px';
  setTimeout(() => { addEventListener('pointerdown', outside, true); addEventListener('keydown', menuKeys, true); m.querySelector('button')?.focus({ focusVisible: false }); });
}
/* something larger that opens next to a button: the colour picker, for one */
export function pop(body, at) {
  closeMenu(); const m = menuOpen = el('div', { class: 'menu pop' }, body); host().append(m); const r = at.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = clamp(r.left + r.width / 2 - w / 2, 8, Math.max(8, innerWidth - w - 8)) + 'px'; m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 8) : r.bottom + 8) + 'px';
  setTimeout(() => { addEventListener('pointerdown', outside, true); }); return m;
}

/* ---------- controls ---------- */
/* follows a pointer from press to release */
export function track(e, move, up) {
  const t = e.currentTarget || e.target; try { t.setPointerCapture(e.pointerId); } catch { /* already gone */ }
  const m = ev => { if (ev.pointerId === e.pointerId) move(ev); }, u = ev => { if (ev.pointerId !== e.pointerId) return; t.removeEventListener('pointermove', m); t.removeEventListener('pointerup', u); t.removeEventListener('pointercancel', u); up?.(ev); };
  t.addEventListener('pointermove', m); t.addEventListener('pointerup', u); t.addEventListener('pointercancel', u);
}
export function slider({ label, min = 0, max = 1, step, def, get, set, done, fmt, parse, log, tip, side }) {
  const st = step || (max - min) / 200, F = fmt || (v => String(Math.round(v * 100))), P = parse || (s => parseFloat(s) / 100), home = def ?? (min <= 0 && max >= 0 ? 0 : min);
  const to = v => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)), from = k => (log ? min * (max / min) ** k : min + k * (max - min)), snap = v => clamp(Math.round(v / st) * st, min, max);
  const fill = el('b'), knob = el('u'), rail = el('div', { class: 'rail', role: 'slider', tabindex: '0', 'aria-label': label || tip || 'Value', 'aria-valuemin': String(min), 'aria-valuemax': String(max) }, fill, knob), val = el('button', { class: 'val', type: 'button', title: 'Type a value' });
  const e = el('div', { class: 'sl' + (label ? '' : ' bare'), title: tip }, label && el('label', {}, label), rail, val, side);
  let now = null;
  const show = v => { now = v; const k = clamp(to(v), 0, 1), h = clamp(to(home), 0, 1); knob.style.left = k * 100 + '%'; fill.style.left = Math.min(k, h) * 100 + '%'; fill.style.width = Math.abs(k - h) * 100 + '%'; val.textContent = F(v); rail.setAttribute('aria-valuenow', String(+v.toFixed(3))); rail.setAttribute('aria-valuetext', F(v)); e.classList.toggle('moved', Math.abs(v - home) > st * 0.6); };
  const put = (v, end) => { v = snap(v); if (Math.abs(to(v) - to(home)) < 0.012 && !end) v = home; if (v !== now) { show(v); set(v); } if (end) done?.(); };
  rail.addEventListener('pointerdown', ev => {
    if (ev.button) return; const r = rail.getBoundingClientRect(), x0 = ev.clientX, k0 = clamp(to(now), 0, 1), onKnob = Math.abs(x0 - (r.left + k0 * r.width)) < 16, touch = ev.pointerType !== 'mouse'; let live = !touch, y0 = ev.clientY;
    if (!touch && !onKnob) put(from(clamp((x0 - r.left) / r.width, 0, 1)));
    const k1 = onKnob || touch ? k0 : clamp((x0 - r.left) / r.width, 0, 1);
    track(ev, m => { const dx = m.clientX - x0; if (!live) { if (Math.abs(m.clientY - y0) > 10 && Math.abs(dx) < 8) return; if (Math.abs(dx) < 4) return; live = true; } put(from(clamp(k1 + dx / r.width * (m.shiftKey ? 0.2 : 1), 0, 1))); }, m => { if (touch && !live && Math.abs(m.clientX - x0) < 6 && Math.abs(m.clientY - y0) < 6) put(from(clamp((x0 - r.left) / r.width, 0, 1))); done?.(); });
  });
  rail.addEventListener('dblclick', () => { show(home); set(home); done?.(); });
  rail.addEventListener('keydown', ev => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key]; if (d) { ev.preventDefault(); ev.stopPropagation(); put(now + d * st * (ev.shiftKey ? 10 : 1), true); } if (ev.key === 'Home') { ev.preventDefault(); put(home, true); } });
  val.addEventListener('click', () => { const i = el('input', { class: 'val', value: F(now).replace(/[^\d.,:-]/g, ''), inputmode: 'decimal' }), was = i.value; let live = true; val.replaceWith(i); i.focus(); i.select(); const end = ok => { if (!live) return; live = false; i.replaceWith(val); const v = P(i.value.replace(',', '.')); if (ok && i.value !== was && isFinite(v)) { const w = clamp(v, min, max); show(w); set(w); done?.(); } }; i.addEventListener('blur', () => end(true)); i.addEventListener('keydown', k => { k.stopPropagation(); if (k.key === 'Enter') end(true); if (k.key === 'Escape') end(false); }); });
  e.sync = () => { const v = get(); if (v !== now && isFinite(v)) show(v); }; e.sync(); return e;
}
export function seg({ label, options, get, set, cls = '' }) {
  const bs = options.map(([v, text, ic]) => el('button', { type: 'button', role: 'radio', title: ic ? text : null, 'aria-label': text, onclick: () => { set(v); e.sync(); } }, ic ? icon(ic) : text));
  const s = el('div', { class: 'seg ' + cls, role: 'radiogroup', 'aria-label': label }, bs), e = el('div', { class: 'sg' }, label && el('label', {}, label), s);
  e.sync = () => { const v = get(); options.forEach(([o], i) => { const on = o === v || (o && typeof o === 'object' && JSON.stringify(o) === JSON.stringify(v)); bs[i].classList.toggle('on', on); bs[i].setAttribute('aria-checked', String(on)); }); }; e.sync(); return e;
}
export function toggle({ label, get, set, tip }) { const b = el('button', { type: 'button', class: 'tg', role: 'switch', title: tip, onclick: () => { set(!get()); b.sync(); } }, el('span', {}, label), el('i')); b.sync = () => { const v = !!get(); b.classList.toggle('on', v); b.setAttribute('aria-checked', String(v)); }; b.sync(); return b; }
export function select({ label, options, get, set }) { const s = el('select', { class: 'field', 'aria-label': label, onchange: () => set(s.value) }, options.map(([v, t]) => el('option', { value: v }, t))), e = el('div', { class: 'sg' }, label && el('label', {}, label), s); e.sync = () => { s.value = get(); }; e.sync(); return e; }

const SWATCH = ['#ffffff', '#000000', '#ff3b30', '#ff8a3c', '#ffd23c', '#3ddc84', '#2fc6e0', '#3d8bff', '#8a5cff', '#ff5fa8', '#8b5a3c', '#9aa0a6'];
let dropper = null;                                          // the stage can lend its picture for picking a colour
export const setDropper = f => { dropper = f; };
export function colorPicker(value, change, done) {
  let [h, s, v] = rgb2hsv(...rgbOf(value));
  const dot = el('i'), sq = el('div', { class: 'csq' }, dot), hd = el('i'), hue = el('div', { class: 'chue' }, hd), hex = el('input', { class: 'field', maxlength: '7', 'aria-label': 'Colour code' }), now = () => hexOf(...hsv2rgb(h, s, v));
  const show = () => { sq.style.background = `linear-gradient(transparent,#000),linear-gradient(90deg,#fff,${hexOf(...hsv2rgb(h, 1, 1))})`; dot.style.left = s * 100 + '%'; dot.style.top = (1 - v) * 100 + '%'; dot.style.background = now(); hd.style.left = h * 100 + '%'; if (document.activeElement !== hex) hex.value = now(); }, out = () => { show(); change(now()); };
  const grab = (box, f) => box.addEventListener('pointerdown', e => { const r = box.getBoundingClientRect(), g = m => { f(clamp((m.clientX - r.left) / r.width, 0, 1), clamp((m.clientY - r.top) / r.height, 0, 1)); out(); }; g(e); track(e, g, () => { done?.(); recent(now()); }); });
  grab(sq, (a, b) => { s = a; v = 1 - b; }); grab(hue, a => { h = Math.min(a, 0.9999); });
  const take = c => { [h, s, v] = rgb2hsv(...rgbOf(c)); out(); done?.(); }, recent = c => { const l = [c, ...pref.get('colors', []).filter(x => x !== c)].slice(0, 6); pref.set('colors', l); };
  hex.addEventListener('input', () => { if (/^#?[0-9a-f]{6}$/i.test(hex.value)) { [h, s, v] = rgb2hsv(...rgbOf(hex.value)); show(); change(now()); } }); hex.addEventListener('change', () => done?.()); hex.addEventListener('keydown', e => e.stopPropagation());
  show(); const sw = c => el('button', { type: 'button', class: 'sw', style: `background:${c}`, title: c, onclick: () => take(c) });
  return el('div', { class: 'cpick' }, sq, hue, el('div', { class: 'crow' }, hex, dropper && btn({ icon: 'key', tip: 'Pick from the picture', on: async () => { closeMenu(); const c = await dropper(); if (c) { change(c); done?.(); recent(c); } } })), el('div', { class: 'sws' }, [...pref.get('colors', []), ...SWATCH].slice(0, 18).map(sw)));
}
export function color({ label, get, set, done, none }) {
  const b = el('button', { type: 'button', class: 'cbtn', 'aria-label': (label || 'Colour') + ', choose', onclick: () => pop(colorPicker(get() || '#ffffff', c => { set(c); e.sync(); }, done), b) }), x = none && btn({ icon: 'x', tip: 'None', cls: 'tiny', on: () => { set(null); done?.(); e.sync(); } }), e = el('div', { class: 'sg clr' }, label && el('label', {}, label), x, b);
  e.sync = () => { const c = get(); b.style.background = c || ''; b.classList.toggle('none', !c); if (x) x.style.visibility = c ? '' : 'hidden'; }; e.sync(); return e;
}
/* runs draw for a card only when it scrolls into view */
export function lazy(root, seen) { const o = new IntersectionObserver(l => { for (const x of l) if (x.isIntersecting) { o.unobserve(x.target); seen(x.target); } }, { root, rootMargin: '120px' }); return o; }
