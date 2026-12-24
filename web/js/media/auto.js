/* Automatic light and colour. A few pictures of the clip are looked at, and the same sliders are set that a person would
   move, so everything can still be changed afterwards. The sums are those of grade() in render/shaders.js. */
import { lib, still } from './media.js';
import { clamp } from '../core/util.js';

const step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/* what the light sliders make of a grey between 0 and 1 */
export function lit(c, a) {
  c *= 2 ** (a.ex * 1.6); if (a.ex > 0 && c >= 0.8) c = 0.8 + 0.2 * (1 - Math.exp(-(c - 0.8) / 0.2));
  c = (c - 0.5) * (1 + a.co * (a.co >= 0 ? 0.9 : 0.65)) + 0.5; const l = clamp(c, 0, 1);
  c += a.hi * 0.32 * step(0.35, 1, l) * (a.hi > 0 ? 1 - l * 0.55 : 1) + a.sh * 0.34 * (1 - step(0, 0.6, l)) * (a.sh > 0 ? 0.25 + l * 1.6 : 0.35 + l);
  return c + a.wh * 0.25 * step(0.6, 1, l) * l + a.bl * 0.22 * (1 - step(0, 0.35, l));
}
/* between which values the darkest, the middle and the brightest parts of a well-lit picture are. What is inside stays as it is */
const PART = [0.01, 0.05, 0.25, 0.5, 0.75, 0.95, 0.99], LOW = [0, 0.02, 0.15, 0.35, 0.54, 0.76, 0.88], HIGH = [0.09, 0.17, 0.37, 0.55, 0.77, 0.96, 1], COUNT = [1, 1, 1, 1.8, 1, 1, 1];
const MOST = { ex: 0.6, co: 0.35, hi: 0.4, sh: 0.4, wh: 0.4, bl: 0.4 };

/* pixels: red, green, blue, opacity, from 0 to 255. Gives the settings */
export function advise(pixels) {
  const H = new Uint32Array(256), P5 = Float64Array.from({ length: 256 }, (_, i) => (i / 255) ** 5); let n = 0, R = 0, G = 0, B = 0, k = 0, colour = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue; const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], y = r * 0.2126 + g * 0.7152 + b * 0.0722; H[Math.round(y)]++; n++; colour += Math.max(r, g, b) - Math.min(r, g, b);
    if (y > 15 && y < 247) { R += P5[r]; G += P5[g]; B += P5[b]; k++; }                  // bright parts count most: they show the colour of the light best
  }
  if (n < 50) return null; const at = PART.map(q => { let s = 0, i = 0; while (i < 255 && (s += H[i]) < q * n) i++; return i / 255; });
  const want = at.map((v, i) => clamp(v, LOW[i], HIGH[i])), a = { ex: 0, co: 0, hi: 0, sh: 0, wh: 0, bl: 0 };
  const cost = () => { let s = 0, was = -1; at.forEach((v, i) => { const q = lit(v, a); s += COUNT[i] * (q - want[i]) ** 2; if (q < was + (v - (at[i - 1] ?? 0)) * 0.3) s += 0.02; was = q; }); for (const q in a) s += 0.012 * a[q] * a[q]; return s; };
  let best = cost(); for (let d = 0.16; d > 0.008; d /= 2) for (let turn = 0; turn < 12; turn++) { let moved = false; for (const q in a) for (const s of [d, -d]) { const was = a[q]; a[q] = clamp(was + s, -MOST[q], MOST[q]); const c = cost(); if (c < best - 1e-7) { best = c; moved = true; } else a[q] = was; } if (!moved) break; }
  // the light's own colour. A little of it is normal and stays, of the rest about two thirds are taken off
  let wa = 0, ti = 0; if (k > 20) { const [r, g, b] = [R, G, B].map(v => (v / k) ** 0.2), s = 0.5 / ((r + g + b) / 3), less = (v, q) => Math.sign(v) * Math.max(0, Math.abs(v) - q) * 0.65; wa = clamp(less((b - r) * s, 0.05) / 0.24, -0.35, 0.35); ti = clamp(less((g - (r + b) / 2) * s, 0.03) / 0.135, -0.2, 0.2); }
  const vi = clamp((0.22 - colour / n / 255) * 0.9, 0, 0.2), out = { ...a, wa, ti, vi }; for (const q in out) { out[q] = Math.round(out[q] * 100) / 100; if (Math.abs(out[q]) < 0.02) out[q] = 0; } return out;
}
/* the same for a clip: from one to four of its pictures, only the part that is shown */
export async function autoLook(c) {
  const m = lib.get(c.media); if (!m) return null; const film = c.type === 'video', span = c.out - c.in, parts = film ? (span < 1 ? [0.5] : span < 4 ? [0.2, 0.75] : [0.12, 0.37, 0.62, 0.87]) : [0], all = [];
  for (const q of parts) { const v = await still(m, film ? c.in + span * q : 0, 144); if (!v) continue; const [l, t, r, b] = c.crop || [0, 0, 0, 0], x = Math.floor(l * v.width), y = Math.floor(t * v.height), w = Math.max(1, Math.round((1 - l - r) * v.width)), h = Math.max(1, Math.round((1 - t - b) * v.height)); all.push(v.getContext('2d').getImageData(x, y, w, h).data); }
  if (!all.length) return null; const one = new Uint8ClampedArray(all.reduce((s, d) => s + d.length, 0)); let o = 0; for (const d of all) { one.set(d, o); o += d.length; } return advise(one);
}
