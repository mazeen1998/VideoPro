/* Sound from any media file as plain samples: stereo, 48,000 a second, read in whatever pieces are wanted. */
import { lastAtOrBelow, sleep } from '../core/util.js';
import * as store from '../core/store.js';
import { phone } from '../core/host.js';

export const RATE = 48000;
const SECS = 2, LEN = RATE * SECS, KEEP = phone ? 45 : 90;       // blocks kept, 0.8 MB each
const blocks = new Map();                               // "media:block" -> promise of [left, right]

/* reads n samples from position start; anything before the beginning or after the end is silence */
export async function read(m, start, n) {
  const l = new Float32Array(n), r = new Float32Array(n);
  await m.open();
  if (!m.audio) return [l, r];
  const end = Math.ceil(m.audio.end * RATE), a = Math.max(0, start), b = Math.min(end, start + n);
  if (b <= a) return [l, r];
  const first = Math.floor(a / LEN), last = Math.floor((b - 1) / LEN), got = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => block(m, first + i)));
  got.forEach(([bl, br], i) => {
    const at = (first + i) * LEN, s = Math.max(a, at), e = Math.min(b, at + LEN);
    l.set(bl.subarray(s - at, e - at), s - start); r.set(br.subarray(s - at, e - at), s - start);
  });
  return [l, r];
}
export function block(m, i) {
  const k = m.id + ':' + i;
  let p = blocks.get(k);
  if (p) blocks.delete(k);
  else { p = make(m, i); p.catch(() => blocks.delete(k)); }
  blocks.set(k, p);
  if (blocks.size > KEEP) blocks.delete(blocks.keys().next().value);
  return p;
}
export function forgetPcm(id) { for (const k of blocks.keys()) if (k.startsWith(id + ':')) blocks.delete(k); }

const PAD = 24;                                          // extra source samples on each side for the resampler
async function make(m, i, again = false) {
  await m.open();
  const t = m.audio, l = new Float32Array(LEN), r = new Float32Array(LEN), k = t.rate / RATE;
  if (t.whole) { const s = i * LEN; l.set(t.whole[0].subarray(s, s + LEN)); r.set(t.whole[1].subarray(s, s + LEN)); return [l, r]; }
  const s0 = Math.floor(i * LEN * k) - PAD, n = Math.ceil(LEN * k) + PAD * 2, raw = [new Float32Array(n), new Float32Array(n)];
  if (t.codec === 'pcm') await plain(m, t, s0, n, raw); else if (await decode(m, t, s0, n, raw) && !again) return make(m, i, true);
  if (t.rate === RATE) { l.set(raw[0].subarray(PAD, PAD + LEN)); r.set(raw[1].subarray(PAD, PAD + LEN)); }
  else { const at = i * LEN * k - s0; resample(raw[0], l, at, k); resample(raw[1], r, at, k); }
  return [l, r];
}
async function plain(m, t, s0, n, out) {
  const src = m.source(), { fmt, bytes: B, little } = t.pcm, ch = t.ch;
  for (let i = Math.max(0, lastAtOrBelow(t.us, s0 / t.rate * 1e6)); i < t.n; i++) {
    const at = Math.round(t.us[i] / 1e6 * t.rate); if (at >= s0 + n) break;
    const b = await src.read(t.off[i], t.size[i]), d = new DataView(b.buffer, b.byteOffset, b.byteLength), fr = Math.floor(b.length / (B * ch));
    const get = fmt === 'f' ? (B === 8 ? p => d.getFloat64(p, little) : p => d.getFloat32(p, little)) : fmt === 'u' ? p => (d.getUint8(p) - 128) / 128 : B === 1 ? p => d.getInt8(p) / 128 : B === 2 ? p => d.getInt16(p, little) / 32768
      : B === 3 ? p => (little ? (d.getInt8(p + 2) << 16 | d.getUint16(p, true)) : (d.getInt8(p) << 16 | d.getUint16(p + 1))) / 8388608 : p => d.getInt32(p, little) / 2147483648;
    for (let f = Math.max(0, s0 - at), e = Math.min(fr, s0 + n - at); f < e; f++) {
      const o = at + f - s0, q = c => get((f * ch + c) * B); let l = q(0), r = ch > 1 ? q(1) : l;
      if (ch >= 5) { const c = 0.707 * q(2), s = ch >= 6 ? 4 : 3; l = (l + c + 0.5 * q(s)) * 0.6; r = (r + c + 0.5 * q(s + 1)) * 0.6; }          // speech is in the middle one
      out[0][o] = l; out[1][o] = r;
    }
  }
}
/* a short run-up before the wanted part lets the decoder settle, so blocks join without a seam */
const RUNUP = { mp3: 0.13, opus: 0.12, vorbis: 0.1 };
/* Gives true when the sound turned out to have another rate than its file says, and has to be laid out again: the header of
   HE-AAC names only half of it. */
async function decode(m, t, s0, n, out) {
  const src = m.source(), rate = t.rate, from = s0 / rate, to = (s0 + n) / rate, lead = RUNUP[t.codec] || 0.07;
  let a = Math.max(0, lastAtOrBelow(t.us, (from - lead) * 1e6)), b = Math.min(t.n - 1, lastAtOrBelow(t.us, to * 1e6) + 1), err = null, same = 0, other = 0, real = 0;
  if (b < a) return false;
  // sound data often sits together in the file: fetch it in as few reads as possible
  const dec = new AudioDecoder({
    error: e => { err = e; },
    output: d => {
      const fr = d.numberOfFrames, ch = d.numberOfChannels, at = Math.round(d.timestamp / 1e6 * rate) - s0;
      if (d.sampleRate !== rate) { other++; real = d.sampleRate; d.close(); return; } same++;
      if (at + fr > 0 && at < n && d.timestamp >= t.us[a] + (a > 0 ? 1 : -1)) {
        const x = [new Float32Array(fr), null];
        const plane = i => { const p = new Float32Array(fr); d.copyTo(p, { planeIndex: i, format: 'f32-planar' }); return p; };
        x[0] = plane(0); x[1] = ch > 1 ? plane(1) : x[0];
        if (ch >= 5) { const c = plane(2), sl = plane(ch >= 6 ? 4 : 3), sr = plane(ch >= 6 ? 5 : 4); for (let i = 0; i < fr; i++) { x[0][i] = (x[0][i] + 0.707 * c[i] + 0.5 * sl[i]) * 0.6; x[1][i] = (x[1][i] + 0.707 * c[i] + 0.5 * sr[i]) * 0.6; } }
        for (let i = Math.max(0, -at), e = Math.min(fr, n - at); i < e; i++) { out[0][at + i] = x[0][i]; out[1][at + i] = x[1][i]; }
      }
      d.close();
    }
  });
  dec.configure({ codec: t.codec, sampleRate: t.said || rate, numberOfChannels: t.ch, ...(t.desc ? { description: t.desc } : {}) });
  for (let i = a; i <= b; i++) { const data = await src.read(t.off[i], t.size[i]); if (err || dec.state !== 'configured') break; dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: t.us[i], duration: t.durUs[i], data })); }        // a broken piece closes the decoder, maybe during the reading
  if (!err) await dec.flush().catch(e => { err = e; });
  if (dec.state !== 'closed') dec.close();
  if (err && !m.badSound) { m.badSound = true; console.warn('sound of', m.name, err.message); }
  if (other > same) { t.said = t.said || rate; t.rate = real; return true; } return false;
}

/* changes the sample rate with a 16 point windowed filter */
let table = null, tableK = 0;
const PH = 256, TAPS = 16;
function resample(src, out, at, k) {
  if (!table || tableK !== k) {
    table = new Float32Array((PH + 1) * TAPS); tableK = k;
    const cut = Math.min(1, 1 / k) * 0.94;
    for (let p = 0; p <= PH; p++) { let sum = 0; for (let j = 0; j < TAPS; j++) { const x = j - (TAPS / 2 - 1) - p / PH, w = 0.5 + 0.5 * Math.cos(Math.PI * x / (TAPS / 2)), v = (Math.abs(x) < 1e-6 ? cut : Math.sin(Math.PI * x * cut) / (Math.PI * x)) * (Math.abs(x) < TAPS / 2 ? w : 0); table[p * TAPS + j] = v; sum += v; } for (let j = 0; j < TAPS; j++) table[p * TAPS + j] /= sum; }
  }
  const T = table;
  for (let i = 0; i < out.length; i++) {
    const x = at + i * k, f = Math.floor(x), p = Math.round((x - f) * PH) * TAPS, b = f - (TAPS / 2 - 1);
    let s = 0;
    for (let j = 0; j < TAPS; j++) s += (src[b + j] || 0) * T[p + j];
    out[i] = s;
  }
}

/* ---------- loudness over time, for drawing and for finding speech ---------- */
export const PPS = 100;                                  // values a second
const known = new Map(), waiting = new Map();
export const onPeaks = new Set();
/* peaks that are ready now, or null; asking starts the work */
export function peaksNow(m) { const p = known.get(m.id); if (!p) peaks(m).catch(() => {}); return p || null; }
export function peaks(m) {
  if (waiting.has(m.id)) return waiting.get(m.id);
  const job = (async () => {
    const old = await store.get('extra', 'peaks:' + m.id);
    if (old) { known.set(m.id, old); for (const f of onPeaks) f(m); return old; }
    await m.open();
    const n = m.audio ? Math.ceil(m.audio.end * PPS) : 0, out = new Uint8Array(n), step = RATE / PPS;
    known.set(m.id, out);
    for (let i = 0, b = 0; i < n; b++) {
      const [l, r] = await make(m, b);
      for (let j = 0; j < LEN / step && i < n; j++, i++) { let pk = 0; for (let q = j * step, e = q + step; q < e; q++) { const v = Math.max(Math.abs(l[q]), Math.abs(r[q])); if (v > pk) pk = v; } out[i] = Math.min(255, Math.round(Math.sqrt(pk) * 255)); }
      if (b % 8 === 7) { for (const f of onPeaks) f(m); await sleep(0); }
    }
    await store.put('extra', 'peaks:' + m.id, out).catch(() => {});
    for (const f of onPeaks) f(m);
    return out;
  })();
  waiting.set(m.id, job); job.catch(() => { waiting.delete(m.id); known.delete(m.id); });
  return job;
}
export const level = v => (v / 255) ** 2;                // back to 0..1
/* 20 values a second, 1 where someone is talking (or anything is clearly sounding) and 0 in the gaps */
const talk = new Map();
export async function presence(m) {
  if (talk.has(m.id)) return talk.get(m.id);
  const p = await peaks(m), n = Math.ceil(p.length / 5), raw = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = 0; for (let j = i * 5; j < i * 5 + 5 && j < p.length; j++) v = Math.max(v, level(p[j])); raw[i] = v; }
  const floor = [...raw].sort((a, b) => a - b)[Math.floor(n * 0.2)] || 0, gate = Math.max(0.03, Math.min(0.12, floor * 2.5)), out = new Float32Array(n);
  for (let i = 0; i < n; i++) if (raw[i] > gate) for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 7); j++) out[j] = 1;
  for (let k = 0; k < 2; k++) { let s = 0; const c = out.slice(); for (let i = 0; i < n; i++) { s += c[i] - (i >= 5 ? c[i - 5] : 0); out[Math.max(0, i - 2)] = s / 5; } }
  talk.set(m.id, out);
  return out;
}
