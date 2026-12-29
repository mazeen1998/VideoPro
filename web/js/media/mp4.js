/* Reads MP4 and MOV files: finds the tracks and builds a list of every sample (a compressed picture or a piece of
   sound) with its time, place in the file, size, and whether it can be decoded on its own. */

const four = (d, p) => String.fromCharCode(d.getUint8(p), d.getUint8(p + 1), d.getUint8(p + 2), d.getUint8(p + 3));
const u64 = (d, p) => d.getUint32(p) * 4294967296 + d.getUint32(p + 4);
const s64 = (d, p) => Number(d.getBigInt64(p));
const hex2 = n => n.toString(16).padStart(2, '0');
const bytes = (d, a, b) => new Uint8Array(d.buffer, d.byteOffset + a, b - a).slice();

function each(d, a, b, fn) {
  while (a + 8 <= b) {
    let size = d.getUint32(a), head = 8;
    const type = four(d, a + 4);
    if (size === 1) { if (a + 16 > b) return; size = u64(d, a + 8); head = 16; } else if (size === 0) size = b - a;
    if (size < head) return;
    fn(type, a + head, Math.min(b, a + size), a);
    a += size;
  }
}

/* ---------- codec names, as the browser wants them ---------- */
export const avcCodec = c => 'avc1.' + hex2(c[1]) + hex2(c[2]) + hex2(c[3]);
export function hevcCodec(c, tag = 'hvc1') {
  const space = ['', 'A', 'B', 'C'][c[1] >> 6], idc = c[1] & 31, tier = c[1] & 32 ? 'H' : 'L';
  let f = ((c[2] << 24) | (c[3] << 16) | (c[4] << 8) | c[5]) >>> 0, rev = 0;
  for (let i = 0; i < 32; i++) { rev = ((rev << 1) | (f & 1)) >>> 0; f >>>= 1; }
  const cons = [...c.subarray(6, 12)];
  while (cons.length && !cons[cons.length - 1]) cons.pop();
  return `${tag}.${space}${idc}.${rev.toString(16).toUpperCase()}.${tier}${c[12]}${cons.map(x => '.' + x.toString(16).toUpperCase()).join('')}`;
}
export function av1Codec(c) {
  const prof = c[1] >> 5, level = c[1] & 31, tier = c[2] >> 7, high = (c[2] >> 6) & 1, twelve = (c[2] >> 5) & 1;
  return `av01.${prof}.${String(level).padStart(2, '0')}${tier ? 'H' : 'M'}.${high ? (twelve ? '12' : '10') : '08'}`;
}
export function ascInfo(a) {
  let bit = 0;
  const get = n => { let v = 0; while (n--) { v = (v << 1) | ((a[bit >> 3] >> (7 - (bit & 7))) & 1); bit++; } return v; };
  const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  let type = get(5); if (type === 31) type = 32 + get(6);
  const fi = get(4), rate = fi === 15 ? get(24) : RATES[fi] || 44100, ch = get(4);
  return { type, rate, ch: ch === 7 ? 8 : ch };
}
const PRIM = { 1: 'bt709', 5: 'bt470bg', 6: 'smpte170m', 9: 'bt2020', 12: 'smpte432' };
const TRAN = { 1: 'bt709', 6: 'smpte170m', 13: 'iec61966-2-1', 14: 'bt709', 15: 'bt709', 16: 'pq', 18: 'hlg' };
const MATR = { 0: 'rgb', 1: 'bt709', 5: 'bt470bg', 6: 'smpte170m', 9: 'bt2020-ncl' };
export function colorOf(p, t, m, full) {
  return { primaries: PRIM[p] || null, transfer: TRAN[t] || null, matrix: MATR[m] || null, fullRange: !!full };
}

function readEsds(d, a, b) {
  const out = {};
  a += 4;
  const desc = () => { const tag = d.getUint8(a++); let len = 0, c; do { c = d.getUint8(a++); len = (len << 7) | (c & 127); } while (c & 128 && a < b); return { tag, len }; };
  if (desc().tag !== 3) return out;
  a += 2; const fl = d.getUint8(a++);
  if (fl & 128) a += 2; if (fl & 64) a += 1 + d.getUint8(a); if (fl & 32) a += 2;
  if (desc().tag !== 4) return out;
  out.oti = d.getUint8(a); a += 13;
  if (a < b) { const x = desc(); if (x.tag === 5) out.asc = bytes(d, a, a + x.len); }
  return out;
}

const PCM = { sowt: ['s', 2, true], twos: ['s', 2, false], in24: ['s', 3, false], in32: ['s', 4, false], fl32: ['f', 4, false], fl64: ['f', 8, false], 'raw ': ['u', 1, true] };

function readEntry(d, a, b, tr) {
  each(d, a + 8, b, (type, x, y) => {
    if (tr.codec || tr.bad) return;
    if (tr.type === 'video') {
      tr.w = d.getUint16(x + 24); tr.h = d.getUint16(x + 26);
      const box = {};
      each(d, x + 78, y, (t, p, q) => { box[t] = [p, q]; });
      const cfg = k => box[k] && bytes(d, ...box[k]);
      if (box.avcC) { tr.desc = cfg('avcC'); tr.codec = avcCodec(tr.desc); }
      else if (box.hvcC) { tr.desc = cfg('hvcC'); tr.codec = hevcCodec(tr.desc, type === 'hev1' ? 'hev1' : 'hvc1'); }
      else if (box.av1C) { const c = cfg('av1C'); tr.codec = av1Codec(c); }
      else if (box.vpcC) { const c = cfg('vpcC'); tr.codec = type === 'vp08' ? 'vp8' : `vp09.${String(c[4]).padStart(2, '0')}.${String(c[5]).padStart(2, '0')}.${String(c[6] >> 4).padStart(2, '0')}`; }
      else tr.bad = type;
      if (box.colr && four(d, box.colr[0]) !== 'prof' && four(d, box.colr[0]) !== 'rICC') {
        const p = box.colr[0];
        tr.color = colorOf(d.getUint16(p + 4), d.getUint16(p + 6), d.getUint16(p + 8), four(d, p) === 'nclx' && d.getUint8(p + 10) & 128);
      }
      if (box.pasp) { const h = d.getUint32(box.pasp[0]), v = d.getUint32(box.pasp[0] + 4); if (h && v) tr.par = h / v; }
    } else if (tr.type === 'audio') {
      const ver = d.getUint16(x + 8);
      tr.ch = d.getUint16(x + 16); tr.rate = d.getUint32(x + 24) >>> 16;
      const bits = d.getUint16(x + 18);
      let c = x + 28 + (ver === 1 ? 16 : ver === 2 ? 36 : 0);
      if (ver === 2) { tr.rate = d.getFloat64(x + 32); tr.ch = d.getUint32(x + 40); }
      const box = {};
      const scan = (p, q) => each(d, p, q, (t, m, n) => { if (t === 'wave') scan(m, n); else box[t] = [m, n]; });
      scan(c, y);
      if (type === 'mp4a' || type === '.mp3') {
        const e = box.esds ? readEsds(d, ...box.esds) : {};
        if (type === '.mp3' || e.oti === 0x6b || e.oti === 0x69) tr.codec = 'mp3';
        else if (e.asc) { const i = ascInfo(e.asc); tr.desc = e.asc; tr.codec = 'mp4a.40.' + i.type; if (i.ch) tr.ch = i.ch; if (i.rate) tr.rate = i.rate; }
        else tr.bad = type;
      } else if (type === 'Opus' && box.dOps) {
        // the decoder wants the header an Ogg file would have, with little-endian numbers
        const o = bytes(d, ...box.dOps), h = new Uint8Array(8 + o.length);
        h.set([79, 112, 117, 115, 72, 101, 97, 100]); h.set(o, 8); h[8] = 1;
        h[10] = o[3]; h[11] = o[2]; h[12] = o[7]; h[13] = o[6]; h[14] = o[5]; h[15] = o[4]; h[16] = o[9]; h[17] = o[8];
        tr.codec = 'opus'; tr.desc = h; tr.rate = 48000; tr.ch = o[1];
      } else if (type === 'fLaC' && box.dfLa) {
        const f = bytes(d, box.dfLa[0] + 4, box.dfLa[1]), h = new Uint8Array(4 + f.length);
        h.set([102, 76, 97, 67]); h.set(f, 4); tr.codec = 'flac'; tr.desc = h;
      } else if (PCM[type] || type === 'lpcm' || type === 'ipcm' || type === 'fpcm') {
        let p = PCM[type];
        if (type === 'sowt' || type === 'twos') p = [bits === 8 ? 's' : 's', bits / 8 || 2, type === 'sowt'];
        else if (type === 'lpcm') { const fl = ver === 2 ? d.getUint32(x + 52) : 0, bd = ver === 2 ? d.getUint32(x + 48) : bits; p = [fl & 1 ? 'f' : 's', bd / 8, !(fl & 2)]; }
        else if (!p) { const c0 = box.pcmC ? box.pcmC[0] : 0; p = [type === 'fpcm' ? 'f' : 's', (c0 ? d.getUint8(c0 + 5) : bits) / 8, !!(c0 && d.getUint8(c0 + 4) & 1)]; }
        if (box.enda) p = [p[0], p[1], !!d.getUint16(box.enda[0])];
        tr.codec = 'pcm'; tr.pcm = { fmt: p[0], bytes: p[1], little: p[2] };
      } else tr.bad = type;
    }
  });
}

function readTrack(d, a, b, movScale) {
  const tr = { type: '', id: 0, rot: 0, par: 1, ts: 1, shift: 0 }, tab = {};
  each(d, a, b, (t, p, q) => {
    if (t === 'tkhd') {
      const v1 = d.getUint8(p) === 1;
      tr.id = d.getUint32(p + (v1 ? 20 : 12));
      const m = p + (v1 ? 52 : 40), A = d.getInt32(m), B = d.getInt32(m + 4), C = d.getInt32(m + 12), D = d.getInt32(m + 16);
      tr.flip = A * D - B * C < 0;                       // mirrored, left to right, after it was turned
      tr.rot = (Math.round(Math.atan2(B, tr.flip ? -A : A) / (Math.PI / 2)) * 90 + 360) % 360;
    } else if (t === 'edts') each(d, p, q, (t2, x, y) => {
      if (t2 !== 'elst') return;
      const v1 = d.getUint8(x) === 1, n = d.getUint32(x + 4);
      let k = x + 8, wait = 0, pieces = 0; const step = v1 ? 20 : 12;
      for (let i = 0; i < n && k + step <= y; i++, k += step) {
        const len = v1 ? u64(d, k) : d.getUint32(k), at = v1 ? s64(d, k + 8) : d.getInt32(k + 4);
        if (at === -1) { if (!pieces) wait += len / movScale; } else if (!pieces++) { tr.edit = at; tr.span = len / movScale; }                 // of several pieces only the beginning is honoured: they are rare
      }
      tr.wait = wait; if (pieces !== 1) tr.span = 0;
    });
    else if (t === 'mdia') each(d, p, q, (t2, x, y) => {
      if (t2 === 'mdhd') { const v1 = d.getUint8(x) === 1; tr.ts = d.getUint32(x + (v1 ? 20 : 12)) || 1; }
      else if (t2 === 'hdlr') { const h = four(d, x + 8); tr.type = h === 'vide' ? 'video' : h === 'soun' ? 'audio' : h; }
      else if (t2 === 'minf') each(d, x, y, (t3, u, v) => {
        if (t3 === 'stbl') each(d, u, v, (t4, m, n) => { if (t4 === 'stsd') readEntry(d, m, n, tr); else tab[t4] = [m, n]; });
      });
    });
  });
  tr.tab = tab;
  return tr;
}

/* sample lists from the tables of an ordinary (not fragmented) file */
function readTables(d, tr) {
  const { stsz, stz2, stco, co64, stsc, stts, ctts, stss } = tr.tab;
  const chunksAt = stco || co64;
  if (!chunksAt || !stsc || !stts || !(stsz || stz2)) return null;
  const nc = d.getUint32(chunksAt[0] + 4), chunk = i => (stco ? d.getUint32(stco[0] + 8 + i * 4) : u64(d, co64[0] + 8 + i * 8));
  const nr = d.getUint32(stsc[0] + 4), run = i => stsc[0] + 8 + i * 12;

  if (tr.pcm) {                                     // plain sound: each chunk is one packet
    const bpf = tr.pcm.bytes * tr.ch, s = list(nc);
    let r = 0, frames = 0;
    for (let c = 0; c < nc; c++) {
      while (r + 1 < nr && d.getUint32(run(r + 1)) <= c + 1) r++;
      const n = d.getUint32(run(r) + 4);
      s.dts[c] = s.pts[c] = frames; s.dur[c] = n; s.off[c] = chunk(c); s.size[c] = n * bpf; s.key[c] = 1; frames += n;
    }
    s.n = nc; return s;
  }
  const fixed = stsz ? d.getUint32(stsz[0] + 4) : 0, n = d.getUint32((stsz || stz2)[0] + 8), s = list(n);
  const bitsz = stz2 ? d.getUint8(stz2[0] + 7) : 0;
  for (let i = 0; i < n; i++) s.size[i] = fixed || (stsz ? d.getUint32(stsz[0] + 12 + i * 4) : bitsz === 16 ? d.getUint16(stz2[0] + 12 + i * 2) : bitsz === 8 ? d.getUint8(stz2[0] + 12 + i) : (d.getUint8(stz2[0] + 12 + (i >> 1)) >> (i & 1 ? 0 : 4)) & 15);
  for (let c = 0, i = 0, r = 0; c < nc && i < n; c++) {
    while (r + 1 < nr && d.getUint32(run(r + 1)) <= c + 1) r++;
    let o = chunk(c);
    for (let k = d.getUint32(run(r) + 4); k > 0 && i < n; k--, i++) { s.off[i] = o; o += s.size[i]; }
  }
  let t = 0, i = 0;
  for (let k = 0, m = d.getUint32(stts[0] + 4); k < m; k++) {
    let c = d.getUint32(stts[0] + 8 + k * 8); const dt = d.getUint32(stts[0] + 12 + k * 8);
    for (; c > 0 && i < n; c--, i++) { s.dts[i] = s.pts[i] = t; s.dur[i] = dt; t += dt; }
  }
  if (ctts) {
    i = 0;
    for (let k = 0, m = d.getUint32(ctts[0] + 4); k < m; k++) {
      let c = d.getUint32(ctts[0] + 8 + k * 8); const o = d.getInt32(ctts[0] + 12 + k * 8);   // signed in practice, even in version 0
      for (; c > 0 && i < n; c--, i++) s.pts[i] += o;
    }
  }
  if (stss) for (let k = 0, m = d.getUint32(stss[0] + 4); k < m; k++) { const j = d.getUint32(stss[0] + 8 + k * 4) - 1; if (j >= 0 && j < n) s.key[j] = 1; }
  else s.key.fill(1);
  s.n = n;
  return s;
}
export const list = n => ({ n: 0, dts: new Float64Array(n), pts: new Float64Array(n), dur: new Float64Array(n), off: new Float64Array(n), size: new Uint32Array(n), key: new Uint8Array(n) });

/* adds the samples of one movie fragment (recorders and phones in "safe" mode write files this way) */
function readFragment(d, base, tracks, trex, acc) {
  each(d, 8, d.byteLength, (t, a, b) => {
    if (t !== 'traf') return;
    let id = 0, start = base, def = {}, time = null;
    each(d, a, b, (t2, p, q) => {
      if (t2 === 'tfhd') {
        const fl = d.getUint32(p) & 0xffffff; id = d.getUint32(p + 4);
        def = { ...(trex[id] || {}) };
        let k = p + 8;
        if (fl & 1) { start = u64(d, k); k += 8; } if (fl & 2) k += 4;
        if (fl & 8) { def.dur = d.getUint32(k); k += 4; } if (fl & 16) { def.size = d.getUint32(k); k += 4; } if (fl & 32) def.flags = d.getUint32(k);
      } else if (t2 === 'tfdt') time = d.getUint8(p) === 1 ? u64(d, p + 4) : d.getUint32(p + 4);
      else if (t2 === 'trun') {
        const out = acc[id] || (acc[id] = { rows: [], next: 0 });
        if (time !== null) { out.next = time; time = null; }
        const v = d.getUint8(p), fl = d.getUint32(p) & 0xffffff, n = d.getUint32(p + 4);
        let k = p + 8, o = start, first = null;
        if (fl & 1) { o = start + d.getInt32(k); k += 4; } else if (out.end) o = out.end;
        if (fl & 4) { first = d.getUint32(k); k += 4; }
        for (let i = 0; i < n; i++) {
          let dur = def.dur || 0, size = def.size || 0, flags = i === 0 && first !== null ? first : def.flags || 0, cts = 0;
          if (fl & 256) { dur = d.getUint32(k); k += 4; } if (fl & 512) { size = d.getUint32(k); k += 4; }
          if (fl & 1024) { flags = d.getUint32(k); k += 4; } if (fl & 2048) { cts = v ? d.getInt32(k) : d.getUint32(k) | 0; k += 4; }
          out.rows.push([out.next, out.next + cts, dur, o, size, flags & 0x10000 ? 0 : 1]);
          out.next += dur; o += size;
        }
        out.end = o;
      }
    });
  });
}

/* turns raw tables into what the decoder side uses: seconds, picture order, key pictures */
export function finish(tr, s) {
  const n = s.n, k = 1 / tr.ts, shift = (tr.wait || 0) - (tr.edit || 0) * k;
  const us = new Float64Array(n);
  let sorted = true, end = 0;
  for (let i = 0; i < n; i++) {
    const t = s.pts[i] * k + shift;
    us[i] = Math.round(t * 1e6); end = Math.max(end, t + s.dur[i] * k);
    if (i && us[i] < us[i - 1]) sorted = false;
  }
  if (tr.span > 0 && end - (tr.wait || 0) - tr.span > 0.1) end = (tr.wait || 0) + tr.span;            // shortened in a player without saving anew: what was cut off is still in the file
  tr.n = n; tr.us = us; tr.off = s.off; tr.size = s.size; tr.key = s.key; tr.end = end;
  tr.durUs = Float64Array.from(s.dur, x => Math.round(x * k * 1e6));
  if (tr.type === 'video') {
    // order: sample numbers sorted by the time they are shown
    let order = Int32Array.from({ length: n }, (_, i) => i);
    if (!sorted) order = order.sort((a, b) => us[a] - us[b]);
    tr.order = order; tr.pus = Float64Array.from(order, i => us[i]);
    tr.keys = Int32Array.from([...s.key].flatMap((v, i) => (v ? [i] : [])));
    if (!tr.keys.length) tr.keys = Int32Array.of(0);
    const gaps = []; for (let i = 1; i < Math.min(n, 400); i++) gaps.push(tr.pus[i] - tr.pus[i - 1]);
    gaps.sort((a, b) => a - b);
    const mid = gaps[gaps.length >> 1] || 33333;
    tr.fps = Math.round(1e8 / mid) / 100; if (Math.abs(tr.fps - Math.round(tr.fps)) < 0.06) tr.fps = Math.round(tr.fps);
    const side = tr.rot % 180 !== 0, w = Math.round(tr.w * tr.par), h = tr.h;
    tr.dw = side ? h : w; tr.dh = side ? w : h;
  }
  delete tr.tab;
  return tr;
}

export async function readMp4(src) {
  const tracks = [], trex = {}, acc = {};
  let pos = 0, movie = null, movScale = 1000, frags = 0;
  while (pos + 8 <= src.size) {
    const h = await src.read(pos, 16), d = new DataView(h.buffer, h.byteOffset, h.byteLength);
    let size = d.getUint32(0), head = 8;
    const type = four(d, 4);
    if (size === 1 && h.length >= 16) { size = u64(d, 8); head = 16; } else if (size === 0) size = src.size - pos;
    if (size < head) break;
    if (type === 'moov') {
      const m = await src.read(pos + head, size - head); movie = new DataView(m.buffer, m.byteOffset, m.byteLength);
      each(movie, 0, movie.byteLength, (t, p) => { if (t === 'mvhd') movScale = movie.getUint32(p + (movie.getUint8(p) === 1 ? 20 : 12)) || 1000; });
      each(movie, 0, movie.byteLength, (t, p, q) => {
        if (t === 'trak') tracks.push(readTrack(movie, p, q, movScale));
        else if (t === 'mvex') each(movie, p, q, (t2, x) => { if (t2 === 'trex') trex[movie.getUint32(x + 4)] = { dur: movie.getUint32(x + 12), size: movie.getUint32(x + 16), flags: movie.getUint32(x + 20) }; });
      });
    } else if (type === 'moof') {
      const m = await src.read(pos, size); frags++;
      readFragment(new DataView(m.buffer, m.byteOffset, m.byteLength), pos, tracks, trex, acc);
    }
    pos += size;
  }
  if (!movie) throw new Error('This video is damaged or was not saved completely (its index is missing).');
  const out = [];
  for (const tr of tracks) {
    if (tr.type !== 'video' && tr.type !== 'audio') continue;
    let s = readTables(movie, tr);
    const more = acc[tr.id];
    if (more && more.rows.length) {
      tr.span = 0;                                      // the length in the header is only that of the beginning
      const old = s ? s.n : 0, all = list(old + more.rows.length);
      if (old) for (const k of ['dts', 'pts', 'dur', 'off', 'size', 'key']) all[k].set(s[k].subarray(0, old));
      more.rows.forEach((r, i) => { const j = old + i; all.dts[j] = r[0]; all.pts[j] = r[1]; all.dur[j] = r[2]; all.off[j] = r[3]; all.size[j] = r[4]; all.key[j] = r[5]; });
      all.n = old + more.rows.length; s = all;
    }
    if (s && s.n) out.push(finish(tr, s));
  }
  return { container: 'mp4', fragmented: frags > 0, tracks: out };
}
