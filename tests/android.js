/* Checks of what is different on a phone. Loaded by android.html: (await import('/tests/android.js')).run('files' | 'save' | 'around' | 'chip' | 'sound') */
import { ed } from '/js/core/editor.js';
import * as host from '/js/core/host.js';
import { probe, still, lib } from '/js/media/media.js';
import { exportVideo, exportStill, audioConfig, videoConfig } from '/js/export/exporter.js';

const { app } = await T.ready(), { wait } = T; let out = [];
const ok = (name, good, note = '') => out.push(`${good ? 'ok  ' : 'FAIL'} ${name}${note !== '' ? '  [' + note + ']' : ''}`), near = (a, b, d = 0.05) => Math.abs(a - b) <= d;
const put = (name, blob) => fetch('/__host/put?name=' + encodeURIComponent(name), { method: 'POST', body: blob });
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const psnr = async (a, b) => { const g = i => { const c = new OffscreenCanvas(160, 90), x = c.getContext('2d'); x.drawImage(i, 0, 0, 160, 90); return x.getImageData(0, 0, 160, 90).data; }, p = g(a), q = g(b); let s = 0; for (let i = 0; i < p.length; i++) s += (p[i] - q[i]) ** 2; return 10 * Math.log10(65025 / (s / p.length + 1e-9)); };

const parts = {
  /* photos and videos are read from where they are, in pieces */
  async files() {
    ok('knows it is a phone', host.kind === 'android'); const f = await T.scene({ secs: 5, hue: 150 }), g = await T.picture(), bytes = new Uint8Array(await f.arrayBuffer()), odd = 'Ein Vidéo – 100% ✓.mp4';
    await put(odd, f); await put('photo.jpg', g); desk.picks = [odd, 'photo.jpg'];
    const l = await host.pickFiles('', true, 'visual'); ok('chosen files arrive', l.length === 2 && l[0].name === odd && l[0].size === f.size && l[0].type === 'video/mp4' && l[1].type === 'image/jpeg', l.map(x => x.name + ' ' + x.size).join());
    const u = l[0].url, piece = new Uint8Array(await (await fetch(u + '?1000-70999')).arrayBuffer()), end = new Uint8Array(await (await fetch(`${u}?${f.size - 10}-${f.size + 500}`)).arrayBuffer()), whole = new Uint8Array(await (await fetch(u)).arrayBuffer());
    ok('a piece of a file', same(piece, bytes.slice(1000, 71000)), piece.length); ok('the last piece', same(end, bytes.slice(-10)), end.length); ok('a whole file', same(whole, bytes), whole.length);
    const many = await Promise.all(Array.from({ length: 60 }, (_, i) => { const a = (i * 104729) % (f.size - 5000); return fetch(`${u}?${a}-${a + 4999}`).then(r => r.arrayBuffer()).then(b => same(new Uint8Array(b), bytes.slice(a, a + 5000))); })); ok('60 pieces at once', many.every(Boolean));
    ok('missing and forbidden places', (await fetch('/nothing.js')).status === 404 && (await fetch('/__media/' + btoa('content://desk/gone.mp4').replace(/=/g, ''))).status === 404 && (await fetch(u + '?99999999999-999999999999')).status === 416 && (await fetch(u + '?abc')).status >= 400);
    await app.start(null); const m = await app.act.take(l); ok('both open', m.length === 2 && m[0].kind === 'video' && m[1].kind === 'image' && !m[0].rec.blob, m.map(x => x.kind).join()); ed.place(m); await wait(300);
    const p = JSON.parse(JSON.stringify(ed.p)), shot = async t => createImageBitmap(await exportStill(p, t, 640, 360, 'image/png', app.player.env())), q = []; for (const t of [0.5, 2.5, 4.4]) q.push(Math.round(await psnr(await shot(t), await still(m[0], t, 360)))); ok('right pictures from the phone’s file', q.every(v => v > 30), q.join());
    const id = ed.p.id; await app.home(); lib.clear(); await app.openProject(id); ed.seek(2); await wait(500); ok('found again when the project is opened', ed.L.main.length === 2, ed.total);
    await fetch('/__host/drop?name=' + encodeURIComponent(odd), { method: 'POST' }); const lost = lib.get(m[0].id); lost.src = null; lost.opening = null; await lost.open().then(() => ok('a deleted video says so', false), e => ok('a deleted video says so', /moved or deleted/.test(e.message), e.message));
  },
  /* exports go to the gallery through the phone, piece by piece */
  async save() {
    const f = await T.scene({ secs: 3, hue: 20 }); await put('in.mp4', f); desk.picks = ['in.mp4']; await app.start({ w: 1280, h: 720 }); ed.place(await app.act.take(await host.pickFiles('', true, 'visual'))); await wait(300); const p = JSON.parse(JSON.stringify(ed.p));
    const s = await host.saver('Mein Film.mp4'); ok('a new file in the gallery', s.where === 'Movies/VideoPro/Mein Film.mp4' && /^content:/.test(s.ref), s.where); desk.calls.length = 0;
    const r = await exportVideo(p, { w: 1280, h: 720, fps: 30, codec: 'h264', bitrate: 6e6 }, s, { onProgress: host.progress, env: app.player.env() }); await s.close(); ok('exported', r.frames === 90 && r.sound === 'aac', `${r.frames} pictures in ${r.took.toFixed(1)} s, ${r.codec} ${r.hardware}, ${r.sound}`); ok('the notification is told', desk.said('progress').length > 0 && desk.said('progress').at(-1).k === 1, desk.said('progress').length);
    const [made] = (await host.call('shelf')).filter(x => x.name === 'Mein Film.mp4'), m = await probe(made); ok('the file is whole', made.size === r.size && near(m.dur, 3, 0.06) && m.rec.w === 1280, `${made.size} of ${r.size}, ${m.dur} s`); const q = []; for (const t of [0.3, 1.5, 2.8]) q.push(Math.round(await psnr(await createImageBitmap(await exportStill(p, t + 1e-5, 1280, 720, 'image/png', app.player.env())), await still(m, t + 0.001, 720)))); ok('and shows what the editor shows', q.every(v => v > 32), q.join());
    const big = new Uint8Array(3e6).map((_, i) => i * 7 ^ i >> 9), b = await host.saver('big.png'); await b.write(1e6, big); await b.write(0, big.subarray(0, 1e6)); await b.close(); const [back] = (await host.call('shelf')).filter(x => x.name === 'big.png'), d = new Uint8Array(await (await fetch(back.url)).arrayBuffer()); ok('pieces land where they belong', d.length === 4e6 && same(d.slice(1e6), big) && same(d.slice(0, 1e6), big.slice(0, 1e6)), d.length);
    const c = await host.saver('stopped.mp4'); await c.write(0, big); await c.abort(); ok('a stopped export leaves nothing', !(await host.call('shelf')).some(x => x.name === 'stopped.mp4')); ok('writing after the end is refused', await c.write(0, big.subarray(0, 9)).then(() => false, e => /not open/.test(e.message)));
  },
  /* the back button, files from other apps, full screen, letting go of files */
  async around() {
    const back = () => window.videoproReceive({ event: 'back' }); await T.project(); const clip = ed.L.main[0].c.id; ed.select(clip); await wait(100);
    app.screen.prop('speed'); await wait(100); ok('back closes the sheet', back() === true && !app.screen.panel && ed.sel.size === 1); ok('then lets go of the clip', back() === true && ed.sel.size === 0);
    app.act.export(); await wait(500); ok('back closes a window', !!document.querySelector('.dialog.export') && back() === true); await wait(300); ok('it is gone', !document.querySelector('.dialog.export'));
    app.screen.fullview(true); await wait(200); ok('full screen asks the phone', desk.said('full').at(-1)?.on === true && desk.said('full').at(-1).wide === true, JSON.stringify(desk.said('full'))); ok('back leaves full screen', back() === true && desk.said('full').at(-1).on === false && !app.screen.root.classList.contains('fullview'));
    await put('sent.mp4', await T.scene({ secs: 2, hue: 300 })); const n = ed.L.main.length, sent = (await host.call('shelf')).filter(x => x.name === 'sent.mp4'); window.videoproReceive({ event: 'files', data: sent }); const t0 = performance.now(); while (ed.L.main.length === n && performance.now() - t0 < 8000) await wait(50); const took = Math.round(performance.now() - t0); await wait(300); ok('a video sent here joins the project', ed.L.main.length === n + 1, `${n} then ${ed.L.main.length}, after ${took} ms`);
    window.videoproReceive({ event: 'wait', data: { text: 'Copying sent.mp4: 40%', bad: false } }); await wait(50); const t1 = [...document.querySelectorAll('.toast')].some(x => /40%/.test(x.textContent)); window.videoproReceive({ event: 'wait', data: { text: 'Copying sent.mp4: 80%', bad: false } }); await wait(400); const l = [...document.querySelectorAll('.toast:not(.out)')].map(x => x.textContent); window.videoproReceive({ event: 'wait', data: { text: '', bad: false } }); await wait(400); ok('says what the phone is busy with', t1 && l.filter(x => /Copying/.test(x)).length === 1 && !document.querySelector('.toast:not(.out)'), l.join());
    ok('the sent video is selected, back lets go of it', ed.sel.size === 1 && back() === true && ed.sel.size === 0); ok('back on the editor goes home', back() === true); await wait(700); ok('home', !!document.querySelector('.home')); ok('back at home leaves the app', back() === false); await wait(2500); const k = desk.said('keep').at(-1); ok('tells which files are still used', !!k && k.urls.length > 0 && k.urls.every(u => u.startsWith('/__media/')), JSON.stringify(k?.urls?.length));
    window.videoproReceive({ event: 'files', data: sent }); await wait(1800); ok('a video sent to the first screen starts a project', !!ed.p && ed.L.main.length === 1, ed.p && ed.L.main.length); await app.home();
  },
  /* another app takes the video chip away, or it has no room for one more video */
  async chip() {
    const Real = window.VideoDecoder, all = new Set(); let refuse = 0, made = 0, soft = 0;
    window.VideoDecoder = class {
      constructor(o) { made++; this.o = o; this.d = new Real({ output: f => o.output(f), error: e => o.error(e) }); this.d.ondequeue = () => this.ondequeue?.(); all.add(this); }
      static isConfigSupported(c) { return Real.isConfigSupported(c); }
      get state() { return this.full ? 'configured' : this.d.state; } get decodeQueueSize() { return this.d.decodeQueueSize; }
      configure(c) { if (c.hardwareAcceleration === 'prefer-software') soft++; if (refuse > 0) { refuse--; this.full = true; setTimeout(() => this.kill('Decoder initialization error'), 30); } else this.d.configure(c); }
      decode(c) { if (!this.full) this.d.decode(c); } flush() { return this.full ? new Promise(() => {}) : this.d.flush(); } reset() { this.d.reset(); } close() { this.full = false; all.delete(this); if (this.d.state !== 'closed') this.d.close(); }
      kill(why) { if (!all.has(this)) return; this.close(); this.o.error(new DOMException(why, 'QuotaExceededError')); }
    };
    const kill = () => { const n = all.size; for (const d of [...all]) d.kill('Codec reclaimed due to inactivity.'); return n; }, S = app.player.src, at = () => { const r = ed.mainRow(), e = S.map.get(r.c.id); return e?.cur?.film ? { t: e.t, ts: e.ts / 1e6, want: e.cur.locate(e.t).us / 1e6 } : {}; };
    const look = async (t, ms = 7000) => { const t0 = performance.now(); ed.seek(t); while (performance.now() - t0 < ms) { await wait(20); const a = at(); if (!app.player.busy && a.want !== undefined && Math.abs(a.t - (t < 5 ? t : t - 5)) < 0.01 && a.ts === a.want) return Math.round(performance.now() - t0); } return 0; };
    try {
      await app.start({ w: 640, h: 360 }); const m = await app.act.take([await T.scene({ secs: 5, hue: 90, w: 640, h: 360 }), await T.scene({ secs: 5, hue: 330, w: 640, h: 360 })]); ed.place(m); await wait(600); await look(1);
      let k = kill(); const a = await look(3); ok('taken away while standing still', k > 0 && a > 0, `${k} taken, right picture after ${a} ms`); k = kill(); const b = await look(1.5); ok('and before a jump back', b > 0, b + ' ms');
      S.forget(); refuse = 2; let let_go = 0; const f = await import('/js/media/frames.js'), hear = () => let_go++; f.short.add(hear); const c = await look(7); f.short.delete(hear); ok('no room twice, then there is', c > 0 && let_go === 2, `right picture after ${c} ms, others asked ${let_go} times`);
      await look(0.2); const n0 = made; app.player.play(); await wait(900); k = kill(); await wait(2600); const p = at(), going = app.player.playing; app.player.pause(); ok('taken away while playing', k > 0 && going && Math.abs(p.ts - p.t) < 0.15, `${k} taken, now ${p.t?.toFixed(2)} s and showing ${p.ts?.toFixed(2)}, ${made - n0} decoders made`);
      const s = new (await import('/js/export/mp4mux.js')).MemorySink(), q = JSON.parse(JSON.stringify(ed.p)); let took = 0, i = 0; S.forget(); const r = await exportVideo(q, { w: 640, h: 360, fps: 30, codec: 'h264', bitrate: 4e6 }, s, { env: app.player.env(), onProgress: () => { if (++i === 6 || i === 25 || i === 40) took += kill(); } }), x = await probe(new File([s.blob('video/mp4')], 'x.mp4', { type: 'video/mp4' })), v = [];
      for (const t of [0.5, 1.2, 2.5, 4.2, 5.6, 6.9, 9.5]) v.push(Math.round(await psnr(await createImageBitmap(await exportStill(q, t + 1e-5, 640, 360, 'image/png', app.player.env())), await still(x, t + 0.001, 360)))); ok('taken away three times during an export', took >= 3 && r.frames === 300 && v.every(y => y > 32), `${took} taken, ${r.frames} pictures, ${v.join()}`);
      ok('the processor is not asked, it has no H.264 on a phone', soft === 0, soft); S.forget(); refuse = 1e9; const told = []; const off = ed.on('trouble', e => told.push(e.message)); ed.seek(8); await wait(2500); ok('says when nothing helps', told.length > 0, told.join('; ')); refuse = 0; await wait(2200); const z = await look(8.5); off(); ok('and works again later', z > 0, z + ' ms');
    } finally { window.VideoDecoder = Real; S.forget(); }
  },
  /* a web engine without AAC: the phone's own encoder makes it */
  async sound() {
    /* pieces as a phone's encoder would make them, which comes 1024 + 300 samples late */
    const real = AudioEncoder.isConfigSupported, LATE = 1324, make = async (n, f) => {
      const frames = []; let head = null; const e = new AudioEncoder({ error: console.error, output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); if (m?.decoderConfig?.description) head = new Uint8Array(m.decoderConfig.description); frames.push(btoa(String.fromCharCode(...d))); } }); e.configure({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 });
      n += LATE; const d = new Float32Array(n * 2); for (let i = LATE; i < n; i++) d[i] = d[n + i] = f(i - LATE); const a = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: 0, data: d }); e.encode(a); a.close(); await e.flush(); e.close(); desk.frames = frames; desk.head = btoa(String.fromCharCode(...head));
    };
    AudioEncoder.isConfigSupported = async c => (c.codec.startsWith('mp4a') ? { supported: false } : real.call(AudioEncoder, c));
    try {
      await make(9600, i => (i >= 4800 && i < 4864 ? 0.8 * Math.sin((i - 4800) * Math.PI / 64) * Math.sin((i - 4800) * Math.PI / 8) : 0));
      const fresh = await import('/js/export/exporter.js?phone'), cfg = await fresh.audioConfig(192000); ok('takes the phone’s encoder', cfg?.[1] === 'aac' && cfg[2] === host.PhoneSound, cfg?.[2]?.name); ok('knows how late it is', cfg?.[3] === 2048 + LATE, cfg?.[3] - 2048);
      await make(48000 * 4, i => (i < 2048 + 48000 ? 0 : 0.3 * Math.sin(i * 2 * Math.PI * 1000 / 48000)));       // after the run-up, a second of silence and then a tone
      const f = await T.scene({ secs: 3, hue: 90 }); await app.start({ w: 640, h: 360 }); ed.place(await app.act.take([f])); await wait(200); const s = await host.saver('sound.mp4'), r = await fresh.exportVideo(JSON.parse(JSON.stringify(ed.p)), { w: 640, h: 360, fps: 30, codec: 'h264', bitrate: 2e6 }, s, { env: app.player.env() }); await s.close();
      const [made] = (await host.call('shelf')).filter(x => x.name === 'sound.mp4'), m = await probe(made); ok('the video has AAC sound', m.audio?.codec?.startsWith('mp4a') && near(m.audio.end, 3, 0.08), `${m.audio?.codec} ${m.audio?.end}`);
      const { read } = await import('/js/media/pcm.js'), [l] = await read(m, 60000, 48000); let cross = 0; for (let i = 1; i < l.length; i++) if (l[i - 1] < 0 !== l[i] < 0) cross++; ok('and it can be heard', near(cross, 2000, 30), `${cross / 2} Hz`);
      const [b] = await read(m, 0, 96000), first = b.findIndex(v => Math.abs(v) > 0.05); ok('at the right moment', Math.abs(first - 48000) < 60, `${((first - 48000) / 48).toFixed(2)} ms off`);
      desk.frames = []; const later = await import('/js/export/exporter.js?none'), c2 = await later.audioConfig(192000); ok('Opus when there is no AAC at all', c2?.[1] === 'opus', c2?.[1]);
    } finally { AudioEncoder.isConfigSupported = real; }
  }
};
export async function run(...names) { out = []; for (const n of names) { out.push('--- ' + n); try { await parts[n](); } catch (e) { out.push('FAIL ' + n + ' stopped: ' + (e.stack || e)); } } const bad = out.filter(l => l.startsWith('FAIL')).length; out.push(bad ? bad + ' FAILED' : 'ALL PASSED'); return out.join('\n'); }
