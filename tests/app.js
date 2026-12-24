import { makeClip } from '/tests/kit.js';
const wait = ms => new Promise(r => setTimeout(r, ms));
const V = window.T = {
  wait,
  async ready() { while (!window.videopro) await wait(50); return window.videopro; },
  /* a drawn "video": hills, a moving sun and a walking figure, so looks can be judged */
  async scene({ w = 1280, h = 720, secs = 5, hue = 205, fps = 30, tone = 440 } = {}) {
    const { Mp4Writer, MemorySink } = await import('/js/export/mp4mux.js'), sink = new MemorySink(), mux = new Mp4Writer(sink, { video: { w, h, num: fps, den: 1, codec: 'avc' }, audio: { rate: 48000, ch: 2 }, seconds: secs });
    const ve = new VideoEncoder({ output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); mux.addVideo(d, c.timestamp, c.type === 'key', m?.decoderConfig?.description, m?.decoderConfig?.colorSpace); }, error: e => console.error(e) });
    ve.configure({ codec: w * h > 2.3e6 || fps > 30 ? 'avc1.640034' : 'avc1.64002a', width: w, height: h, framerate: fps, bitrate: 8e6, latencyMode: 'quality', avc: { format: 'avc' } });
    const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < secs * fps; i++) {
      const t = i / fps, g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, `hsl(${hue} 60% 38%)`); g.addColorStop(0.65, `hsl(${(hue + 170) % 360} 80% 76%)`); g.addColorStop(1, `hsl(${(hue + 175) % 360} 80% 88%)`); x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.fillStyle = '#fff3cf'; x.beginPath(); x.arc(w * (0.15 + 0.12 * t), h * (0.42 - 0.05 * t), h * 0.075, 0, 7); x.fill();
      for (const [y, a, f, s, l] of [[0.6, 0.05, 5, 0.1, 46], [0.7, 0.045, 8, 0.2, 34], [0.83, 0.03, 11, 0.4, 24]]) { x.fillStyle = `hsl(${(hue + 260) % 360} 32% ${l}%)`; x.beginPath(); x.moveTo(0, h); for (let k = 0; k <= 60; k++) x.lineTo(w * k / 60, h * (y + a * Math.sin(k / 60 * f + t * s + y * 9))); x.lineTo(w, h); x.fill(); }
      const px = w * (0.3 + 0.08 * t), py = h * 0.88, u = h * 0.3, st = Math.sin(t * 9); x.lineCap = 'round'; x.strokeStyle = '#c23b2a'; x.lineWidth = u * 0.16; x.beginPath(); x.moveTo(px, py - u * 0.62); x.lineTo(px, py - u * 0.36); x.stroke(); x.strokeStyle = '#28324a'; x.lineWidth = u * 0.09; x.beginPath(); x.moveTo(px, py - u * 0.32); x.lineTo(px + st * u * 0.14, py); x.moveTo(px, py - u * 0.32); x.lineTo(px - st * u * 0.14, py); x.stroke(); x.strokeStyle = '#c23b2a'; x.lineWidth = u * 0.07; x.beginPath(); x.moveTo(px, py - u * 0.6); x.lineTo(px - st * u * 0.16, py - u * 0.36); x.moveTo(px, py - u * 0.6); x.lineTo(px + st * u * 0.16, py - u * 0.36); x.stroke(); x.fillStyle = '#e8b48c'; x.beginPath(); x.arc(px, py - u * 0.82, u * 0.11, 0, 7); x.fill();
      const f = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) }); ve.encode(f, { keyFrame: i % 60 === 0 }); f.close(); while (ve.encodeQueueSize > 8) await wait(2);
    }
    await ve.flush(); ve.close(); const n = secs * 48000, d = new Float32Array(n * 2), ae = new AudioEncoder({ output: (k, m) => { const b = new Uint8Array(k.byteLength); k.copyTo(b); mux.addAudio(b, 1024, m?.decoderConfig?.description); }, error: e => console.error(e) }); ae.configure({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 });
    for (let i = 0; i < n; i++) { const s = i / 48000; d[i] = d[n + i] = 0.25 * Math.sin(2 * Math.PI * tone * s) * (0.4 + 0.6 * Math.abs(Math.sin(s * 5))); } const a = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: 0, data: d }); ae.encode(a); a.close(); await ae.flush(); ae.close(); await mux.finish();
    return new File([sink.blob('video/mp4')], `Scene ${hue}.mp4`, { type: 'video/mp4' });
  },
  makeClip,
  async picture(w = 900, h = 1200, hue = 30) { const c = new OffscreenCanvas(w, h), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${hue} 80% 60%)`); g.addColorStop(1, `hsl(${hue + 60} 70% 35%)`); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(255,255,255,.85)'; for (let i = 0; i < 6; i++) { x.beginPath(); x.arc(w * (0.2 + 0.13 * i), h * (0.3 + 0.09 * i), w * 0.07, 0, 7); x.fill(); } return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })], `Photo ${hue}.jpg`, { type: 'image/jpeg' }); },
  /* a project with two videos and a photo, open in the editor */
  async project(o = {}) { const { app, ed } = await V.ready(); await app.start(o.size || null); const f = [await V.scene({ hue: 205 }), await V.scene({ hue: 20, tone: 550 }), await V.picture()], m = await app.act.take(f); ed.place(m); await wait(400); return ed.L.main.length; },
  async wipe() { const s = await import('/js/core/store.js'); for (const n of ['projects', 'media', 'extra']) for (const k of await s.keys(n)) await s.del(n, k); localStorage.clear(); return 'wiped'; }
};
