/* Makes the finished file: every picture is drawn exactly, compressed by the device's video chip, and written out. */
import { Compositor } from '../render/compositor.js';
import { Sources } from '../render/sources.js';
import { Film, filmFrame, filmSize } from '../render/film.js';
import { GL, place } from '../render/gl.js';
import { COPY } from '../render/shaders.js';
import { describe, layout } from '../core/project.js';
import { breathe } from '../core/util.js';
import { mix } from '../audio/mixer.js';
import { RATE } from '../media/pcm.js';
import { Mp4Writer, wavHead, wavData } from './mp4mux.js';
import { GifWriter } from './gifenc.js';
import { PhoneSound, phone } from '../core/host.js';

export const SIZES = [['480p', 480], ['720p', 720], ['1080p', 1080], ['2K', 1440], ['4K', 2160]];
export const RATES = [24, 25, 30, 50, 60];
export const CODECS = [['h264', 'H.264', 'Plays everywhere'], ['hevc', 'H.265', 'Smaller files, newer devices']];

export function outSize(p, short) { const k = short / Math.min(p.w, p.h), e = v => Math.max(2, Math.round(v * k / 2) * 2); return [e(p.w), e(p.h)]; }
/* a good amount of data for the size and rate: 12 Mbps for 1080p at 30, 40 for 4K. q 0.5 small, 1 normal, 1.9 high */
export function bitrateFor(w, h, fps, codec, q = 1) { return Math.round((w * h) ** 0.86 * (fps / 30) ** 0.65 * 44 * (codec === 'hevc' ? 0.62 : 1) * q); }

/* what to ask the encoder for, best first: the lowest level that is enough, then stronger ones, then simpler profiles */
const LEVELS = [[31, 3600, 108000], [40, 8192, 245760], [42, 8704, 522240], [50, 22080, 589824], [51, 36864, 983040], [52, 36864, 2073600], [60, 139264, 4177920], [62, 139264, 16711680]];
const HLEVELS = [[93, 983040, 33177600], [120, 2228224, 66846720], [123, 2228224, 133693440], [150, 8912896, 267386880], [153, 8912896, 534773760], [156, 8912896, 1069547520], [183, 35651584, 2139095040]];
function names(codec, w, h, fps) {
  const hevc = codec === 'hevc', n = hevc ? w * h : Math.ceil(w / 16) * Math.ceil(h / 16), ok = (hevc ? HLEVELS : LEVELS).filter(l => l[1] >= n && l[2] >= n * fps).slice(0, 3).map(l => l[0]), hx = v => v.toString(16).padStart(2, '0');
  if (hevc) return (ok.length ? ok : [186]).map(l => `hvc1.1.6.L${l}.B0`);
  return ok.length ? ['6400', '4d00', '4200'].flatMap(p => ok.map(l => `avc1.${p}${hx(l)}`)) : ['avc1.640034'];
}
/* Devices promise more than they can do, phones above all. So before a setting is relied on it is tried out, on three
   pictures or on a moment of silence. The answer is remembered until the app is closed. */
const tried = new Map(), late = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(no, ms, new Error('no answer')))]);
function trial(key, run) { let p = tried.get(key); if (!p) tried.set(key, p = late(run(), 7000).catch(e => { console.warn('Does not work here:', key, e?.message || e); return false; })); return p; }
const films = c => trial(JSON.stringify({ ...c, bitrate: 0 }), async () => {
  let n = 0, err = null; const e = new VideoEncoder({ error: x => { err = x; }, output: k => { n += k.byteLength; } }), data = new Uint8Array(filmSize(c.width, c.height));
  try { e.configure(c); for (let i = 0; i < 3; i++) { data.fill(100 + i * 9); const f = filmFrame(data, c.width, c.height, { timestamp: Math.round(i * 1e6 / c.framerate) }); e.encode(f, { keyFrame: !i }); f.close(); } await e.flush(); if (err) throw err; return n > 0; } finally { if (e.state !== 'closed') e.close(); }
});
/* sound is tried with a click, which also shows how late it comes out: many encoders add a moment of their own. The answer
   is that number of samples, and the file tells players to skip them. */
const sings = (Enc, c, name) => trial(name, async () => {
  const at = 4800, all = 9600, click = Float32Array.from({ length: 64 }, (_, i) => 0.8 * Math.sin(i * Math.PI / 64) * Math.sin(i * Math.PI / 8)), d = new Float32Array(all * 2), got = []; d.set(click, at); d.set(click, all + at);
  let err = null, desc; const e = new Enc({ error: x => { err = x; }, output: (k, m) => { got.push(bytesOf(k)); desc = desc || m?.decoderConfig?.description; } });
  try { e.configure(c); const a = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: all, numberOfChannels: 2, timestamp: 0, data: d }); e.encode(a); a.close(); await e.flush(); if (err) throw err; } finally { if (e.state !== 'closed') e.close(); }
  return got.some(b => b.length) && { lag: await late(lagOf(got, desc, click, at), 3000).catch(() => 0) };
});
async function lagOf(packs, description, click, at) {
  const out = [], q = new AudioDecoder({ error() {}, output: a => { const p = new Float32Array(a.numberOfFrames); a.copyTo(p, { planeIndex: 0, format: 'f32-planar' }); out.push(p); a.close(); } });
  try { q.configure({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, description }); packs.forEach((data, i) => q.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(i * 1024 / RATE * 1e6), data }))); await q.flush(); } finally { if (q.state !== 'closed') q.close(); }
  const l = new Float32Array(out.reduce((n, p) => n + p.length, 0)); let o = 0, best = 0, lag = 0, own = 0; for (const p of out) { l.set(p, o); o += p.length; } for (const v of click) own += v * v;
  for (let k = 0; k <= 4096; k++) { let s = 0; for (let i = 0; i < click.length; i++) s += (l[at + k + i] || 0) * click[i]; if (s > best) { best = s; lag = k; } } return best > own / 2 ? lag : 0;
}
/* prove: also try it out, instead of believing the device */
export async function videoConfig(codec, w, h, fps, bitrate, prove = false) {
  for (const hw of ['prefer-hardware', 'no-preference', 'prefer-software']) for (const bitrateMode of ['variable', 'constant']) for (const name of names(codec, w, h, fps)) {
    const c = { codec: name, width: w, height: h, framerate: fps, bitrate, bitrateMode, latencyMode: 'quality', hardwareAcceleration: hw, ...(codec === 'hevc' ? { hevc: { format: 'hevc' } } : { avc: { format: 'avc' } }) };
    try { const r = await VideoEncoder.isConfigSupported(c); if (r.supported && (!prove || await films(c))) return c; } catch { /* try the next one */ }
  }
  return null;
}
/* [settings, kind, what makes it, samples to skip at the start]. AAC plays everywhere; Opus is the last resort */
export async function audioConfig(bitrate) {
  const c = { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate }, can = async x => { try { return (await AudioEncoder.isConfigSupported(x)).supported; } catch { return false; } };
  let r; for (const b of new Set([bitrate, Math.min(bitrate, 192000), Math.min(bitrate, 128000)])) { const q = { ...c, bitrate: b }; if (await can(q)) { if (r = await sings(AudioEncoder, q, 'aac')) return [q, 'aac', AudioEncoder, RUNUP + r.lag]; break; } }          // Windows makes no AAC with more than 192 kbps
  if (PhoneSound.there() && (r = await sings(PhoneSound, c, 'phone aac'))) return [c, 'aac', PhoneSound, RUNUP + r.lag];
  const o = { ...c, codec: 'opus' }; return await can(o) ? [o, 'opus', AudioEncoder, 0] : null;
}
const AHEAD = phone ? 5 : 8;                       // decoded pictures kept ready; a phone has less memory for them
const RUNUP = 2048;                                // AAC begins with this much silence, because its first pieces never sound right
const bytesOf = c => { const d = new Uint8Array(c.byteLength); c.copyTo(d); return d; };
/* waits until an encoder has taken something off its pile */
const taken = e => new Promise(q => { e.ondequeue = q; setTimeout(q, 500); });
export class Stopped extends Error { constructor() { super('Stopped'); this.stopped = true; } }

/* the parts shared by video and GIF: a canvas that shows any moment of the project exactly */
export class Renderer {
  constructor(p, w, h, { luts, cut, fontRev = 0, keep = false } = {}) {
    this.p = p; this.canvas = new OffscreenCanvas(w, h); this.comp = new Compositor(this.canvas, { keep });
    this.comp.luts = luts; this.comp.fontRev = fontRev; this.src = new Sources(this.comp.g, { steady: true, ahead: AHEAD, cut: cut ? cut(this.comp.g) : null });
  }
  /* how: see Compositor.render */
  async draw(t, how) {
    const d = describe(this.p, t), bgs = [this.p.bg, d.main?.c.bg, d.trans?.a.c.bg, d.trans?.b.c.bg];
    for (const b of bgs) if (b?.type === 'image') await this.src.imageReady(b.media);
    await this.src.exact(d);
    this.comp.render(this.p, d, this.src, how);
    if (this.comp.g.lost()) throw new Error('The graphics chip ran out of memory. Close other apps or choose a smaller size.');
  }
  tidy(t) { this.src.prefetch(this.p, t, 0.8); this.src.tidy(700); }
  close() { this.src.destroy(); this.comp.destroy(); }
}

export async function exportVideo(p, o, sink, { onProgress = () => {}, signal, env = {} } = {}) {
  const L = layout(p), from = o.from ?? 0, to = Math.min(o.to ?? L.total, L.total), fps = o.fps || 30, n = Math.max(1, Math.round((to - from) * fps)), secs = n / fps;
  const cfg = await videoConfig(o.codec || 'h264', o.w, o.h, fps, o.bitrate, true);
  if (!cfg) throw new Error('This device can’t make video at this size. Choose a smaller one.');
  const aud = o.sound === false ? null : await audioConfig(o.abr || 192000), PRE = aud && aud[1] === 'aac' ? RUNUP : 0;
  const mux = new Mp4Writer(sink, { video: { w: o.w, h: o.h, num: fps, den: 1, codec: o.codec === 'hevc' ? 'hevc' : 'avc' }, audio: aud ? { rate: RATE, ch: 2, codec: aud[1], delay: aud[3], bitrate: aud[0].bitrate } : null, seconds: secs });
  let err = null, room = null, busy = 0;
  const fail = e => { err = err || e; if (room) room(); }, check = () => { if (err) throw err; if (signal?.aborted) throw new Stopped(); };
  const track = q => { if (q) { busy++; q.then(() => { busy--; if (room) room(); }, fail); } };
  const ve = new VideoEncoder({ error: fail, output: (c, m) => { track(mux.addVideo(bytesOf(c), c.timestamp, c.type === 'key', m?.decoderConfig?.description, m?.decoderConfig?.colorSpace)); } });
  ve.configure(cfg); ve.ondequeue = () => { if (room) room(); };
  let ae = null, last = 0;
  if (aud) {
    ae = new aud[2]({ error: fail, output: (c, m) => { track(mux.addAudio(bytesOf(c), aud[1] === 'aac' ? 1024 : Math.round((c.duration || 20000) / 1e6 * RATE), m?.decoderConfig?.description)); } });
    ae.configure(aud[0]);
    if (PRE) feed(new Float32Array(PRE), new Float32Array(PRE));
  }
  function feed(l, r) { const k = l.length, d = new Float32Array(k * 2); d.set(l); d.set(r, k); const a = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(last / RATE * 1e6), data: d }); last += k; ae.encode(a); a.close(); }
  const rend = new Renderer(p, o.w, o.h, env), film = new Film(rend.comp.g, o.w, o.h), data = new Uint8Array(filmSize(o.w, o.h)), take = s => { film.take(s, data); }, all = Math.round(secs * RATE);
  let sent = 0;
  const t0 = performance.now();
  try {
    for (let i = 0; i < n; i++) {
      check();
      if (ae && sent < all && sent / RATE <= i / fps + 0.5) { const k = Math.min(RATE, all - sent), [l, r] = await mix(p, from + sent / RATE, k); sent += k; feed(l, r); }
      const t = from + i / fps;
      await rend.draw(t + 1e-5, { take, show: i % 5 === 4 || i === n - 1 });              // every fifth one can be watched
      check();
      const f = filmFrame(data, o.w, o.h, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      ve.encode(f, { keyFrame: i % Math.round(fps * 2) === 0 }); f.close();
      while ((ve.encodeQueueSize > 5 || busy > 10) && !err) { await new Promise(q => { room = q; setTimeout(q, 200); }); room = null; }
      if (i % 5 === 4) { rend.tidy(t); const spent = (performance.now() - t0) / 1000; onProgress((i + 1) / n, spent / (i + 1) * (n - i - 1), rend.canvas); await breathe(); }
    }
    while (ae && sent < all) { check(); const k = Math.min(RATE, all - sent), [l, r] = await mix(p, from + sent / RATE, k); sent += k; feed(l, r); }
    await ve.flush(); if (ae) await ae.flush(); check();
    const size = await mux.finish(); check();
    onProgress(1, 0, rend.canvas);
    return { size, frames: n, secs, codec: cfg.codec, hardware: cfg.hardwareAcceleration, sound: aud ? aud[1] : null, took: (performance.now() - t0) / 1000 };
  } finally { if (ve.state !== 'closed') ve.close(); if (ae && ae.state !== 'closed') ae.close(); rend.close(); }
}

export async function exportGif(p, o, { onProgress = () => {}, signal, env = {} } = {}) {
  const L = layout(p), from = o.from ?? 0, to = Math.min(o.to ?? L.total, L.total), fps = o.fps || 12, n = Math.max(1, Math.round((to - from) * fps)), rend = new Renderer(p, o.w, o.h, { ...env, keep: true }), gif = new GifWriter(o.w, o.h), c = new OffscreenCanvas(o.w, o.h), x = c.getContext('2d', { willReadFrequently: true });
  try {
    for (let i = 0; i < n; i++) { if (signal?.aborted) throw new Stopped(); await rend.draw(from + i / fps + 1e-5); x.drawImage(rend.canvas, 0, 0); gif.add(x.getImageData(0, 0, o.w, o.h).data, Math.round((i + 1) * 100 / fps) - Math.round(i * 100 / fps)); if (i % 2) rend.tidy(from + i / fps); onProgress((i + 1) / n, 0, rend.canvas); await breathe(); }
    return new Blob(gif.end(), { type: 'image/gif' });
  } finally { rend.close(); }
}
export async function exportSound(p, kind, sink, { onProgress = () => {}, signal } = {}) {
  const L = layout(p), all = Math.round(L.total * RATE);
  if (kind === 'wav') { await sink.write(0, wavHead(all, RATE)); for (let s = 0; s < all; s += RATE) { if (signal?.aborted) throw new Stopped(); const [a, b] = await mix(p, s / RATE, Math.min(RATE, all - s)); await sink.write(44 + s * 4, wavData(a, b)); onProgress(s / all); } return { size: 44 + all * 4 }; }         // written as it is made: an hour would fill the memory
  const aud = await audioConfig(256000); if (!aud) throw new Error('This device can’t make M4A sound. Choose WAV.'); const PRE = aud[1] === 'aac' ? RUNUP : 0, mux = new Mp4Writer(sink, { audio: { rate: RATE, ch: 2, codec: aud[1], delay: aud[3], bitrate: aud[0].bitrate }, seconds: L.total }); let err = null, last = 0;
  const ae = new aud[2]({ error: e => { err = e; }, output: (c, m) => mux.addAudio(bytesOf(c), aud[1] === 'aac' ? 1024 : Math.round((c.duration || 20000) / 1e6 * RATE), m?.decoderConfig?.description) }); ae.configure(aud[0]);
  const feed = (l, r) => { const d = new Float32Array(l.length * 2); d.set(l); d.set(r, l.length); const a = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: l.length, numberOfChannels: 2, timestamp: Math.round(last / RATE * 1e6), data: d }); last += l.length; ae.encode(a); a.close(); };
  if (PRE) feed(new Float32Array(PRE), new Float32Array(PRE));
  for (let s = 0; s < all; s += RATE) { if (err) throw err; if (signal?.aborted) throw new Stopped(); const k = Math.min(RATE, all - s), [l, r] = await mix(p, s / RATE, k); feed(l, r); onProgress(s / all); while (ae.encodeQueueSize > 20 && !err) await taken(ae); }
  await ae.flush(); ae.close(); if (err) throw err; return { size: await mux.finish(), sound: aud[1] };
}
export async function exportStill(p, t, w, h, type = 'image/png', env = {}) {
  const r = new Renderer(p, w, h, { ...env, keep: true });
  try { await r.draw(t); return await r.canvas.convertToBlob({ type, quality: 0.95 }); } finally { r.close(); }
}

/* saves part of a video backwards, with every picture easy to reach. Used by "Reverse". */
export async function reverseClip(m, a, b, { onProgress = () => {}, signal } = {}) {
  const { FrameCursor } = await import('../media/frames.js'), { MemorySink } = await import('./mp4mux.js');
  await m.open(); const v = m.video, side = v.rot % 180 !== 0, k = Math.min(1, 1920 / Math.max(v.dw, v.dh)), w = Math.round(v.dw * k / 2) * 2, h = Math.round(v.dh * k / 2) * 2, fps = Math.min(60, Math.max(10, Math.round(v.fps))), n = Math.max(1, Math.round((b - a) * fps));
  const cfg = await videoConfig('h264', w, h, fps, bitrateFor(w, h, fps, 'h264', 1.8), true); if (!cfg) throw new Error('This device can’t make a video of this size.'); const sink = new MemorySink(), mux = new Mp4Writer(sink, { video: { w, h, num: fps, den: 1, codec: 'avc' }, seconds: b - a });
  let err = null; const ve = new VideoEncoder({ error: e => { err = e; }, output: (c, i) => mux.addVideo(bytesOf(c), c.timestamp, c.type === 'key', i?.decoderConfig?.description, i?.decoderConfig?.colorSpace) }); ve.configure(cfg);
  const cur = new FrameCursor(v, m.source(), { ahead: AHEAD }), size = phone ? 10 : 24, g = new GL(new OffscreenCanvas(16, 16)), film = new Film(g, w, h), page = g.surface(w, h), way = place(w, h, w / 2, h / 2, side ? h : w, side ? w : h, v.rot), spare = []; let out = 0, tex = null;
  try {
    // forwards through short stretches, last stretch first, keeping each stretch's pictures just long enough to turn them round
    for (let e = n; e > 0; e -= size) {
      const s = Math.max(0, e - size), hold = [];
      for (let i = s; i < e; i++) { if (signal?.aborted) throw new Stopped(); const f = await cur.exact(a + (i + 0.5) / fps); if (!f) continue; tex = g.upload(tex, f, f.displayWidth, f.displayHeight); g.draw(COPY, page, { tex, op: 1 }, { m: way }); hold.push(film.take(page, spare.pop())); }
      if (g.lost()) throw new Error('The graphics chip ran out of memory. Close other apps and try again.');
      for (const data of hold.reverse()) { const f = filmFrame(data, w, h, { timestamp: Math.round(out * 1e6 / fps), duration: Math.round(1e6 / fps) }); ve.encode(f, { keyFrame: out % 15 === 0 }); f.close(); spare.push(data); out++; while (ve.encodeQueueSize > 6 && !err) await taken(ve); }
      if (err) throw err; onProgress(out / n);
    }
    await ve.flush(); await mux.finish();
  } finally { cur.close(); g.destroy(); if (ve.state !== 'closed') ve.close(); }
  return new File([sink.blob('video/mp4')], 'Reversed ' + m.name, { type: 'video/mp4' });
}
