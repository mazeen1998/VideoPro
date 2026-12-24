/* Filters. Each look is a short recipe, worked out once into a table of colours that the graphics card applies.
   A .cube file from another program becomes the same kind of table. */
import { clamp, rgbOf } from '../core/util.js';

const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const S = (x, k) => { const c = clamp(x, 0, 1); return c + k * (c - 0.5) * 4 * c * (1 - c); };      // contrast curve
/* recipe: ex exposure, co contrast, sa saturation, wa warmth, ti tint, fa faded blacks, sh/hi colour laid into shadows and
   highlights (with strength), ga gamma per colour, bw black and white weights, mx colour mixing, hu hue turn, vi vibrance */
const F = (id, name, cat, r) => ({ id, name, cat, r });
export const FILTERS = [
  F('clean', 'Clean', 'Natural', { ex: 0.05, co: 0.12, vi: 0.18 }),
  F('crisp', 'Crisp', 'Natural', { co: 0.35, sa: 0.08, ex: 0.03 }),
  F('bright', 'Bright', 'Natural', { ex: 0.17, co: 0.06, vi: 0.15, fa: 0.02 }),
  F('soft', 'Soft', 'Natural', { ex: 0.07, co: -0.2, sa: -0.06, fa: 0.05, wa: 0.05 }),
  F('vivid', 'Vivid', 'Natural', { co: 0.25, vi: 0.55, sa: 0.1 }),
  F('skin', 'Fair skin', 'Portrait', { ex: 0.1, co: -0.05, wa: 0.05, ti: 0.06, sh: ['#c48a86', 0.06], hi: ['#ffe9df', 0.18] }),
  F('peach', 'Peach', 'Portrait', { ex: 0.07, wa: 0.14, ti: 0.08, sa: -0.06, hi: ['#ffd9c2', 0.25], fa: 0.03 }),
  F('rose', 'Rose', 'Portrait', { ex: 0.05, ti: 0.2, sa: -0.05, sh: ['#7a4a64', 0.15], hi: ['#ffdfe8', 0.25] }),
  F('honey', 'Honey', 'Portrait', { wa: 0.28, ex: 0.04, co: 0.08, hi: ['#ffe2a8', 0.25] }),
  F('milk', 'Milk', 'Portrait', { ex: 0.14, co: -0.15, sa: -0.18, fa: 0.07, hi: ['#f3f1ff', 0.2] }),
  F('tealor', 'Teal and orange', 'Cinema', { co: 0.22, sh: ['#0a5a6e', 0.34], hi: ['#ffb673', 0.3], vi: 0.1 }),
  F('block', 'Blockbuster', 'Cinema', { co: 0.35, sh: ['#06384e', 0.38], hi: ['#ffc48a', 0.22], ex: -0.04, sa: 0.05 }),
  F('noir', 'Night city', 'Cinema', { ex: -0.06, co: 0.3, wa: -0.2, sh: ['#141d52', 0.34], hi: ['#ffd2a0', 0.16] }),
  F('drama', 'Drama', 'Cinema', { co: 0.5, sa: -0.32, ex: -0.03, sh: ['#1c2430', 0.25] }),
  F('desert', 'Desert', 'Cinema', { wa: 0.34, co: 0.2, sa: -0.1, sh: ['#5a3418', 0.24], hi: ['#ffe0a6', 0.3] }),
  F('matrix', 'Code green', 'Cinema', { co: 0.25, sa: -0.35, sh: ['#06381c', 0.4], hi: ['#d4ffd8', 0.24] }),
  F('moon', 'Moonlight', 'Cinema', { ex: -0.14, sa: -0.35, wa: -0.38, co: 0.15, sh: ['#0a1c48', 0.35] }),
  F('bleach', 'Silver film', 'Cinema', { co: 0.55, sa: -0.55, ex: 0.05 }),
  F('kodak', 'Gold film', 'Film', { co: 0.14, wa: 0.16, sa: 0.08, fa: 0.045, ga: [0.94, 1, 1.08], hi: ['#fff0cf', 0.2] }),
  F('fuji', 'Green film', 'Film', { co: 0.12, sa: 0.06, ga: [1.03, 0.95, 1.01], sh: ['#1e4a40', 0.16], hi: ['#fff6e8', 0.12], fa: 0.03 }),
  F('portra', 'Portrait film', 'Film', { ex: 0.06, co: -0.04, wa: 0.09, sa: -0.08, fa: 0.05, sh: ['#4d5a50', 0.12], hi: ['#ffe8d0', 0.2] }),
  F('fade', 'Faded', 'Film', { co: -0.22, sa: -0.25, fa: 0.13, wa: 0.05 }),
  F('retro', '1970s', 'Film', { wa: 0.24, sa: -0.12, fa: 0.1, co: -0.08, sh: ['#4a2c3c', 0.22], hi: ['#ffe7a4', 0.32] }),
  F('polar', 'Instant photo', 'Film', { ex: 0.08, co: 0.08, fa: 0.085, ga: [0.96, 0.98, 1.06], sh: ['#274a5c', 0.22], hi: ['#fff1d2', 0.22] }),
  F('cross', 'Cross process', 'Film', { co: 0.4, ga: [0.92, 0.95, 1.18], sh: ['#0c3a4e', 0.24], hi: ['#f6ffb0', 0.26], sa: 0.15 }),
  F('mist', 'Morning mist', 'Mood', { ex: 0.06, co: -0.3, wa: -0.12, fa: 0.1, sa: -0.18 }),
  F('ocean', 'Ocean', 'Mood', { wa: -0.22, co: 0.1, sh: ['#054c66', 0.26], hi: ['#d9fbff', 0.22], vi: 0.15 }),
  F('forest', 'Forest', 'Mood', { ga: [1.05, 0.93, 1.07], co: 0.12, sh: ['#12341e', 0.25], sa: -0.05 }),
  F('sunset', 'Sunset', 'Mood', { wa: 0.3, ti: 0.1, co: 0.12, sh: ['#5a1f56', 0.28], hi: ['#ffc777', 0.36] }),
  F('neon', 'Neon', 'Mood', { co: 0.3, vi: 0.4, sh: ['#2a0a6a', 0.42], hi: ['#ff9be0', 0.24] }),
  F('lilac', 'Lilac', 'Mood', { ti: 0.18, ex: 0.05, fa: 0.05, sh: ['#4c3a7c', 0.25], hi: ['#f1e4ff', 0.24] }),
  F('autumn', 'Autumn', 'Mood', { mx: [1.05, 0.14, -0.1, 0.12, 0.88, 0, 0, 0.12, 0.8], wa: 0.12, co: 0.12, sa: 0.05 }),
  F('winter', 'Winter', 'Mood', { ex: 0.09, wa: -0.25, sa: -0.22, co: 0.1, hi: ['#eaf5ff', 0.26] }),
  F('food', 'Delicious', 'Mood', { ex: 0.07, wa: 0.13, vi: 0.42, co: 0.15 }),
  F('mono', 'Mono', 'Black and white', { bw: [0.3, 0.59, 0.11], co: 0.1 }),
  F('silver', 'High contrast', 'Black and white', { bw: [0.42, 0.45, 0.13], co: 0.65, ex: 0.03 }),
  F('ash', 'Soft grey', 'Black and white', { bw: [0.33, 0.5, 0.17], co: -0.22, fa: 0.1 }),
  F('red', 'Red filter', 'Black and white', { bw: [0.85, 0.2, -0.05], co: 0.35 }),
  F('sepia', 'Sepia', 'Black and white', { bw: [0.35, 0.55, 0.1], co: 0.06, fa: 0.04, sh: ['#3c2412', 0.42], hi: ['#ffeccb', 0.5] }),
  F('blueprint', 'Cyanotype', 'Black and white', { bw: [0.3, 0.55, 0.15], co: 0.2, sh: ['#052a5c', 0.75], hi: ['#eaf6ff', 0.4] })
];
export const FMAP = new Map(FILTERS.map(f => [f.id, f]));

export function applyRecipe(r, R, G, B) {
  if (r.ex) { const k = 2 ** (r.ex * 1.8); R *= k; G *= k; B *= k; const sh = v => (v > 0.8 ? 0.8 + 0.2 * (1 - Math.exp(-(v - 0.8) / 0.2)) : v); if (r.ex > 0) { R = sh(R); G = sh(G); B = sh(B); } }
  if (r.mx) { const m = r.mx, a = R, b = G, c = B; R = a * m[0] + b * m[1] + c * m[2]; G = a * m[3] + b * m[4] + c * m[5]; B = a * m[6] + b * m[7] + c * m[8]; }
  if (r.bw) { const l = R * r.bw[0] + G * r.bw[1] + B * r.bw[2]; R = G = B = l; }
  if (r.wa) { R += r.wa * 0.2 * (1 - R * 0.5); G += r.wa * 0.035; B -= r.wa * 0.2 * (0.35 + B * 0.65); }
  if (r.ti) { G -= r.ti * 0.13 * (0.4 + G); R += r.ti * 0.05; B += r.ti * 0.05; }
  if (r.co) { R = S(R, r.co); G = S(G, r.co); B = S(B, r.co); }
  if (r.ga) { R = Math.max(0, R) ** r.ga[0]; G = Math.max(0, G) ** r.ga[1]; B = Math.max(0, B) ** r.ga[2]; }
  let l = clamp(lum(R, G, B), 0, 1);
  for (const [k, w] of [['sh', (1 - l) ** 1.7], ['hi', l ** 1.5]]) if (r[k]) {
    const [a, b, c] = rgbOf(r[k][0]), m = lum(a, b, c) || 0.01, f = r[k][1] * w, add = k === 'sh' ? 0.4 : 0;     // tints without changing the brightness much
    R += f * (l * a / m + add * (a - m) - R); G += f * (l * b / m + add * (b - m) - G); B += f * (l * c / m + add * (c - m) - B);
  }
  if (r.sa || r.vi) {
    l = lum(R, G, B); const mx = Math.max(R, G, B), mn = Math.min(R, G, B), k = 1 + (r.sa || 0) + (r.vi || 0) * (1 - clamp(mx - mn, 0, 1));
    R = l + (R - l) * k; G = l + (G - l) * k; B = l + (B - l) * k;
  }
  if (r.fa) { const f = r.fa, k = 1 - f * 1.35; R = R * k + f; G = G * k + f; B = B * k + f; }
  return [R, G, B];
}
export const CUBE = 24;
export function filterCube(f, n = CUBE) {
  const d = new Uint8Array(n * n * n * 4);
  let p = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const c = applyRecipe(f.r, r / (n - 1), g / (n - 1), b / (n - 1));
    d[p++] = clamp(c[0], 0, 1) * 255 + 0.5; d[p++] = clamp(c[1], 0, 1) * 255 + 0.5; d[p++] = clamp(c[2], 0, 1) * 255 + 0.5; d[p++] = 255;
  }
  return d;
}

/* reads a .cube file into { n, data } */
export function parseCube(text) {
  let n3 = 0, n1 = 0, lo = [0, 0, 0], hi = [1, 1, 1], title = '';
  const v = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l[0] === '#') continue;
    const w = l.split(/\s+/);
    if (w[0] === 'TITLE') title = l.slice(5).replace(/"/g, '').trim();
    else if (w[0] === 'LUT_3D_SIZE') n3 = +w[1];
    else if (w[0] === 'LUT_1D_SIZE') n1 = +w[1];
    else if (w[0] === 'DOMAIN_MIN') lo = w.slice(1, 4).map(Number);
    else if (w[0] === 'DOMAIN_MAX') hi = w.slice(1, 4).map(Number);
    else if (w.length >= 3 && !isNaN(+w[0])) v.push(+w[0], +w[1], +w[2]);
  }
  if (n3 > 1 && v.length >= n3 ** 3 * 3) {
    if (n3 > 65) throw new Error('This LUT is larger than 65 steps, which is not supported.');
    const d = new Uint8Array(n3 ** 3 * 4);
    if (lo.every(x => x === 0) && hi.every(x => x === 1)) for (let i = 0, p = 0; i < n3 ** 3 * 3; i += 3) { for (let j = 0; j < 3; j++) d[p++] = clamp(v[i + j], 0, 1) * 255 + 0.5; d[p++] = 255; }
    else {                                             // made for a wider range: read it back at 0..1
      const at = (r, g, b, j) => v[(b * n3 * n3 + g * n3 + r) * 3 + j];
      let p = 0;
      for (let b = 0; b < n3; b++) for (let g = 0; g < n3; g++) for (let r = 0; r < n3; r++) {
        const q = [r, g, b].map((x, i) => clamp((x / (n3 - 1) - lo[i]) / (hi[i] - lo[i]) * (n3 - 1), 0, n3 - 1)), f = q.map(Math.floor), c = q.map((x, i) => Math.min(n3 - 1, f[i] + 1)), k = q.map((x, i) => x - f[i]);
        for (let j = 0; j < 3; j++) {
          let s = 0;
          for (let m = 0; m < 8; m++) s += (m & 1 ? k[0] : 1 - k[0]) * (m & 2 ? k[1] : 1 - k[1]) * (m & 4 ? k[2] : 1 - k[2]) * at(m & 1 ? c[0] : f[0], m & 2 ? c[1] : f[1], m & 4 ? c[2] : f[2], j);
          d[p++] = clamp(s, 0, 1) * 255 + 0.5;
        }
        d[p++] = 255;
      }
    }
    return { n: n3, data: d, title };
  }
  if (n1 > 1 && v.length >= n1 * 3) {
    const n = 33, d = new Uint8Array(n ** 3 * 4), at = (x, j) => { const q = clamp((x - lo[j]) / (hi[j] - lo[j]), 0, 1) * (n1 - 1), i = Math.floor(q), k = q - i; return v[i * 3 + j] * (1 - k) + v[Math.min(n1 - 1, i + 1) * 3 + j] * k; };
    let p = 0;
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { d[p++] = clamp(at(r / (n - 1), 0), 0, 1) * 255 + 0.5; d[p++] = clamp(at(g / (n - 1), 1), 0, 1) * 255 + 0.5; d[p++] = clamp(at(b / (n - 1), 2), 0, 1) * 255 + 0.5; d[p++] = 255; }
    return { n, data: d, title };
  }
  throw new Error('This is not a .cube colour table that VideoPro can read.');
}

/* ---------- curves: a smooth line through the points, never overshooting between them ---------- */
export function curveLine(pts, n = 256) {
  const p = [...pts].sort((a, b) => a[0] - b[0]), m = p.length, out = new Float32Array(n);
  if (m < 2) { for (let i = 0; i < n; i++) out[i] = i / (n - 1); return out; }
  const d = [], t = new Array(m);
  for (let i = 0; i < m - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-4, p[i + 1][0] - p[i][0]));
  t[0] = d[0]; t[m - 1] = d[m - 2];
  for (let i = 1; i < m - 1; i++) t[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < m - 1; i++) { if (!d[i]) { t[i] = t[i + 1] = 0; continue; } const a = t[i] / d[i], b = t[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * d[i]; t[i + 1] = k * b * d[i]; } }
  for (let i = 0, j = 0; i < n; i++) {
    const x = i / (n - 1);
    if (x <= p[0][0]) { out[i] = p[0][1]; continue; }
    if (x >= p[m - 1][0]) { out[i] = p[m - 1][1]; continue; }
    while (x > p[j + 1][0]) j++;
    const h = p[j + 1][0] - p[j][0], u = (x - p[j][0]) / h, u2 = u * u, u3 = u2 * u;
    out[i] = clamp((2 * u3 - 3 * u2 + 1) * p[j][1] + (u3 - 2 * u2 + u) * h * t[j] + (3 * u2 - 2 * u3) * p[j + 1][1] + (u3 - u2) * h * t[j + 1], 0, 1);
  }
  return out;
}
export const flatCurve = c => !c || c.every(([x, y]) => Math.abs(x - y) < 0.002);
export function curveBytes(cv) {
  const m = curveLine(cv.m || [[0, 0], [1, 1]]), ch = ['r', 'g', 'b'].map(k => curveLine(cv[k] || [[0, 0], [1, 1]])), d = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) { for (let j = 0; j < 3; j++) d[i * 4 + j] = Math.round(m[Math.round(ch[j][i] * 255)] * 255); d[i * 4 + 3] = 255; }
  return d;
}

export const ADJ = [
  ['ex', 'Exposure'], ['br', 'Brightness'], ['co', 'Contrast'], ['hi', 'Highlights'], ['sh', 'Shadows'], ['wh', 'Whites'], ['bl', 'Blacks'], ['wa', 'Warmth'], ['ti', 'Tint'], ['sa', 'Saturation'], ['vi', 'Vibrance'], ['hu', 'Hue'],
  ['fa', 'Fade', 1], ['ve', 'Vignette'], ['gr', 'Grain', 1], ['sp', 'Sharpen', 1], ['cl', 'Clarity']
];
export const HUES = [['Red', '#ff4d4d'], ['Orange', '#ff9a3d'], ['Yellow', '#ffe14d'], ['Green', '#5fd35f'], ['Aqua', '#4fe0e0'], ['Blue', '#4d86ff'], ['Purple', '#a05cff'], ['Magenta', '#ff5cc8']];
