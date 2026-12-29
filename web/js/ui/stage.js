/* The picture, and the handles for moving, sizing and turning things on it */
import { clamp, rafThrottle, hexOf } from '../core/util.js';
import { layout, groupOf, laneKey, poseAt, describe, VISUAL } from '../core/project.js';
import { ed, isMain } from '../core/editor.js';
import { pref } from '../core/store.js';
import { el, vibrate, setDropper, toast } from './dom.js';
import { inkIcon } from './icons.js';
import { capPeers } from './props.js';
import { LAYOUTS, partOf, room, fitCell } from '../core/cells.js';
import { cellRows, trade } from './split.js';

const SEL = '#6cb2ff', AMBER = '#ffb454', RAD = Math.PI / 180;
export class Stage {
  constructor({ canvas, act }) {
    this.act = act; this.pic = canvas; canvas.classList.add('pic'); this.over = el('canvas', { class: 'over', 'aria-label': 'Preview. Select a layer to move or size it.' }); this.box = el('div', { class: 'stagebox' }, canvas, this.over); this.x = this.over.getContext('2d');
    this.pts = new Map(); this.redraw = rafThrottle(() => this.draw()); ed.on('painted select playing change', this.redraw); ed.on('open', () => this.size());
    ed.on('change', () => { const p = ed.p; if (p && this.shape !== p.w + 'x' + p.h) this.size(); });
    const o = this.over; o.addEventListener('pointerdown', e => this.down(e)); o.addEventListener('pointermove', e => this.move(e)); o.addEventListener('pointerup', e => this.up(e)); o.addEventListener('pointercancel', e => this.up(e, true)); o.addEventListener('dblclick', e => { if (this.alone) { this.alone(); return; } const r = this.pick(...this.at(e)); if (r) { ed.select(r.c.id); act.open(r.c.id); } });
    o.addEventListener('contextmenu', e => { e.preventDefault(); if (e.pointerType === 'touch' || this.phone || this.alone) return; const r = this.pick(...this.at(e)); if (r) { ed.select(r.c.id); act.context({ x: e.clientX, y: e.clientY }, { kind: 'clip', r }); } });
    new ResizeObserver(() => this.size()).observe(this.box); setDropper(() => this.eyedrop());
  }
  attach(player) { this.player = player; }
  mount(host, phone) { this.phone = phone; host.append(this.box); this.size(); }
  size() {
    const p = ed.p, r = this.box.getBoundingClientRect(); if (!r.width || !p) return; const pad = this.alone ? 0 : this.phone ? 12 : 18, W = r.width, H = r.height, k = Math.min((W - pad * 2) / p.w, (H - pad * 2) / p.h), w = Math.max(8, p.w * k), h = Math.max(8, p.h * k), d = Math.min(3, devicePixelRatio || 1);
    this.shape = p.w + 'x' + p.h; this.W = W; this.H = H; this.f = { x: (W - w) / 2, y: (H - h) / 2, w, h }; this.d = d;
    Object.assign(this.pic.style, { left: this.f.x + 'px', top: this.f.y + 'px', width: w + 'px', height: h + 'px' }); this.over.width = Math.round(W * d); this.over.height = Math.round(H * d); this.player?.fit(w * d, h * d); this.draw();
  }
  at(e) { const r = this.over.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  /* where a layer is on the screen: its middle, size and turn */
  place(r) {
    const b = this.player.comp.boxes.get(r.c.id); if (!b || !VISUAL.has(r.c.type)) return null; const f = this.f, q = poseAt(r.c, clamp(ed.t - r.start, 0, r.dur));
    return { cx: f.x + (0.5 + q.x) * f.w, cy: f.y + (0.5 + q.y) * f.h, w: b.w * q.scale * f.w, h: b.h * q.scale * f.h, rot: q.rot, q, b };
  }
  local(P, px, py) { const a = -P.rot * RAD, dx = px - P.cx, dy = py - P.cy; return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]; }
  world(P, lx, ly) { const a = P.rot * RAD; return [P.cx + lx * Math.cos(a) - ly * Math.sin(a), P.cy + lx * Math.sin(a) + ly * Math.cos(a)]; }
  visible(r) { return ed.t >= r.start - 1e-4 && (ed.t < r.end - 1e-4 || ed.t >= ed.total - 1e-3 && r.end >= ed.total - 1e-3); }
  pick(px, py) {
    const L = layout(ed.p), inside = r => { const P = this.place(r); if (!P) return false; const [a, b] = this.local(P, px, py), m = Math.min(P.w, P.h) < 30 ? 10 : 0; return Math.abs(a) < P.w / 2 + m && Math.abs(b) < P.h / 2 + m; };
    const list = L.items.filter(r => VISUAL.has(r.c.type) && this.visible(r) && !ed.p.lanes[laneKey(r.c)]?.hide && !ed.locked(r.c)).sort((a, b) => (b.c.lane || 0) - (a.c.lane || 0)), one = ed.one;
    if (one && !isMain(ed.p, one.c.id) && list.includes(one) && inside(one)) return one;
    const hit = list.find(inside); if (hit) return hit; const m = L.main.find(r => this.visible(r)); return m && !ed.locked(m.c) && inside(m) && px > this.f.x && px < this.f.x + this.f.w && py > this.f.y && py < this.f.y + this.f.h ? m : null;
  }
  /* the shape of the mask on the selected layer */
  maskBox(P, m) { const [cx, cy] = this.world(P, (m.x || 0) * P.w, (m.y || 0) * P.h); return { cx, cy, w: (m.w ?? 0.6) * P.w, h: (m.h ?? 0.6) * P.h, rot: P.rot + (m.rot || 0) }; }
  target() { const r = ed.one; if (!r || ed.sel.size !== 1 || !VISUAL.has(r.c.type) || !this.visible(r) || ed.locked(r.c)) return null; const P = this.place(r); if (!P) return null; if (this.mode === 'mask' && r.c.mask && r.c.mask.kind !== 'none') return { r, P, M: this.maskBox(P, r.c.mask) }; return { r, P }; }

  draw() {
    const x = this.x; if (!this.f || !ed.p) return; x.setTransform(this.d, 0, 0, this.d, 0, 0); x.clearRect(0, 0, this.W, this.H); const f = this.f; this.spots = []; if (this.alone) return;
    this.guides(x, f); if (this.lines) { x.strokeStyle = AMBER; x.lineWidth = 1; for (const [a, b, c, d] of this.lines) { x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); } }
    if (this.player?.playing || this.mode === 'plain') return;
    for (const r of ed.chosen) if (ed.sel.size > 1 && this.visible(r)) { const P = this.place(r); if (P) this.outline(x, P, 1); }
    const T = this.target(); if (!T) return; const B = T.M || T.P, main = isMain(ed.p, T.r.c.id);
    if (T.M) this.outline(x, T.P, 1, 0.4);
    this.outline(x, B, 1.5, 1, T.M ? T.r.c.mask.kind : T.r.c.st?.shape);
    if (this.tipText) this.tag(x, this.tipText, B.cx, B.cy); if (this.busy) return;
    const s = this.phone ? 7 : 5, k = T.M?.w !== undefined ? T.r.c.mask.kind : '', small = Math.min(B.w, B.h) < 34, spot = (id, lx, ly, draw) => { const [a, b] = this.world(B, lx, ly); this.spots.push([id, a, b]); draw(a, b); };
    const dot = (a, b) => { x.fillStyle = '#fff'; x.strokeStyle = SEL; x.lineWidth = 2; x.beginPath(); x.arc(a, b, s, 0, 7); x.fill(); x.stroke(); }, pill = v => (a, b) => { x.save(); x.translate(a, b); x.rotate((B.rot + (v ? 90 : 0)) * RAD); x.fillStyle = '#fff'; x.strokeStyle = SEL; x.lineWidth = 1.5; x.beginPath(); x.roundRect(-s * 0.55, -s * 1.8, s * 1.1, s * 3.6, s * 0.55); x.fill(); x.stroke(); x.restore(); };
    const hw = Math.min(B.w, f.w * 3) / 2, hh = Math.min(B.h, f.h * 3) / 2;
    if (k !== 'line' && k !== 'band') { const c = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]; (small ? [c[2]] : c).forEach(([a, b], i) => spot('size', a, b, dot)); }
    if (T.M && k !== 'line') { if (k !== 'band') spot('mw', hw, 0, pill(0)); spot('mh', 0, hh, pill(1)); }
    if (T.r.c.st?.kind === 'cover' && !small) { spot('cw', hw, 0, pill(0)); spot('ch', 0, hh, pill(1)); }
    if (T.r.c.type === 'text' && !T.M && !small) { spot('wrap', hw, 0, pill(0)); spot('wrap', -hw, 0, pill(0)); }
    const gap = (this.phone ? 26 : 22), fits = y => y > 8 && y < this.H - 8, side = fits(B.cy + hh + gap) ? hh + gap : fits(B.cy - hh - gap) ? -hh - gap : hh - gap - 4; if (!T.r.c.cell || T.M) spot('turn', 0, side * (Math.abs(B.rot % 360) > 90 && Math.abs(B.rot % 360) < 270 ? -1 : 1), (a, b) => { const r = this.phone ? 13 : 10; x.fillStyle = '#fff'; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); inkIcon(x, 'rotate', a, b, r * 1.25, '#1a2a3d'); });
  }
  outline(x, P, w, al = 1, kind) {
    x.save(); x.globalAlpha = al; x.translate(P.cx, P.cy); x.rotate(P.rot * RAD); x.strokeStyle = SEL; x.lineWidth = w; x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 2; const a = P.w / 2, b = P.h / 2; x.beginPath();
    if (kind === 'line') { x.moveTo(-2000, 0); x.lineTo(2000, 0); } else if (kind === 'band') { x.moveTo(-2000, -b); x.lineTo(2000, -b); x.moveTo(-2000, b); x.lineTo(2000, b); } else { x.rect(-a, -b, a * 2, b * 2); if (kind === 'circle') { x.moveTo(a, 0); x.ellipse(0, 0, a, b, 0, 0, 7); } } x.stroke(); x.restore();
  }
  tag(x, s, cx, cy) { x.font = '600 12px "Segoe UI",Roboto,sans-serif'; const w = x.measureText(s).width + 14; const X = clamp(cx - w / 2, 4, this.W - w - 4), Y = clamp(cy - 11, 4, this.H - 26); x.fillStyle = 'rgba(16,16,17,.82)'; x.beginPath(); x.roundRect(X, Y, w, 22, 5); x.fill(); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(s, X + 7, Y + 11.5); }
  guides(x, f) {
    const g = pref.get('guides', 'off'); if (g === 'off') return; x.save(); x.strokeStyle = 'rgba(255,255,255,.4)'; x.lineWidth = 1; const R = (a, b, c, d) => x.strokeRect(f.x + a * f.w, f.y + b * f.h, (c - a) * f.w, (d - b) * f.h);
    if (g === 'thirds') { x.beginPath(); for (const k of [1 / 3, 2 / 3]) { x.moveTo(f.x + k * f.w, f.y); x.lineTo(f.x + k * f.w, f.y + f.h); x.moveTo(f.x, f.y + k * f.h); x.lineTo(f.x + f.w, f.y + k * f.h); } x.stroke(); }
    else { R(0.05, 0.05, 0.95, 0.95); R(0.1, 0.1, 0.9, 0.9); if (ed.p.h > ed.p.w * 1.5) { x.fillStyle = 'rgba(255,90,60,.16)'; x.fillRect(f.x, f.y, f.w, f.h * 0.11); x.fillRect(f.x, f.y + f.h * 0.8, f.w, f.h * 0.2); x.fillRect(f.x + f.w * 0.86, f.y + f.h * 0.38, f.w * 0.14, f.h * 0.42); x.fillStyle = 'rgba(255,255,255,.75)'; x.font = '11px "Segoe UI",Roboto,sans-serif'; x.fillText('Covered by app buttons', f.x + 8, f.y + f.h * 0.8 + 16); } }
    x.restore();
  }

  /* ---------- pointer ---------- */
  down(e) {
    if (e.button === 2 || !ed.p) return; if (this.alone) { this.player.toggle(); return; } const [px, py] = this.at(e); if (this.grab) { this.grab(px, py, e); return; }
    try { this.over.setPointerCapture(e.pointerId); } catch { /* it is gone */ } this.pts.set(e.pointerId, [px, py]);
    if (this.pts.size === 2) { this.startPinch(); return; } if (this.pts.size > 2) return;
    if (this.player.playing) this.player.pause();
    const touch = e.pointerType === 'touch', reach = touch ? 22 : 11, T = this.target(), near = T && this.spots.map(([id, a, b]) => [id, Math.hypot(px - a, py - b)]).filter(s => s[1] < reach).sort((a, b) => a[1] - b[1])[0];
    this.press = { px, py, moved: false, id: e.pointerId };
    if (near) { this.start(near[0], T, px, py); return; }
    if (T?.M) { this.start('mmove', T, px, py); return; }
    const r = this.pick(px, py); this.press.r = r; this.press.was = r && ed.sel.has(r.c.id);
  }
  start(kind, T, px, py) {
    if (T.r.c.cell && !T.M) { this.inCell(kind, T, px, py); return; }
    const { r, P, M } = T, id = r.c.id, d = ed.begin(), all = capPeers(r)?.map(x => x.c.id) || [id], B = M || P, m0 = r.c.mask && { ...r.c.mask }, d0 = Math.max(6, Math.hypot(px - B.cx, py - B.cy)), a0 = Math.atan2(py - B.cy, px - B.cx) / RAD, [lx0, ly0] = this.local(B, px, py), q = P.q, f = this.f; this.busy = kind; const set = v => d.apply(() => { for (const i of all) ed.pose(ed.row(i), v); }), mask = v => d.apply(() => { ed.clip(id).mask = { ...m0, ...v }; });
    const names = { size: 'Size', turn: 'Rotate', move: 'Move', wrap: 'Text width', cw: 'Size', ch: 'Size' }, least = Math.min(ed.p.w, ed.p.h);
    this.drag = {
      go: (x, y, ev) => {
        if (kind === 'move') { let nx = q.x + (x - px) / f.w, ny = q.y + (y - py) / f.h; if (ev?.shiftKey) Math.abs(x - px) > Math.abs(y - py) ? ny = q.y : nx = q.x; [nx, ny] = this.stick(P, nx, ny); const off = r.c.path ? [q.x - this.own(r, 'x'), q.y - this.own(r, 'y')] : [0, 0]; set({ x: nx - off[0], y: ny - off[1] }); }
        else if (kind === 'size') { const s = Math.hypot(x - B.cx, y - B.cy) / d0; if (M) { mask({ w: clamp(m0.w * s, 0.02, 4), h: clamp(m0.h * s, 0.02, 4) }); return; } let v = clamp(this.own(r, 'scale') * s, 0.02, 20); if (Math.abs(v - 1) < 0.02) v = 1; set({ scale: v }); this.tipText = Math.round(v * 100) + '%'; }
        else if (kind === 'turn') { let v = (M ? m0.rot || 0 : this.own(r, 'rot')) + Math.atan2(y - B.cy, x - B.cx) / RAD - a0; v = ((v + 180) % 360 + 360) % 360 - 180; const s = Math.round(v / 45) * 45; if (Math.abs(v - s) < 3) v = s; if (ev?.shiftKey) v = Math.round(v / 15) * 15; if (v === -180) v = 180; M ? mask({ rot: v }) : set({ rot: v }); this.tipText = Math.round(v) + '°'; }
        else if (kind === 'wrap') { const [lx] = this.local(P, x, y), w = clamp(Math.abs(lx) * 2 / Math.max(1, f.w * q.scale), 0.06, 3); d.apply(() => { for (const i of all) ed.clip(i).tx.w = w; }); }
        else if (kind === 'cw' || kind === 'ch') { const [a, b] = this.local(P, x, y), v = kind === 'cw' ? { w: clamp(Math.abs(a) * 2 / (f.w * q.scale) * ed.p.w / least, 0.02, 4) } : { h: clamp(Math.abs(b) * 2 / (f.h * q.scale) * ed.p.h / least, 0.02, 4) }; d.apply(() => { const c = ed.clip(id); c.st = { ...c.st, ...v }; }); }
        else if (kind === 'mmove') { const [a, b] = this.local({ ...P, cx: px, cy: py }, x, y); mask({ x: clamp((m0.x || 0) + a / P.w, -1, 1), y: clamp((m0.y || 0) + b / P.h, -1, 1) }); }
        else if (kind === 'mw' || kind === 'mh') { const [a, b] = this.local(B, x, y); kind === 'mw' ? mask({ w: clamp(Math.abs(a) * 2 / P.w, 0.02, 4) }) : mask({ h: clamp(Math.abs(b) * 2 / P.h, 0.02, 4) }); }
      },
      end: no => (no ? d.cancel() : d.end(M ? 'Mask' : names[kind] || 'Change'))
    };
  }
  /* A picture in a split screen moves inside its own part; dropped on another one, the two trade places. A small one that
     lies on a big one moves as a whole. */
  inCell(kind, { r, P }, px, py) {
    const q = { z: 1, px: 0, py: 0, dx: 0, dy: 0, k: 1, ...r.c.cell }, d = ed.begin(), f = this.f, W = ed.p.w, H = ed.p.h, L = LAYOUTS.get(q.id), small = L.small && q.i > 0, [rx, ry] = room(ed.p, r.c), d0 = Math.max(6, Math.hypot(px - P.cx, py - P.cy)); let to = -1; this.busy = kind;
    const set = v => d.apply(() => { for (const { c } of cellRows(q.g)) if (c.cell.i === q.i) { c.cell = { ...c.cell, ...v }; fitCell(ed.p, c); } }), go = (v, by, r) => (r > 0.5 ? clamp(v + by / r, -1, 1) : v);
    const over = (x, y) => { if (L.small) return -1; const X = (x - f.x) / f.w * W, Y = (y - f.y) / f.h * H, on = i => { const [a, b, w, h] = partOf({ ...q, i }, W, H); return X >= a && Y >= b && X < a + w && Y < b + h; }; if (on(q.i)) return -1; for (let i = 0; i < L.n; i++) if (i !== q.i && on(i)) return i; return -1; };
    this.drag = {
      go: (x, y) => {
        if (kind === 'size') { const s = Math.hypot(x - P.cx, y - P.cy) / d0; if (small) { const k = clamp(q.k * s, 0.3, 3); set({ k }); this.tipText = Math.round(k * 100) + '%'; } else { const z = clamp(q.z * s, 0.1, 8); set({ z: Math.abs(z - 1) < 0.02 ? 1 : z }); this.tipText = Math.round(z * 100) + '%'; } return; }
        if (small) { const [nx, ny] = this.stick(P, P.q.x + (x - px) / f.w, P.q.y + (y - py) / f.h); set({ dx: q.dx + nx - P.q.x, dy: q.dy + ny - P.q.y }); return; }
        to = over(x, y); this.lines = null; this.tipText = null; if (to < 0) { set({ px: go(q.px, (x - px) / f.w * W, rx), py: go(q.py, (y - py) / f.h * H, ry) }); return; }
        set({}); const [a, b, w, h] = partOf({ ...q, i: to }, W, H), l = f.x + a / W * f.w, t = f.y + b / H * f.h, R = l + w / W * f.w, B = t + h / H * f.h; this.lines = [[l, t, R, t], [R, t, R, B], [R, B, l, B], [l, B, l, t]]; this.tipText = 'Let go to trade places';
      },
      end: no => { if (no) { d.cancel(); return; } if (to >= 0) d.apply(() => trade(q.g, q.i, to)); d.end(to >= 0 ? 'Trade places' : kind === 'size' ? 'Size' : 'Move'); }
    };
  }
  /* the clip's own value, without what motion tracking adds */
  own(r, k) { if (!r.c.path) return poseAt(r.c, ed.local(r))[k]; return poseAt({ ...r.c, path: null }, ed.local(r))[k]; }
  startPinch() { this.drag?.end(!this.drag.pinch); this.drag = null; this.press = null; const T = this.target(); if (!T || T.M) return; if (T.r.c.cell) { const two = () => { const [a, b] = [...this.pts.values()]; return Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1])); }, l = two(); this.inCell('size', T, T.P.cx + l, T.P.cy); const D = this.drag, go = D.go; this.busy = 'pinch'; D.pinch = true; D.go = () => { if (this.pts.size > 1) go(T.P.cx + two(), T.P.cy); }; return; } const id = T.r.c.id, d = ed.begin(), g = () => { const [a, b] = [...this.pts.values()]; return [Math.hypot(a[0] - b[0], a[1] - b[1]), Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }, g0 = g(), s0 = this.own(T.r, 'scale'), r0 = this.own(T.r, 'rot'), x0 = this.own(T.r, 'x'), y0 = this.own(T.r, 'y'); this.busy = 'pinch'; this.drag = { pinch: true, go: () => { if (this.pts.size < 2) return; const n = g(); let rot = r0 + n[1] - g0[1]; const s = Math.round(rot / 90) * 90; if (Math.abs(rot - s) < 5) rot = s; d.apply(() => ed.pose(ed.row(id), { scale: clamp(s0 * n[0] / Math.max(10, g0[0]), 0.02, 20), rot, x: x0 + (n[2] - g0[2]) / this.f.w, y: y0 + (n[3] - g0[3]) / this.f.h })); }, end: no => (no ? d.cancel() : d.end('Size')) }; }
  /* pulls towards the middle and the borders */
  stick(P, nx, ny) {
    if (!pref.get('snap', true)) { this.lines = null; return [nx, ny]; } const f = this.f, near = 6, flat = Math.abs(P.rot % 180) < 0.5, L = [], bx = flat ? P.w / f.w / 2 : 0, by = flat ? P.h / f.h / 2 : 0; let sx = nx, sy = ny, hx, hy;
    for (const [v, at] of [[0, 0], ...(flat ? [[-0.5 + bx, -0.5], [0.5 - bx, 0.5]] : [])]) if (hx === undefined && Math.abs(nx - v) * f.w < near) { sx = v; hx = at; } for (const [v, at] of [[0, 0], ...(flat ? [[-0.5 + by, -0.5], [0.5 - by, 0.5]] : [])]) if (hy === undefined && Math.abs(ny - v) * f.h < near) { sy = v; hy = at; }
    if (hx !== undefined) { const X = f.x + (0.5 + hx) * f.w; L.push([X, f.y, X, f.y + f.h]); } if (hy !== undefined) { const Y = f.y + (0.5 + hy) * f.h; L.push([f.x, Y, f.x + f.w, Y]); } const k = hx + '|' + hy; if (k !== this.stuck) { this.stuck = k; if (L.length) vibrate(6); } this.lines = L; return [sx, sy];
  }
  move(e) {
    if (this.alone) { this.over.style.cursor = ''; return; } const [px, py] = this.at(e);
    if (!this.pts.has(e.pointerId)) { if (e.pointerType !== 'touch' && !this.grab) { const n = this.spots?.find(([, a, b]) => Math.hypot(px - a, py - b) < 11); this.over.style.cursor = n ? { size: 'nwse-resize', turn: 'grab', wrap: 'ew-resize', mw: 'ew-resize', mh: 'ns-resize', cw: 'ew-resize', ch: 'ns-resize' }[n[0]] : this.pick(px, py) ? 'move' : 'default'; } return; }
    this.pts.set(e.pointerId, [px, py]); if (this.drag) { this.drag.go(px, py, e); return; } const P = this.press; if (!P || P.id !== e.pointerId) return; if (Math.hypot(px - P.px, py - P.py) < (e.pointerType === 'touch' ? 7 : 3)) return;
    if (P.r) { if (!P.was) ed.select(P.r.c.id); const r = ed.row(P.r.c.id), B = r && this.place(r); if (B) { this.start('move', { r, P: B }, P.px, P.py); this.drag.go(px, py, e); } } this.press = null;
  }
  up(e, no) {
    this.pts.delete(e.pointerId); const D = this.drag; if (D) { if (D.pinch && this.pts.size) return; this.drag = null; this.busy = null; this.tipText = null; this.lines = null; D.end(no); this.pts.clear(); this.redraw(); return; }
    const P = this.press; this.press = null; if (!P || no) return; if (P.r) ed.select(P.was && this.phone ? null : P.r.c.id); else ed.select(null);
  }

  /* ---------- picking a colour, or a place, from the picture ---------- */
  /* id: a clip whose own colours are wanted, without anything that was done to it */
  sample(px, py, id) { const f = this.f, pl = this.player, bare = c => (c.id === id ? { ...c, key: undefined, filter: undefined, adj: undefined, hsl: undefined, curves: undefined, lut: undefined, fx: undefined, mask: undefined, style: undefined, cut: undefined, blend: 'normal' } : c), p = id ? { ...ed.p, main: ed.p.main.map(bare), items: ed.p.items.map(bare) } : ed.p; try { pl.comp.render(p, describe(p, pl.shown(ed.t)), pl.src); } catch { /* the picture as it is will do */ } const c = this.probe || (this.probe = new OffscreenCanvas(3, 3)), x = c.getContext('2d', { willReadFrequently: true }), W = this.pic.width, H = this.pic.height; x.drawImage(this.pic, (px - f.x) / f.w * W - 1, (py - f.y) / f.h * H - 1, 3, 3, 0, 0, 3, 3); const d = x.getImageData(0, 0, 3, 3).data; let r = 0, g = 0, b = 0; for (let i = 0; i < 36; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } if (id) pl.draw(); return hexOf(r / 9 / 255, g / 9 / 255, b / 9 / 255); }
  point(text) {
    this.quit?.(); this.player.pause(); const t = toast(text, { ms: 0, action: { text: 'Cancel', on: () => done(null) } }); this.over.style.cursor = 'crosshair'; this.mode = 'plain'; this.redraw(); let done; const p = new Promise(r => { done = v => { this.grab = this.quit = null; this.mode = null; this.over.style.cursor = ''; t.close(); this.redraw(); r(v); }; });
    this.quit = () => done(null);                          // when the screen is left, or something else is to be picked
    this.grab = (x, y) => { const f = this.f; if (x < f.x || y < f.y || x > f.x + f.w || y > f.y + f.h) return; done([x, y]); }; return p;
  }
  async eyedrop(id) { const p = await this.point('Tap the colour in the picture'); return p ? this.sample(...p, id) : null; }
  async spot(text) { const p = await this.point(text); return p ? [(p[0] - this.f.x) / this.f.w, (p[1] - this.f.y) / this.f.h] : null; }
}
