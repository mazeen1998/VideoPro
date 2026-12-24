/* Where the time goes while exporting. In app.html: (await import('/tests/speed.js')).run({ w, h, fps, codec }) */
import * as P from '/js/core/project.js';
import { exportVideo, Renderer, bitrateFor } from '/js/export/exporter.js';
import { MemorySink } from '/js/export/mp4mux.js';
import { Sources } from '/js/render/sources.js';
import { Compositor } from '/js/render/compositor.js';
import { mix } from '/js/audio/mixer.js';

const T = window.T;
export async function run({ w = 1920, h = 1080, fps = 30, codec = 'h264', plain = false, sound = true, src = [1920, 1080], secs = 6, size } = {}) {
  const { app, ed } = await T.ready(); if (!ed.p || size) { await app.start(null); const m = await app.act.take([await T.scene({ w: src[0], h: src[1], hue: 205, secs: 5 }), await T.scene({ w: src[0], h: src[1], hue: 20, tone: 550, secs: 5 })]); ed.place(m); await T.wait(300); }
  const p = JSON.parse(JSON.stringify(ed.p)); if (!plain) { const [a, b] = p.main; a.trans = { id: 'fade', d: 0.6 }; b.filter = { id: 'vivid', k: 1 }; b.fx = [{ id: 'vignette', k: 0.6 }]; }
  const t = {}, wrap = (o, k, name, asy) => { const f = o[k]; o[k] = function (...a) { const s = performance.now(), r = f.apply(this, a), end = () => { t[name] = (t[name] || 0) + performance.now() - s; }; if (asy) return r.then(v => { end(); return v; }); end(); return r; }; return () => { o[k] = f; }; };
  const undo = [wrap(Sources.prototype, 'exact', 'decode', true), wrap(Compositor.prototype, 'render', 'render'), wrap(Sources.prototype, 'put', 'upload'), wrap(VideoEncoder.prototype, 'encode', 'encode'), wrap(Renderer.prototype, 'draw', 'draw', true)];
  const VF = window.VideoFrame; let mk = 0; window.VideoFrame = new Proxy(VF, { construct(c, a) { const s = performance.now(), r = Reflect.construct(c, a); mk += performance.now() - s; return r; } });
  const m0 = performance.now(); for (let s = 0; s < 3; s++) await mix(p, s, 48000); const mixed = (performance.now() - m0) / 3;
  let r; try { r = await exportVideo(p, { w, h, fps, codec, bitrate: bitrateFor(w, h, fps, codec), sound, to: secs }, new MemorySink(), { env: app.player.env() }); } finally { undo.forEach(f => f()); window.VideoFrame = VF; }
  const n = r.frames; for (const k in t) t[k] = +(t[k] / n).toFixed(2); return { fps: +(n / r.took).toFixed(1), total: +(1000 * r.took / n).toFixed(1), MB: +(r.size / 1e6).toFixed(2), Mbps: +(r.size * 8 / r.secs / 1e6).toFixed(1), codec: r.codec, ...t, frame: +(mk / n).toFixed(2), mixPerSecond: +mixed.toFixed(0) };
}
