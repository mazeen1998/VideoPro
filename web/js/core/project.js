/* The shape of a project, and the sums that turn it into a moment on screen.

   project = { v, id, name, w, h, fps, bg, main: [clip], items: [item], markers, lanes, master, ripple }
   main   clips that follow one another with no gaps; a clip's start is worked out from the ones before it
   items  everything else: overlays, text, stickers, effects, filters (group 'v') and sound (group 'a'); each has a
          start and a lane. Higher lanes are on top, and an effect changes everything under its lane.

   Times are in seconds. x and y are measured from the middle of the canvas as a share of its width and height. */
import { uid, clamp, lerp, EASE, lastAtOrBelow } from './util.js';

export const RATIOS = [
  ['9:16', 9, 16, 'TikTok, Reels, Shorts'], ['16:9', 16, 9, 'YouTube'], ['1:1', 1, 1, 'Instagram post'], ['4:5', 4, 5, 'Instagram portrait'],
  ['3:4', 3, 4, 'Portrait'], ['4:3', 4, 3, 'Classic TV'], ['2:3', 2, 3, 'Pinterest'], ['3:2', 3, 2, 'Photo'], ['21:9', 21, 9, 'Cinema'], ['2.35:1', 2.35, 1, 'Widescreen film'], ['1.91:1', 1.91, 1, 'Facebook link']
];
/* canvas size for a ratio: the short side is 1080 */
export function sizeFor(rw, rh, short = 1080) {
  const k = short / Math.min(rw, rh), even = v => Math.round(v * k / 2) * 2;
  return [even(rw), even(rh)];
}

export function newProject({ name = 'Untitled', w = 1080, h = 1920, fps = 30 } = {}) {
  const now = Date.now();
  return { v: 1, id: uid(), name, w, h, fps, auto: true, bg: { type: 'color', color: '#000000', k: 0.5 }, main: [], items: [], markers: [], lanes: {}, master: { vol: 1 }, ripple: true, created: now, updated: now };
}

const POSE = { x: 0, y: 0, scale: 1, rot: 0, op: 1 };
export const VISUAL = new Set(['video', 'image', 'color', 'text', 'sticker']);
export const LAYERFX = new Set(['fx', 'filter', 'adjust']);
export const TIMED = new Set(['video', 'audio']);
export const groupOf = i => (i.type === 'audio' ? 'a' : 'v');

export function newClip(type, over = {}) {
  const c = { id: uid(), type };
  if (VISUAL.has(type)) Object.assign(c, POSE, { blend: 'normal' });
  if (type === 'video') Object.assign(c, { in: 0, out: 0, speed: 1, pitch: true, vol: 1 });
  else if (type === 'audio') Object.assign(c, { in: 0, out: 0, speed: 1, pitch: true, vol: 1, fadeIn: 0, fadeOut: 0 });
  else c.dur = 3;
  return Object.assign(c, over);
}

/* ---------- speed ---------- */
export const SPEED_MIN = 0.1, SPEED_MAX = 100;
const N = 240, curveCache = new WeakMap();
/* a speed curve is a list of [place in the source 0..1, speed]. Speeds are blended smoothly between points. */
export function speedAt(curve, s) {
  let i = 0;
  while (i < curve.length - 2 && s > curve[i + 1][0]) i++;
  const [x0, y0] = curve[i], [x1, y1] = curve[i + 1] || curve[i];
  let k = x1 > x0 ? clamp((s - x0) / (x1 - x0), 0, 1) : 0;
  k = k * k * (3 - 2 * k);
  return Math.exp(lerp(Math.log(y0), Math.log(y1), k));
}
/* A clip can use just a stretch of its curve (cr = [from, to]), so cutting or trimming keeps every moment at the speed
   it had. The table holds the time taken to reach each of N+1 even steps through the source, for one second of source. */
const span01 = c => c.cr || [0, 1];
function curveTable(c) {
  const [a, b] = span01(c), k = a + "_" + b;
  let m = curveCache.get(c.curve);
  if (!m) curveCache.set(c.curve, m = new Map());
  let t = m.get(k);
  if (!t) {
    t = new Float64Array(N + 1);
    for (let i = 0; i < N; i++) t[i + 1] = t[i] + 1 / N / speedAt(c.curve, a + (b - a) * (i + 0.5) / N);
    m.set(k, t);
  }
  return t;
}
export const edgeSpeed = (c, end) => (c.curve ? speedAt(c.curve, span01(c)[end ? 1 : 0]) : c.speed || 1);
export const averageSpeed = c => (c.curve ? 1 / curveTable(c)[N] : c.speed || 1);
/* sets new ends for a clip, keeping its speed curve attached to the same pictures */
export function setEnds(c, a, b) {
  if (c.curve) { const [p, q] = span01(c), k = (q - p) / (c.out - c.in), f = c.rev ? [c.out - b, c.out - a] : [a - c.in, b - c.in]; c.cr = [p + f[0] * k, p + f[1] * k]; }
  c.in = a; c.out = b;
}

export const clipDur = c => (TIMED.has(c.type) ? Math.max(0.02, (c.out - c.in) / averageSpeed(c)) : c.dur);

/* source time for a moment inside the clip; before the start and after the end it carries on at the edge speed */
export function srcAt(c, lt) {
  if (!TIMED.has(c.type)) return lt + (c.off || 0);          // off: how far into a moving picture a cut piece begins
  const span = c.out - c.in, d = clipDur(c);
  let s;
  if (!c.curve) s = lt * (c.speed || 1);
  else if (lt <= 0) s = lt * edgeSpeed(c, 0);
  else if (lt >= d) s = span + (lt - d) * edgeSpeed(c, 1);
  else {
    const T = curveTable(c), want = lt / span, i = clamp(lastAtOrBelow(T, want), 0, N - 1);
    s = (i + (want - T[i]) / (T[i + 1] - T[i])) / N * span;
  }
  return c.rev ? c.out - s : c.in + s;
}
/* the moment inside the clip that shows a source time */
export function localAt(c, src) {
  if (!TIMED.has(c.type)) return src - (c.off || 0);
  const span = c.out - c.in, s = c.rev ? c.out - src : src - c.in;
  if (!c.curve) return s / (c.speed || 1);
  if (s <= 0) return s / edgeSpeed(c, 0);
  if (s >= span) return clipDur(c) + (s - span) / edgeSpeed(c, 1);
  const T = curveTable(c), f = s / span * N, i = Math.min(N - 1, Math.floor(f));
  return (T[i] + (T[i + 1] - T[i]) * (f - i)) * span;
}

/* ---------- where everything sits ---------- */
const layouts = new WeakMap();
export const changed = p => layouts.delete(p);
export function layout(p) {
  let L = layouts.get(p);
  if (L) return L;
  let t = 0;
  const main = p.main.map((c, i) => { const dur = clipDur(c), r = { c, i, start: t, dur, end: t + dur }; t = r.end; return r; });
  const items = p.items.map(c => { const dur = clipDur(c); return { c, start: c.start, dur, end: c.start + dur }; });
  let end = t;
  for (const r of items) if (groupOf(r.c) === 'v') end = Math.max(end, r.end);
  if (!end) for (const r of items) end = Math.max(end, r.end);
  const byId = new Map();
  for (const r of main) byId.set(r.c.id, r);
  for (const r of items) byId.set(r.c.id, r);
  L = { main, items, mainEnd: t, total: end, byId };
  layouts.set(p, L);
  return L;
}
export const find = (p, id) => layout(p).byId.get(id);
export const mainAt = (p, t) => { const m = layout(p).main; return m.find(r => t < r.end - 1e-6) || m[m.length - 1] || null; };
export const frameT = (p, t) => Math.round(t * p.fps) / p.fps;

/* a transition sits across the cut, half on each side, so nothing moves on the timeline */
export function transDur(a, b) {
  const tr = a.c.trans;
  return tr && b ? Math.min(tr.d, a.dur * 0.98, b.dur * 0.98) : 0;
}
export const laneKey = i => groupOf(i) + (i.lane || 0);
export const laneCount = (p, g) => p.items.reduce((n, i) => (groupOf(i) === g ? Math.max(n, (i.lane || 0) + 1) : n), 0);
export function freeLane(p, g, start, dur, skip, from = 0) {
  for (let lane = from; ; lane++) {
    if (p.lanes[g + lane]?.lock) continue;
    if (!p.items.some(i => i !== skip && !(skip instanceof Set && skip.has(i.id)) && groupOf(i) === g && (i.lane || 0) === lane && i.start < start + dur - 1e-4 && i.start + clipDur(i) > start + 1e-4)) return lane;
  }
}
/* removes empty lanes so the numbers stay close together */
export function packLanes(p) {
  for (const g of ['v', 'a']) {
    const used = [...new Set(p.items.filter(i => groupOf(i) === g).map(i => i.lane || 0))].sort((a, b) => a - b);
    if (used.every((l, i) => l === i)) continue;
    const old = { ...p.lanes };
    for (const k of Object.keys(p.lanes)) if (k[0] === g) delete p.lanes[k];
    used.forEach((l, i) => { if (old[g + l]) p.lanes[g + i] = old[g + l]; });
    for (const i of p.items) if (groupOf(i) === g) i.lane = used.indexOf(i.lane || 0);
  }
}

/* ---------- values that change over time ---------- */
export const POSE_KEYS = ['x', 'y', 'scale', 'rot', 'op', 'k'];
export function keyed(c, lt) {
  const K = c.kf;
  if (!K || !K.length) return c;
  let i = -1;
  while (i + 1 < K.length && K[i + 1].t <= lt + 1e-6) i++;
  if (i < 0) return K[0];
  if (i === K.length - 1) return K[i];
  const a = K[i], b = K[i + 1], k = (EASE[a.e] || EASE.inOut)(clamp((lt - a.t) / (b.t - a.t), 0, 1)), o = {};
  for (const n of POSE_KEYS) if (a[n] !== undefined && b[n] !== undefined) o[n] = n === 'scale' ? Math.max(0.001, lerp(a[n], b[n], k)) : lerp(a[n], b[n], k);
  return o;
}
export function poseAt(c, lt) {
  const v = keyed(c, lt), o = { x: v.x ?? c.x ?? 0, y: v.y ?? c.y ?? 0, scale: v.scale ?? c.scale ?? 1, rot: v.rot ?? c.rot ?? 0, op: v.op ?? c.op ?? 1 };
  if (c.path) {                                       // following something in the video
    const f = clamp((lt - c.path.t0) / c.path.dt, 0, c.path.xs.length - 1), i = Math.floor(f), j = Math.min(i + 1, c.path.xs.length - 1), k = f - i;
    o.x += lerp(c.path.xs[i], c.path.xs[j], k); o.y += lerp(c.path.ys[i], c.path.ys[j], k);
    if (c.path.ss && c.path.size) { const s = lerp(c.path.ss[i], c.path.ss[j], k); o.scale *= s; o.x += (c.path.ox || 0) * (s - 1); o.y += (c.path.oy || 0) * (s - 1); }      // grows with it, and keeps its place beside it
  }
  return o;
}
export function volumeAt(c, lt, dur) {
  if (c.mute) return 0;
  let v = c.vol ?? 1;
  const K = c.vk;
  if (K && K.length) {
    if (lt <= K[0].t) v = K[0].v;
    else if (lt >= K[K.length - 1].t) v = K[K.length - 1].v;
    else { let i = 0; while (K[i + 1].t < lt) i++; v = lerp(K[i].v, K[i + 1].v, (lt - K[i].t) / (K[i + 1].t - K[i].t)); }
  }
  if (c.fadeIn > 0 && lt < c.fadeIn) v *= Math.sin(clamp(lt / c.fadeIn, 0, 1) * Math.PI / 2);
  if (c.fadeOut > 0 && lt > dur - c.fadeOut) v *= Math.sin(clamp((dur - lt) / c.fadeOut, 0, 1) * Math.PI / 2);
  return v;
}

/* ---------- what is on screen at time t ---------- */
export function describe(p, t) {
  const L = layout(p), out = { t, layers: [], items: [] };
  const at = (r, extra) => ({ c: r.c, lt: t - r.start, dur: r.dur, src: srcAt(r.c, t - r.start), ...extra });
  if (L.main.length && t < L.mainEnd - 1e-6 && !p.lanes.main?.hide) {
    const r = mainAt(p, t), prev = L.main[r.i - 1], next = L.main[r.i + 1];
    const dn = transDur(r, next), dp = prev ? transDur(prev, r) : 0;
    if (dn && t >= r.end - dn / 2) out.trans = { ...r.c.trans, p: (t - (r.end - dn / 2)) / dn, d: dn, a: at(r), b: at(next) };
    else if (dp && t < r.start + dp / 2) out.trans = { ...prev.c.trans, p: (t - (r.start - dp / 2)) / dp, d: dp, a: at(prev), b: at(r) };
    else out.main = at(r);
  }
  for (const r of L.items) if (groupOf(r.c) === 'v' && t >= r.start - 1e-6 && t < r.end - 1e-6 && !p.lanes[laneKey(r.c)]?.hide) out.items.push(at(r));
  out.items.sort((a, b) => (a.c.lane || 0) - (b.c.lane || 0));
  return out;
}
/* every part of a description that takes its picture from a file */
export function pictured(d) {
  const o = [];
  if (d.main) o.push(d.main);
  if (d.trans) o.push(d.trans.a, d.trans.b);
  for (const i of d.items) o.push(i);
  return o.filter(i => i.c.media && i.c.type !== 'audio');
}
/* everything that makes sound between two times. Sound crosses over during a transition. */
export function sounding(p, t0, t1) {
  const L = layout(p), out = [];
  if (!p.lanes.main?.mute) L.main.forEach((r, i) => {
    if (r.c.type !== 'video') return;
    const prev = L.main[i - 1], next = L.main[i + 1], before = prev ? Math.max(0.0015, transDur(prev, r) / 2) : 0, after = next ? Math.max(0.0015, transDur(r, next) / 2) : 0;   // even a plain cut overlaps by a hair, so it never clicks
    if (r.start - before < t1 && r.end + after > t0) out.push({ c: r.c, start: r.start, dur: r.dur, before, after });
  });
  for (const r of L.items) if ((r.c.type === 'audio' || r.c.type === 'video') && r.start < t1 && r.end > t0 && !p.lanes[laneKey(r.c)]?.mute && !(r.c.type === 'video' && p.lanes[laneKey(r.c)]?.hide)) out.push({ c: r.c, start: r.start, dur: r.dur, before: 0, after: 0 });
  return out.filter(o => o.c.media && !o.c.mute);
}
export const mediaIds = p => { const s = new Set(p.bin || []); for (const c of [...p.main, ...p.items]) { if (c.media) s.add(c.media); if (c.rev) s.add(c.rev.media); if (c.bg?.media) s.add(c.bg.media); if (c.lut) s.add(c.lut.id); } if (p.bg?.media) s.add(p.bg.media); return s; };
