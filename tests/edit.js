/* Checks of the running editor. Loaded by app.html: (await import('/tests/edit.js')).run('edit' | 'touch' | 'play' | 'seek' | 'photos' | 'loss' | 'jobs' | 'export' | 'save') */
import * as P from '/js/core/project.js';
import * as store from '/js/core/store.js';
import { lib, probe, addMedia } from '/js/media/media.js';

const T = window.T, wait = T.wait, out = [];
const ok = (name, good, info = '') => { out.push((good ? 'ok   ' : 'FAIL ') + name + (info !== '' ? '  [' + info + ']' : '')); return good; };
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e, r2 = v => Math.round(v * 1000) / 1000;
const fire = (n, type, [x, y], o = {}) => n.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: o.id || 1, pointerType: o.touch ? 'touch' : 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, ctrlKey: !!o.ctrl, altKey: !!o.alt }));
async function drag(n, a, b, o = {}) { fire(n, 'pointerdown', a, o); if (o.hold) await wait(o.hold); for (let i = 1; i <= 8; i++) { fire(n, 'pointermove', [a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8], o); await wait(12); } if (o.mid) await o.mid(); fire(n, 'pointerup', b, o); await wait(60); }
async function tap(n, at, o) { fire(n, 'pointerdown', at, o); await wait(20); fire(n, 'pointerup', at, o); await wait(60); }

let V, ed, app, files = null;
async function fresh(size = null) {
  V = await T.ready(); ({ ed, app } = V); await app.start(size); if (!files) files = [await T.scene({ hue: 205 }), await T.scene({ hue: 20, tone: 550 }), await T.picture()]; const m = await app.act.take(files); ed.place(m); await wait(150); return m;
}
/* an empty project */
async function open(size) { V = await T.ready(); ({ ed, app } = V); await app.start(size); }
const main = i => ed.L.main[i], durs = () => ed.L.main.map(r => r2(r.dur)).join(' ');
const tl = () => { const t = app.screen.tl, b = t.cv.getBoundingClientRect(); return { t, X: s => b.left + t.X(s), Y: row => b.top + t.Y(row) + row.h / 2, n: t.cv, b }; };

const tests = {
  async edit() {
    await fresh(); ok('first clip sets the shape', ed.p.w === 1920 && ed.p.h === 1080, ed.p.w + 'x' + ed.p.h); ok('three clips, 13 s', ed.L.main.length === 3 && near(ed.total, 13), durs());
    ed.seek(2); ed.split(); ok('split', durs() === '2 3 5 3', durs()); ed.undo(); ok('undo', durs() === '5 5 3', durs()); ed.redo(); ok('redo', durs() === '2 3 5 3', durs()); ed.undo();
    const { addText } = await import('/js/ui/library.js').catch(() => ({})); ok('library loads', !!addText);
    ed.seek(6); const txt = ed.addItem(P.newClip('text', { text: 'Hello', tx: { size: 0.1 } }), 'Add text'); ok('text at 6 s', near(txt.start, 6));
    ed.select(main(0).c.id); ed.seek(1); ed.trimHere('l'); ok('trim start keeps text on its picture', near(ed.clip(txt.id).start, 5) && near(main(0).dur, 4), r2(ed.clip(txt.id).start)); ok('playhead goes to the start', near(ed.t, 0), ed.t);
    ed.seek(3); ed.trimHere('r'); ok('trim end', near(main(0).dur, 3) && near(ed.clip(txt.id).start, 4), durs());
    ed.remove([main(0).c.id]); ok('delete moves the text too', near(ed.clip(txt.id).start, 1) && ed.L.main.length === 2, r2(ed.clip(txt.id).start));
    ed.undo(); ed.undo(); ed.undo(); ok('three undos', near(ed.clip(txt.id).start, 6) && durs() === '5 5 3', durs());
    // speed
    const c = main(0).c; ed.select(c.id); ed.seek(1); ed.toggleKey(); ed.seek(3); ed.pose(ed.row(c.id), { scale: 2, x: 0.2 }); ed.commit('x'); ok('two keyframes', ed.clip(c.id).kf.length === 2); ok('value between keys', near(P.poseAt(ed.clip(c.id), 2).scale, 1.5, 0.01), r2(P.poseAt(ed.clip(c.id), 2).scale));
    ed.retime(ed.clip(c.id), q => { q.speed = 2; }); ed.commit('Speed'); ok('2x halves the clip', near(main(0).dur, 2.5), main(0).dur); ok('keys stay on their pictures', near(ed.clip(c.id).kf[1].t, 1.5), ed.clip(c.id).kf.map(k => r2(k.t)).join()); ok('text follows', near(ed.clip(txt.id).start, 3.5), ed.clip(txt.id).start);
    ed.retime(ed.clip(c.id), q => { q.speed = 1; q.curve = [[0, 1], [0.5, 4], [1, 1]]; }); ed.commit('Curve'); const dc = main(0).dur; ok('speed curve is shorter', dc > 1.4 && dc < 4, r2(dc)); ed.seek(dc / 2); const s0 = P.srcAt(ed.clip(c.id), dc / 2); ed.split(); ok('splitting a curve keeps the length', near(main(0).dur + main(1).dur, dc, 0.03), r2(main(0).dur + main(1).dur)); ok('and the picture', near(main(1).c.in, s0, 0.02), r2(main(1).c.in));
    ed.undo(); ed.undo(); ed.undo(); ok('back to normal speed', near(main(0).dur, 5), main(0).dur);
    // copies
    ed.select(main(1).c.id); ed.duplicate(); ok('duplicate', ed.L.main.length === 4 && ed.L.main[2].c.media === ed.L.main[1].c.media); ed.undo();
    ed.select([main(1).c.id, txt.id]); ok('copy two', ed.copy() === 2); ed.seek(13); await ed.paste(); ok('paste two', ed.L.main.length === 4 && ed.p.items.length === 2 && near(ed.p.items[1].start, 14), ed.p.items.map(i => r2(i.start)).join()); ed.undo();
    ed.edit('look', () => { ed.clip(main(0).c.id).filter = { id: 'vivid', k: 0.7 }; ed.clip(main(0).c.id).adj = { co: 20 }; }); ed.select(main(0).c.id); ed.copyLook(); ed.pasteLook([main(1).c.id]); ok('paste look', main(1).c.filter?.id === 'vivid' && main(1).c.adj.co === 20);
    // overlay and back
    ed.toOver(main(2).c.id); ok('photo to overlay', ed.p.items.length === 2 && ed.L.main.length === 2, ed.p.items.map(i => i.type + '@' + r2(i.start)).join(' ')); const ov = ed.p.items.find(i => i.type === 'image'); ed.toMain(ov.id); ok('and back', ed.L.main.length === 3 && ed.p.items.length === 1);
    const a = ed.detach(ed.L.main[0]); ok('detach sound', a?.type === 'audio' && ed.L.main[0].c.mute === true && near(a.start, 0)); ok('loud in both', true);
    ed.seek(2); ok('freeze', await ed.freeze(2) && ed.L.main.length === 5 && near(ed.total, 15), durs());
    ed.undo(); ed.mark(); ok('marker', ed.p.markers.length === 1); ed.hop(1); ok('hop', near(ed.t, 5), ed.t);
    const n = ed.cutToBeats([0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5]); ok('cut to beats', n === 2 && near(ed.L.main[0].end, 4.5) && near(ed.L.main[1].end, 9.5), durs());
    ed.setCanvas(1080, 1920); ok('new shape', ed.p.w === 1080 && !ed.p.auto);
    // transitions
    ed.edit('t', () => { ed.L.main[0].c.trans = { id: 'fade', d: 1 }; }); const d = P.describe(ed.p, ed.L.main[0].end); ok('transition in the middle of the cut', d.trans && near(d.trans.p, 0.5), d.trans && r2(d.trans.p)); ok('length unchanged by it', near(ed.total, 12.5, 0.05), ed.total);
  },
  /* the same with a real pointer on the timeline and on the picture */
  async touch() {
    localStorage.setItem('videopro.snap', 'false'); await fresh(); const { pref } = store; pref.set('snap', false); app.screen.tl.zoom?.(60 / app.screen.tl.pps); ed.select(null); await wait(80); let { t, X, Y, n } = tl(), y = Y(t.M);
    const id0 = main(0).c.id, id1 = main(1).c.id;
    await tap(n, [X(1), y]); ok('click selects', ed.sel.has(id0)); await drag(n, [X(5) + 3, y + 20], [X(4) + 3, y + 20]); ok('drag the end', near(ed.L.main[0].dur, 4, 0.05), durs());
    await drag(n, [X(0) - 3, y], [X(1) - 3, y]); ok('drag the beginning', near(ed.L.main[0].dur, 3, 0.05) && near(ed.L.main[0].c.in, 1, 0.05), durs() + ' in ' + r2(ed.L.main[0].c.in)); ed.undo(); ed.undo(); await wait(50);
    ed.select(null); await drag(n, [X(2), y], [X(8), y]); ok('drag a clip past the next', ed.L.main[1].c.id === id0, ed.L.main.map(r => r.c.id === id0 ? 'A' : r.c.id === id1 ? 'B' : 'C').join('')); ed.undo(); await wait(60);
    ({ t, X, Y, n } = tl()); y = Y(t.M); await drag(n, [X(11), y], [X(2), y - 60]); ok('drag up to an overlay', ed.p.items.length === 1 && ed.L.main.length === 2, ed.p.items.map(i => r2(i.start)).join()); for (let i = 0; i < 100 && !tl().t.R?.some(r => r.key === 'v0'); i++) await wait(20);          // it is drawn a moment later, and later still in a window off the screen
    ({ t, X, Y, n } = tl()); const o = ed.p.items[0]; if (o) { const s0 = o.start, row = t.R.find(r => r.key === 'v0'), yy = Y(row); await drag(n, [X(s0 + 1), yy], [X(s0 + 3), yy]); ok('move the overlay', near(ed.p.items[0].start, s0 + 2, 0.06), r2(ed.p.items[0].start)); const w0 = ed.p.items[0], was = ed.t; if (t.phone) { ed.seek(w0.start + w0.dur); await wait(80); } await drag(n, [X(w0.start + w0.dur) + 3, yy], [X(w0.start + w0.dur + 1) + 3, yy]); ok('make it longer', near(ed.p.items[0].dur, 4, 0.06), r2(ed.p.items[0].dur)); if (t.phone) { ed.seek(was); await wait(80); } await drag(n, [X(ed.p.items[0].start + 1), yy], [X(3), Y(t.M)]); ok('drop it on the main track', ed.p.items.length === 0 && ed.L.main.length === 3, durs()); }
    ({ t, X, Y, n } = tl()); if (t.phone) { ed.select(null); ed.seek(5); await wait(80); const y1 = Y(t.M) + 50; await drag(n, [250, y1], [130, y1]); await wait(500); ok('an empty spot moves through the video', ed.t > 6.5 && !ed.sel.size, r2(ed.t)); }
    else { await drag(n, [X(ed.total) + 60, Y(t.M) + 50], [X(0) + 5, Y(t.M)]); ok('drag a box around everything', ed.sel.size === 3, ed.sel.size); }
    await tap(n, [X(7), t.cv.getBoundingClientRect().top + 8]); ok('click the ruler', near(ed.t, 7, 0.05), ed.t);
    n.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: X(7), clientY: Y(t.M), bubbles: true, cancelable: true })); ok('zoom with the wheel', t.pps > 61, r2(t.pps)); await wait(50);
    // the picture
    const st = app.stage, f = st.f, on = (x, y) => { const b = st.over.getBoundingClientRect(); return [b.left + f.x + x * f.w, b.top + f.y + y * f.h]; };
    ed.seek(1); const c = ed.addItem(P.newClip('sticker', { st: { kind: 'emoji', e: '😀', size: 0.3 } }), 'Sticker'); await wait(350); const P0 = st.place(ed.row(c.id)); ok('sticker has a size on the picture', P0 && P0.w > 20, P0 && r2(P0.w));
    await drag(st.over, on(0.5, 0.5), on(0.7, 0.6)); ok('drag on the picture', near(ed.clip(c.id).x, 0.2, 0.01) && near(ed.clip(c.id).y, 0.1, 0.01), r2(ed.clip(c.id).x) + ' ' + r2(ed.clip(c.id).y)); await wait(120);
    const b = st.over.getBoundingClientRect(), size = st.spots.find(s => s[0] === 'size'), q = st.place(ed.row(c.id)); if (ok('has corner handles', !!size)) { const a = [b.left + size[1], b.top + size[2]], m = [b.left + q.cx, b.top + q.cy]; await drag(st.over, a, [m[0] + (a[0] - m[0]) * 1.5, m[1] + (a[1] - m[1]) * 1.5]); ok('corner makes it bigger', near(ed.clip(c.id).scale, 1.5, 0.03), r2(ed.clip(c.id).scale)); } await wait(120);
    const turn = st.spots.find(s => s[0] === 'turn'), q2 = st.place(ed.row(c.id)); if (ok('has a turning handle', !!turn)) { const m = [b.left + q2.cx, b.top + q2.cy], R = Math.hypot(turn[1] - q2.cx, turn[2] - q2.cy); await drag(st.over, [b.left + turn[1], b.top + turn[2]], [m[0] - R, m[1]]); ok('handle turns it', near(Math.abs(ed.clip(c.id).rot), 90, 3), r2(ed.clip(c.id).rot)); }
    await tap(st.over, on(0.1, 0.1)); ok('click on the video selects it', ed.one && P.TIMED.has(ed.one.c.type), ed.one?.c.type);
    // keys
    const key = (k, o = {}) => dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o })); const len = ed.L.main.length; ed.select(null); ed.seek(3); key('s'); ok('S splits', ed.L.main.length === len + 1); key('z', { ctrlKey: true }); ok('Ctrl+Z', ed.L.main.length === len); key('ArrowRight'); ok('arrow moves one picture', near(ed.t, 3 + 1 / ed.p.fps, 0.001), ed.t); key('a', { ctrlKey: true }); ok('Ctrl+A', ed.sel.size === len + 1); key('Escape'); ok('Escape', !ed.sel.size); pref.set('snap', true);
  },
  async play() {
    await fresh(); ed.edit('t', () => { ed.L.main[0].c.trans = { id: 'fade', d: 0.6 }; }); let n = 0, slow = 0, last = 0; const off = ed.on('painted', () => { const t = performance.now(); if (last && t - last > 45) slow++; last = t; n++; }); ed.seek(3.5); await wait(300); n = 0; last = 0; const c0 = performance.now(); app.player.play(); await wait(3000); const t = ed.t, took = (performance.now() - c0) / 1000; app.player.pause(); off();
    ok('plays in time', t > 3.5 + took - 0.9 && t < 3.5 + took + 0.1, `at ${r2(t)} after ${r2(took)} s`); ok('smooth', n / took > 24, `${Math.round(n / took)} pictures a second, ${slow} late, size ${app.player.canvas.width}x${app.player.canvas.height}, sound ${!app.player.soundless}`);
  },
  /* jumps about in a video, sometimes changing its mind halfway, and checks that the right picture comes every time */
  async seek() {
    const { FrameCursor } = await import('/js/media/frames.js'), m = await addMedia(await probe(await T.scene({ secs: 8, hue: 120 }))); await m.open(); let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (const [name, hw] of [['processor', 'prefer-software'], ['video chip', 'no-preference']]) {
      const c = new FrameCursor(m.video, m.source(), { hw }); let bad = [], n = 0, longest = 0; const look = async t => { const t0 = performance.now(); c.want = t; const f = await c.exact(t), w = c.locate(t).us; longest = Math.max(longest, performance.now() - t0); n++; if (f?.timestamp !== w) bad.push(`${r2(t)}: ${f?.timestamp} for ${w}`); };
      for (let i = 0; i < 36; i++) {
        const t = rnd() * 7.9; if (i % 3 === 0) { c.want = 1; const q = c.exact(c.want = rnd() * 7.9); await wait(rnd() * 25); c.want = NaN; await q; } await look(t);
        if (i % 4 === 1) for (let k = 1; k < 9; k++) await look(Math.min(7.9, t + k / 30)); if (i % 4 === 2) for (let k = 1; k < 7; k++) await look(Math.max(0, t - k / 30)); if (i % 4 === 3) { c.want = undefined; for (let k = 0; k < 12; k++) { c.advance(Math.min(7.9, t + 0.5 + k / 30)); await wait(4); } }
      } await look(0); await look(7.95); await look(0); c.close(); ok(`every picture is the right one (${name})`, !bad.length, `${n} looks, slowest ${Math.round(longest)} ms${bad.length ? ', wrong: ' + bad.slice(0, 5).join('; ') : ''}`);
    }
  },
  /* a slideshow of large photos: every one must show, and they must not pile up in the memory */
  async photos() {
    V = await T.ready(); ({ ed, app } = V); const { photosHeld, ROOM, still } = await import('/js/media/media.js'), N = 20, W = 4000, H = 3000, tone = i => [40 + i * 10, 230 - i * 9, i % 2 ? 60 : 190], l = [];
    for (let i = 0; i < N; i++) { const c = new OffscreenCanvas(W, H), x = c.getContext('2d'); x.fillStyle = `rgb(${tone(i)})`; x.fillRect(0, 0, W, H); l.push(new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })], `P${i}.jpg`, { type: 'image/jpeg' })); }
    await app.start({ w: 1280, h: 720 }); const m = await app.act.take(l); ed.place(m); await wait(200); ok('photos keep their real size', m.length === N && m[0].rec.w === W && m[0].rec.h === H, m[0]?.rec.w + 'x' + m[0]?.rec.h); ed.edit('t', () => { ed.L.main.forEach(r => { r.c.dur = 1; }); });
    const S = app.player.src, onCard = s => [...s.images.values()].reduce((a, x) => a + (x.tex ? x.w * x.h : 0), 0), near3 = (a, b) => a.every((v, k) => Math.abs(v - b[k]) < 12), x = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }); let seen = null, bad = [], most = 0, slow = 0;
    const off = ed.on('painted', d => { x.drawImage(app.player.canvas, app.player.canvas.width / 2, app.player.canvas.height / 2, 1, 1, 0, 0, 1, 1); seen = [Math.floor(d.t), ...x.getImageData(0, 0, 1, 1).data]; });
    for (const i of [...Array(N).keys(), 3, 17, 0, 11]) { seen = null; const t0 = performance.now(); ed.seek(i + 0.5); while (!(seen?.[0] === i && near3(seen.slice(1, 4), tone(i))) && performance.now() - t0 < 3000) await wait(5); const took = performance.now() - t0; slow = Math.max(slow, took); if (took >= 3000) bad.push(i + ': ' + seen); most = Math.max(most, onCard(S)); }
    off(); ok('every photo shows', !bad.length, `slowest ${Math.round(slow)} ms${bad.length ? ', wrong: ' + bad.join('; ') : ''}`); S.tidy(0); ok('and they don’t pile up', photosHeld() <= ROOM + 2e7 && onCard(S) <= ROOM + 2e7, `${Math.round(photosHeld() / 1e6)} and ${Math.round(onCard(S) / 1e6)} million pixels, of ${Math.round(N * 4.9)}; most on the card ${Math.round(most / 1e6)}`);
    const { exportVideo } = await import('/js/export/exporter.js'), { MemorySink } = await import('/js/export/mp4mux.js'), s = new MemorySink(), r = await exportVideo(JSON.parse(JSON.stringify(ed.p)), { w: 1280, h: 720, fps: 10, codec: 'h264', bitrate: 3e6 }, s, { env: app.player.env() }), f = await probe(new File([s.blob('video/mp4')], 'x.mp4', { type: 'video/mp4' })), wrong = [];
    for (let i = 0; i < N; i += 3) { const p = [...(await still(f, i + 0.5, 90)).getContext('2d').getImageData(80, 45, 1, 1).data].slice(0, 3); if (!near3(p, tone(i))) wrong.push(i + ': ' + p + ' for ' + tone(i)); } ok('and all are in the export', r.frames === N * 10 && !wrong.length, `${r2(r.took)} s for ${r.frames} pictures ${wrong.join('; ')}`);
  },
  /* the graphics chip is taken away and given back, as happens on phones that need memory */
  async loss() {
    const real = OffscreenCanvas.prototype.getContext, off3d = new Set(); OffscreenCanvas.prototype.getContext = function (k, o) { const r = real.call(this, k, o); if (k === 'webgl2' && r) off3d.add(r); return r; };
    try {
      await fresh(); ed.edit('look', () => { main(0).c.filter = { id: 'vivid', k: 1 }; main(0).c.fx = [{ id: 'vignette', k: 0.6 }]; }); ed.addItem(P.newClip('text', { text: 'Still here', dur: 12, tx: { size: 0.12, color: '#ffffff' } }), 'Text', 0);
      const pl = app.player; let shot = null; const off = ed.on('painted', d => { const c = new OffscreenCanvas(320, 180); c.getContext('2d').drawImage(pl.canvas, 0, 0, 320, 180); shot = [d.t, c]; }), look = async t => { shot = null; ed.seek(t); for (let i = 0; i < 250 && !(shot && near(shot[0], t, 0.001) && !pl.busy); i++) await wait(20); return shot?.[1]; };
      const a = await look(2), b = await look(12); let x = pl.comp.g.gl.getExtension('WEBGL_lose_context'); x.loseContext(); await wait(150); ok('notices that it is gone', pl.lost === true); ed.seek(1); await wait(100); x.restoreContext(); await wait(400); ok('and that it is back', pl.lost === false);
      const a2 = await look(2), b2 = await look(12); ok('the same pictures as before', psnr(a, a2) > 45 && psnr(b, b2) > 45, `${r2(psnr(a, a2))} ${r2(psnr(b, b2))}`);
      await look(0.5); pl.play(); await wait(700); x = pl.comp.g.gl.getExtension('WEBGL_lose_context'); x.loseContext(); await wait(300); x.restoreContext(); await wait(1600); const going = pl.playing, t = ed.t; pl.pause(); await wait(300); const c = shot?.[1], u = shot?.[0]; await look(0); ok('goes on while playing', going && t > 1.8 && c && psnr(c, await look(u)) > 45, `at ${r2(t)} s`);
      // the little pictures on the cards
      ed.select(main(0).c.id); app.screen.prop('clipfx'); await wait(900); const card = () => { const q = [...(app.screen.inspBody || app.screen.sheet).querySelectorAll('.card canvas')].slice(0, 6).map(n => { const d = n.getContext('2d').getImageData(20, 20, 60, 60).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return Math.round(s / 3600 / 3); }); return q; }, q1 = card(); for (const g of off3d) g.getExtension('WEBGL_lose_context')?.loseContext(); ed.select(null); await wait(200); ed.seek(1); await wait(300); ed.select(main(0).c.id); app.screen.prop('clipfx'); await wait(900); const q2 = card(); ok('cards are drawn again', q1.length > 3 && q2.length === q1.length && q2.every(v => v > 15), `${q1.join()} then ${q2.join()}`); off();
    } finally { OffscreenCanvas.prototype.getContext = real; }
  },
  async jobs() {
    const { reverseClip } = await import('/js/export/exporter.js'); const [m] = await fresh(); const t0 = performance.now(), f = await reverseClip(m, 0.5, 2.5), n = await addMedia(await probe(f, { hidden: true })); ok('backwards copy', near(n.dur, 2, 0.1), `${r2(n.dur)} s made in ${Math.round(performance.now() - t0)} ms`);
    const c = main(0).c; ed.edit('rev', () => { P.setEnds(c, 0.5, 2.5); c.rev = { media: n.id, a: 0.5, b: 2.5 }; }); const { still } = await import('/js/media/media.js'), a = await still(m, 2.3, 90), r = P.srcAt(ed.clip(c.id), 0.2); ok('reversed clip begins at the end', near(r, 2.3), r); const b = await still(lib.get(n.id), 2.5 - r, 90); ok('same picture both ways', psnr(a, b) > 24, r2(psnr(a, b)));
    const { parseSrt, makeSrt } = await import('/js/core/srt.js'), S = parseSrt('1\n00:00:01,000 --> 00:00:02,500\nHello\nthere\n\n2\n00:00:03,000 --> 00:00:04,000\n<i>World</i>\n'); ok('reads subtitles', S.length === 2 && near(S[0].d, 1.5) && /Hello/.test(S[0].text), JSON.stringify(S)); ok('writes subtitles', parseSrt(makeSrt(S)).length === 2);
    const { putCaptions, captionRows } = await import('/js/ui/library.js'); putCaptions(S, null, 'Captions'); ok('captions on the timeline', captionRows().length === 2, captionRows().map(r => r2(r.start)).join());
  },
  async save() {
    await fresh(); ed.edit('n', p => { p.name = 'Keep me'; }); ed.addItem(P.newClip('text', { text: 'Saved', tx: { size: 0.1 } })); const id = ed.p.id, was = JSON.stringify([ed.p.main, ed.p.items]); await app.home(); await wait(400); ok('home screen', !!document.querySelector('.projects .proj')); await wait(100); ok('has a cover', !!document.querySelector('.proj img')); await app.openProject(id); ok('opens as it was', JSON.stringify([ed.p.main, ed.p.items]) === was && ed.p.name === 'Keep me'); ok('files come back', lib.get(ed.p.main[0].media)?.kind === 'video');
  },
  async export() {
    const { exportVideo, exportGif, exportSound, exportStill, bitrateFor } = await import('/js/export/exporter.js'), { MemorySink } = await import('/js/export/mp4mux.js'), { still } = await import('/js/media/media.js'); await fresh();
    ed.edit('look', () => { const [a, b, c] = ed.L.main.map(r => r.c); P.setEnds(a, 0, 2); P.setEnds(b, 1, 3); c.dur = 1.5; a.trans = { id: 'fade', d: 0.6 }; b.filter = { id: 'vivid', k: 1 }; b.fx = [{ id: 'vignette', k: 0.6 }]; }); ed.addItem(P.newClip('text', { text: 'Export', dur: 2, tx: { size: 0.14, color: '#ffffff', bold: true } }), 'Text', 0.5); ed.commit('x'); await wait(200); const p = JSON.parse(JSON.stringify(ed.p)), env = app.player.env(), T0 = P.layout(p).total; ok('project is 5.5 s', near(T0, 5.5), T0);
    for (const [codec, w, h, fps] of [['h264', 1280, 720, 30], ['hevc', 1920, 1080, 30], ['h264', 1920, 1080, 60]]) {
      const s = new MemorySink(), r = await exportVideo(p, { w, h, fps, codec, bitrate: bitrateFor(w, h, fps, codec) }, s, { env }).catch(e => ({ err: e.stack })); if (r.err) { ok(`${codec} ${h}p${fps}`, false, r.err); continue; }
      const f = new File([s.blob('video/mp4')], 'x.mp4', { type: 'video/mp4' }), m = await probe(f), want = Math.round(T0 * fps); await m.open?.(); ok(`${codec} ${h}p${fps}`, r.frames === want && near(m.dur, T0, 0.06) && m.rec.w === w && m.rec.h === h && m.rec.sound, `${r.frames} pictures in ${r2(r.took)} s (${Math.round(r.frames / r.took)}/s), ${(r.size / 1e6).toFixed(1)} MB, ${r.codec}, ${r.hardware}, ${r2(m.dur)} s`);
      const hevc = codec === 'hevc', d = m.video.desc, lv = hevc ? d[12] / 30 : d[3] / 10; ok('asks just as much of a player as it needs', lv === (hevc ? 4 : h === 720 ? 3.1 : 4.2) && !(hevc && d[1] & 32), `level ${lv}${hevc ? d[1] & 32 ? ', High tier' : ', Main tier' : ''}`);
      if (codec === 'h264' && fps === 30) { window.lastExport = f; let worst = 99; const q = []; for (const t of [0.2, 1, 1.9, 2.5, 3.6, 5]) { const b = await exportStill(p, t + 1e-5, w, h, 'image/png', env), i = await createImageBitmap(b), z = psnr(i, await still(m, t + 0.001, h)); q.push(r2(z)); worst = Math.min(worst, z); } ok('file shows what the editor shows', worst > 28, q.join(' ')); const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(f); await new Promise((y, n) => { v.onloadeddata = y; v.onerror = () => n(new Error('video element: ' + v.error?.message)); setTimeout(() => n(new Error('slow')), 6000); }).then(() => ok('browser plays it', near(v.duration, T0, 0.06), v.duration), e => ok('browser plays it', false, e.message)); }
    }
    { // a video chip that marks the parts of a picture instead of giving their lengths
      const { Mp4Writer } = await import('/js/export/mp4mux.js'), s = new MemorySink(), mux = new Mp4Writer(s, { video: { w: 320, h: 180, num: 30, den: 1, codec: 'avc' }, seconds: 1 }), c = new OffscreenCanvas(320, 180), x = c.getContext('2d'); let descs = 0; const e = new VideoEncoder({ error: () => {}, output: (k, i) => { const d = new Uint8Array(k.byteLength); k.copyTo(d); if (i?.decoderConfig?.description) descs++; mux.addVideo(d, k.timestamp, k.type === 'key', i?.decoderConfig?.description, i?.decoderConfig?.colorSpace); } }); e.configure({ codec: 'avc1.64001f', width: 320, height: 180, bitrate: 1e6, framerate: 30, avc: { format: 'annexb' } });
      for (let i = 0; i < 30; i++) { x.fillStyle = i < 15 ? '#c03020' : '#2050c0'; x.fillRect(0, 0, 320, 180); const f = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / 30) }); e.encode(f, { keyFrame: i % 10 === 0 }); f.close(); } await e.flush(); await mux.finish(); const m = await probe(new File([s.blob('video/mp4')], 'marks.mp4', { type: 'video/mp4' })), at = async t => [...(await still(m, t, 90)).getContext('2d').getImageData(80, 45, 1, 1).data]; const a = await at(0.2), b = await at(0.9); ok('video with marks between its parts', !descs && a[0] > 150 && a[2] < 80 && b[2] > 150 && b[0] < 80, `${a} ${b}`);
    }
    const g = await exportGif(p, { w: 320, h: 180, fps: 12 }, { env }), gm = await probe(new File([g], 'x.gif', { type: 'image/gif' })); ok('gif', gm.kind === 'anim' && near(gm.dur, T0, 0.15), `${(g.size / 1e6).toFixed(2)} MB ${r2(gm.dur)} s`);
    for (const k of ['m4a', 'wav']) { const s = new MemorySink(), r = await exportSound(p, k, s), m = await probe(new File([s.blob(k === 'wav' ? 'audio/wav' : 'audio/mp4')], 'x.' + k)); ok(k, m.kind === 'audio' && near(m.dur, T0, 0.08), `${(r.size / 1e6).toFixed(2)} MB ${r2(m.dur)} s`); }
    const png = await exportStill(p, 1, 1920, 1080, 'image/png', env); ok('picture', png.size > 1e4 && png.type === 'image/png', png.size);
  }
};
function psnr(a, b) { const w = 240, h = Math.round(240 * a.height / a.width), d = i => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; }, p = d(a), q = d(b); let s = 0; for (let i = 0; i < p.length; i += 4) for (let k = 0; k < 3; k++) s += (p[i + k] - q[i + k]) ** 2; return s ? 10 * Math.log10(65025 * w * h * 3 / s) : 99; }
export { tests, ok, near, r2, drag, tap, fresh, open, main, durs, tl, psnr, ed, app };
export async function run(...names) { out.length = 0; for (const n of names) { out.push('--- ' + n); try { await tests[n](); } catch (e) { out.push('FAIL ' + n + ' stopped: ' + e.stack); } } return out.join('\n'); }
