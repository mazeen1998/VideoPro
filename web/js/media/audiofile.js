/* Sound files that aren't inside a video container: MP3, WAV and raw AAC are read piece by piece; anything else the
   browser can play is decoded in one go. All end up as a track like the ones from mp4.js. */
import { finish, list } from './mp4.js';

const make = (tr, rows) => { const s = list(rows.length); rows.forEach((r, i) => { s.pts[i] = s.dts[i] = r[0]; s.dur[i] = r[1]; s.off[i] = r[2]; s.size[i] = r[3]; s.key[i] = 1; }); s.n = rows.length; return finish({ type: 'audio', id: 1, ...tr }, s); };

export async function readSound(src, fmt, blob) {
  if (fmt === 'wav') return readWav(src, blob);
  if (fmt === 'mp3') return readMp3(src);
  if (fmt === 'aac') return readAdts(src);
  return decodeAll(blob);
}
async function readWav(src, blob) {
  let p = 12, f = null;
  while (p + 8 <= src.size) {
    const h = await src.read(p, 8), d = new DataView(h.buffer, h.byteOffset, 8), id = String.fromCharCode(...h.subarray(0, 4));
    let n = d.getUint32(4, true);
    if (id === 'fmt ') { const b = await src.read(p + 8, Math.min(n, 40)), x = new DataView(b.buffer, b.byteOffset, b.length); f = { tag: x.getUint16(0, true), ch: x.getUint16(2, true), rate: x.getUint32(4, true), bits: x.getUint16(14, true) }; if (f.tag === 0xfffe && n >= 26) f.tag = x.getUint16(24, true); }
    else if (id === 'data') {
      if (!f || (f.tag !== 1 && f.tag !== 3)) return decodeAll(blob);
      if (n === 0 || n > src.size - p - 8) n = src.size - p - 8;
      const bpf = f.ch * f.bits / 8, frames = Math.floor(n / bpf), rows = [], step = Math.round(f.rate / 2);
      for (let i = 0; i < frames; i += step) rows.push([i, Math.min(step, frames - i), p + 8 + i * bpf, Math.min(step, frames - i) * bpf]);
      return make({ codec: 'pcm', rate: f.rate, ch: f.ch, ts: f.rate, pcm: { fmt: f.tag === 3 ? 'f' : f.bits === 8 ? 'u' : 's', bytes: f.bits / 8, little: true } }, rows);
    }
    p += 8 + n + (n & 1);
  }
  return decodeAll(blob);
}
const BR = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
function mp3Head(b, i) {
  if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const v = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, br = b[i + 2] >> 4, sr = (b[i + 2] >> 2) & 3;
  if (v === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) return null;
  const rate = SR[v][sr], n = v === 3 ? 1152 : 576;
  return { rate, n, ch: b[i + 3] >> 6 === 3 ? 1 : 2, size: Math.floor(n / 8 * BR[v === 3 ? 0 : 1][br] * 1000 / rate) + ((b[i + 2] >> 1) & 1) };
}
async function readMp3(src) {
  let p = 0, t = 0, info = null, skip = 0;
  const h = await src.read(0, 10), rows = [];
  if (h[0] === 0x49 && h[1] === 0x44 && h[2] === 0x33) p = 10 + ((h[6] & 127) << 21 | (h[7] & 127) << 14 | (h[8] & 127) << 7 | (h[9] & 127));
  while (p + 4 < src.size) {
    const b = await src.read(p, 1 << 18);
    let i = 0;
    while (i + 4 <= b.length) {
      const f = mp3Head(b, i);
      if (!f || (info && f.rate !== info.rate)) { i++; if (++skip > 1 << 17 && !rows.length) throw new Error('This MP3 file is damaged.'); continue; }
      if (p + i + f.size > src.size) { i = b.length; break; }
      if (!info) {                                     // a first frame that only holds facts about the file makes no sound
        const nx = await src.read(p + i + f.size, 4); if (nx.length === 4 && !mp3Head(nx, 0)) { i++; continue; }
        info = f; const at = i + (f.n === 1152 ? (f.ch === 1 ? 21 : 36) : f.ch === 1 ? 13 : 21), tag = String.fromCharCode(...b.subarray(at, at + 4));
        if (tag === 'Xing' || tag === 'Info') { i += f.size; continue; }
      }
      rows.push([t, f.n, p + i, f.size]); t += f.n; i += f.size;
    }
    if (!i) break;
    p += Math.max(1, i);
  }
  if (!rows.length) throw new Error('No sound was found in this MP3 file.');
  return make({ codec: 'mp3', rate: info.rate, ch: info.ch, ts: info.rate }, rows);
}
async function readAdts(src) {
  const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350], rows = [];
  let p = 0, t = 0, info = null;
  while (p + 7 < src.size) {
    const b = await src.read(p, 7);
    if (b[0] !== 0xff || (b[1] & 0xf6) !== 0xf0) { p++; continue; }
    const prof = b[2] >> 6, sf = (b[2] >> 2) & 15, ch = (b[2] & 1) << 2 | b[3] >> 6, size = (b[3] & 3) << 11 | b[4] << 3 | b[5] >> 5, head = b[1] & 1 ? 7 : 9;
    if (!info) info = { rate: RATES[sf], ch, desc: Uint8Array.of((prof + 1) << 3 | sf >> 1, (sf & 1) << 7 | ch << 3), type: prof + 1 };
    if (size <= head) break;
    rows.push([t, 1024, p + head, size - head]); t += 1024; p += size;
  }
  if (!rows.length) throw new Error('No sound was found in this file.');
  return make({ codec: 'mp4a.40.' + info.type, rate: info.rate, ch: info.ch, ts: info.rate, desc: info.desc }, rows);
}
async function decodeAll(blob) {
  const x = new OfflineAudioContext(2, 48000, 48000);
  let a; try { a = await x.decodeAudioData(await (await blob()).arrayBuffer()); } catch { throw new Error('This sound file can’t be opened. Convert it to MP3 or WAV first.'); }
  const l = a.getChannelData(0), r = a.numberOfChannels > 1 ? a.getChannelData(1) : l;
  return { type: 'audio', codec: 'whole', rate: 48000, ch: 2, end: a.duration, whole: [l, r], n: 0 };
}
