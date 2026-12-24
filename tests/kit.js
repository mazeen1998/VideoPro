/* Makes test clips with known content, so results can be measured instead of judged by eye.
   Each picture carries its own number as a row of black and white blocks along the top. */
import { Mp4Writer, MemorySink } from '/js/export/mp4mux.js';

export const BITS = 12;
export function drawFrame(x, w, h, i, hue = 200) {
  x.fillStyle = `hsl(${hue} 55% 42%)`; x.fillRect(0, 0, w, h);
  x.fillStyle = `hsl(${(hue + 40) % 360} 70% 62%)`; x.beginPath(); x.arc(w * (0.2 + 0.6 * ((i % 90) / 90)), h * 0.6, h * 0.16, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.font = `${h * 0.12}px sans-serif`; x.fillText(String(i), w * 0.05, h * 0.92);
  const b = w / BITS, bh = h * 0.12;
  for (let k = 0; k < BITS; k++) { x.fillStyle = (i >> k) & 1 ? '#fff' : '#000'; x.fillRect(k * b, 0, b + 1, bh); }
}
/* reads the picture number back */
export function readNumber(src, w, h) {
  const c = readNumber.c || (readNumber.c = new OffscreenCanvas(BITS * 4, 40)), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0, w, h, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 2, c.width, 1).data;
  let n = 0;
  for (let k = 0; k < BITS; k++) if (d[(k * 4 + 2) * 4 + 1] > 127) n |= 1 << k;
  return n;
}

/* a clip made with this app's own MP4 writer. A beep sounds at every whole second. */
export async function makeClip({ w = 640, h = 360, fps = 30, secs = 4, hue = 200, gop = 30, codec = 'avc1.640028', tone = 440, sound = true } = {}) {
  const sink = new MemorySink(), hevc = codec.startsWith('hvc1');
  const mux = new Mp4Writer(sink, { video: { w, h, num: fps, den: 1, codec: hevc ? 'hevc' : 'avc' }, audio: sound ? { rate: 48000, ch: 2 } : null, seconds: secs });
  const errs = [];
  const ve = new VideoEncoder({ output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); mux.addVideo(d, c.timestamp, c.type === 'key', m?.decoderConfig?.description, m?.decoderConfig?.colorSpace); }, error: e => errs.push(e.message) });
  ve.configure({ codec, width: w, height: h, framerate: fps, bitrate: 4e6, latencyMode: 'quality', ...(hevc ? { hevc: { format: 'hevc' } } : { avc: { format: 'avc' } }) });
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });        // painted by the processor, so that every picture is whole
  for (let i = 0; i < Math.round(secs * fps); i++) {
    drawFrame(x, w, h, i, hue);
    const f = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
    ve.encode(f, { keyFrame: i % gop === 0 }); f.close();
    while (ve.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await ve.flush(); ve.close();
  if (sound) {
    const ae = new AudioEncoder({ output: (k, m) => { const d = new Uint8Array(k.byteLength); k.copyTo(d); mux.addAudio(d, 1024, m?.decoderConfig?.description); }, error: e => errs.push(e.message) });
    ae.configure({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 });
    const n = Math.round(secs * 48000), l = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const s = i / 48000, a = s % 1 < 0.1 ? 0.5 * Math.sin(2 * Math.PI * tone * s) : 0; l[i] = a; l[n + i] = a; }
    const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: 0, data: l });
    ae.encode(ad); ad.close(); await ae.flush(); ae.close();
  }
  await mux.finish();
  if (errs.length) throw new Error(errs.join('; '));
  return new File([sink.blob('video/mp4')], `clip-${hue}.mp4`, { type: 'video/mp4' });
}

/* the same kind of clip, but written by the browser's recorder: an independent file writer */
export async function recordClip({ type = 'video/webm;codecs=vp9,opus', w = 480, h = 270, secs = 2.5 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), ac = new AudioContext(), dst = ac.createMediaStreamDestination(), osc = ac.createOscillator();
  osc.connect(dst); osc.start();
  const st = new MediaStream([...c.captureStream(30).getVideoTracks(), ...dst.stream.getAudioTracks()]);
  const rec = new MediaRecorder(st, { mimeType: type }), parts = [];
  rec.ondataavailable = e => parts.push(e.data);
  const end = new Promise(r => { rec.onstop = r; });
  let i = 0; const h0 = setInterval(() => drawFrame(x, w, h, i++), 33);
  drawFrame(x, w, h, 0); rec.start(500); await new Promise(r => setTimeout(r, secs * 1000)); rec.stop(); await end;
  clearInterval(h0); ac.close();
  return new File(parts, 'recorded', { type: type.split(';')[0] });
}

/* a tiny test runner */
export class Checks {
  constructor() { this.rows = []; }
  is(name, ok, info = '') { this.rows.push({ ok: !!ok, name, info: typeof info === 'string' ? info : JSON.stringify(info) }); }
  near(name, a, b, tol, unit = '') { this.is(name, Math.abs(a - b) <= tol, `${+a.toFixed(4)}${unit}, expected ${+b.toFixed(4)}${unit}`); }
  text() { const bad = this.rows.filter(r => !r.ok).length; return `${this.rows.length - bad}/${this.rows.length} passed\n` + this.rows.map(r => (r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.info ? '  ' + r.info : '')).join('\n'); }
}
