/* Finds the beats of a piece of music: first how fast it goes, then how the speed drifts, and last which of the possible places is the beat. */
import { sleep } from '../core/util.js';
import { FFT } from '../audio/dsp.js';
import { read, RATE } from './pcm.js';

const HOP = 512, FPS = RATE / HOP;                       // 94 looks a second
/* how much the snare counts against the big drum when telling the beat, quiet sounds against loud ones when judging a speed, and the cost of moving the grid by one look */
const SNARE = 0.9, SOFT = 0.3, STIFF = 0.4;

/* the beats between two moments of a media file, in seconds. `one` is the place in the list, 0 to 3, of the first beat that begins a bar. */
export async function beats(m, from = 0, to = m.dur) {
  await m.open();
  // three bands: the big drum with the bass, the snare with the claps, and everything that clicks
  const n = Math.max(0, Math.floor((to - from) * FPS)), low = new Float32Array(n), snap = new Float32Array(n), high = new Float32Array(n);
  let a = 0, b = 0, c = 0, d = 0, s = 0, prev = 0;
  // and the notes that sound, from the same at a quarter of the rate
  const slow = new Float32Array(TONE), tones = []; let fill = 0, sum = 0, four = 0;
  for (let i = 0; i < n;) {
    const cnt = Math.min(187, n - i), [l, r] = await read(m, Math.round(from * RATE) + i * HOP, cnt * HOP);
    for (let j = 0; j < cnt; j++, i++) {
      let e = 0, k = 0, h = 0;
      for (let q = j * HOP; q < (j + 1) * HOP; q++) { const x = (l[q] + r[q]) / 2; a += 0.02 * (x - a); b += 0.02 * (a - b); c += 0.18 * (x - c); d += 0.18 * (c - d); s += 0.45 * (x - d - s); e += b * b; k += s * s; h += (x - prev) ** 2; prev = x; sum += x; if (++four === 4) { slow[fill++] = sum / 4; sum = four = 0; if (fill === TONE) { tones.push(notes(slow)); slow.copyWithin(0, TONE / 2); fill = TONE / 2; } } }
      low[i] = e; snap[i] = k; high[i] = h;
    }
  }
  const f = await find(low, snap, high, tones);
  return f ? { bpm: Math.round(f.bpm), beats: f.at.map(i => from + (i + 0.5) * HOP / RATE), one: f.one } : { bpm: 0, beats: [], one: 0 };
}

async function find(low, snap, high, tones) {
  const n = low.length; if (n < FPS * 3) return null;
  const log = (x, g) => x.map(v => Math.log(1 + v * g)), A = rise(log(low, 40)), H = rise(log(high, 10)), K = rise(low, 6), S = rise(snap, 6);
  // every event counts for the speed; for telling the beat from what falls in between, the loud drums do
  const flat = A.map((v, i) => v + H[i] * 0.5), firm = K.map((v, i) => v + S[i] * SNARE), loud = firm.map((v, i) => v + flat[i] * SOFT), mean = l => l.reduce((s, i) => s + peak(loud, i), 0) / Math.max(1, l.length);
  let any = 0, best = null, good = 0; for (let i = 0; i < n; i++) any += peak(loud, i) / n;
  // each likely speed is tried to the end; the one whose beats meet the most sound for the time they take is right
  for (const P of spacings(flat)) { await sleep(0); const at = place(flat, firm, P), q = at.length > 3 ? (mean(at) - any) / P * pace(P, 1.2) : 0; if (q > good) { good = q; best = { at, bpm: 60 * FPS / P }; } }
  if (!best || mean(best.at) < any * 1.65) return null;  // noise or a held tone: nothing that repeats
  // a fast count in which every second beat is weak feels half as fast
  const two = [0, 1].map(o => best.at.filter((_, i) => i % 2 === o)), m = two.map(mean), s = m[1] > m[0] ? 1 : 0;
  if (best.bpm > 130 && m[1 - s] < m[s] * (best.bpm > 175 ? 0.8 : 0.65)) best = { at: two[s], bpm: best.bpm / 2 };
  best.one = bar(best.at, K, tones);
  return best;
}
/* which beat of four begins the bar: where the big drum is loudest and the chords change */
function bar(at, K, tones) {
  const k = [0, 0, 0, 0], d = [0, 0, 0, 0], c = [0, 0, 0, 0]; let old = null;
  at.forEach((x, i) => {
    k[i % 4] += peak(K, x); c[i % 4]++;
    // the notes between this beat and the next; one look at them every eight looks at the loudness
    const v = new Float32Array(12); for (let f = Math.ceil((x + 4) / 8), e = Math.floor((at[i + 1] || 0) / 8); f <= e; f++) tones[f - 1]?.forEach((t, j) => { v[j] += t; });
    let a = 0, p = 0, q = 0; if (old) for (let j = 0; j < 12; j++) { a += v[j] * old[j]; p += v[j] ** 2; q += old[j] ** 2; }
    if (p > 1e-6 && q > 1e-6) d[i % 4] += 1 - a / Math.sqrt(p * q);
    old = v;
  });
  const even = (l, soft) => { const m = l.reduce((s, x, i) => s + x / Math.max(1, c[i]) / 4, 0); return l.map((x, i) => (x / Math.max(1, c[i]) - m) / (m + soft)); }, K4 = even(k, 0.1), D4 = even(d, 0.08), all = K4.map((x, i) => x + D4[i]);
  return all.indexOf(Math.max(...all));
}
const TONE = 2048; let fft = null, win, key, re, im;
/* how much of each of the twelve notes there is in a sixth of a second */
function notes(x) {
  if (!fft) { fft = new FFT(TONE); re = new Float32Array(TONE); im = new Float32Array(TONE); win = re.map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / TONE)); key = Int8Array.from({ length: TONE / 2 }, (_, k) => { const f = k * RATE / 4 / TONE; return f > 125 && f < 1900 ? (Math.round(12 * Math.log2(f / 440)) + 120) % 12 : -1; }); }
  for (let i = 0; i < TONE; i++) { re[i] = x[i] * win[i]; im[i] = 0; }
  fft.run(re, im); const c = new Float32Array(12); for (let k = 1; k < TONE / 2; k++) if (key[k] >= 0) c[key[k]] += Math.sqrt(Math.hypot(re[k], im[k]));
  const m = c.reduce((s, v) => s + v / 12, 0); return c.map(v => v - m);
}
const peak = (f, x) => { const i = Math.round(x); return Math.max(f[i - 1] || 0, f[i] || 0, f[i + 1] || 0); };
/* 1 at a walking pace, less for anything much slower or faster */
const pace = (P, wide) => Math.exp(-0.5 * (Math.log2(60 * FPS / P / 116) / wide) ** 2);

/* the beats, once their spacing is known */
function place(flat, firm, P) {
  // strong beats: every one, or every second one of a fast piece. `pos` holds where they would fall, in D small steps each
  const n = flat.length, r = P > FPS * 0.55 ? 1 : 2, C = P * r, D = Math.round(C), pos = course(flat, C, D, P), N = Math.floor((pos.length - 1) / D), step = 4, span = 16, w = [];
  if (N < 2) return [];
  // how well the drums fit each place, looked at in stretches of 16 strong beats
  for (let k = 0; k < N; k += step) { const s = new Float32Array(D), a = Math.max(0, Math.min(N - span, k + step / 2 - span / 2)), b = Math.min(N, a + span); for (let i = a * D; i < b * D; i++) s[i % D] += peak(firm, pos[i]) / (b - a); w.push(s); }
  // the best way through all stretches: the place may shift a little, but it hardly ever jumps
  const small = Math.max(2, Math.round(D * 0.05)), from = []; let at = w[0];
  for (let k = 1; k < w.length; k++) {
    const s = new Float32Array(D), f = new Int32Array(D); let m = 0; for (let d = 1; d < D; d++) if (at[d] > at[m]) m = d;
    for (let d = 0; d < D; d++) { let v = at[m] - 4, g = m; for (let x = -small; x <= small; x++) { const y = (d + x + D) % D, z = at[y] - Math.abs(x) * STIFF; if (z > v) { v = z; g = y; } } s[d] = w[k][d] + v; f[d] = g; }
    at = s; from.push(f);
  }
  let d = 0; for (let i = 1; i < D; i++) if (at[i] > at[d]) d = i;
  const ph = [d]; for (let k = from.length - 1; k >= 0; k--) ph.push(d = from[k][d]);
  ph.reverse(); for (let k = 1; k < ph.length; k++) { while (ph[k] - ph[k - 1] > D / 2) ph[k] -= D; while (ph[k - 1] - ph[k] > D / 2) ph[k] += D; }
  const out = [];
  for (let k = -3 * r; k < (N + 3) * r; k++) {
    const x = Math.min(ph.length - 1, Math.max(0, (k / r - step / 2) / step)), i = Math.floor(x), u = x - i, a = ph[i], b = ph[Math.min(ph.length - 1, i + 1)], q = (Math.abs(b - a) > small ? (u < 0.5 ? a : b) : a + (b - a) * u) + k * D / r, f = Math.floor(q);
    if (f < 0 || f >= pos.length - 1) continue;
    const y = pos[f] + (pos[f + 1] - pos[f]) * (q - f); if (y >= n - 1 || (out.length && y - out[out.length - 1] < P * 0.5)) continue;
    // onto the sound itself, if there is one near
    let t = Math.round(y), v = 0; for (let j = Math.max(0, t - 3); j <= Math.min(n - 1, t + 3); j++) { const z = (firm[j] + flat[j] * 0.5) * (1 - Math.abs(j - y) * 0.12); if (z > v) { v = z; t = j; } }
    out.push(v > 1 ? t : y);
  }
  return out;
}

const W = Math.round(FPS * 0.8);
/* how much louder it just got, without the slow trend, at a common strength */
function rise(x, cap = Infinity) {
  const n = x.length, on = new Float32Array(n), f = new Float32Array(n); let s = 0, e = 0;
  for (let i = 1; i < n; i++) on[i] = Math.max(0, x[i] - x[i - 1]);
  for (let i = 0; i < n + W; i++) { if (i < n) s += on[i]; if (i >= W * 2) s -= on[i - W * 2]; const c = i - W; if (c >= 0 && c < n) { f[c] = Math.max(0, on[c] - s / (W * 2)); e += f[c] * f[c]; } }
  e = Math.sqrt(e / n) + 1e-4; for (let i = 0; i < n; i++) f[i] = Math.min(cap, f[i] / e);
  return f;
}

/* how well f repeats after L looks (not a whole number), within a..b */
function again(f, L, a, b) { const q = Math.floor(L), u = L - q; let s = 0; for (let i = a, e = b - q - 1; i < e; i++) s += f[i] * (f[i + q] * (1 - u) + f[i + q + 1] * u); return s / Math.max(1, b - q - 1 - a); }

/* the spacings that repeat best, also at two, three and four beats, each to a hundredth of a look */
function spacings(f) {
  const n = f.length, lo = Math.round(FPS * 60 / 185), hi = Math.round(FPS * 60 / 62), ac = new Float32Array(Math.min(Math.floor(n * 0.7), hi * 4 + 4)), q = new Float32Array(hi + 2);
  for (let L = lo; L < ac.length; L++) { let s = 0; for (let i = L; i < n; i++) s += f[i] * f[i - L]; ac[L] = s / (n - L); }
  const near = (L, m) => { let v = 0; for (let j = L * m - Math.ceil(m / 2); j <= L * m + Math.ceil(m / 2); j++) v = Math.max(v, ac[j] || 0); return v; };
  for (let L = lo; L <= hi; L++) q[L] = ((ac[L] || 0) + near(L, 2) + near(L, 3) * 0.6 + near(L, 4)) * pace(L, 0.8);
  const out = [], tops = []; for (let L = lo; L <= hi; L++) if (q[L] > 0 && q[L] >= q[L - 1] && q[L] >= q[L + 1]) tops.push(L);
  tops.sort((a, b) => q[b] - q[a]);
  for (const L of tops) if (out.length < 7 && !out.some(x => Math.abs(x / L - 1) < 0.05)) out.push(L);
  const fit = p => { let s = 0; for (const k of [4, 8, 16, 32]) if (p * k < n * 0.6) s += again(f, p * k, 0, n); return s; };
  return out.map(L => { let P = L, v = fit(P); for (const w of [0.025, 0.01, 0.002]) { const c = P; for (let k = -5; k <= 5; k++) { const p = c * (1 + k * w / 5), s = fit(p); if (s > v) { v = s; P = p; } } } return P; });
}

/* Players breathe: follows the speed in steps of a quarter percent, up to 6 % either way. Gives the place of every small step, D to a strong beat of length C. */
function course(f, C, D, P) {
  const n = f.length, M = 24, G = Math.round(C * 4), size = Math.round(C * 8), w = [];
  for (let k = 0; k * G < n; k++) {
    const a = Math.max(0, Math.min(n - size, Math.round((k + 0.5) * G - size / 2))), b = Math.min(n, a + size), s = new Float32Array(M * 2 + 1); let e = 0; for (let i = a; i < b; i++) e += f[i] * f[i];
    if (e / (b - a) > 0.02) for (let j = -M; j <= M; j++) { const p = P * (1 + j / 400); for (const m of [2, 4, 8]) if (m * p < (b - a) * 0.6) s[j + M] += again(f, m * p, a, b) / e * (b - a); }
    s[M] += 0.03; w.push(s);
  }
  const from = []; let at = w[0];
  for (let k = 1; k < w.length; k++) { const s = new Float32Array(M * 2 + 1), g = new Int32Array(M * 2 + 1); for (let j = 0; j <= M * 2; j++) { let v = -1, h = j; for (let i = 0; i <= M * 2; i++) { const z = at[i] - Math.abs(i - j) * 0.05; if (z > v) { v = z; h = i; } } s[j] = w[k][j] + v; g[j] = h; } at = s; from.push(g); }
  let j = 0; for (let i = 1; i <= M * 2; i++) if (at[i] > at[j]) j = i;
  const way = [j]; for (let k = from.length - 1; k >= 0; k--) way.push(j = from[k][j]);
  way.reverse();
  const pos = []; for (let y = 0; y < n;) { pos.push(y); const x = Math.min(way.length - 1, Math.max(0, y / G - 0.5)), i = Math.floor(x), a = way[i], b = way[Math.min(way.length - 1, i + 1)]; y += C * (1 + (a + (b - a) * (x - i) - M) / 400) / D; }
  return pos;
}
