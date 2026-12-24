/* Steadying a shaky video. First the movement of the camera is measured from picture to picture. That is done once and kept
   with the file. Then comes a calm movement close to the real one, and the difference between the two is what each picture is
   shifted, turned and scaled by when it is drawn. Everything is enlarged a little, so the edges stay out of sight.

   Lengths are shares of the picture's width as it is stored, before a phone's "turned on its side" mark is applied. */
import { lastAtOrBelow, clamp, breathe } from '../core/util.js';
import * as store from '../core/store.js';
import { openCursor } from './frames.js';
import { GL } from '../render/gl.js';
import { phone } from '../core/host.js';

const SIDE = 448, R = 6, D = 2 * R + 1, M = D * D, LEVELS = 3, POINTS = 90, REACH = 7;
/* four dots of brightness in each pixel; every dot is the average of its part of the picture */
const DOTS = `uniform sampler2D tex; uniform vec2 one; float at(float x, float y){ vec3 s = vec3(0.); for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) s += texture(tex, (vec2(x, y) + (vec2(i, j) + .5) / 4.) * one).rgb; return dot(s, vec3(.3, .59, .11)) / 16.; }
void main(){ vec2 p = floor(gl_FragCoord.xy); float x = p.x * 4.; o = vec4(at(x, p.y), at(x + 1., p.y), at(x + 2., p.y), at(x + 3., p.y)); }`;

/* one picture as brightness, at full, half, quarter and eighth size */
export class Small {
  constructor(w, h) { this.w = w; this.h = h; this.l = []; for (let i = 0; i <= LEVELS; i++) { this.l.push({ w, h, y: new Float32Array(w * h) }); w >>= 1; h >>= 1; } }
  fill(bytes) {
    this.l[0].y.set(bytes);
    for (let l = 0; l < LEVELS; l++) { const a = this.l[l], b = this.l[l + 1], s = a.y, d = b.y; for (let r = 0, k = 0; r < b.h; r++) for (let c = 0, q = r * 2 * a.w; c < b.w; c++, q += 2) d[k++] = (s[q] + s[q + 1] + s[q + a.w] + s[q + a.w + 1]) * 0.25; }
    return this;
  }
}

/* small squares of one picture that are easy to find again, spread over the whole of it */
export class Anchor {
  constructor(pic) {
    const { w, h } = pic, { w: W, h: H, y: Y } = pic.l[1], cols = w >= h ? 13 : 8, rows = w >= h ? 8 : 13, best = Array.from({ length: cols * rows }, () => [0, 0, 0]);
    const xx = new Float32Array(W * H), xy = new Float32Array(W * H), yy = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) { const a = (Y[i + 1] - Y[i - 1]) / 2, b = (Y[i + W] - Y[i - W]) / 2; xx[i] = a * a; xy[i] = a * b; yy[i] = b * b; }
    // how much a square changes in the direction where it changes least
    for (let y = 5; y < H - 5; y += 3) for (let x = 5; x < W - 5; x += 3) { let a = 0, b = 0, c = 0; for (let j = -3; j <= 3; j++) for (let i = -3, q = (y + j) * W + x - 3; i <= 3; i++, q++) { a += xx[q]; b += xy[q]; c += yy[q]; } const v = (a + c - Math.sqrt((a - c) ** 2 + 4 * b * b)) / 98, k = Math.min(rows - 1, Math.floor(y / H * rows)) * cols + Math.min(cols - 1, Math.floor(x / W * cols)); if (v > best[k][0]) best[k] = [v, x * 2 + 0.5, y * 2 + 0.5]; }
    const top = Math.max(...best.map(b => b[0])), list = best.filter(b => b[0] > Math.max(1.2, top * 0.004)).sort((a, b) => b[0] - a[0]).slice(0, POINTS), n = this.n = list.length; this.x = Float32Array.from(list, b => b[1]); this.y = Float32Array.from(list, b => b[2]); this.trust = new Float32Array(n).fill(1); this.sd = new Float32Array(n);
    this.w = w; this.h = h; this.lev = Array.from({ length: LEVELS }, () => ({ t: new Float32Array(n * M), gx: new Float32Array(n * M), gy: new Float32Array(n * M), inv: new Float32Array(n * 3), ok: new Uint8Array(n) })); for (let i = 0; i < n; i++) for (let l = 0; l < LEVELS; l++) this.learn(pic.l[l], this.lev[l], i, l);
  }
  learn({ w, h, y: Y }, L, n, l) {
    const k = 1 / (1 << l), X = (this.x[n] + 0.5) * k - 0.5 - R, Z = (this.y[n] + 0.5) * k - 0.5 - R; if (X < 1 || Z < 1 || X + D + 1 >= w || Z + D + 1 >= h) return;
    const at = (x, y) => { const i = x | 0, j = y | 0, f = x - i, g = y - j, q = j * w + i; return (Y[q] * (1 - f) + Y[q + 1] * f) * (1 - g) + (Y[q + w] * (1 - f) + Y[q + w + 1] * f) * g; }; let mx = 0, my = 0, a = 0, b = 0, c = 0; const o = n * M;
    let s = 0, ss = 0; for (let j = 0, q = o; j < D; j++) for (let i = 0; i < D; i++, q++) { const v = L.t[q] = at(X + i, Z + j); s += v; ss += v * v; mx += L.gx[q] = (at(X + i + 1, Z + j) - at(X + i - 1, Z + j)) / 2; my += L.gy[q] = (at(X + i, Z + j + 1) - at(X + i, Z + j - 1)) / 2; }
    if (!l) this.sd[n] = Math.sqrt(Math.max(0, ss / M - (s / M) ** 2));
    mx /= M; my /= M; for (let q = o; q < o + M; q++) { const u = L.gx[q] -= mx, v = L.gy[q] -= my; a += u * u; b += u * v; c += v * v; }        // without their average, so a change of light doesn't pull
    const det = a * c - b * b; if (det < 1e-3 * (a + c) * (a + c) || det < 1) return; L.inv[n * 3] = c / det; L.inv[n * 3 + 1] = -b / det; L.inv[n * 3 + 2] = a / det; L.ok[n] = 1;
  }
  /* finds square n in another picture, starting near (x, y). Null when it isn't there */
  seek(pic, n, x, y) {
    let left = Infinity;
    for (let l = LEVELS - 1; l >= 0; l--) {
      const { w, h, y: Y } = pic.l[l], L = this.lev[l], k = 1 / (1 << l), o = n * M, { t, gx, gy } = L; if (!L.ok[n]) { if (l) continue; return null; }
      const A = L.inv[n * 3], B = L.inv[n * 3 + 1], C = L.inv[n * 3 + 2]; let X = (x + 0.5) * k - 0.5 - R, Z = (y + 0.5) * k - 0.5 - R, out = false;
      for (let turn = 0; turn < (l ? 5 : 8); turn++) {
        if (!(X >= 0 && Z >= 0 && X + D < w && Z + D < h)) { out = true; break; }
        const i0 = X | 0, j0 = Z | 0, f = X - i0, g = Z - j0, a = (1 - f) * (1 - g), b = f * (1 - g), c = (1 - f) * g, d = f * g; let u = 0, v = 0;
        for (let j = 0, q = o; j < D; j++) for (let i = 0, p = (j0 + j) * w + i0; i < D; i++, p++, q++) { const e = Y[p] * a + Y[p + 1] * b + Y[p + w] * c + Y[p + w + 1] * d - t[q]; u += gx[q] * e; v += gy[q] * e; }
        const dx = A * u + B * v, dy = B * u + C * v; X -= dx; Z -= dy; if (dx * dx + dy * dy < 2.5e-4) break;
      }
      if (out) { if (l) continue; return null; }
      if (!l) { if (!(X >= 0 && Z >= 0 && X + D < w && Z + D < h)) return null; const i0 = X | 0, j0 = Z | 0, f = X - i0, g = Z - j0; let s = 0, ss = 0; for (let j = 0, q = o; j < D; j++) for (let i = 0, p = (j0 + j) * w + i0; i < D; i++, p++, q++) { const e = (Y[p] * (1 - f) + Y[p + 1] * f) * (1 - g) + (Y[p + w] * (1 - f) + Y[p + w + 1] * f) * g - t[q]; s += e; ss += e * e; } left = Math.sqrt(Math.max(0, ss / M - (s / M) ** 2)); }
      x = (X + R + 0.5) / k - 0.5; y = (Z + R + 0.5) / k - 0.5;
    }
    return left < 6 + this.sd[n] * 0.8 ? [x, y] : null;
  }
}

/* The movement that most points agree on: a shift, a turn and a change of size, q = z·p + t with z and t as complex numbers.
   A person or a car that moves on its own is outvoted. pairs: [px, py, qx, qy, how much it counts] measured from the middle */
export function agree(pairs, W, seed = 7) {
  const n = pairs.length; if (n < 6) return null; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, off = (m, p) => Math.hypot(m[0] * p[0] - m[1] * p[1] + m[2] - p[2], m[1] * p[0] + m[0] * p[1] + m[3] - p[3]); let best = null, most = 0;
  for (let i = 0; i < 120; i++) {
    const a = pairs[Math.floor(rnd() * n)], b = pairs[Math.floor(rnd() * n)], dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy; if (q < (W * 0.12) ** 2) continue;
    const ex = b[2] - a[2], ey = b[3] - a[3], zr = (ex * dx + ey * dy) / q, zi = (ey * dx - ex * dy) / q; if (Math.abs(Math.hypot(zr, zi) - 1) > 0.25 || Math.abs(zi) > 0.45) continue;
    const m = [zr, zi, a[2] - zr * a[0] + zi * a[1], a[3] - zi * a[0] - zr * a[1]]; let s = 0; for (const p of pairs) { const e = off(m, p); if (e < 1.5) s += (1 - (e / 1.5) ** 2) * p[4]; } if (s > most) { most = s; best = m; }
  }
  if (!best) return null; let good = 0, sure = 0;
  for (let turn = 0; turn < 6; turn++) {
    let w = 0, px = 0, py = 0, qx = 0, qy = 0; good = 0; sure = 0; const k = pairs.map(p => { const e = off(best, p); if (e > 3) return 0; if (e < 1.2) { good++; sure += p[4]; } const v = p[4] / (1 + (e / 0.4) ** 2) ** 2; w += v; px += v * p[0]; py += v * p[1]; qx += v * p[2]; qy += v * p[3]; return v; }); if (good < 6) return null; px /= w; py /= w; qx /= w; qy /= w;
    let a = 0, b = 0, c = 0; pairs.forEach((p, i) => { if (!k[i]) return; const x = p[0] - px, y = p[1] - py, u = p[2] - qx, v = p[3] - qy; a += k[i] * (x * u + y * v); b += k[i] * (x * v - y * u); c += k[i] * (x * x + y * y); });
    const wide = Math.sqrt(c / w) > W * 0.1, zr = wide ? a / c : 1, zi = wide ? b / c : 0; best = [zr, zi, qx - zr * px + zi * py, qy - zi * px - zr * py];           // points that sit close together say little about turning
  }
  return { m: best, good, sure };
}

/* the shift between two pictures, roughly, from their smallest size. Gives [x, y, how different they stay, against other shifts] in full-size dots */
export function shift(a, b) {
  const { w, h, y: A } = a.l[LEVELS], B = b.l[LEVELS].y, mx = Math.min(REACH, (w >> 1) - 3), my = Math.min(REACH, (h >> 1) - 3), S = new Float32Array((2 * mx + 1) * (2 * my + 1)); let best = Infinity, bx = 0, by = 0, mean = 0, all = 0;
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) mean += B[y * w + x] - A[y * w + x]; const n = (w - 2 * mx) * (h - 2 * my); mean = clamp(mean / n, -12, 12);
  for (let dy = -my, k = 0; dy <= my; dy++) for (let dx = -mx; dx <= mx; dx++, k++) { let s = 0; for (let y = my; y < h - my; y++) for (let x = mx, p = y * w + mx, q = (y + dy) * w + mx + dx; x < w - mx; x++, p++, q++) { const e = B[q] - A[p] - mean; s += e > 40 || e < -40 ? 40 : e < 0 ? -e : e; } S[k] = s /= n; all += s; s += 0.01 * (Math.abs(dx) + Math.abs(dy)); if (s < best) { best = s; bx = dx; by = dy; } }
  const W = 2 * mx + 1, at = (x, y) => S[(y + my) * W + x + mx], fine = (l, m, r) => (l + r - 2 * m > 1e-6 ? clamp((l - r) / (2 * (l + r - 2 * m)), -0.5, 0.5) : 0), k = 1 << LEVELS;
  return [(bx + (Math.abs(bx) < mx ? fine(at(bx - 1, by), at(bx, by), at(bx + 1, by)) : 0)) * k, (by + (Math.abs(by) < my ? fine(at(bx, by - 1), at(bx, by), at(bx, by + 1)) : 0)) * k, at(bx, by), at(bx, by) / (all / S.length + 0.5)];
}

/* follows the camera from picture to picture. add() takes pictures in order and keeps the way so far: x, y, turn, size */
export class Camera {
  constructor(w, h, asp = h / w) { this.w = w; this.h = h; this.asp = asp; this.x = this.y = this.r = this.s = 0; this.path = []; this.lost = 0; }
  add(pic) {
    const { w } = this; let step = [0, 0, 0, 0]; const was = this.seen; this.seen = [];
    if (!this.a) this.hold(pic);
    else {
      const rough = shift(this.last, pic); let got = this.match(pic, rough);
      if (!got && rough[3] < 0.75) { this.hold(this.last, was); got = this.match(pic, rough); }                       // blurred, or changed too much since: the last picture is closer
      if (got) {
        const [zr, zi, tx, ty] = this.m, now = got.m, q = zr * zr + zi * zi, zx = (now[0] * zr + now[1] * zi) / q, zy = (now[1] * zr - now[0] * zi) / q, A = this.a;      // from the last picture to this one
        step = [now[2] - zx * tx + zy * ty, now[3] - zy * tx - zx * ty, Math.atan2(zy, zx), Math.log(Math.hypot(zx, zy))]; this.m = now; this.seen = got.pairs;
        if (got.good < A.most * 0.55 || Math.hypot(now[2], now[3]) > w * 0.12 || Math.abs(now[1]) > 0.06 || Math.abs(Math.hypot(now[0], now[1]) - 1) > 0.05) this.hold(pic, got.pairs, [zx, zy, step[0], step[1]]); else A.most = Math.max(A.most, got.good);
      } else { this.lost++; if (rough[3] < 0.5) step = [rough[0], rough[1], 0, 0]; this.hold(pic); }                       // a cut, or nothing to hold on to: at least the rough shift, if there is one
    }
    this.last = pic; this.v = [step[0], step[1]]; this.x += step[0]; this.y += step[1]; this.r += step[2]; this.s += step[3]; this.path.push([this.x / w, this.y / w, this.r, this.s]);
  }
  /* how the picture moved since the one held on to. Points that go their own way count less from then on, so that a car
     or a person that comes to fill the picture doesn't take over */
  match(pic, [gx, gy]) {
    const { w, asp, a: A, m: [zr, zi, tx, ty], v: [vx, vy] } = this, cx = (w - 1) / 2, cy = (w * asp - 1) / 2; let best = null;
    const from = ([a, b, c, d]) => {
      const pairs = []; for (let i = 0; i < A.n; i++) { const px = A.x[i] - cx, py = A.y[i] - cy, q = A.seek(pic, i, a * px - b * py + c + cx, b * px + a * py + d + cy); if (q) pairs.push([px, py, q[0] - cx, q[1] - cy, A.trust[i], i]); }
      const got = agree(pairs, w); if (got && got.good >= Math.max(7, pairs.length * 0.25) && (!best || got.sure > best.sure)) best = { ...got, pairs }; return best && best.good > Math.max(A.most, best.pairs.length) * 0.75;
    };
    // first guesses: the rough shift, the same speed as before, no movement. Evenly spaced windows or tiles look right one step further on, too, so a doubtful answer is compared with others
    if (!from([zr, zi, tx + gx, ty + gy]) && (Math.hypot(vx - gx, vy - gy) < 2 || !from([zr, zi, tx + vx, ty + vy])) && (Math.min(Math.hypot(gx, gy), Math.hypot(vx, vy)) < 2 || !from(this.m)) && best) from(best.m);
    if (!best) return null; const [a, b, c, d] = best.m;
    for (const p of best.pairs) { const e = Math.hypot(a * p[0] - b * p[1] + c - p[2], b * p[0] + a * p[1] + d - p[3]), i = p[5]; p[4] = A.trust[i] = e < 1.5 ? Math.min(1, A.trust[i] * 1.3 + 0.02) : e > 2.5 ? Math.max(0.04, A.trust[i] * 0.6) : A.trust[i]; }
    return best;
  }
  /* takes a new picture to hold on to. Its new points take over the trust of those found in it (seen). With the movement
     since the last picture they are also looked up there: the ones that weren't where they should have been move on their own */
  hold(pic, seen = [], step = null) {
    const A = this.a = new Anchor(pic), { w, asp } = this, cx = (w - 1) / 2, cy = (w * asp - 1) / 2; A.most = A.n * 0.5; this.m = [1, 0, 0, 0]; if (!seen.length) return;
    for (let i = 0; i < A.n; i++) {
      const px = A.x[i] - cx, py = A.y[i] - cy; let s = 0, k = 1e-6, t = 1; for (const p of seen) { const v = 1 / (60 + (px - p[2]) ** 2 + (py - p[3]) ** 2) ** 2; s += v * p[4]; k += v; }
      if (step) { const [a, b, x, y] = step, q = a * a + b * b, u = px - x, v = py - y, X = (a * u + b * v) / q + cx, Y = (a * v - b * u) / q + cy, f = A.seek(this.last, i, X, Y); t = f ? clamp(1.9 - Math.hypot(f[0] - X, f[1] - Y), 0.04, 1) : 0.3; }
      A.trust[i] = clamp(Math.min(s / k, t), 0.04, 1);
    }
  }
}

/* ---------- measuring a file, and keeping the result ---------- */
/* a run is one stretch of a file that has been measured: { us: when each picture shows, x, y, r, s, a, b, step, asp } */
const runs = new Map(), loading = new Map();             // media id -> runs
export const known = id => runs.get(id) || null;
export function loadRuns(id) { if (!loading.has(id)) loading.set(id, store.get('extra', 'move:' + id).then(l => { if (!runs.has(id)) runs.set(id, l || []); return runs.get(id); }, () => { runs.set(id, []); return []; })); return loading.get(id); }
export function forgetRuns(id) { runs.delete(id); loading.delete(id); }
/* the run that covers most of a stretch */
export function runFor(id, a, b) { let best = null, most = 0; for (const r of runs.get(id) || []) { const k = Math.min(b, r.b) - Math.max(a, r.a); if (k > most) { most = k; best = r; } } return best; }
export const covered = (id, a, b) => { const r = runFor(id, a, b); return !!r && r.a <= a + 0.05 && r.b >= b - 0.05; };

/* measures from a to b, in seconds of the file */
export async function measure(m, a, b, { onProgress = () => {}, signal, view } = {}) {
  await m.open(); await loadRuns(m.id); const v = m.video, T = v.pus, last = v.n - 1; a = Math.max(0, a); b = Math.min(b, v.end);
  const i0 = Math.max(0, lastAtOrBelow(T, a * 1e6 + 2, v.n)), i1 = Math.max(i0, Math.min(last, lastAtOrBelow(T, b * 1e6 + 2, v.n))), step = Math.max(1, Math.floor((v.fps || 30) / 48)), us = []; for (let i = i0; i <= i1; i += step) us.push(T[i]);
  const cur = openCursor(v, m.source(), { steady: true, ahead: phone ? 5 : 8 }), g = new GL(new OffscreenCanvas(16, 16)); let tex = null, small, bytes, w, h, asp, cam, spare = [null, null], shown = 0;
  try {
    for (let i = 0; i < us.length; i++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); const f = await cur.exact(us[i] / 1e6 + 1e-6); if (!f) { us.length = i; break; }
      if (!small) { asp = f.displayHeight / f.displayWidth; w = Math.max(64, Math.round(SIDE / Math.max(1, asp) / 4) * 4); h = Math.max(64, Math.round(w * asp)); small = g.surface(w / 4, h); bytes = new Uint8Array(w * h); cam = new Camera(w, h, asp); }
      // the dots are exactly square, or turning would look like bending
      tex = g.upload(tex, f, f.displayWidth, f.displayHeight); g.draw(DOTS, small, { tex, one: [1 / w, 1 / (w * asp)] }); g.into(small); g.gl.readPixels(0, 0, w / 4, h, g.gl.RGBA, g.gl.UNSIGNED_BYTE, bytes);
      if (g.lost()) throw new Error('The graphics chip ran out of memory. Close other apps and try again.');
      const pic = (spare[i % 2] = spare[i % 2] || new Small(w, h)).fill(bytes); cam.add(pic);
      if (view && performance.now() - shown > 90) { shown = performance.now(); paint(view, bytes, w, h, v.rot, cam); }
      if (i % 4 === 3) { onProgress((i + 1) / us.length); await breathe(); }
    }
  } finally { cur.close(); g.destroy(); }
  if (!us.length) throw new Error('No picture could be read from this video'); const p = cam.path, run = { v: 1, a: us[0] / 1e6 <= a + 0.1 ? a : us[0] / 1e6, b, step, asp, us: Float64Array.from(us), x: Float32Array.from(p, q => q[0]), y: Float32Array.from(p, q => q[1]), r: Float32Array.from(p, q => q[2]), s: Float32Array.from(p, q => q[3]), lost: cam.lost };
  const list = [...(runs.get(m.id) || []).filter(r => !(r.a >= run.a - 0.05 && r.b <= run.b + 0.05)), run].slice(-12); runs.set(m.id, list); loading.set(m.id, Promise.resolve(list)); await store.put('extra', 'move:' + m.id, list).catch(() => {});
  onProgress(1); return run;
}
function paint(view, bytes, w, h, rot, cam) {
  const side = rot % 180 !== 0, W = side ? h : w, H = side ? w : h; if (view.width !== W || view.height !== H) { view.width = W; view.height = H; }
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d'), d = x.createImageData(w, h); for (let i = 0, j = 0; i < bytes.length; i++, j += 4) { d.data[j] = d.data[j + 1] = d.data[j + 2] = bytes[i]; d.data[j + 3] = 255; } x.putImageData(d, 0, 0);
  x.fillStyle = '#ffb454'; for (const q of cam.seen) x.fillRect(q[2] + w / 2 - 2, q[3] + h / 2 - 2, 4, 4); const v = view.getContext('2d'); v.save(); v.translate(W / 2, H / 2); v.rotate(rot * Math.PI / 180); v.drawImage(c, -w / 2, -h / 2); v.restore();
}

/* ---------- the calm way ---------- */
/* the straight line that fits part of a list best: [value at i = 0, change per step] */
function line(a, from, to) { let n = 0, sx = 0, sy = 0, xx = 0, xy = 0; for (let i = from; i < to; i++) { n++; sx += i; sy += a[i]; xx += i * i; xy += i * a[i]; } const d = n * xx - sx * sx, k = d > 1e-9 ? (n * xy - sx * sy) / d : 0; return [(sy - k * sx) / n, k]; }
/* three averages in a row come very close to the bell-shaped one. Before the beginning and after the end the movement goes
   on in the direction it had there, with the shake mirrored, so that the ends come out as calm as the middle */
function soften(a, sd) {
  const n = a.length, r = Math.max(1, Math.round((Math.sqrt(4 * sd * sd + 1) - 1) / 2)), P = Math.min(3 * r + 1, 6000), m = Math.min(n, Math.max(4, Math.round(sd * 4))), [p0, k0] = line(a, 0, m), [p1, k1] = line(a, n - m, n); let c = new Float64Array(n + 2 * P), d = new Float64Array(n + 2 * P);
  for (let i = 0; i < c.length; i++) { const j = i - P; if (j < 0) { const q = Math.min(n - 1, -j - 1); c[i] = p0 + k0 * j + a[q] - (p0 + k0 * q); } else if (j >= n) { const q = Math.max(0, 2 * n - 1 - j); c[i] = p1 + k1 * j + a[q] - (p1 + k1 * q); } else c[i] = a[j]; }
  for (let t = 0; t < 3; t++) { let s = 0; const L = c.length; for (let i = 0; i < Math.min(L, r); i++) s += c[i]; for (let i = 0, k = Math.min(L, r); i < L; i++) { if (i + r < L) { s += c[i + r]; k++; } if (i - r - 1 >= 0) { s -= c[i - r - 1]; k--; } d[i] = s / k; } [c, d] = [d, c]; }
  return c.subarray(P, P + n);
}
/* how much a picture has to be enlarged so that no edge shows after a shift, a turn and a change of size */
export function need(x, y, r, s, asp) { const c = Math.abs(Math.cos(r)), n = Math.abs(Math.sin(r)), k = Math.exp(s), u = Math.abs(Math.cos(r) * x + Math.sin(r) * y), v = Math.abs(Math.cos(r) * y - Math.sin(r) * x), a = (0.5 * k - u) / (0.5 * c + asp / 2 * n), b = (asp / 2 * k - v) / (0.5 * n + asp / 2 * c), q = Math.min(a, b); return q > 0.2 ? 1 / q : 5; }
const plans = new WeakMap();
/* k: how strong, 0 to 1. still: as if on a tripod */
export function calm(run, { k = 0.5, still = false } = {}) {
  let all = plans.get(run); if (!all) plans.set(run, all = new Map()); const key = k.toFixed(3) + still; let P = all.get(key); if (P) return P;
  const n = run.us.length, dt = n > 1 ? (run.us[n - 1] - run.us[0]) / 1e6 / (n - 1) : 1 / 30, most = still ? 1.5 : 1.08 + 0.27 * k, W = Math.max(1, Math.round(0.6 / dt)), mid = a => { const s = Float64Array.from(a).sort(), v = (s[Math.floor(n * 0.02)] + s[Math.ceil((n - 1) * 0.98)]) / 2; return new Float64Array(n).fill(v); };
  const way = still ? mid : a => soften(a, 0.12 * 18 ** k / dt), c = ['x', 'y', 'r', 's'].map(q => { const S = way(run[q]); return Float64Array.from(S, (v, i) => v - run[q][i]); }), f = new Float64Array(n).fill(1), Z = (i, g) => need(c[0][i] * g, c[1][i] * g, c[2][i] * g, c[3][i] * g, run.asp);
  // where it would take too much enlarging, less is taken off, and that comes and goes slowly
  let tight = false; for (let i = 0; i < n; i++) if (Z(i, 1) > most) { tight = true; let a = 0, b = 1; for (let t = 0; t < 16; t++) { const g = (a + b) / 2; Z(i, g) > most ? b = g : a = g; } f[i] = a; }
  let g = f; if (tight) { const low = new Float64Array(n); g = new Float64Array(n); for (let i = 0; i < n; i++) { let v = 1; for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) if (f[j] < v) v = f[j]; low[i] = v; } for (let i = 0; i < n; i++) { let s = 0, q = 0; for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) { s += low[j]; q++; } g[i] = s / q; } }
  let zoom = 1; for (let i = 0; i < n; i++) { for (const a of c) a[i] *= g[i]; zoom = Math.max(zoom, Z(i, 1)); }
  P = { c, zoom: Math.min(zoom * 1.002, most * 1.01), run }; all.set(key, P); if (all.size > 6) all.delete(all.keys().next().value); return P;
}
/* where the picture shown at a time of the file is taken from: a point p of the calm picture is at A·(p - 0.5) + 0.5 + D */
export function takeFrom(P, us) {
  const { run, c, zoom } = P, U = run.us, n = U.length, i = clamp(lastAtOrBelow(U, us + 2, n), 0, n - 1); let q = c.map(a => a[i]);
  if (run.step > 1 && i < n - 1 && us > U[i]) { const f = clamp((us - U[i]) / (U[i + 1] - U[i]), 0, 1); q = c.map(a => a[i] + (a[i + 1] - a[i]) * f); }        // between two measured pictures
  const far = Math.max(0, U[0] - us, us - U[n - 1] - 2e5) / 1e6; if (far) q = q.map(v => v * Math.max(0, 1 - far));                                       // past the measured part it fades away
  const C = Math.cos(q[2]), S = Math.sin(q[2]), k = 1 / Math.exp(q[3]), z = k / zoom, h = run.asp; return { A: [C * z, S * h * z, -S / h * z, C * z], D: [-(C * q[0] + S * q[1]) * k, (S * q[0] - C * q[1]) * k / h] };
}
/* the same for a clip on the timeline, or null when it isn't steadied. fps: of its backwards copy */
export function steadyOf(c, us, fps = 30) {
  if (!c.steady || !c.media) return null; if (!runs.has(c.media)) { loadRuns(c.media); return null; }
  const r = runFor(c.media, c.in, c.out); if (!r) return null; return takeFrom(calm(r, c.steady), c.rev ? c.rev.b * 1e6 - us - 5e5 / fps : us);
}
/* how much a steadied clip is enlarged */
export const enlarged = c => { const r = c.steady && runFor(c.media, c.in, c.out); return r ? calm(r, c.steady).zoom : 1; };
