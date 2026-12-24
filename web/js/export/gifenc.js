/* Writes animated GIFs. Each picture gets the 255 colours that suit it best; parts that don't change are left out. */
export class GifWriter {
  constructor(w, h) { this.w = w; this.h = h; this.parts = [new Uint8Array([71, 73, 70, 56, 57, 97, w & 255, w >> 8, h & 255, h >> 8, 0x70, 0, 0, 0x21, 0xff, 11, 78, 69, 84, 83, 67, 65, 80, 69, 50, 46, 48, 3, 1, 0, 0, 0])]; this.last = null; }
  /* rgba pixels; delay in hundredths of a second */
  add(px, delay) {
    const { w, h } = this, n = w * h, idx = new Uint8Array(n), pal = palette(px, n), map = new Int16Array(32768).fill(-1), prev = this.last;
    const near = (r, g, b) => { const k = (r >> 3) << 10 | (g >> 3) << 5 | b >> 3; let v = map[k]; if (v < 0) { let d = 1e9; for (let i = 0; i < 255; i++) { const a = r - pal[i * 3], c = g - pal[i * 3 + 1], e = b - pal[i * 3 + 2], q = a * a * 2 + c * c * 4 + e * e * 3; if (q < d) { d = q; v = i; } } map[k] = v; } return v; };
    for (let i = 0, y = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const p = i * 4;
      if (prev && Math.abs(px[p] - prev[p]) + Math.abs(px[p + 1] - prev[p + 1]) + Math.abs(px[p + 2] - prev[p + 2]) < 9) { idx[i] = 255; continue; }      // same as before: see through
      const d = (BAYER[(y & 7) << 3 | x & 7] - 31.5) * 0.22, c = v => (v < 0 ? 0 : v > 255 ? 255 : v);
      idx[i] = near(c(px[p] + d) | 0, c(px[p + 1] + d) | 0, c(px[p + 2] + d) | 0);
      if (prev) { prev[p] = px[p]; prev[p + 1] = px[p + 1]; prev[p + 2] = px[p + 2]; }
    }
    if (!prev) this.last = new Uint8ClampedArray(px);
    this.parts.push(new Uint8Array([0x21, 0xf9, 4, 1 << 2 | 1, delay & 255, delay >> 8, 255, 0, 0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0x87]), pal, lzw(idx));
  }
  end() { this.parts.push(new Uint8Array([0x3b])); return this.parts; }
}
const BAYER = (() => { const m = new Uint8Array(64); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let v = 0; for (let b = 0; b < 3; b++) v = v << 2 | ((((x ^ y) >> b) & 1) << 1 | ((y >> b) & 1)); m[y << 3 | x] = v; } return m; })();
/* splits the picture's colours into boxes, always the box with the widest spread, until there are 255 */
function palette(px, n) {
  const cnt = new Uint32Array(32768), step = Math.max(1, Math.floor(n / 60000));
  for (let i = 0; i < n; i += step) { const p = i * 4; cnt[(px[p] >> 3) << 10 | (px[p + 1] >> 3) << 5 | px[p + 2] >> 3]++; }
  const cs = []; for (let i = 0; i < 32768; i++) if (cnt[i]) cs.push([i >> 10, (i >> 5) & 31, i & 31, Math.sqrt(cnt[i])]);
  const size = b => { const lo = [31, 31, 31], hi = [0, 0, 0]; let w = 0; for (const c of b) { for (let k = 0; k < 3; k++) { if (c[k] < lo[k]) lo[k] = c[k]; if (c[k] > hi[k]) hi[k] = c[k]; } w += c[3]; } const r = [(hi[0] - lo[0]) * 1.2, (hi[1] - lo[1]) * 1.6, hi[2] - lo[2]], ax = r[0] >= r[1] && r[0] >= r[2] ? 0 : r[1] >= r[2] ? 1 : 2; return { b, ax, w, score: r[ax] * Math.sqrt(w) }; };
  const boxes = [size(cs)];
  while (boxes.length < 255) {
    let m = -1, s = 0; boxes.forEach((q, i) => { if (q.b.length > 1 && q.score > s) { s = q.score; m = i; } }); if (m < 0) break;
    const { b, ax, w } = boxes[m]; b.sort((x, y) => x[ax] - y[ax]); let a = 0, i = 0; while (i < b.length - 1 && a + b[i][3] <= w / 2) a += b[i++][3]; i = Math.max(1, i);
    boxes.splice(m, 1, size(b.slice(0, i)), size(b.slice(i)));
  }
  const pal = new Uint8Array(768); boxes.forEach((q, i) => { let r = 0, g = 0, b = 0, w = 0; for (const c of q.b) { r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; w += c[3]; } pal[i * 3] = Math.round(r / w * 255 / 31); pal[i * 3 + 1] = Math.round(g / w * 255 / 31); pal[i * 3 + 2] = Math.round(b / w * 255 / 31); });
  return pal;
}
function lzw(idx) {
  const out = new Uint8Array(idx.length * 1.6 + 1024 | 0); let o = 0, buf = 0, bits = 0, size = 9, next = 258, at = 0;
  out[o++] = 8; at = o++; let cnt = 0;
  const byte = v => { out[o++] = v; if (++cnt === 255) { out[at] = 255; at = o++; cnt = 0; } };
  const put = c => { buf |= c << bits; bits += size; while (bits >= 8) { byte(buf & 255); buf >>>= 8; bits -= 8; } };
  const H = 8192, key = new Int32Array(H).fill(-1), val = new Uint16Array(H);
  put(256); let cur = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const c = idx[i], k = cur << 8 | c; let h = (k * 2654435761 >>> 19) & (H - 1);
    while (key[h] !== -1 && key[h] !== k) h = (h + 1) & (H - 1);
    if (key[h] === k) { cur = val[h]; continue; }
    put(cur);
    if (next < 4096) { key[h] = k; val[h] = next++; if (next - 1 === 1 << size && size < 12) size++; } else { put(256); key.fill(-1); next = 258; size = 9; }
    cur = c;
  }
  put(cur); put(257); if (bits) byte(buf & 255);
  out[at] = cnt; if (cnt) out[o++] = 0;
  return out.slice(0, o);
}
