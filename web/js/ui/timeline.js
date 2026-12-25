/* The timeline. Drawn on a canvas; worked with a mouse, a pen or fingers. On a phone the playhead stays in the middle
   and the clips slide under it; on a big screen the playhead moves. */
import { clamp, fmtTime, rafThrottle } from '../core/util.js';
import { layout, groupOf, clipDur, laneCount, laneKey, srcAt, localAt, transDur, freeLane, frameT, volumeAt } from '../core/project.js';
import { ed, trimClip, isMain } from '../core/editor.js';
import { uncell } from '../core/cells.js';
import { lib, thumb, onThumb } from '../media/media.js';
import { peaksNow, onPeaks, PPS } from '../media/pcm.js';
import { SMAP, COVERS } from '../render/stickers.js';
import { FXMAP } from '../render/fx.js';
import { FMAP } from '../render/filters.js';
import { inkIcon } from './icons.js';
import { pref } from '../core/store.js';
import { vibrate, el, btn, track } from './dom.js';

export const INK = { video: '#46484c', image: '#46484c', color: '#46484c', text: '#b0603f', sticker: '#a3578a', fx: '#6f62bf', filter: '#35818d', adjust: '#5d8649', audio: '#2a7058' };
const RULER = 24, STEPS = [0.1, 0.25, 0.5, 1, 2, 4, 8, 15, 30, 60, 120, 300];
const SEL = '#6cb2ff', AMBER = '#ffb454';

export class Timeline {
  constructor(host, { phone, player, act }) {
    Object.assign(this, { host, phone, player, act });
    this.cv = el('canvas', { class: 'tlc', 'aria-label': 'Timeline' }); this.x = this.cv.getContext('2d', { alpha: false });
    this.headBox = phone ? null : el('div', { class: 'tlh' }); this.head = phone ? 0 : 88; host.append(...[this.cv, this.headBox].filter(Boolean));
    if (phone) host.append(this.addBtn = btn({ icon: 'plus', tip: 'Add videos and photos', cls: 'tladd', on: () => act.add() }));
    this.pps = pref.get('pps', 60); this.t0 = 0; this.shift = 0; this.pts = new Map(); this.redraw = rafThrottle(() => this.draw());
    this.off = [ed.on('change select', () => this.redraw()), ed.on('open', () => { this.t0 = -10 / this.pps; this.anchor = undefined; this.sig = null; this.redraw(); }), ed.on('time', how => { this.follow(how); this.redraw(); })];
    onThumb.add(this.redraw); onPeaks.add(this.redraw); this.off.push(() => { onThumb.delete(this.redraw); onPeaks.delete(this.redraw); });
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(host);
    const c = this.cv; c.addEventListener('pointerdown', e => this.down(e)); c.addEventListener('pointermove', e => this.move(e)); c.addEventListener('pointerup', e => this.up(e)); c.addEventListener('pointercancel', e => this.up(e, true)); c.addEventListener('pointerleave', () => { this.hot = null; this.redraw(); });
    c.addEventListener('wheel', e => this.wheel(e), { passive: false }); c.addEventListener('dblclick', e => { const h = this.hit(...this.at(e)); if (h.kind === 'clip') act.open(h.r.c.id); });
    c.addEventListener('contextmenu', e => { e.preventDefault(); if (this.phone || this.drag) return; const [px, py] = this.at(e), h = { ...this.hit(px, py), t: Math.max(0, this.T(Math.max(px, this.head))) }; if (h.r && !ed.sel.has(h.r.c.id)) ed.select(h.r.c.id); act.context({ x: e.clientX, y: e.clientY }, h); });
    this.size();
  }
  destroy() { this.off.forEach(f => f()); this.ro.disconnect(); this.host.replaceChildren(); }
  size() { const r = this.host.getBoundingClientRect(); if (!r.width || !r.height) return; this.w = r.width; this.h = r.height; const d = this.dpr = Math.min(3, devicePixelRatio || 1); this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d); this.cv.style.width = r.width + 'px'; this.cv.style.height = r.height + 'px'; this.draw(); }

  /* ---------- places ---------- */
  get left() { return this.phone ? ed.t + this.shift - this.w / 2 / this.pps : this.t0; }
  X(t) { return this.head + (t - this.left) * this.pps; }
  T(px) { return this.left + (px - this.head) / this.pps; }
  at(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  get span() { return (this.w - this.head) / this.pps; }
  layoutRows() {
    const p = ed.p, H = this.phone ? { v: 32, m: 54, a: 36 } : { v: 34, m: 66, a: 44 }, gap = 4, R = []; let y = 0;
    for (let l = laneCount(p, 'v') - 1; l >= 0; l--) { R.push({ key: 'v' + l, g: 'v', lane: l, y, h: H.v }); y += H.v + gap; }
    const m = { key: 'main', g: 'm', y, h: H.m }; R.push(m); y += H.m + gap;
    for (let l = 0; l < laneCount(p, 'a'); l++) { R.push({ key: 'a' + l, g: 'a', lane: l, y, h: H.a }); y += H.a + gap; }
    this.R = R; this.M = m; this.tall = y;
    // the main track keeps its place on the screen when lanes come and go
    const top = RULER + 8, room = this.h - top - 10, lo = Math.min(top + m.y, top + room - (y - m.y)), hi = Math.max(top + m.y, top + room - (y - m.y));
    this.anchor = clamp(this.anchor ?? (y < room ? top + m.y + Math.min(40, (room - y) * 0.4) : top + m.y), lo, hi); this.range = [lo, hi];
  }
  Y(row) { return row.y - this.M.y + this.anchor; }
  rowOf(c) { return isMain(ed.p, c.id) ? this.M : this.R.find(r => r.key === laneKey(c)); }
  follow(how) {
    if (this.phone || this.drag) return; const x = this.X(ed.t), W = this.w;
    if (how === 'play') { if (x > W - 40) this.t0 = ed.t - this.span * 0.06; else if (x < this.head) this.t0 = ed.t - this.span * 0.1; }
    else if (x < this.head || x > W - 12) this.scrollTo(ed.t - this.span * (x < this.head ? 0.2 : 0.75));
  }
  scrollTo(t) { this.t0 = clamp(t, -10 / this.pps, Math.max(-10 / this.pps, ed.total + 60 / this.pps - this.span * 0.4)); this.redraw(); }
  zoom(k, px = null) {
    const p0 = this.pps, at = px ?? (this.phone ? this.w / 2 : this.X(ed.t) > this.head && this.X(ed.t) < this.w ? this.X(ed.t) : this.w / 2), t = this.T(at);
    this.pps = clamp(p0 * k, Math.max(0.15, Math.min(8, (this.w - this.head) * 0.5 / Math.max(1, ed.total))), 900); pref.set('pps', this.pps);
    if (!this.phone) this.scrollTo(t - (at - this.head) / this.pps); this.redraw(); this.act.zoomed?.(this.pps);
  }
  fit() { this.pps = clamp((this.w - this.head - 60) / Math.max(0.5, ed.total), 0.15, 300); this.t0 = -10 / this.pps; pref.set('pps', this.pps); this.redraw(); this.act.zoomed?.(this.pps); }

  /* ---------- drawing ---------- */
  draw() {
    const p = ed.p; if (!p || !this.w) return; const x = this.x, W = this.w, H = this.h, hd = this.head;
    this.layoutRows(); const L = layout(p); this.L = L;
    x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); x.fillStyle = '#161617'; x.fillRect(0, 0, W, H);
    x.save(); x.beginPath(); x.rect(hd, RULER, W - hd, H - RULER); x.clip();
    for (const r of this.R) { x.fillStyle = r.g === 'm' ? '#202022' : '#1b1b1c'; x.fillRect(hd, this.Y(r), W - hd, r.h); }
    if (!L.main.length) { const y = this.Y(this.M), X = Math.max(this.X(0), hd + 8), w = Math.min(230, W - X - 10); x.strokeStyle = '#4a4a4d'; x.setLineDash([5, 4]); x.lineWidth = 1; x.beginPath(); x.roundRect(X + 0.5, y + 3.5, w, this.M.h - 7, 6); x.stroke(); x.setLineDash([]); inkIcon(x, 'plus', X + 20, y + this.M.h / 2, 16, '#b9b5ad'); this.label('Add videos and photos', X + 34, y + this.M.h / 2 + 4, '#b9b5ad', 12); this.blank = [X, y, w, this.M.h]; } else this.blank = null;
    for (const r of L.main) this.clip(r, this.M);
    for (const r of L.items) { const row = this.R.find(q => q.key === laneKey(r.c)); if (row) this.clip(r, row); }
    this.cuts(L); for (const r of ed.chosen) this.grips(r);
    if (this.ghost) this.drawGhost();
    if (this.box) { const [a, b, c, d] = this.box; x.fillStyle = 'rgba(108,178,255,.14)'; x.strokeStyle = SEL; x.lineWidth = 1; x.fillRect(a, b, c - a, d - b); x.strokeRect(a + 0.5, b + 0.5, c - a, d - b); }
    x.restore();
    this.ruler(p, L);
    if (this.snapT !== undefined && this.drag) { const X = Math.round(this.X(this.snapT)) + 0.5; x.strokeStyle = AMBER; x.lineWidth = 1; x.setLineDash([3, 3]); x.beginPath(); x.moveTo(X, RULER); x.lineTo(X, H); x.stroke(); x.setLineDash([]); }
    this.playhead(); if (this.tip) this.bubble(this.tip);
    if (!this.phone) this.bar(L);
    if (this.headBox) this.heads(p); if (this.addBtn) { this.addBtn.style.top = this.Y(this.M) + this.M.h / 2 - 20 + 'px'; this.addBtn.hidden = !L.main.length; }
  }
  label(s, X, Y, color = '#f1efea', size = 11, max = 1e9, bold) { const x = this.x; x.font = `${bold ? 600 : 500} ${size}px "Segoe UI Variable Text","Segoe UI",Roboto,sans-serif`; x.fillStyle = color; x.textBaseline = 'alphabetic'; x.textAlign = 'left'; if (x.measureText(s).width > max) { while (s.length > 1 && x.measureText(s + '…').width > max) s = s.slice(0, -1); s += '…'; } if (max > 8) x.fillText(s, X, Y); return x.measureText(s).width; }
  bubble({ X, Y, text }) { const x = this.x; x.font = '600 12px "Segoe UI",Roboto,sans-serif'; const w = x.measureText(text).width + 14, a = clamp(X - w / 2, 4, this.w - w - 4), b = clamp(Y - 28, 2, this.h - 24); x.fillStyle = '#f1efea'; x.beginPath(); x.roundRect(a, b, w, 21, 5); x.fill(); x.fillStyle = '#161617'; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillText(text, a + 7, b + 15); }
  ruler(p, L) {
    const x = this.x, W = this.w, f = p.fps; x.fillStyle = '#1a1a1b'; x.fillRect(0, 0, W, RULER); x.save(); x.beginPath(); x.rect(this.head, 0, W, RULER); x.clip();
    const S = [1 / f, 2 / f, 5 / f, 10 / f, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600], step = S.find(s => s * this.pps >= (this.phone ? 62 : 74)) || 3600, sub = step >= 1 ? (step === 15 || step === 30 ? 3 : step === 2 || step === 10 || step === 120 ? 4 : 5) : Math.max(1, Math.min(5, Math.round(step * f)));
    const a = Math.max(0, Math.floor(this.T(this.head) / step)), b = this.T(W); x.fillStyle = '#8b8882'; x.font = '500 10.5px "Bahnschrift","Roboto Condensed","Segoe UI",sans-serif'; x.textBaseline = 'alphabetic'; x.textAlign = 'left';
    for (let i = a; i * step <= b; i++) { const X = Math.round(this.X(i * step)) + 0.5; x.fillStyle = '#8b8882'; x.fillText(step < 0.9 ? fmtTime(i * step + 1e-4, { frames: f }).replace(/^00:/, '') : fmtTime(i * step), X + 4, 12); x.fillStyle = '#4c4b49'; x.fillRect(X - 0.5, 6, 1, RULER - 6); for (let j = 1; j < sub; j++) x.fillRect(Math.round(this.X((i + j / sub) * step)), RULER - 5, 1, 5); }
    const end = this.X(L.total); if (end < W) { x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(Math.max(end, this.head), 0, W - end, RULER); }
    for (const m of p.markers) { const X = this.X(m.t); if (X < this.head - 8 || X > W + 8) continue; x.fillStyle = m.c || '#6fd39a'; x.beginPath(); x.moveTo(X - 5, 1); x.lineTo(X + 5, 1); x.lineTo(X + 5, 8); x.lineTo(X, 14); x.lineTo(X - 5, 8); x.fill(); }
    x.restore();
  }
  playhead() {
    const x = this.x, X = Math.round(this.phone ? this.w / 2 - this.shift * this.pps * 0 : this.X(ed.t)) + 0.5; if (X < this.head - 1 || X > this.w + 1) return;
    x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(X - 1.5, RULER - 4, 3, this.h); x.fillStyle = '#fdfbf6'; x.fillRect(X - 0.75, 6, 1.5, this.h);
    x.beginPath(); x.moveTo(X - 6, 2); x.lineTo(X + 6, 2); x.lineTo(X + 6, 11); x.lineTo(X, 18); x.lineTo(X - 6, 11); x.closePath(); x.fillStyle = AMBER; x.fill();
  }
  bar(L) { const x = this.x, full = Math.max(ed.total + this.span * 0.4, this.span), w = this.w - this.head - 8, a = clamp(this.t0 / full, 0, 1), k = clamp(this.span / full, 0.04, 1); this.barBox = null; if (k > 0.985) return; const X = this.head + 4 + a * w, B = this.barBox = [X, this.h - 8, Math.max(26, k * w), 5]; x.fillStyle = this.hot === 'bar' || this.drag?.bar ? '#8d8a84' : '#4b4a48'; x.beginPath(); x.roundRect(...B, 3); x.fill(); this.barK = full / w; }

  clip(r, row) {
    const x = this.x, c = r.c, X = this.X(r.start), w = Math.max(2, r.dur * this.pps - 1), y = this.Y(row), h = row.h; if (X > this.w || X + w < this.head || y > this.h || y + h < RULER) return;
    const sel = ed.sel.has(c.id), m = lib.get(c.media), hidden = ed.p.lanes[row.key]?.hide, sound = c.type === 'audio' || (c.type === 'video' && m?.rec.sound), L0 = Math.max(X, this.head), R0 = Math.min(X + w, this.w);
    x.save(); x.beginPath(); x.roundRect(X, y, w, h, Math.min(5, w / 2)); x.clip(); x.globalAlpha = this.ghost?.id === c.id ? 0.35 : hidden ? 0.4 : 1;
    x.fillStyle = c.type === 'color' ? c.color : INK[c.type] || '#444'; x.fillRect(L0 - 1, y, R0 - L0 + 2, h);
    const pic = m && c.type !== 'audio', wave = row.g === 'm' && sound && !c.mute && h > 50 ? 15 : 0;
    if (pic) { this.film(r, m, X, y, w, h - wave); if (wave) { x.fillStyle = '#23342e'; x.fillRect(L0, y + h - wave, R0 - L0, wave); this.wave(r, m, X, y + h - wave, w, wave, '#74b99d'); } }
    if (c.type === 'audio') { this.wave(r, m, X, y + 13, w, h - 14, '#8fd9bb'); if (c.beats) { x.fillStyle = AMBER; c.beats.forEach((b, i) => { if (b < c.in || b > c.out) return; const q = this.X(r.start + localAt(c, b)); if (q > L0 && q < R0) { x.beginPath(); x.arc(q, y + h - 4, (i - (c.beatOne || 0)) % 4 ? 1.6 : 2.6, 0, 7); x.fill(); } }); } }
    if (sound) { x.fillStyle = 'rgba(0,0,0,.42)'; for (const [f, dir] of [[c.fadeIn, 1], [c.fadeOut, -1]]) if (f > 0) { const a = dir > 0 ? X : X + w, b = a + dir * f * this.pps; x.beginPath(); x.moveTo(a, y); x.lineTo(b, y); x.quadraticCurveTo(a, y, a, y + h); x.fill(); } }
    if (c.vk?.length) { x.strokeStyle = '#fff'; x.lineWidth = 1.2; x.beginPath(); const at = lt => y + h - 4 - Math.min(1, volumeAt({ vk: c.vk }, lt, 1e9) / 2) * (h - 16); for (let q = L0; q <= R0; q += 3) x.lineTo(q, at((q - X) / this.pps)); x.stroke(); x.fillStyle = '#fff'; for (const k of c.vk) { x.beginPath(); x.arc(X + k.t * this.pps, at(k.t), 3, 0, 7); x.fill(); } }
    this.words(r, m, X, y, w, h, L0, R0, pic);
    x.restore();
    if (sel) { x.strokeStyle = SEL; x.lineWidth = 2; x.beginPath(); x.roundRect(X + 0.5, y + 0.5, Math.max(1, w - 1), h - 1, Math.min(5, w / 2)); x.stroke(); }
    if (c.kf?.length) for (const k of c.kf) { const q = X + k.t * this.pps; if (q < this.head - 5 || q > this.w + 5) continue; const now = sel && Math.abs(r.start + k.t - ed.t) < 0.55 / ed.p.fps, s = sel ? 5 : 3.5, yy = y + h - 7; x.fillStyle = now ? AMBER : '#fff'; x.strokeStyle = 'rgba(0,0,0,.6)'; x.lineWidth = 1; x.beginPath(); x.moveTo(q, yy - s); x.lineTo(q + s, yy); x.lineTo(q, yy + s); x.lineTo(q - s, yy); x.closePath(); x.fill(); x.stroke(); }
  }
  /* small pictures from the clip, side by side */
  film(r, m, X, y, w, h) {
    const x = this.x, c = r.c, tw = h * clamp(m.rec.w / m.rec.h, 0.45, 2.4), want = tw / this.pps * (r.dur ? Math.max(0.05, (c.out - c.in || r.dur) / r.dur) : 1), step = STEPS.find(s => s >= want * 0.7) || 300, a = Math.max(0, Math.floor((this.head - X) / tw)), b = Math.min(w, this.w - X);
    for (let i = a; i * tw < b; i++) { const s = srcAt(c, clamp((i + 0.5) * tw / this.pps, 0, r.dur)), pic = thumb(m, m.kind === 'video' ? s : 0, step); if (pic) x.drawImage(pic, X + i * tw, y, tw + 0.5, h); }
  }
  wave(r, m, X, y, w, h, color) {
    const pk = m && peaksNow(m); if (!pk) return; const x = this.x, c = r.c, a = Math.max(X, this.head), b = Math.min(X + w, this.w), k = c.mute ? 0.1 : Math.min(1.25, Math.sqrt(c.vk?.length ? 1 : c.vol ?? 1)); x.fillStyle = color; x.beginPath();
    for (let q = Math.floor(a - (a - X) % 2); q < b; q += 2) { let s = srcAt(c, (q - X) / this.pps) * PPS, e = srcAt(c, (q + 2 - X) / this.pps) * PPS; if (e < s) [s, e] = [e, s]; let v = 0; const st = Math.max(1, Math.floor((e - s) / 12)); for (let i = Math.max(0, Math.floor(s)); i <= e && i < pk.length; i += st) if (pk[i] > v) v = pk[i]; const g = Math.min(h, Math.max(0.6, v / 255 * h * k)); x.rect(q, y + h - g, 1.3, g); }
    x.fill();
  }
  words(r, m, X, y, w, h, L0, R0, pic) {
    const x = this.x, c = r.c, main = this.M === this.rowOf(c), room = R0 - L0 - 10; if (room < 14) return; let q = L0 + 6, by = y + (pic || c.type === 'audio' ? 12 : h / 2 + 4);
    const tag = (s, bg = 'rgba(10,10,11,.62)', col = '#f1efea') => { x.font = '600 10px "Segoe UI",Roboto,sans-serif'; const tw = x.measureText(s).width + 8; if (q + tw > R0 - 2) return; x.fillStyle = bg; x.beginPath(); x.roundRect(q - 2, y + 3, tw, 14, 3); x.fill(); x.fillStyle = col; x.fillText(s, q + 2, y + 13.5); q += tw + 3; };
    const sp = c.curve ? 'Curve' : (c.speed || 1) !== 1 ? +(c.speed).toFixed(2) + '×' : '';
    x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    if (pic || c.type === 'color') { tag(r.dur < 10 ? r.dur.toFixed(1) + 's' : fmtTime(r.dur)); if (sp) tag(sp, '#ffb454', '#1a1206'); if (c.rev) tag('Reversed'); if (c.mute) tag('Muted'); if (c.filter?.id) tag(FMAP.get(c.filter.id)?.name || 'Filter'); if (c.fx?.length) tag(FXMAP.get(c.fx[0].id)?.name || 'Effect'); if (c.cut?.on) tag('Cut out'); if (c.key) tag('Keyed'); return; }
    if (c.type === 'audio') { inkIcon(x, c.voiceover ? 'mic' : 'audio', q + 4, y + 8, 10, '#d7f5e8'); q += 13; const s = this.label((sp ? sp + '  ' : '') + (c.name || m?.name || 'Sound').replace(/\.[a-z0-9]{2,4}$/i, ''), q, by, '#e4f7ee', 10.5, R0 - q - 6); if (c.mute) this.label('  muted', q + s, by, '#a9cbbd', 10); return; }
    const ic = { text: 'text', sticker: 'sticker', fx: 'fx', filter: 'filter', adjust: 'adjust' }[c.type]; if (c.type === 'sticker' && c.st.kind === 'emoji') { x.font = '15px "Segoe UI Emoji","Noto Color Emoji",sans-serif'; x.fillStyle = '#fff'; x.fillText(c.st.e, q, by + 1); q += 23; } else { inkIcon(x, c.cap ? 'cc' : c.st?.kind === 'cover' ? COVERS[c.st.how][1] : ic, q + 7, y + h / 2, 14, 'rgba(255,255,255,.92)'); q += 19; }
    const n = c.type === 'text' ? c.text.replace(/\s+/g, ' ') : c.type === 'sticker' ? (c.st.kind === 'emoji' ? '' : c.st.kind === 'cover' ? COVERS[c.st.how][0] : SMAP.get(c.st.id)?.name) : c.type === 'fx' ? (c.fx || []).map(f => FXMAP.get(f.id)?.name).join(', ') : c.type === 'filter' ? FMAP.get(c.filter?.id)?.name || 'Filter' : 'Adjust'; if (n) this.label(n, q, by, '#fff', 11.5, R0 - q - 6);
  }
  cuts(L) {
    const x = this.x, y = this.Y(this.M) + this.M.h / 2; this.cutSpots = [];
    for (let i = 0; i < L.main.length - 1; i++) {
      const r = L.main[i], X = this.X(r.end), tr = r.c.trans, near = Math.min(r.dur, L.main[i + 1].dur) * this.pps; if (X < this.head - 14 || X > this.w + 14) continue;
      if (tr) { const d = transDur(r, L.main[i + 1]) * this.pps; x.fillStyle = 'rgba(255,180,84,.3)'; x.beginPath(); x.roundRect(X - d / 2, this.Y(this.M), d, this.M.h, 4); x.fill(); }
      if (near < 26 && !tr) continue; const hot = this.hot === 'cut' + i; if (!tr && !this.phone && !hot && near < 70) continue;
      const s = this.phone ? 11 : 10; x.fillStyle = tr ? AMBER : hot ? '#fff' : 'rgba(241,239,234,.92)'; x.beginPath(); x.roundRect(X - s - 0.5, y - s, s * 2, s * 2, 5); x.fill(); inkIcon(x, tr ? 'trans' : 'plus', X - 0.5, y, tr ? 14 : 12, '#1a1a1b'); this.cutSpots.push([X, y, i]);
    }
  }
  grips(r) {
    if (ed.sel.size > 1 || ed.locked(r.c)) return; const row = this.rowOf(r.c); if (!row) return; const x = this.x, y = this.Y(row), h = row.h, g = this.phone ? 14 : 8, a = this.X(r.start), b = this.X(r.end) - 1; x.fillStyle = SEL;
    for (const [q, rad] of [[a - g, [5, 0, 0, 5]], [b, [0, 5, 5, 0]]]) { x.beginPath(); x.roundRect(q, y, g, h, rad); x.fill(); x.save(); x.fillStyle = '#10233a'; x.fillRect(q + g / 2 - 0.75, y + h / 2 - 7, 1.5, 14); x.restore(); }
    if (!this.phone && (r.c.type === 'audio')) for (const [f, dir, o] of [[r.c.fadeIn || 0, 1, a], [r.c.fadeOut || 0, -1, b]]) { const q = o + dir * f * this.pps; x.fillStyle = '#fff'; x.strokeStyle = '#10233a'; x.lineWidth = 1.5; x.beginPath(); x.arc(q + dir * 5, y + 5, 4, 0, 7); x.fill(); x.stroke(); }
  }
  drawGhost() {
    const g = this.ghost, x = this.x; if (g.line !== undefined) { const X = this.X(g.line); x.fillStyle = AMBER; x.fillRect(X - 1.5, this.Y(this.M) - 5, 3, this.M.h + 10); x.beginPath(); x.arc(X, this.Y(this.M) - 6, 4, 0, 7); x.fill(); }
    if (g.rect) { const [t, d, row] = g.rect, y = row ? this.Y(row) : this.Y(this.R[0]) - 36, h = row ? row.h : 32; x.fillStyle = 'rgba(255,180,84,.28)'; x.strokeStyle = AMBER; x.lineWidth = 1.5; x.beginPath(); x.roundRect(this.X(t), y, Math.max(4, d * this.pps), h, 5); x.fill(); x.stroke(); }
    if (g.pic) { x.globalAlpha = 0.9; const s = 46; x.drawImage(g.pic, g.px - s / 2, g.py - s * 0.6, s, s * g.pic.height / g.pic.width); x.globalAlpha = 1; }
  }
  /* names and switches of the lanes, on big screens */
  heads(p) {
    const sig = JSON.stringify([this.R.map(r => [r.key, r.y]), p.lanes]);
    if (sig !== this.sig) {
      this.sig = sig; const flip = (k, n, what) => { const l = p.lanes[k] || (p.lanes[k] = {}), q = ed.p.lanes[k] || (ed.p.lanes[k] = l); q[n] = !q[n]; ed.commit(what); };
      this.headBox.replaceChildren(el('div', { class: 'rows' }, this.R.map(r => { const l = p.lanes[r.key] || {}, b = (n, on, off, tip) => btn({ icon: l[n] ? on : off, tip: l[n] ? tip[1] : tip[0], cls: 'tiny' + (l[n] ? ' lit' : ''), on: () => flip(r.key, n, tip[l[n] ? 1 : 0]) }); return el('div', { class: 'row', style: `top:${r.y}px;height:${r.h}px` }, r.g !== 'a' && b('hide', 'eyeoff', 'eye', ['Hide track', 'Show track']), r.g !== 'v' && b('mute', 'mute', 'volume', ['Mute track', 'Unmute track']), b('lock', 'lock', 'unlock', ['Lock track', 'Unlock track'])); })));
    }
    this.headBox.firstChild.style.transform = `translateY(${this.anchor - this.M.y - RULER}px)`;
  }

  /* ---------- what is under the pointer ---------- */
  hit(px, py, touch) {
    if (this.barBox && py > this.h - 11) return { kind: 'bar' };
    if (py < RULER) return { kind: 'ruler' };
    if (this.blank && px > this.blank[0] && px < this.blank[0] + this.blank[2] && py > this.blank[1] && py < this.blank[1] + this.blank[3]) return { kind: 'blank' };
    const L = layout(ed.p), inRow = r => r && py >= this.Y(r) - 2 && py < this.Y(r) + r.h + 2, g = this.phone ? 14 : 8, slack = touch ? 12 : 2;
    if (ed.sel.size === 1) { const r = ed.chosen[0], row = r && this.rowOf(r.c); if (r && inRow(row) && !ed.locked(r.c)) { const a = this.X(r.start), b = this.X(r.end); if (r.c.type === 'audio' && !touch && py < this.Y(row) + 12) { if (Math.abs(px - a - 5 - (r.c.fadeIn || 0) * this.pps) < 7) return { kind: 'fade', side: 'in', r }; if (Math.abs(px - b + 5 + (r.c.fadeOut || 0) * this.pps) < 7) return { kind: 'fade', side: 'out', r }; } if (px > a - g - slack && px < a + (touch ? 4 : 2)) return { kind: 'trim', side: 'l', r }; if (px > b - (touch ? 4 : 2) && px < b + g + slack) return { kind: 'trim', side: 'r', r }; } }
    for (const [X, y, i] of this.cutSpots || []) if (Math.abs(px - X) < 13 && Math.abs(py - y) < 14) return { kind: 'cut', i, id: L.main[i].c.id };
    const row = this.R.find(inRow); if (!row) return { kind: 'empty' };
    const t = this.T(px), list = row.g === 'm' ? L.main : L.items.filter(r => laneKey(r.c) === row.key), r = list.find(q => t >= q.start && t < q.end) || list.find(q => Math.abs(this.X((q.start + q.end) / 2) - px) < 5 && q.dur * this.pps < 10);
    if (!r) return { kind: 'empty', row };
    if (!touch && !ed.locked(r.c) && r.dur * this.pps > 26) { if (px - this.X(r.start) < 5) return { kind: 'trim', side: 'l', r }; if (this.X(r.end) - px < 6) return { kind: 'trim', side: 'r', r }; }
    return { kind: 'clip', r, row };
  }

  /* ---------- pointer ---------- */
  down(e) {
    if (e.button === 2 || !ed.p) return; const [px, py] = this.at(e), touch = e.pointerType === 'touch'; try { this.cv.setPointerCapture(e.pointerId); } catch { /* it is gone */ }
    this.pts.set(e.pointerId, [px, py]); cancelAnimationFrame(this.glide);
    if (this.pts.size === 2 && !this.drag?.d) { clearTimeout(this.hold); this.drag = null; const [a, b] = [...this.pts.values()]; this.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), pps: this.pps }; return; }
    if (this.pts.size > 1) return;
    const h = this.hit(px, py, touch); this.press = { h, px, py, x0: px, y0: py, touch, time: performance.now(), t: ed.t, anchor: this.anchor, add: e.ctrlKey || e.metaKey || e.shiftKey, alt: e.altKey, moved: false, id: e.pointerId }; this.vel = 0;
    if (this.player.playing && (h.kind !== 'clip' || touch)) { this.player.pause(); this.press.t = ed.t; this.press.stopped = true; }
    if (h.kind === 'bar') { this.drag = { bar: true, t0: this.t0 }; return; }
    if ((h.kind === 'ruler' && !this.phone) || e.button === 1) { this.drag = { scrub: true }; ed.seek(this.T(px)); return; }
    if (h.kind === 'trim') this.startTrim(h, px); else if (h.kind === 'fade') this.startFade(h, px);
    else if (h.kind === 'clip' && touch) this.hold = setTimeout(() => { if (this.press && !this.press.moved && !ed.locked(h.r.c)) { vibrate(12); if (!ed.sel.has(h.r.c.id)) ed.select(h.r.c.id); this.startMove(h, px, py); } }, 300);
  }
  move(e) {
    const [px, py] = this.at(e), P = this.press;
    if (!this.pts.has(e.pointerId)) { this.hover(px, py, e); return; }
    this.pts.set(e.pointerId, [px, py]);
    if (this.pinch) { if (this.pts.size < 2) return; const [a, b] = [...this.pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); this.zoom(this.pinch.pps * d / Math.max(20, this.pinch.d) / this.pps, this.phone ? null : (a[0] + b[0]) / 2); return; }
    if (!P || e.pointerId !== P.id) return;
    const dx = px - P.px, dy = py - P.py; if (!P.moved && Math.hypot(px - P.x0, py - P.y0) > (P.touch ? 7 : 4)) P.moved = true;
    P.px = px; P.py = py;
    if (this.drag) { this.last = [px, py]; this.dragTo(px, py); return; }
    if (!P.moved) return; clearTimeout(this.hold);
    if (P.touch || this.phone && P.h.kind !== 'clip') { this.pan(dx, dy); const now = performance.now(); this.vel = this.vel * 0.6 + dx / Math.max(1, now - (this.moveAt || now - 16)) * 0.4; this.moveAt = now; return; }
    if (P.h.kind === 'clip' && !ed.locked(P.h.r.c)) { if (!ed.sel.has(P.h.r.c.id)) ed.select(P.h.r.c.id); if (P.alt) { const s0 = P.h.r.start; ed.duplicate(); const r = ed.one; if (r) { P.x0 += (r.start - s0) * this.pps; P.h = { ...P.h, r }; } } this.startMove(P.h, P.x0, P.y0); this.dragTo(px, py); return; }
    this.drag = { marquee: true, x0: P.x0, y0: P.y0, keep: P.add ? [...ed.sel] : [] };
  }
  pan(dx, dy) { if (this.phone) ed.seek(ed.t - dx / this.pps, 'raw'); else this.scrollTo(this.t0 - dx / this.pps); if (this.range[1] - this.range[0] > 1 && Math.abs(dy) > 0) this.anchor = clamp(this.anchor + dy, ...this.range); this.redraw(); }
  up(e, cancelled) {
    clearTimeout(this.hold); this.pts.delete(e.pointerId); if (this.pinch) { if (!this.pts.size) this.pinch = null; this.press = null; return; }
    const P = this.press; if (!P || e.pointerId !== P.id) return; this.press = null; cancelAnimationFrame(this.edge); this.edge = 0;
    const D = this.drag; this.drag = null; this.snapT = undefined; this.tip = null;
    if (D) { if (D.end) D.end(cancelled); this.box = null; this.ghost = null; this.redraw(); return; }
    if (cancelled) return;
    if (P.moved) { if (P.touch || this.phone) this.coast(); if (this.phone) ed.seek(ed.t); return; }
    const h = P.h;
    if (h.kind === 'blank') this.act.add();
    else if (h.kind === 'cut') { ed.select(null); this.act.cut(h.id); }
    else if (h.kind === 'clip') { if (P.add) ed.select(h.r.c.id, true); else if (this.phone && ed.sel.has(h.r.c.id) && ed.sel.size === 1) ed.select(null); else ed.select(h.r.c.id); }
    else if (h.kind === 'ruler') ed.seek(this.T(P.x0));
    else { ed.select(null); if (!this.phone) ed.seek(this.T(P.x0)); }
  }
  coast() { let v = this.vel * 16; const f = () => { v *= 0.94; if (Math.abs(v) < 0.3 || this.press) { if (this.phone && !this.press) ed.seek(ed.t); return; } this.pan(v, 0); this.glide = requestAnimationFrame(f); }; if (performance.now() - (this.moveAt || 0) < 60) f(); this.moveAt = 0; }
  hover(px, py, e) {
    if (e.pointerType === 'touch' || !ed.p) return; const h = this.hit(px, py), hot = h.kind === 'cut' ? 'cut' + h.i : h.kind; if (hot !== this.hot) { this.hot = hot; this.redraw(); }
    this.cv.style.cursor = h.kind === 'trim' ? 'ew-resize' : h.kind === 'fade' ? 'ew-resize' : h.kind === 'clip' ? (ed.locked(h.r.c) ? 'not-allowed' : 'default') : h.kind === 'cut' || h.kind === 'blank' ? 'pointer' : 'default';
  }
  wheel(e) {
    e.preventDefault(); if (!ed.p) return; const [px] = this.at(e), k = e.deltaMode === 1 ? 28 : 1, dx = e.deltaX * k, dy = e.deltaY * k;
    if (e.ctrlKey || e.metaKey) { this.zoom(Math.exp(-dy * (Math.abs(dy) < 40 ? 0.01 : 0.0022)), px); return; }
    if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) { const d = (dx || dy) / this.pps; this.phone ? ed.seek(ed.t + d) : this.scrollTo(this.t0 + d); return; }
    if (this.range[1] - this.range[0] > 1 && this.tall > this.h - RULER - 18) { this.anchor = clamp(this.anchor - dy * 0.5, ...this.range); this.redraw(); } else this.phone ? ed.seek(ed.t + dy / this.pps) : this.scrollTo(this.t0 + dy / this.pps);
  }

  /* ---------- drags ---------- */
  snaps(skip, main) {
    const L = layout(ed.p), S = [0, ed.t, ...ed.p.markers.map(m => m.t)]; if (!pref.get('snap', true)) return [];
    if (!main) for (const r of L.main) S.push(r.start, r.end);
    for (const r of L.items) { if (skip.has(r.c.id)) continue; S.push(r.start, r.end); if (r.c.beats) for (const b of r.c.beats) if (b >= r.c.in && b <= r.c.out) S.push(r.start + localAt(r.c, b)); }
    return S;
  }
  /* the nearest place worth stopping at, for one or more edges; gives how far to move */
  stick(S, edges) { let best = (this.phone ? 9 : 7) / this.pps, d = 0, at; for (const e of edges) for (const s of S) if (Math.abs(s - e) < best) { best = Math.abs(s - e); d = s - e; at = s; } if (at !== undefined && at !== this.snapT) vibrate(6); this.snapT = at; return d; }
  offset(o) { if (this.phone) this.shift = o; else this.t0 = this.drag.t00 + o; }
  dragTo(px, py) {
    const D = this.drag; if (D.bar) { this.scrollTo(D.t0 + (px - this.press.x0) * this.barK); return; }
    if (D.scrub) { ed.seek(this.T(clamp(px, this.head, this.w))); this.edges(px, py); return; }
    if (D.marquee) { const b = this.box = [Math.min(D.x0, px), Math.min(D.y0, py), Math.max(D.x0, px), Math.max(D.y0, py)], t0 = this.T(b[0]), t1 = this.T(b[2]), hit = []; for (const row of this.R) { if (this.Y(row) > b[3] || this.Y(row) + row.h < b[1]) continue; for (const r of row.g === 'm' ? this.L.main : this.L.items.filter(q => laneKey(q.c) === row.key)) if (r.start < t1 && r.end > t0) hit.push(r.c.id); } ed.select([...new Set([...D.keep, ...hit])]); this.redraw(); return; }
    D.go?.(px, py); this.edges(px, py);
  }
  /* near the left or right border the timeline keeps moving */
  edges(px, py) {
    const m = 34, x0 = this.press?.x0 ?? px, v = px < this.head + m && px < x0 ? (px - this.head - m) / m : px > this.w - m && px > x0 ? (px - this.w + m) / m : 0, D = this.drag, atStart = () => (this.phone ? ed.t + this.shift <= 0 : this.t0 <= -10 / this.pps + 1e-6); D.v = clamp(v, -1.6, 1.6); if (D.v < 0 && atStart()) D.v = 0; if (!D.v || this.edge || D.scrub && this.phone) return;
    const f = () => { if (!this.drag || !this.drag.v || this.drag.v < 0 && atStart()) { this.edge = 0; return; } const s = this.drag.v * 9 / this.pps; if (this.drag.scrub) { this.scrollTo(this.t0 + s); ed.seek(this.T(clamp(this.last?.[0] ?? px, this.head, this.w))); } else { this.drag.pan = (this.drag.pan || 0) + s; this.drag.go?.(...(this.last || [px, py])); } this.edge = requestAnimationFrame(f); }; this.edge = requestAnimationFrame(f);
  }
  startTrim(h, x0) {
    const id = h.r.c.id, side = h.side; if (!ed.sel.has(id) || ed.sel.size > 1) ed.select(id);
    const r0 = ed.row(id), main = isMain(ed.p, id), d = ed.begin(), S = this.snaps(new Set([id]), main), edge = side === 'l' ? r0.start : r0.end, fps = ed.p.fps, D = this.drag = { d, t00: this.t0, pan: 0 };
    D.go = px => {
      let t = edge + (px - x0) / this.pps + D.pan; t += this.stick(S, [t]); t = r0.start + (side === 'l' ? frameT(ed.p, t - r0.start) : Math.max(1 / fps, frameT(ed.p, t - r0.start)));
      const cut = d.apply(p => ed.rippled(() => trimClip(p, layout(p).byId.get(id), side, t, main))), r = ed.row(id);
      this.offset(D.pan - (main && side === 'l' ? cut : 0)); this.player.look(side === 'l' ? r.start : Math.max(r.start, r.end - 1 / fps));
      const row = this.rowOf(r.c); this.tip = { X: this.X(side === 'l' ? r.start : r.end), Y: this.Y(row), text: r.dur < 60 ? r.dur.toFixed(2) + ' s' : fmtTime(r.dur, { tenths: true }) }; this.redraw();
    };
    D.end = no => { const s = this.shift; this.shift = 0; this.player.look(null); if (no) { d.cancel(); return; } if (this.phone && s) ed.t = clamp(ed.t + s, 0, ed.total); d.end('Trim'); if (this.phone) ed.seek(ed.t); };
  }
  startFade(h, x0) { const id = h.r.c.id, k = h.side === 'in' ? 'fadeIn' : 'fadeOut', v0 = h.r.c[k] || 0, d = ed.begin(), D = this.drag = { d, t00: this.t0, pan: 0 }; D.go = px => { const v = clamp(v0 + (px - x0) / this.pps * (h.side === 'in' ? 1 : -1), 0, h.r.dur * 0.9); d.apply(() => { ed.clip(id)[k] = v < 0.04 ? 0 : v; }); this.tip = { X: px, Y: this.Y(this.rowOf(h.r.c)), text: v.toFixed(1) + ' s' }; }; D.end = no => (no ? d.cancel() : d.end('Fade')); }
  startMove(h, x0, y0) {
    const id = h.r.c.id; if (isMain(ed.p, id)) { this.startOrder(h, x0); return; }
    const L = layout(ed.p), mine = [...ed.sel].map(i => L.byId.get(i)).filter(r => r && L.items.includes(r) && !ed.locked(r.c)), set = new Set(mine.map(r => r.c.id)), S = this.snaps(set), d = ed.begin(), rows = this.R.map(r => ({ ...r, top: this.Y(r) })), g = groupOf(h.r.c), nv = laneCount(ed.p, 'v'), na = laneCount(ed.p, 'a'), from = Math.min(...mine.map(r => r.start)), mainOk = mine.length === 1 && h.r.c.media && g === 'v', D = this.drag = { d, t00: this.t0, pan: 0 };
    const laneAt = py => { const row = rows.find(r => py >= r.top - 2 && py < r.top + r.h + 2); if (g === 'v') { if (row?.g === 'v') return row.lane; return !row && py < rows[0].top ? nv : 0; } if (row?.g === 'a') return row.lane; return py > rows[rows.length - 1].top + rows[rows.length - 1].h ? na : 0; };
    D.go = (px, py) => {
      this.offset(D.pan); let dt = Math.max(-from, (px - x0) / this.pps + D.pan); dt += this.stick(S, mine.flatMap(r => [r.start + dt, r.end + dt])); dt = Math.max(-from, dt);
      const m = rows.find(r => r.g === 'm'), over = mainOk && py > m.top + 6 && py < m.top + m.h - 6; D.main = null;
      if (over) { const L0 = layout(ed.p); let i = 0; for (const r of L0.main) if (this.T(px) > (r.start + r.end) / 2) i = r.i + 1; D.main = i; this.ghost = { id, line: i ? L0.main[i - 1].end : 0 }; } else this.ghost = null;
      const dl = laneAt(py) - (h.r.c.lane || 0);
      d.apply(p => { for (const r of mine) { const c = p.items.find(q => q.id === r.c.id); c.start = frameT(p, r.start + dt); c.lane = -1; } for (const r of mine) { const c = p.items.find(q => q.id === r.c.id), l = Math.max(0, (r.c.lane || 0) + dl); c.lane = freeLane(p, groupOf(c), c.start, clipDur(c), c, l); } });
      this.tip = { X: this.X(h.r.start + dt), Y: py - 14, text: fmtTime(Math.max(0, h.r.start + dt), { tenths: true }) };
    };
    D.end = no => { const s = this.shift; this.shift = 0; if (no) { d.cancel(); return; } if (D.main != null) { const i = D.main; d.cancel(); const c = ed.clip(id); ed.rippled(p => { p.items = p.items.filter(q => q !== c); delete c.start; delete c.lane; delete c.kf; delete c.path; if (c.cell) uncell(c); Object.assign(c, { x: 0, y: 0, scale: 1, rot: 0 }); p.main.splice(i, 0, c); }); ed.commit('Move to main track'); } else d.end('Move'); if (this.phone && s) ed.seek(clamp(ed.t + s, 0, ed.total)); };
  }
  startOrder(h, x0) {
    const id = h.r.c.id, m = lib.get(h.r.c.media), grab = this.T(x0) - h.r.start, D = this.drag = { d: true, t00: this.t0, pan: 0 }, pic = m ? thumb(m, h.r.c.in || 0, 1) : null; ed.select(id);
    D.go = (px, py) => {
      this.offset(D.pan); const L = layout(ed.p), over = L.main.length > 1 && py < this.Y(this.M) - 4 && py > RULER, t = this.T(px); D.to = null; D.over = null;
      if (over) { const row = this.R.find(r => r.g === 'v' && py >= this.Y(r) - 2 && py < this.Y(r) + r.h + 2), s = Math.max(0, frameT(ed.p, t - grab)); D.over = [s, row && ed.isFree('v', row.lane, s, h.r.dur) ? row.lane : undefined]; this.ghost = { id, rect: [s, h.r.dur, row], pic, px, py }; }
      else { let i = 0; for (const r of L.main) if (t > (r.start + r.end) / 2) i = r.i + 1; D.to = i; this.ghost = { id, line: i ? L.main[i - 1].end : 0, pic, px, py }; }
      this.redraw();
    };
    D.end = no => { const s = this.shift; this.shift = 0; this.ghost = null; if (this.phone && s) ed.t = clamp(ed.t + s, 0, ed.total); if (no) return; const i = ed.p.main.findIndex(c => c.id === id); if (D.over) { const c = ed.clip(id); ed.rippled(p => { p.main = p.main.filter(q => q !== c); }); delete c.trans; ed.put(c, D.over[0], D.over[1]); ed.commit('Move to overlay'); } else if (D.to != null && D.to !== i && D.to !== i + 1) { ed.reorder(id, D.to); ed.commit('Move clip'); } };
  }

  /* ---------- things dragged in from elsewhere ---------- */
  /* kinds: 'v' for pictures, 'a' for sound, 'x' for text, stickers and effects */
  dropAt(cx, cy, kind, dur = 3) {
    const r = this.cv.getBoundingClientRect(), px = cx - r.left, py = cy - r.top; if (px < this.head || py < 0 || px > this.w || py > this.h) { this.ghost = null; this.redraw(); return null; }
    const L = layout(ed.p), t = Math.max(0, frameT(ed.p, this.T(px))), row = this.R.find(q => py >= this.Y(q) - 3 && py < this.Y(q) + q.h + 3); let out;
    if (kind === 'v' && (!L.main.length || !row && py > this.Y(this.M) || row?.g === 'm' || row?.g === 'a')) { let i = 0; for (const q of L.main) if (this.T(px) > (q.start + q.end) / 2) i = q.i + 1; out = { how: 'main', index: i }; this.ghost = { line: i ? L.main[i - 1].end : 0 }; }
    else if (kind === 'a') { const lane = row?.g === 'a' ? row.lane : undefined; out = { how: 'auto', at: t, lane }; this.ghost = { rect: [t, dur, row?.g === 'a' ? row : { y: this.tall, h: 34 }] }; }
    else { const lane = row?.g === 'v' ? row.lane : undefined; out = { how: 'over', at: t, lane }; this.ghost = { rect: [t, dur, row?.g === 'v' ? row : null] }; }
    this.redraw(); return out;
  }
  dropEnd() { this.ghost = null; this.redraw(); }
}
export { track };
