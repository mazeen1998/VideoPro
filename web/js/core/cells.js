/* Split screen: several pictures share the frame, each filling a part of its own. Such a clip has
     cell = { g, id, i, gap, out, r, z, px, py }
   g: which split screen it belongs to, id: the arrangement, i: its part of it, gap and out: the space between the parts and
   around them, r: how round the corners are, z: how much the picture is enlarged inside its part, px and py: how far it is
   moved there, from -1 to 1. A small picture that lies on a big one can also be moved (dx, dy) and sized (k) as a whole.
   Place, size and crop of the clip are worked out from these. */
import { clamp, clone, uid } from './util.js';
import { lib } from '../media/media.js';

/* Every letter is one part, drawn on a small grid: AB/CD is two rows of two. */
const GRIDS = `A/B AB AAB ABB A/A/B A/B/B A/B/C ABC AA/BC AB/CC AB/AC AB/CB AA/AA/BC AAB/AAC ABB/CBB ABBC A/B/B/C AB/CD A/B/C/D ABCD AAA/BCD ABC/DDD AB/AC/AD AB/CB/DB AAA/AAA/BCD AAAB/AAAC/AAAD
AAB/CDD AB/AD/CD AA/BC/DD AAABBB/CCDDEE AABBCC/DDDEEE AAB/CEB/CDD ABC/ADE ABC/DEC AB/CC/DE AAAA/AAAA/BCDE A/B/C/D/E ABCDE AB/AC/DC/DE AB/CD/EF ABC/DEF AAB/AAC/DEF ABB/CBB/DEF AA/BC/DE/FF AB/AC/DC/DE/FE
AAABBB/CCDDEE/FFFGGG ABC/ADE/AFG AAA/BCD/EFG AABC/AADE/FFGG AB/CD/EF/GH ABCD/EFGH ABC/DDE/FGH AAAB/AAAC/AAAD/EFGH ABC/DEF/GHI AABC/AADE/FGHI`.split(/\s+/);
/* One picture fills the frame and small square ones lie on it: [across 0..1, down 0..1, size, steps along, steps down]. */
const SMALL = { 'in 2 a': [[1, 0, 0.34]], 'in 2 b': [[1, 1, 0.34]], 'in 2 c': [[0, 1, 0.34]], 'in 2 d': [[0.5, 1, 0.42]], 'in 2 e': [[0.5, 0.5, 0.62]], 'in 3 a': [[1, 0, 0.3], [1, 0, 0.3, 0, 1]], 'in 3 b': [[0, 1, 0.38], [1, 1, 0.38]], 'in 4 a': [[0.5, 1, 0.27, -1], [0.5, 1, 0.27], [0.5, 1, 0.27, 1]] };

export const LAYOUTS = new Map(GRIDS.map(id => {
  const rows = id.split('/'), W = rows[0].length, H = rows.length, seen = new Map(); rows.forEach((s, y) => [...s].forEach((k, x) => { const b = seen.get(k) || [x, y, x, y]; seen.set(k, [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]); }));
  const parts = [...seen].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, [a, b, c, d]]) => [a / W, b / H, (c - a + 1) / W, (d - b + 1) / H]); return [id, { id, n: parts.length, parts }];
}));
for (const [id, small] of Object.entries(SMALL)) LAYOUTS.set(id, { id, n: small.length + 1, small });
export const layoutsFor = n => [...LAYOUTS.values()].filter(l => l.n === n);
export const MOST = 9;

/* one part in dots of a frame of W by H: [left, top, width, height] */
export function partOf({ id, i, gap = 0, out = 0, dx: ox = 0, dy: oy = 0, k: big = 1 }, W, H) {
  const L = LAYOUTS.get(id), u = Math.min(W, H);
  if (L.small) { if (!i) return [0, 0, W, H]; const [ax, ay, k, dx = 0, dy = 0] = L.small[i - 1], s = Math.round(k * u), m = (0.045 + out) * u, step = s + Math.max(0.018, gap) * u, z = Math.round(s * big), e = (s - z) / 2; return [Math.round(m + ax * (W - 2 * m - s) + dx * step + e + ox * W), Math.round(m + ay * (H - 2 * m - s) + dy * step + e + oy * H), z, z]; }
  const g = gap * u, o = out * u - g / 2, w = W - 2 * o, h = H - 2 * o, [x, y, a, b] = L.parts[i], l = Math.round(o + x * w + g / 2), t = Math.round(o + y * h + g / 2);
  return [l, t, Math.max(4, Math.round(o + (x + a) * w - g / 2) - l), Math.max(4, Math.round(o + (y + b) * h - g / 2) - t)];
}
const thinnest = (q, W, H) => { const L = LAYOUTS.get(q.id); let s = Infinity; for (let i = 0; i < L.n; i++) { if (L.small && i !== q.i) continue; const [, , w, h] = partOf({ ...q, i }, W, H); s = Math.min(s, w, h); } return s; };
const quarters = v => ((Math.round((v || 0) / 90) % 4) + 4) % 4;

/* how far, in dots, the picture can go from the middle of its part, across and down */
export function room(p, c) {
  const m = lib.get(c.media), q = c.cell; if (!m?.rec.w) return [0, 0]; const [, , w, h] = partOf(q, p.w, p.h), side = quarters(c.rot) % 2, W = side ? m.rec.h : m.rec.w, H = side ? m.rec.w : m.rec.h, s = sizeIn(q, w, h, W, H);
  return [Math.abs(W * s - w) / 2, Math.abs(H * s - h) / 2];
}
/* fills the part, enlarged by z. Below 1 more of the picture shows, until all of it does */
const sizeIn = (q, w, h, W, H) => Math.max(Math.max(w / W, h / H) * (q.z || 1), Math.min(w / W, h / H));
/* the value of z at which the whole picture just shows */
export function wholeZ(p, c) { const m = lib.get(c.media), [, , w, h] = partOf(c.cell, p.w, p.h), side = quarters(c.rot) % 2, a = (side ? h : w) / m.rec.w, b = (side ? w : h) / m.rec.h; return Math.min(a, b) / Math.max(a, b); }
/* puts a clip where its part is */
export function fitCell(p, c) {
  const q = c.cell, m = lib.get(c.media), L = q && LAYOUTS.get(q.id); if (!L || !m?.rec.w || q.i >= L.n) return;
  const [x, y, w, h] = partOf(q, p.w, p.h), turn = quarters(c.rot), side = turn % 2, W = m.rec.w, H = m.rec.h, cw = side ? h : w, ch = side ? w : h, s = sizeIn(q, cw, ch, W, H), fw = Math.min(1, cw / (W * s)), fh = Math.min(1, ch / (H * s)), dw = W * fw * s, dh = H * fh * s;
  const px = q.px || 0, py = q.py || 0, [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][turn], lx = (px * cos + py * sin) * (c.flipX ? -1 : 1), ly = (py * cos - px * sin) * (c.flipY ? -1 : 1);      // the same move, seen from the picture
  const l = (1 - fw) / 2 * (1 - lx), t = (1 - fh) / 2 * (1 - ly), crop = [l, t, 1 - l - fw, 1 - t - fh].map(v => (v < 1e-6 ? 0 : v)); if (crop.some(v => v)) c.crop = crop; else delete c.crop;
  const at = { x: (x + w / 2 + (w - (side ? dh : dw)) / 2 * px) / p.w - 0.5, y: (y + h / 2 + (h - (side ? dw : dh)) / 2 * py) / p.h - 0.5, scale: s / Math.min(p.w / (W * fw), p.h / (H * fh)), rot: turn === 3 ? -90 : turn * 90 };
  Object.assign(c, at); delete c.fit; delete c.path; for (const k of c.kf || []) for (const n of Object.keys(at)) if (k[n] !== undefined) k[n] = at[n];
  const r = q.r && !(L.small && !q.i) ? clamp(q.r * thinnest(q, p.w, p.h) / Math.min(dw, dh), 0, 1) : 0; if (r) c.style = { ...c.style, r }; else if (c.style?.r) { c.style = { ...c.style }; delete c.style.r; }
}
export const fitCells = p => { for (const c of [...p.main, ...p.items]) if (c.cell) fitCell(p, c); };
/* an ordinary clip again, with its whole picture */
export function uncell(c) { delete c.cell; delete c.crop; if (c.style) { c.style = { ...c.style }; delete c.style.r; } }
/* copies belong to a split screen of their own */
export function regroup(list) { const as = new Map(); for (const c of list) if (c.cell) { if (!as.has(c.cell.g)) as.set(c.cell.g, uid()); c.cell = { ...clone(c.cell), g: as.get(c.cell.g) }; } }
