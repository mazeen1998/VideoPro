/* Following something in the video, so a text, a sticker or an overlay stays on it.
   The chosen spot is compared with every picture before and after it; its place and size are kept with the layer. */
import { ed } from '../core/editor.js';
import { clone, clamp, breathe } from '../core/util.js';
import { groupOf, poseAt } from '../core/project.js';
import { Renderer } from '../export/exporter.js';
import { el, toast } from './dom.js';

const SIDE = 480, N = 24, RATE = 30, CHUNK = 45;
/* the middle of the spot counts more than its corners, which are often background */
const WEIGHT = Float32Array.from({ length: N * N }, (_, i) => { const x = (i % N + 0.5) / N * 2 - 1, y = (Math.floor(i / N) + 0.5) / N * 2 - 1; return Math.exp(-(x * x + y * y) / 0.9); }), TOTAL = WEIGHT.reduce((a, b) => a + b);

/* one picture: its colours, and its brightness at full, half and quarter size */
export class Shot {
  constructor(data, w, h) {
    this.d = data; this.w = w; this.h = h; const y = new Float32Array(w * h); for (let i = 0, j = 0; i < y.length; i++, j += 4) y[i] = data[j] * 0.3 + data[j + 1] * 0.59 + data[j + 2] * 0.11; this.levels = [{ y, w, h }];
    for (let l = 0; l < 2; l++) { const a = this.levels[l], W = a.w >> 1, H = a.h >> 1, b = new Float32Array(W * H); for (let r = 0, k = 0; r < H; r++) for (let c = 0, q = r * 2 * a.w; c < W; c++, q += 2) b[k++] = (a.y[q] + a.y[q + 1] + a.y[q + a.w] + a.y[q + a.w + 1]) / 4; this.levels.push({ y: b, w: W, h: H }); }
  }
  /* the square around a point as N by N colours, without its average and with length 1, so light and contrast don't matter */
  look(x, y, side, out = new Float32Array(N * N * 3)) {
    const { d, w, h } = this, st = side / N; let k = 0, r = 0, g = 0, b = 0;
    for (let j = 0; j < N; j++) { const py = clamp(y + (j + 0.5 - N / 2) * st, 0, h - 1.01), iy = py | 0, fy = py - iy; for (let i = 0; i < N; i++, k += 3) { const px = clamp(x + (i + 0.5 - N / 2) * st, 0, w - 1.01), ix = px | 0, fx = px - ix, a = (iy * w + ix) * 4, e = a + w * 4, q0 = (1 - fx) * (1 - fy), q1 = fx * (1 - fy), q2 = (1 - fx) * fy, q3 = fx * fy, W = WEIGHT[k / 3]; r += W * (out[k] = d[a] * q0 + d[a + 4] * q1 + d[e] * q2 + d[e + 4] * q3); g += W * (out[k + 1] = d[a + 1] * q0 + d[a + 5] * q1 + d[e + 1] * q2 + d[e + 5] * q3); b += W * (out[k + 2] = d[a + 2] * q0 + d[a + 6] * q1 + d[e + 2] * q2 + d[e + 6] * q3); } }
    r /= TOTAL; g /= TOTAL; b /= TOTAL; let s = 0; for (let i = 0; i < k; i += 3) { const W = WEIGHT[i / 3], p = out[i] -= r, q = out[i + 1] -= g, t = out[i + 2] -= b; s += W * (p * p + q * q + t * t); } this.spread = s / TOTAL; const n = 1 / Math.sqrt(s + 60); for (let i = 0; i < k; i++) out[i] *= n; return out;
  }
  /* how surely a square can be found again, 0 to 1: how much it differs from the squares right beside it, in the direction where it differs least.
     Plain areas are the same in every direction, a straight edge along itself. Faint ones count as plain: there only the camera's noise differs. */
  grip(x, y, side) { const a = this.look(x, y, side); if (this.spread < 25) return 0; const t = new Float32Array(a.length); let most = 0; for (let i = 0; i < 12; i++) { const q = i * Math.PI / 6; most = Math.max(most, like(a, this.look(x + Math.cos(q) * side * 0.14, y + Math.sin(q) * side * 0.14, side, t))); } return 1 - most; }
}
const like = (a, b) => { let s = 0; for (let i = 0, k = 0; i < N * N; i++, k += 3) s += WEIGHT[i] * (a[k] * b[k] + a[k + 1] * b[k + 1] + a[k + 2] * b[k + 2]); return s; };

export class Tracker {
  constructor(shot, x, y, side) { this.x = x; this.y = y; this.side = this.side0 = side; this.vx = this.vy = 0; this.low = 0; this.first = shot.look(x, y, side); this.now = this.first.slice(); this.tmp = new Float32Array(N * N * 3); }
  /* how alike a place is. A change of size has to be worth it, otherwise the size wanders when the shape says little about it. */
  score(shot, q, t) { return like(shot.look(q.x, q.y, q.side, this.tmp), t) - 0.15 * Math.abs(Math.log(q.side / this.side)); }
  /* climbs to the best place near q */
  climb(shot, q, t, step, grow, rounds = 14) {
    let best = { x: q.x, y: q.y, side: q.side, s: this.score(shot, q, t) }, g = grow;
    for (let i = 0; i < rounds; i++) {
      let next = null; for (const [dx, dy, ds] of [[step, 0, 1], [-step, 0, 1], [0, step, 1], [0, -step, 1], [0, 0, 1 + g], [0, 0, 1 / (1 + g)]]) { const c = { x: best.x + dx, y: best.y + dy, side: clamp(best.side * ds, this.side0 * 0.3, this.side0 * 4) }; c.s = this.score(shot, c, t); if (c.s > (next || best).s + 1e-5) next = c; }
      if (next) best = next; else { step /= 2; g /= 2; if (step < 0.12) break; }
    }
    return best;
  }
  /* looks over a wide area in a smaller picture and returns the three most likely places */
  sweep(shot, gx, gy, reach) {
    let l = 0; while (l < 2 && this.side / 2 ** l > 22) l++; const { y: Y, w, h } = shot.levels[l], k = 2 ** l, n = Math.max(7, Math.round(this.side / k)), t = new Float32Array(n * n), T = this.now; let m = 0, W = 0; const wt = new Float32Array(n * n);
    for (let j = 0, p = 0; j < n; j++) for (let i = 0; i < n; i++, p++) { const a = (Math.min(N - 1, Math.floor((j + 0.5) / n * N)) * N + Math.min(N - 1, Math.floor((i + 0.5) / n * N))), q = a * 3; wt[p] = WEIGHT[a]; t[p] = T[q] * 0.3 + T[q + 1] * 0.59 + T[q + 2] * 0.11; m += wt[p] * t[p]; W += wt[p]; }
    m /= W; let tt = 0; for (let p = 0; p < t.length; p++) { t[p] -= m; tt += wt[p] * t[p] * t[p]; t[p] *= wt[p]; } const R = Math.ceil(reach / k), cx = Math.round(gx / k - n / 2), cy = Math.round(gy / k - n / 2), list = [];
    for (let y0 = Math.max(0, cy - R); y0 <= Math.min(h - n, cy + R); y0++) for (let x0 = Math.max(0, cx - R); x0 <= Math.min(w - n, cx + R); x0++) {
      let s = 0, a = 0, b = 0; for (let j = 0, p = 0; j < n; j++) for (let i = 0, q = (y0 + j) * w + x0; i < n; i++, p++, q++) { const v = Y[q], u = wt[p]; s += t[p] * v; a += u * v; b += u * v * v; }
      const e = b - a * a / W, c = s / Math.sqrt((e + 20) * (tt + 1e-9)), far = ((x0 - cx) ** 2 + (y0 - cy) ** 2) / (R * R || 1); list.push([c - far * 0.12, x0, y0]);
    }
    list.sort((a, b) => b[0] - a[0]); const out = []; for (const [, a, b] of list) { if (out.every(o => Math.abs(o.a - a) + Math.abs(o.b - b) > n * 0.5)) out.push({ a, b, x: (a + n / 2) * k, y: (b + n / 2) * k, side: this.side }); if (out.length === 3) break; }
    return out;
  }
  /* finds the spot in the next picture; false when it can't be seen */
  step(shot) {
    const gx = this.x + this.vx, gy = this.y + this.vy, reach = shot.w * 0.09 * (1 + Math.min(4, this.low * 0.3)); let best = null;
    for (const q of [{ x: gx, y: gy, side: this.side }, ...this.sweep(shot, gx, gy, reach)]) { const r = this.climb(shot, q, this.now, 1, 0.03); if (!best || r.s > best.s) best = r; }
    const was = this.climb(shot, best, this.first, 0.5, 0.015, 8); if (was.s > 0.6) best = { ...was, s: Math.max(best.s, was.s) };        // the first look keeps it from sliding off slowly
    if (best.s < 0.52) { this.low++; this.vx *= 0.7; this.vy *= 0.7; if (this.low < 8) { this.x = clamp(gx, 0, shot.w); this.y = clamp(gy, 0, shot.h); } return false; }
    this.vx = this.vx * 0.4 + (best.x - this.x) * 0.6; this.vy = this.vy * 0.4 + (best.y - this.y) * 0.6; this.low = 0; this.x = best.x; this.y = best.y; this.side = best.side; this.sure = best.s;
    if (best.s > 0.7) { const p = shot.look(this.x, this.y, this.side, this.tmp), T = this.now; let s = 0; for (let i = 0; i < T.length; i++) { T[i] += (p[i] - T[i]) * 0.1; s += WEIGHT[(i / 3) | 0] * T[i] * T[i]; } s = 1 / Math.sqrt(s || 1); for (let i = 0; i < T.length; i++) T[i] *= s; }
    return this.x > 2 && this.y > 2 && this.x < shot.w - 3 && this.y < shot.h - 3;
  }
}
const calm = (a, sd) => { const r = Math.ceil(sd * 2.5), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sd * sd))); return a.map((_, i) => { let s = 0, w = 0; for (let j = -r; j <= r; j++) { const q = a[i + j]; if (q === undefined) continue; s += q * k[j + r]; w += k[j + r]; } return s / w; }); };

/* follows the spot (x, y: shares of the picture) from moment t to both ends of [a, b]. Returns times, places and sizes. */
export async function trace(p, id, [x, y], t, a, b, env, { progress = () => {}, signal, view } = {}) {
  const q = clone(p), own = p.items.find(c => c.id === id); q.items = q.items.filter(c => c.id !== id && (c.type === 'video' || c.type === 'image') && (!own || groupOf(own) !== 'v' || (c.lane || 0) < (own.lane || 0)));
  const k = SIDE / Math.max(p.w, p.h), w = Math.round(p.w * k), h = Math.round(p.h * k), R = new Renderer(q, w, h, { ...env, keep: true }), cv = new OffscreenCanvas(w, h), g = cv.getContext('2d', { willReadFrequently: true }), dt = 1 / Math.min(RATE, p.fps || RATE);
  const shot = async s => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); await R.draw(s + 1e-5); g.drawImage(R.canvas, 0, 0); return new Shot(g.getImageData(0, 0, w, h).data, w, h); };
  if (view) { view.width = w; view.height = h; } let shown = 0; const show = (S, T) => { if (!view || performance.now() - shown < 90) return; shown = performance.now(); const c = view.getContext('2d'); c.putImageData(new ImageData(S.d, w, h), 0, 0); c.strokeStyle = '#ffb454'; c.lineWidth = 3; c.strokeRect(T.x - T.side / 2, T.y - T.side / 2, T.side, T.side); };
  try {
    const S0 = await shot(t), m = Math.min(w, h); let side = 0, best = 0; for (const f of [0.14, 0.2, 0.28, 0.38]) { const g = S0.grip(x * w, y * h, m * f); if (g > best) { best = g; side = m * f; } if (g > 0.08) break; } if (best < 0.03) throw new Error('There is nothing to hold on to there. Choose a spot with a clear shape or edge.');
    const T0 = new Tracker(S0, x * w, y * h, side), ahead = Math.max(0, Math.floor((b - t) / dt)), back = Math.max(0, Math.floor((t - a) / dt)), all = Math.max(1, ahead + back), fwd = [], bwd = []; let n = 0, lostF = null, lostB = null; show(S0, T0);
    const keep = (T, out) => out.push([T.x / w, T.y / h, T.side / side]);
    { const T = T0; for (let i = 1; i <= ahead; i++) { const S = await shot(t + i * dt); T.step(S); keep(T, fwd); show(S, T); if (T.low > 12) { fwd.length -= 12; lostF = t + (i - 12) * dt; break; } progress(++n / all); if (i % 4 === 0) { R.tidy(t + i * dt); await breathe(); } } }
    { const T = new Tracker(S0, x * w, y * h, side); T.first = T0.first; for (let i = 1; i <= back && lostB === null; i += CHUNK) { const m2 = Math.min(back, i + CHUNK - 1), hold = []; for (let j = m2; j >= i; j--) hold[j - i] = await shot(t - j * dt); for (let j = i; j <= m2; j++) { T.step(hold[j - i]); keep(T, bwd); show(hold[j - i], T); if (T.low > 12) { bwd.length -= 12; lostB = t - (j - 12) * dt; break; } progress(Math.min(1, (ahead + j) / all)); if (j % 6 === 0) await breathe(); } } }
    const line = [...bwd.reverse(), [x, y, 1], ...fwd], at = bwd.length, xs = calm(line.map(q => q[0]), 0.9), ys = calm(line.map(q => q[1]), 0.9), ss = calm(line.map(q => q[2]), 5);
    return { t0: t - at * dt, dt, at, xs, ys, ss, side: side / m, lostF, lostB };
  } finally { R.close(); }
}

/* the button: choose a spot, follow it, and tie the layer to it */
export async function follow(app, id, work) {
  let r = ed.row(id); if (!r) return; if (ed.t < r.start || ed.t > r.end - 0.02) { ed.seek(clamp(ed.t, r.start, Math.max(r.start, r.end - 0.05))); }
  const end = Math.min(r.end, ed.L.mainEnd || r.end); if (ed.t >= end - 0.02) { toast('There is no video under this layer to follow'); return; }
  const at = await app.stage.spot('Tap what it should follow'); if (!at || !(r = ed.row(id))) return; const t = app.player.shown(ed.t) - 1e-5, view = el('canvas', { class: 'ecv', width: 16, height: 9 });
  const f = await work('Following', (progress, signal) => trace(ed.p, id, at, t, r.start, end - 1e-3, app.player.env(), { progress, signal, view }), { hint: 'Looking for it in every picture.', view }); if (!f || !(r = ed.row(id))) return;
  const c = r.c, q = poseAt({ ...c, path: null }, t - r.start), n = v => Math.round(v * 1e5) / 1e5, X = f.xs[f.at], Y = f.ys[f.at], S = f.ss[f.at];
  ed.edit('Follow', () => { c.path = { t0: n(f.t0 - r.start), dt: f.dt, xs: f.xs.map(v => n(v - X)), ys: f.ys.map(v => n(v - Y)), ss: f.ss.map(v => n(v / S)), ox: n(0.5 + q.x - X), oy: n(0.5 + q.y - Y), size: c.path?.size ?? true }; });
  const lost = f.lostF ?? f.lostB; if (lost !== null) toast(`It went out of sight at ${lost.toFixed(1)} s. The layer stays where it last saw it.`, { ms: 7000 }); (app.screen?.inspPanel || app.screen?.panel)?.build?.();
  app.player.stopAt = Math.min(end, t + 4); app.player.play(Math.max(r.start, f.t0 > t - 2 ? f.t0 : t - 2));
}
