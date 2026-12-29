/* Built-in music and effects as ordinary files, listening before adding, and recording a voice */
import { once } from './mixer.js';
import { MUSIC, SFX } from './synth.js';
import { RATE } from '../media/pcm.js';
import { lib, probe, addMedia, loadMedia } from '../media/media.js';
import { Mp4Writer, MemorySink, wavBlob } from '../export/mp4mux.js';
import { audioConfig } from '../export/exporter.js';

const made = new Map();
export function pcmOf(id) { let p = made.get(id); if (!p) { made.set(id, p = once({ do: 'synth', track: id, rate: RATE })); p.catch(() => made.delete(id)); if (made.size > 8) made.delete(made.keys().next().value); } return p; }
/* compresses sound to a small file; a plain WAV when the device can't */
export async function soundFile(l, r, name) {
  const cfg = await audioConfig(224000).catch(() => null); if (!cfg) return new File([wavBlob(l, r, RATE)], name + '.wav', { type: 'audio/wav' });
  const pre = cfg[1] === 'aac' ? 2048 : 0, sink = new MemorySink(), mux = new Mp4Writer(sink, { audio: { rate: RATE, ch: 2, codec: cfg[1], delay: cfg[3], bitrate: cfg[0].bitrate }, seconds: l.length / RATE }); let err = null, at = 0;
  const e = new cfg[2]({ error: x => { err = x; }, output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); mux.addAudio(d, cfg[1] === 'aac' ? 1024 : Math.round((c.duration || 20000) / 1e6 * RATE), m?.decoderConfig?.description); } }); e.configure(cfg[0]);
  const feed = (a, b) => { const d = new Float32Array(a.length * 2); d.set(a); d.set(b, a.length); const x = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: a.length, numberOfChannels: 2, timestamp: Math.round(at / RATE * 1e6), data: d }); at += a.length; e.encode(x); x.close(); };
  if (pre) feed(new Float32Array(pre), new Float32Array(pre)); for (let i = 0; i < l.length; i += RATE) feed(l.subarray(i, i + RATE), r.subarray(i, i + RATE));
  await e.flush(); e.close(); if (err) throw err; await mux.finish(); return new File([sink.blob('audio/mp4')], name + '.m4a', { type: 'audio/mp4' });
}
/* a built-in track as a media file; made once and then kept */
export async function trackMedia(id) {
  const key = 'builtin-' + id; await loadMedia([key]); if (lib.has(key)) return lib.get(key);
  const m = [...MUSIC, ...SFX].find(x => x.id === id), { l, r } = await pcmOf(id);
  return addMedia(await probe(await soundFile(l, r, m.name), { id: key, builtin: true, name: m.name }));
}

let now = null;
export const hushed = () => { if (now) { const n = now; now = null; try { n.node.stop(); } catch { /* over already */ } n.end(); } };
/* plays samples; end is called when it stops for any reason */
export function listen(ctx, l, r, end, gain = 0.8) {
  hushed(); if (ctx.state !== 'running') ctx.resume(); const b = ctx.createBuffer(2, l.length, RATE), n = ctx.createBufferSource(), g = ctx.createGain(); b.copyToChannel(l, 0); b.copyToChannel(r, 1); n.buffer = b; g.gain.value = gain; n.connect(g); g.connect(ctx.destination); const me = now = { node: n, end }; n.onended = () => { if (now === me) { now = null; end(); } }; n.start(); return me;
}

/* ---------- recording ---------- */
export class Recorder {
  async open(ctx) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    this.ctx = ctx; this.node = ctx.createMediaStreamSource(this.stream); this.an = ctx.createAnalyser(); this.an.fftSize = 1024; this.node.connect(this.an); this.buf = new Float32Array(1024);
  }
  level() { if (!this.an) return 0; this.an.getFloatTimeDomainData(this.buf); let v = 0; for (const x of this.buf) v = Math.max(v, Math.abs(x)); return v; }
  start() { const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t)); this.parts = []; this.rec = new MediaRecorder(this.stream, { mimeType: type, audioBitsPerSecond: 160000 }); this.rec.ondataavailable = e => { if (e.data.size) this.parts.push(e.data); }; this.rec.start(500); this.type = type; }
  stop() { return new Promise(ok => { if (!this.rec || this.rec.state === 'inactive') { ok(null); return; } this.rec.onstop = () => ok(new File(this.parts, 'Voice-over.' + (this.type.includes('mp4') ? 'm4a' : this.type.includes('ogg') ? 'ogg' : 'weba'), { type: this.type.split(';')[0] })); this.rec.stop(); }); }
  close() { this.stream?.getTracks().forEach(t => t.stop()); this.node?.disconnect(); this.stream = this.an = null; }
}
export { MUSIC, SFX };
