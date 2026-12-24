/* Reads WebM and MKV files into the same kind of sample list as mp4.js */
import { avcCodec, hevcCodec, av1Codec, ascInfo, colorOf, finish, list } from './mp4.js';

const MASTER = new Set([0x18538067, 0x1549A966, 0x1654AE6B, 0xAE, 0xE0, 0xE1, 0x55B0, 0x1F43B675, 0xA0]);
const TOP = new Set([0x1F43B675, 0x1C53BB6B, 0x1254C367, 0x1941A469, 0x1043A770, 0x114D9B74, 0x1549A966, 0x1654AE6B]);

/* a forward reader over big windows, since the whole file is walked once */
class Walk {
  constructor(src) { this.src = src; this.pos = 0; this.a = 0; this.buf = new Uint8Array(0); }
  async need(n) {
    if (this.pos >= this.a && this.pos + n <= this.a + this.buf.length) return;
    this.a = this.pos;
    this.buf = await this.src.read(this.pos, Math.max(n, 1 << 22));
  }
  u8(o = 0) { return this.buf[this.pos - this.a + o]; }
  take(n) { const s = this.pos - this.a; this.pos += n; return this.buf.subarray(s, s + n); }
}
const uint = b => { let v = 0; for (const x of b) v = v * 256 + x; return v; };
const flt = b => { const d = new DataView(b.buffer, b.byteOffset, b.byteLength); return b.length === 4 ? d.getFloat32(0) : b.length === 8 ? d.getFloat64(0) : 0; };
const text = b => new TextDecoder().decode(b).replace(/\0+$/, '');

/* a number whose length is marked by its leading zero bits */
function vint(b, p, keep) {
  const f = b[p]; let n = 1, m = 128;
  while (n <= 8 && !(f & m)) { n++; m >>= 1; }
  if (n > 8) return { len: 1, v: 0, bad: true };
  let v = keep ? f : f & (m - 1), ones = (f & (m - 1)) === m - 1;
  for (let i = 1; i < n; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 255) ones = false; }
  return { len: n, v, unknown: ones };
}

export async function readWebm(src) {
  const w = new Walk(src), tracks = new Map();
  let scale = 1e6, cur = null, clusterT = 0, dur = 0;

  const block = (b, group) => {
    const num = vint(b, 0), tr = tracks.get(num.v);
    if (!tr) return;
    const p = num.len, rel = ((b[p] << 8) | b[p + 1]) << 16 >> 16, fl = b[p + 2], lace = (fl >> 1) & 3;
    const base = w.pos - b.length, t = clusterT + rel, key = group ? !group.ref : !!(fl & 128);
    let at = p + 3;
    const add = (o, size, k) => tr.rows.push([t, k, base + o, size, key ? 1 : 0, group ? group.dur : 0]);
    if (!lace) { add(at, b.length - at, 0); return; }
    const n = b[at++] + 1, sizes = [];
    if (lace === 2) { const s = (b.length - at) / n; for (let i = 0; i < n; i++) sizes.push(s); }
    else if (lace === 1) { let sum = 0; for (let i = 0; i < n - 1; i++) { let s = 0, c; do { c = b[at++]; s += c; } while (c === 255); sizes.push(s); sum += s; } sizes.push(b.length - at - sum); }
    else {
      let x = vint(b, at); at += x.len; let s = x.v, sum = s; sizes.push(s);
      for (let i = 1; i < n - 1; i++) { x = vint(b, at); at += x.len; s += x.v - (2 ** (7 * x.len - 1) - 1); sizes.push(s); sum += s; }
      sizes.push(b.length - at - sum);
    }
    sizes.forEach((s, i) => { add(at, s, i); at += s; });
  };

  const walk = async (end, parent, group) => {
    while (w.pos < end) {
      await w.need(16);
      if (w.pos - w.a >= w.buf.length) return;
      const id = vint(w.buf, w.pos - w.a, true);
      if (id.bad) return;
      // a cluster of unknown length ends where the next top-level part begins
      if (parent === 0x1F43B675 && TOP.has(id.v)) return;
      const sz = vint(w.buf, w.pos - w.a + id.len);
      const start = w.pos + id.len + sz.len, stop = sz.unknown ? end : Math.min(end, start + sz.v);
      w.pos = start;
      if (MASTER.has(id.v)) {
        if (id.v === 0xAE) cur = { rows: [], rot: 0, par: 1, ts: 1e9, rate: 8000, ch: 1, color: [] };
        const g = id.v === 0xA0 ? { ref: false, dur: 0 } : group;
        if (id.v === 0xA0) {                         // a block with extra facts: the facts can follow the block
          await w.need(sz.v);
          const b = w.take(sz.v), at = w.pos - sz.v; let blk = null;
          for (let p = 0; p < b.length;) {
            const i = vint(b, p, true), s = vint(b, p + i.len), q = p + i.len + s.len;
            if (i.v === 0xA1) blk = [q, s.v]; else if (i.v === 0xFB) g.ref = true; else if (i.v === 0x9B) g.dur = uint(b.subarray(q, q + s.v));
            p = q + s.v;
          }
          if (blk) { const keep = w.pos; w.pos = at + blk[0] + blk[1]; block(b.subarray(blk[0], blk[0] + blk[1]), g); w.pos = keep; }
          continue;
        }
        await walk(stop, id.v, g);
        if (id.v === 0xAE && cur) { tracks.set(cur.num, cur); cur = null; }
        if (!sz.unknown) w.pos = stop;
        continue;
      }
      if (id.v === 0xA3) { await w.need(sz.v); const b = w.take(sz.v); block(b, null); continue; }
      if (sz.v > 1 << 20) { w.pos = stop; continue; }
      await w.need(sz.v);
      const b = w.take(sz.v);
      switch (id.v) {
        case 0x2AD7B1: scale = uint(b); break;
        case 0x4489: dur = flt(b); break;
        case 0xE7: clusterT = uint(b); break;
        case 0xD7: cur.num = uint(b); break;
        case 0x83: cur.type = uint(b) === 1 ? 'video' : uint(b) === 2 ? 'audio' : 'other'; break;
        case 0x86: cur.cid = text(b); break;
        case 0x63A2: cur.priv = b.slice(); break;
        case 0x23E383: cur.defDur = uint(b); break;
        case 0x56AA: cur.delay = uint(b); break;
        case 0xB0: cur.w = uint(b); break;
        case 0xBA: cur.h = uint(b); break;
        case 0x54B0: cur.showW = uint(b); break;
        case 0x54BA: cur.showH = uint(b); break;
        case 0x55B1: cur.color[2] = uint(b); break;
        case 0x55BA: cur.color[1] = uint(b); break;
        case 0x55BB: cur.color[0] = uint(b); break;
        case 0x55B9: cur.color[3] = uint(b) === 2; break;
        case 0xB5: cur.rate = flt(b); break;
        case 0x9F: cur.ch = uint(b); break;
        case 0x6264: cur.bits = uint(b); break;
      }
    }
  };
  await walk(src.size, 0, null);

  const out = [];
  for (const tr of tracks.values()) {
    if ((tr.type !== 'video' && tr.type !== 'audio') || !tr.rows.length) continue;
    const c = tr.cid || '', p = tr.priv;
    if (c === 'V_MPEG4/ISO/AVC' && p) { tr.codec = avcCodec(p); tr.desc = p; }
    else if (c === 'V_MPEGH/ISO/HEVC' && p) { tr.codec = hevcCodec(p); tr.desc = p; }
    else if (c === 'V_MPEG4/ISO/AVC') {              // the setup data travels inside the pictures instead
      const f = await src.read(tr.rows[0][2], Math.min(tr.rows[0][3], 4096)); tr.codec = 'avc1.640028';
      for (let i = 0; i + 7 < f.length; i++) if (!f[i] && !f[i + 1] && f[i + 2] === 1 && (f[i + 3] & 31) === 7) { tr.codec = 'avc1.' + [f[i + 4], f[i + 5], f[i + 6]].map(x => x.toString(16).padStart(2, '0')).join(''); break; }
    }
    else if (c === 'V_MPEGH/ISO/HEVC') tr.codec = 'hev1.1.6.L153.B0';
    else if (c === 'V_AV1') tr.codec = p && p.length > 3 ? av1Codec(p) : 'av01.0.12M.08';
    else if (c === 'V_VP8') tr.codec = 'vp8';
    else if (c === 'V_VP9') { const f = (await src.read(tr.rows[0][2], 1))[0], prof = ((f >> 5) & 1) | ((f >> 3) & 2); tr.codec = `vp09.0${prof}.51.${prof > 1 ? '10' : '08'}`; }
    else if (c === 'A_OPUS') { tr.codec = 'opus'; tr.desc = p; tr.rate = 48000; }
    else if (c === 'A_VORBIS' && p) { tr.codec = 'vorbis'; tr.desc = p; }
    else if (c.startsWith('A_AAC') && p) { const i = ascInfo(p); tr.codec = 'mp4a.40.' + i.type; tr.desc = p; tr.rate = i.rate; if (i.ch) tr.ch = i.ch; }
    else if (c === 'A_MPEG/L3') tr.codec = 'mp3';
    else if (c === 'A_FLAC' && p) { tr.codec = 'flac'; tr.desc = p; }
    else if (c.startsWith('A_PCM/')) { tr.codec = 'pcm'; tr.pcm = { fmt: c.includes('FLOAT') ? 'f' : tr.bits === 8 ? 'u' : 's', bytes: (tr.bits || 16) / 8, little: !c.includes('BIG') }; }
    else tr.bad = c;
    if (tr.color.length) tr.color = colorOf(tr.color[0], tr.color[1], tr.color[2], tr.color[3]); else delete tr.color;
    if (tr.showW && tr.showH && tr.w && tr.h) { const r = (tr.showW / tr.showH) / (tr.w / tr.h); if (r > 0.2 && r < 5) tr.par = r; }

    const n = tr.rows.length, s = list(n), rows = tr.rows, unit = scale, each = tr.defDur || 0;
    for (let i = 0; i < n; i++) {
      const [t, k, off, size, key, d] = rows[i];
      s.pts[i] = s.dts[i] = t * unit + k * each - (tr.delay || 0); s.off[i] = off; s.size[i] = size; s.key[i] = key;
      s.dur[i] = d ? d * unit : each;
    }
    // where no length is stored, a sample lasts until the next one is shown
    if (!each) {
      const o = Array.from({ length: n }, (_, i) => i).sort((a, b) => s.pts[a] - s.pts[b]);
      for (let i = 0; i < n; i++) if (!s.dur[o[i]]) s.dur[o[i]] = i + 1 < n ? s.pts[o[i + 1]] - s.pts[o[i]] : i ? s.dur[o[i - 1]] : 33e6;
    }
    if (tr.type === 'audio') s.key.fill(1);
    s.n = n; delete tr.rows; delete tr.priv;
    out.push(finish(tr, s));
  }
  if (!out.length) throw new Error('No video or sound was found in this file.');
  return { container: 'webm', tracks: out, dur: dur * scale / 1e9 };
}
