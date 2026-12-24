/* The frame every panel is built in. The same panels are used beside the picture on a computer and as sheets on a phone. */
import { ed } from '../core/editor.js';
import { clamp, rafThrottle } from '../core/util.js';
import { speedAt, keyed } from '../core/project.js';
import { pref } from '../core/store.js';
import { curveLine } from '../render/filters.js';
import { el, btn, icon, slider, seg, toggle, select, color, lazy, track } from './dom.js';
import * as looks from './looks.js';

export class Panel {
  constructor(host, def, env, id = null) { Object.assign(this, { host, def, env, id }); this.syncs = []; this.off = []; const s = rafThrottle(() => this.sync()); this.off.push(ed.on('change', s), ed.on('time', how => { if (how !== 'play') s(); })); this.build(); }
  build() { this.watchers?.forEach(w => w.disconnect()); this.watchers = []; const top = this.host.scrollTop; this.host.replaceChildren(); this.syncs = []; this.at = this.host; try { this.def.build(this); } catch (e) { console.error(e); } this.host.scrollTop = top; }
  sync() { if (this.gone || !ed.p || (this.id && !this.r)) return; for (const f of this.syncs) f(); }
  destroy() { this.gone = true; this.off.forEach(f => f()); this.watchers?.forEach(w => w.disconnect()); this.def.leave?.(this); looks.stop(); }
  /* ---------- the clips being changed ---------- */
  get r() { return this.id ? ed.row(this.id) : null; }
  get c() { return this.r?.c || null; }
  get targets() { const own = this.def.targets?.(this); if (own) return own; if (!ed.sel.has(this.id)) return this.r ? [this.r] : []; const t = this.c?.type, film = x => x === 'video' || x === 'image', ok = this.def.when || (c => c.type === t || (film(t) && film(c.type))); return ed.chosen.filter(r => ok(r.c) && !ed.locked(r.c)); }
  each(fn) { for (const r of this.targets) fn(r.c, r); ed.touch(); }
  /* one change that is finished at once */
  now(label, fn) { for (const r of this.targets) fn(r.c, r); ed.commit(label); }
  /* ---------- building ---------- */
  add(...nodes) { for (const n of nodes) { if (!n) continue; this.at.append(n); if (n.sync) this.syncs.push(n.sync); } return nodes[0]; }
  on(fn) { this.syncs.push(fn); fn(); }
  into(box, fn) { const was = this.at; this.at = box; fn(); this.at = was; return box; }
  /* fold: a name under which it remembers whether it is closed */
  group(title, fn, { extra, fold } = {}) {
    const shut = fold && pref.get(fold, false), b = el('div', { class: 'gb', hidden: !!shut }), head = title && (fold ? el('button', { type: 'button', class: 'gf', 'aria-expanded': String(!shut), onclick: () => { pref.set(fold, !shut); this.build(); } }, el('h3', {}, title), icon(shut ? 'right' : 'down')) : el('div', { class: 'gh' }, el('h3', {}, title), extra)), g = el('section', { class: 'grp' + (fold ? ' folds' : '') }, head, b);
    this.at.append(g); if (extra?.sync) this.syncs.push(extra.sync); if (!shut) this.into(b, fn); return g;
  }
  row(...n) { const r = el('div', { class: 'prow' }, n); for (const x of n.flat()) if (x?.sync) this.syncs.push(x.sync); this.at.append(r); return r; }
  note(text) { const n = el('p', { class: 'note' }, text); this.at.append(n); return n; }
  slide(label, get, set, o = {}) { const name = o.what || label; return this.add(slider({ label, get: () => { const c = this.c; return c ? get(c, this.r) : o.def ?? 0; }, set: v => this.each((c, r) => set(c, v, r)), done: () => ed.commit(name), ...o })); }
  /* a value that keyframes can hold */
  pose(label, k, o = {}) { return this.add(slider({ label, get: () => (this.r ? (k === 'k' ? keyed(this.c, ed.local(this.r)).k ?? 1 : this.env.stage.own(this.r, k)) : 0), set: v => { for (const r of this.targets) ed.pose(r, { [k]: v }); ed.touch(); }, done: () => ed.commit(label), ...o })); }
  color(label, get, set, o = {}) { return this.add(color({ label, get: () => (this.c ? get(this.c) : null), set: v => this.each(c => set(c, v)), done: () => ed.commit(label), ...o })); }
  seg(label, options, get, set, o = {}) { return this.add(seg({ label, options, get: () => (this.c ? get(this.c, this.r) : null), set: v => { this.now(o.what || label || 'Change', (c, r) => set(c, v, r)); if (o.rebuild) this.build(); }, ...o })); }
  toggle(label, get, set, o = {}) { return this.add(toggle({ label, get: () => (this.c ? get(this.c) : false), set: v => { this.now(label, c => set(c, v)); if (o.rebuild) this.build(); }, ...o })); }
  select(label, options, get, set) { return this.add(select({ label, options, get: () => (this.c ? get(this.c) : ''), set: v => this.now(label, c => set(c, v)) })); }
  buttons(...list) { return this.row(list.filter(Boolean).map(b => btn(b))); }
  tabs(list, get, set) { return this.add(seg({ options: list, get, set: v => { set(v); this.build(); }, cls: 'tabs' })); }

  /* a grid of picture cards with groups on top.  items: [{ id, name, cat }] */
  cards({ kind, items, none, get, pick, cat, setCat, draw, hover = true, cls = '', drag }) {
    const cats = [...new Set(items.map(i => i.cat).filter(Boolean))]; let now = cat?.() ?? cats[0];
    const grid = el('div', { class: 'cards ' + cls }), eye = lazy(null, b => { const c = b.querySelector('canvas'); if (c) draw ? draw(c, b.dataset.id) : looks.card(kind, b.dataset.id, c); }); this.watchers.push(eye);
    const mark = () => { const v = get?.(); for (const b of grid.children) { const on = b.dataset.id === (v ?? ''); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } };
    const fill = () => {
      grid.replaceChildren(...(none ? [el('button', { class: 'card none', type: 'button', 'data-id': '', onclick: () => { pick(null); mark(); } }, el('span', { class: 'cv' }, icon('x')), el('em', {}, none))] : []), ...items.filter(i => !now || !i.cat || i.cat === now).map(i => {
        const c = el('canvas', { width: 132, height: 132 }), b = el('button', { class: 'card', type: 'button', 'data-id': i.id, title: i.name, onclick: () => { pick(i.id, i); mark(); } }, el('span', { class: 'cv' }, c), el('em', {}, i.name));
        if (hover && kind) { b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') looks.play(kind, i.id, c); }); b.addEventListener('pointerleave', () => looks.stop()); b.addEventListener('focus', () => { if (b.matches(':focus-visible')) looks.play(kind, i.id, c); }); b.addEventListener('blur', () => looks.stop()); }
        if (drag) this.env.draggable(b, () => drag(i), c); return b;
      })); for (const b of grid.children) eye.observe(b); mark();
    };
    if (cats.length > 1) { const bar = el('div', { class: 'cats', role: 'tablist' }, cats.map(k => el('button', { type: 'button', role: 'tab', 'aria-selected': String(k === now), class: k === now ? 'on' : '', onclick: e => { now = k; setCat?.(k); for (const b of bar.children) { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); } fill(); grid.scrollTop = 0; } }, k))); this.at.append(bar); }
    this.at.append(grid); fill(); this.syncs.push(mark); return grid;
  }
}

/* ---------- colour curves ---------- */
export function curveEditor({ get, set, done, tint }) {
  const S = 220, c = el('canvas', { class: 'curve', width: S * 2, height: S * 2, tabindex: '0', 'aria-label': 'Curve. Drag to bend, double-click a point to remove it.' }), x = c.getContext('2d'); let act = -1;
  const draw = () => { const P = get(), L = curveLine(P); x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, S, S); x.strokeStyle = '#38383b'; x.lineWidth = 1; for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(S * i / 4, 0); x.lineTo(S * i / 4, S); x.moveTo(0, S * i / 4); x.lineTo(S, S * i / 4); x.stroke(); } x.setLineDash([3, 3]); x.beginPath(); x.moveTo(0, S); x.lineTo(S, 0); x.stroke(); x.setLineDash([]); x.strokeStyle = tint(); x.lineWidth = 2; x.beginPath(); for (let i = 0; i < 256; i++) x.lineTo(i / 255 * S, (1 - clamp(L[i], 0, 1)) * S); x.stroke(); P.forEach(([a, b], i) => { x.fillStyle = i === act ? '#ffb454' : '#fff'; x.beginPath(); x.arc(a * S, (1 - b) * S, 5, 0, 7); x.fill(); }); };
  const at = e => { const r = c.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp(1 - (e.clientY - r.top) / r.height, 0, 1)]; };
  c.addEventListener('pointerdown', e => { let P = get().map(p => [...p]); const [a, b] = at(e); act = P.findIndex(p => Math.hypot(p[0] - a, p[1] - b) < 0.07); if (act < 0) { P.push([a, b]); P.sort((q, w) => q[0] - w[0]); act = P.findIndex(p => p[0] === a && p[1] === b); set(P); draw(); } track(e, m => { let [q, w] = at(m); P = P.map(p => [...p]); if (act === 0 || act === P.length - 1) q = act ? Math.max(q, P[act - 1][0] + 0.02) : Math.min(q, P[1][0] - 0.02); else q = clamp(q, P[act - 1][0] + 0.02, P[act + 1][0] - 0.02); P[act] = [q, w]; set(P); draw(); }, () => { act = -1; draw(); done(); }); });
  c.addEventListener('dblclick', e => { const P = get().map(p => [...p]), [a, b] = at(e), i = P.findIndex(p => Math.hypot(p[0] - a, p[1] - b) < 0.07); if (i > 0 && i < P.length - 1) { P.splice(i, 1); set(P); draw(); done(); } });
  c.sync = draw; draw(); return c;
}

/* ---------- speed curve: along the clip from left to right, faster is higher ---------- */
export function speedEditor({ get, set, done, now }) {
  const W = 300, H = 150, c = el('canvas', { class: 'curve wide', width: W * 2, height: H * 2, 'aria-label': 'Speed curve. Drag points up for faster and down for slower.' }), x = c.getContext('2d'), Y = v => (1 - (Math.log10(clamp(v, 0.1, 10)) + 1) / 2) * H, V = y => clamp(10 ** ((1 - clamp(y / H, 0, 1)) * 2 - 1), 0.1, 10); let act = -1;
  const draw = () => {
    const P = get(); x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, W, H); x.font = '10px "Segoe UI",Roboto,sans-serif'; for (const v of [0.1, 0.5, 1, 2, 5, 10]) { x.strokeStyle = v === 1 ? '#5a5955' : '#303032'; x.beginPath(); x.moveTo(0, Y(v)); x.lineTo(W, Y(v)); x.stroke(); x.fillStyle = '#7d7a74'; x.fillText(v + '×', 3, clamp(Y(v) - 3, 9, H - 2)); }
    x.strokeStyle = '#ffb454'; x.lineWidth = 2; x.beginPath(); for (let i = 0; i <= 150; i++) x.lineTo(i / 150 * W, Y(speedAt(P, i / 150))); x.stroke(); const n = now(); if (n >= 0 && n <= 1) { x.strokeStyle = '#fff'; x.lineWidth = 1; x.beginPath(); x.moveTo(n * W, 0); x.lineTo(n * W, H); x.stroke(); }
    P.forEach(([a, v], i) => { x.fillStyle = i === act ? '#ffb454' : '#fff'; x.beginPath(); x.arc(clamp(a * W, 6, W - 6), Y(v), 6, 0, 7); x.fill(); });
  };
  const at = e => { const r = c.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), (e.clientY - r.top) / r.height * H]; }, near = (P, a, y) => P.findIndex(p => Math.hypot((p[0] - a) * W, Y(p[1]) - y) < 16);
  c.addEventListener('pointerdown', e => { let P = get().map(p => [...p]); const [a, y] = at(e); act = near(P, a, y); if (act < 0) { P.push([a, V(y)]); P.sort((q, w) => q[0] - w[0]); act = P.findIndex(p => p[0] === a); set(P); draw(); } track(e, m => { const [q, w] = at(m); P = P.map(p => [...p]); let v = V(w); if (Math.abs(Math.log10(v)) < 0.03) v = 1; P[act] = [act === 0 ? 0 : act === P.length - 1 ? 1 : clamp(q, P[act - 1][0] + 0.02, P[act + 1][0] - 0.02), v]; set(P); draw(); c.title = v.toFixed(2) + '×'; }, () => { act = -1; draw(); done(); }); });
  c.addEventListener('dblclick', e => { const P = get().map(p => [...p]), [a, y] = at(e), i = near(P, a, y); if (i > 0 && i < P.length - 1) { P.splice(i, 1); set(P); draw(); done(); } });
  c.sync = draw; draw(); return c;
}
