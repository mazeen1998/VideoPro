/* Writes MP4 files. Samples go to the file as they are made, so a long export never sits in memory.
   Room is kept at the front for the index, which lets the video start playing before it has fully loaded. */

import { lowest } from './level.js';

const cat = parts => { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); n = 0; for (const p of parts) { o.set(p, n); n += p.length; } return o; };
const u8 = (...v) => Uint8Array.from(v);
const u16 = v => u8(v >> 8 & 255, v & 255);
const u32 = v => u8(v >>> 24, v >>> 16 & 255, v >>> 8 & 255, v & 255);
const u64 = v => cat([u32(Math.floor(v / 4294967296)), u32(v >>> 0)]);
const str = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255);
const box = (type, ...parts) => { const b = cat(parts); return cat([u32(b.length + 8), str(type), b]); };
const full = (type, ver, flags, ...parts) => box(type, u32((ver << 24 | flags) >>> 0), ...parts);
const table = (rows, width) => { const o = new Uint8Array(rows.length * width * 4), d = new DataView(o.buffer); let p = 0; for (const r of rows) for (const v of width === 1 ? [r] : r) { d.setUint32(p, v >>> 0); p += 4; } return o; };
const MATRIX = cat([u32(65536), u32(0), u32(0), u32(0), u32(65536), u32(0), u32(0), u32(0), u32(0x40000000)]);
const PRIM = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 };
const TRAN = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13, pq: 16, hlg: 18 };
const MATR = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };
const GAP = 0.5;                                   // seconds of video or sound written in one go

/* Some video chips put marks (00 00 01) between the parts of a picture and mix the header in with the first one.
   MP4 wants the length before every part, and the header kept apart. */
const marked = b => b.length > 4 && b[0] === 0 && b[1] === 0 && (b[2] === 1 || (b[2] === 0 && b[3] === 1));
function parts(b) {
  const out = []; let at = -1;
  for (let i = 2; i < b.length;) { if (b[i] > 1) i += 3; else if (b[i] === 0) i++; else { if (b[i - 1] === 0 && b[i - 2] === 0) { if (at >= 0) out.push([at, i - 2]); at = i + 1; } i += 3; } }
  if (at >= 0) out.push([at, b.length]);
  return out.map(([a, z]) => { while (z > a && b[z - 1] === 0) z--; return b.subarray(a, z); }).filter(p => p.length);
}
function headerOf(hevc, list) {
  const pick = n => list.filter(p => (hevc ? p[0] >> 1 & 63 : p[0] & 31) === n);
  if (!hevc) { const s = pick(7), q = pick(8), high = s[0]?.[1] >= 100; return s.length && q.length ? cat([u8(1, s[0][1], s[0][2], s[0][3], 0xff, 0xe0 | s.length), ...s.flatMap(p => [u16(p.length), p]), u8(q.length), ...q.flatMap(p => [u16(p.length), p]), ...(high ? [u8(0xfd, 0xf8, 0xf8, 0)] : [])]) : null; }
  const sets = [32, 33, 34].map(n => [n, pick(n)]).filter(s => s[1].length); if (sets.length < 3) return null;
  const s = sets[1][1][0], raw = []; for (let i = 2; raw.length < 13 && i < s.length; i++) if (!(s[i] === 3 && s[i - 1] === 0 && s[i - 2] === 0)) raw.push(s[i]);      // the profile and level; a 3 after two zeros is only filling
  return cat([u8(1), Uint8Array.from(raw.slice(1, 13)), u8(0xf0, 0, 0xfc, 0xfd, 0xf8, 0xf8, 0, 0, 0x0f, sets.length), ...sets.flatMap(([n, l]) => [u8(0x80 | n), u16(l.length), ...l.flatMap(p => [u16(p.length), p])])]);
}

class Track {
  constructor(kind, opt) { this.kind = kind; Object.assign(this, opt); this.sizes = []; this.chunks = []; this.hold = []; this.held = 0; this.ticks = []; this.keys = []; }
  get n() { return this.sizes.length; }
}

export class Mp4Writer {
  /* sink: { write(position, bytes) }. video: { w, h, num, den } for num/den pictures a second. audio: { rate, ch, codec, delay } */
  constructor(sink, { video, audio, seconds = 60, title = '' }) {
    this.sink = sink; this.title = title;
    if (video) { const f = video.num / video.den; this.v = new Track('video', { ...video, scale: video.den === 1 ? video.num * 512 : video.num, step: video.den === 1 ? 512 : video.den, fps: f }); }
    if (audio) this.a = new Track('audio', { delay: 0, ...audio, scale: audio.rate, codec: audio.codec || 'aac' });
    this.tracks = [this.v, this.a].filter(Boolean);
    const samples = (this.v ? seconds * this.v.fps * 12.5 : 0) + (this.a ? seconds * audio.rate / 1024 * 5 : 0) + seconds / GAP * 40;
    this.room = Math.ceil(4096 + samples * 1.15);
    this.head = box('ftyp', str('isom'), u32(512), str('isomiso2'), str(video && video.codec === 'hevc' ? 'hvc1' : 'avc1'), str('mp41'));
    this.dataAt = this.head.length + this.room;     // the data box begins here, with a 64-bit length
    this.pos = this.dataAt + 16;
    this.queue = Promise.resolve();
  }
  put(pos, data) { this.queue = this.queue.then(() => this.sink.write(pos, data)); return this.queue; }
  addVideo(data, ts, key, desc, color) {
    const t = this.v;
    if (desc && !t.desc) t.desc = new Uint8Array(desc.slice ? desc.slice(0) : desc);
    if (t.marks === undefined) t.marks = !t.desc && marked(data);
    if (t.marks) {
      const hevc = t.codec === 'hevc', l = parts(data); if (!t.desc) t.desc = headerOf(hevc, l);
      data = cat(l.filter(p => { const n = hevc ? p[0] >> 1 & 63 : p[0] & 31; return hevc ? n < 32 || n > 35 : n !== 7 && n !== 8 && n !== 9; }).flatMap(p => [u32(p.length), p]));
    }
    if (color && !t.color) t.color = color;
    if (key) t.keys.push(t.n + 1);
    t.ticks.push(Math.round(ts / 1e6 * t.fps) * t.step);
    return this.add(t, data, 1 / t.fps);
  }
  addAudio(data, frames, desc) {
    const t = this.a;
    if (desc && !t.desc) t.desc = new Uint8Array(desc.slice ? desc.slice(0) : desc);
    t.ticks.push(frames);
    return this.add(t, data, frames / t.scale);
  }
  add(t, data, secs) {
    t.sizes.push(data.length); t.hold.push(data); t.held += secs;
    return t.held >= GAP ? this.flush(t) : null;
  }
  flush(t) {
    if (!t.hold.length) return null;
    const block = cat(t.hold);
    t.chunks.push({ off: this.pos, n: t.hold.length });
    const at = this.pos; this.pos += block.length;
    t.hold = []; t.held = 0;
    return this.put(at, block);
  }
  async finish() {
    if (this.v && !this.v.desc) throw new Error('The video chip of this device returned nothing usable. Choose H.264 or a smaller size.');
    for (const t of this.tracks) this.flush(t);
    if (this.v) this.v.desc = lowest(this.v.desc, this.v.codec === 'hevc', this.v);
    const size = this.pos - this.dataAt;
    const moov = this.index();
    if (moov.length + 8 <= this.room || moov.length === this.room) {
      const pad = this.room - moov.length;
      this.put(0, cat([this.head, moov, pad ? cat([u32(pad), str('free'), new Uint8Array(pad - 8)]) : new Uint8Array(0), u32(1), str('mdat'), u64(size)]));
    } else {                                         // longer than planned: the index goes at the end
      this.put(0, cat([this.head, u32(this.room), str('free'), new Uint8Array(this.room - 8), u32(1), str('mdat'), u64(size)]));
      this.put(this.pos, moov); this.pos += moov.length;
    }
    await this.queue;
    return this.pos;
  }
  index() {
    const secs = t => t.kind === 'video' ? t.n * t.step / t.scale : Math.max(0, t.ticks.reduce((a, b) => a + b, 0) - t.delay) / t.scale;
    const dur = Math.round(Math.max(...this.tracks.map(secs)) * 1000), now = Math.floor(Date.now() / 1000) + 2082844800;
    const meta = full('meta', 0, 0, full('hdlr', 0, 0, u32(0), str('mdir'), str('appl'), u32(0), u32(0), u8(0)),
      box('ilst', box('\xa9too', full('data', 0, 1, u32(0), str('VideoPro')))));
    return box('moov',
      full('mvhd', 0, 0, u32(now), u32(now), u32(1000), u32(dur), u32(65536), u16(256), u16(0), u32(0), u32(0), MATRIX, new Uint8Array(24), u32(this.tracks.length + 1)),
      ...this.tracks.map((t, i) => this.trak(t, i + 1, now, Math.round(secs(t) * 1000))),
      box('udta', meta));
  }
  trak(t, id, now, dur) {
    const video = t.kind === 'video';
    let media = 0, shift = 0, stts, ctts = null;
    if (video) {
      // pictures can arrive in decoding order; times are rebuilt from the frame rate
      t.ticks.forEach((p, i) => { shift = Math.max(shift, i * t.step - p); });
      media = t.n * t.step;
      stts = [[t.n, t.step]];
      const c = t.ticks.map((p, i) => p - i * t.step + shift);
      if (c.some(v => v !== c[0]) || shift) { ctts = []; for (const v of c) { const l = ctts[ctts.length - 1]; if (l && l[1] === v) l[0]++; else ctts.push([1, v]); } }
    } else {
      stts = []; shift = t.delay;
      for (const f of t.ticks) { media += f; const l = stts[stts.length - 1]; if (l && l[1] === f) l[0]++; else stts.push([1, f]); }
    }
    const stsc = [];
    t.chunks.forEach((c, i) => { const l = stsc[stsc.length - 1]; if (!l || l[1] !== c.n) stsc.push([i + 1, c.n, 1]); });
    const far = this.pos > 4294967295;
    const stbl = box('stbl', full('stsd', 0, 0, u32(1), video ? this.videoEntry(t) : this.audioEntry(t)),
      full('stts', 0, 0, u32(stts.length), table(stts, 2)),
      ...(ctts ? [full('ctts', 0, 0, u32(ctts.length), table(ctts, 2))] : []),
      ...(video && t.keys.length < t.n ? [full('stss', 0, 0, u32(t.keys.length), table(t.keys, 1))] : []),
      full('stsc', 0, 0, u32(stsc.length), table(stsc, 3)),
      full('stsz', 0, 0, u32(0), u32(t.n), table(t.sizes, 1)),
      far ? full('co64', 0, 0, u32(t.chunks.length), ...t.chunks.map(c => u64(c.off))) : full('stco', 0, 0, u32(t.chunks.length), table(t.chunks.map(c => c.off), 1)));
    return box('trak',
      full('tkhd', 0, 3, u32(now), u32(now), u32(id), u32(0), u32(dur), u32(0), u32(0), u16(0), u16(video ? 0 : 1), u16(video ? 0 : 256), u16(0), MATRIX, u32(video ? t.w * 65536 : 0), u32(video ? t.h * 65536 : 0)),
      ...(shift ? [box('edts', full('elst', 0, 0, u32(1), u32(dur), u32(shift), u32(65536)))] : []),
      box('mdia',
        full('mdhd', 0, 0, u32(now), u32(now), u32(t.scale), u32(media), u16(0x55c4), u16(0)),
        full('hdlr', 0, 0, u32(0), str(video ? 'vide' : 'soun'), u32(0), u32(0), u32(0), str((video ? 'Video' : 'Sound') + '\0')),
        box('minf', video ? full('vmhd', 0, 1, u32(0), u32(0)) : full('smhd', 0, 0, u32(0)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl)));
  }
  videoEntry(t) {
    const hevc = t.codec === 'hevc', c = t.color || {};
    const colr = c.primaries ? [box('colr', str('nclx'), u16(PRIM[c.primaries] || 2), u16(TRAN[c.transfer] || 2), u16(MATR[c.matrix] ?? 2), u8(c.fullRange ? 128 : 0))] : [];
    return box(hevc ? 'hvc1' : 'avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(t.w), u16(t.h), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(24), u16(0xffff), box(hevc ? 'hvcC' : 'avcC', t.desc), ...colr, box('pasp', u32(1), u32(1)));
  }
  audioEntry(t) {
    const head = [new Uint8Array(6), u16(1), u32(0), u32(0), u16(t.ch), u16(16), u16(0), u16(0), u32(t.scale * 65536)];
    if (t.codec === 'opus') {
      const d = t.desc && t.desc.length >= 19 ? t.desc : null, skip = d ? d[10] | d[11] << 8 : 312;
      return box('Opus', ...head, box('dOps', u8(0, t.ch), u16(skip), u32(t.scale), u16(0), u8(0)));
    }
    const asc = t.desc || this.asc(t), tag = (n, ...b) => { const x = cat(b); return cat([u8(n, 128, 128, 128, x.length), x]); };
    return box('mp4a', ...head, full('esds', 0, 0, tag(3, u16(0), u8(0), tag(4, u8(0x40, 0x15, 0, 0, 0), u32(320000), u32(t.bitrate || 192000), tag(5, asc)), tag(6, u8(2)))));
  }
  asc(t) { const i = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000].indexOf(t.scale); return u8(2 << 3 | i >> 1, (i & 1) << 7 | t.ch << 3); }
}

/* keeps a file in memory; used where there is no better place to write to */
export class MemorySink {
  constructor() { this.parts = []; }
  async write(pos, data) { this.parts.push([pos, data]); }
  blob(type) {
    let end = 0; for (const [p, d] of this.parts) end = Math.max(end, p + d.length);
    const sorted = [...this.parts].sort((a, b) => a[0] - b[0]), out = [];
    let at = 0;
    for (const [p, d] of sorted) { if (p > at) out.push(new Uint8Array(p - at)); out.push(d); at = p + d.length; }
    return new Blob(out, { type });
  }
}

/* 16-bit WAV from two channels of samples between -1 and 1. n: how many samples each channel has */
export function wavHead(n, rate) {
  const b = new ArrayBuffer(44), d = new DataView(b), w = (p, s) => { for (let i = 0; i < s.length; i++) d.setUint8(p + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); d.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 2, true);
  d.setUint32(24, rate, true); d.setUint32(28, rate * 4, true); d.setUint16(32, 4, true); d.setUint16(34, 16, true); w(36, 'data'); d.setUint32(40, n * 4, true); return new Uint8Array(b);
}
export function wavData(l, r) { const n = l.length, o = new Int16Array(n * 2); for (let i = 0; i < n; i++) { o[i * 2] = Math.max(-1, Math.min(1, l[i])) * 32767; o[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767; } return new Uint8Array(o.buffer); }
export const wavBlob = (l, r, rate) => new Blob([wavHead(l.length, rate), wavData(l, r)], { type: 'audio/wav' });
