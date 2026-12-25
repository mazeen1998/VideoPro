/* Checks of backups, and of exports in a browser that has no AAC, as on Linux. Used like edit.js: (await import('/tests/keep.js')).run('backup', 'opus') */
import * as P from '/js/core/project.js';
import * as store from '/js/core/store.js';
import { writeBackup, readBackup } from '/js/core/backup.js';
import { exportVideo, exportSound, audioConfig, bitrateFor } from '/js/export/exporter.js';
import { MemorySink } from '/js/export/mp4mux.js';
import { lib, probe, still } from '/js/media/media.js';
import { read } from '/js/media/pcm.js';
import { luts } from '/js/ui/assets.js';
import { parseCube } from '/js/render/filters.js';
import { readNumber } from '/tests/kit.js';
import { tests as all, run as go, ok, near, r2, main, psnr, fresh, open, ed, app } from '/tests/edit.js';

const T = window.T, { wait } = T, fails = (name, p, words) => p.then(() => ok(name, false, 'no error'), e => ok(name, words.test(e.message), e.message));
/* where the beeps begin, in seconds */
const sit = b => b.every((t, i) => near(t, i, i ? 0.004 : 0.012));          // Opus begins softly, so the very first one seems a little late
const beeps = (d, rate) => { const out = []; for (let i = 0, quiet = rate; i < d.length; i++) { if (Math.abs(d[i]) > 0.1) { if (quiet > rate * 0.3) out.push(i / rate); quiet = 0; } else quiet++; } return out; };

Object.assign(all, {
  async backup() {
    await fresh(); const m0 = main(0).c.media, lut = 'lut' + Date.now().toString(36), table = parseCube('TITLE "Test"\nLUT_3D_SIZE 2\n' + [0, 1, 2, 3, 4, 5, 6, 7].map(i => `${i & 1} ${(i >> 1 & 1) * 0.8} ${i >> 2 & 1}`).join('\n')); await store.put('extra', 'lut:' + lut, table); luts.set(lut, table);
    ed.edit('look', p => { p.name = 'Back: up?'; main(0).c.lut = { id: lut, k: 1 }; main(0).c.filter = { id: 'vivid', k: 0.5 }; }); ed.addItem(P.newClip('text', { text: 'Ümlaut 日本', tx: { size: 0.1 } }), 'Text', 1); await ed.saveNow();
    const p = JSON.parse(JSON.stringify(ed.p)), was = JSON.stringify([p.main, p.items, p.bin]), pic = await still(lib.get(m0), 1.5, 180), sizes = p.bin.map(i => lib.get(i).rec.size), s = new MemorySink(), told = []; const r = await writeBackup(p, s, { onProgress: k => told.push(k) }), file = new File([s.blob('')], 'x.videopro');
    ok('one file with everything', r.size === file.size && file.size > sizes.reduce((a, b) => a + b, 0) && !r.lost.length && told.at(-1) === 1, `${(file.size / 1e6).toFixed(2)} MB of ${sizes.map(b => (b / 1e6).toFixed(2)).join(' + ')}`);
    await app.home(); for (const i of p.bin) { lib.delete(i); await store.del('media', i); } await store.del('projects', p.id); await store.del('extra', 'lut:' + lut); luts.clear();
    const id = await readBackup(file); ok('the same project', id === p.id); await (await import('/js/ui/assets.js')).loadAssets(); await app.openProject(id); ok('nothing lost in it', JSON.stringify([ed.p.main, ed.p.items, ed.p.bin]) === was && ed.p.name === 'Back: up?'); const l = luts.get(lut); ok('its colour table', l && l !== table && l.n === 2 && l.data.constructor === table.data.constructor && l.data.length === table.data.length && l.data.every((v, i) => v === table.data[i]), `${l?.title}, ${l?.data.constructor.name} ${l?.data.length}`);
    ok('its files are whole', p.bin.every((i, k) => lib.get(i)?.rec.size === sizes[k] && lib.get(i).rec.blob?.size === sizes[k]) && psnr(pic, await still(lib.get(m0), 1.5, 180)) > 60); await app.home();
    const n0 = (await store.keys('media')).length, twin = await readBackup(file); const q = await store.get('projects', twin); ok('opened twice it becomes a second project', twin !== id && /from backup/.test(q.name) && (await store.keys('media')).length === n0, q.name); await store.del('projects', twin);
    const rec = await store.get('media', m0); await store.put('media', m0, { ...rec, blob: undefined, url: '/__media/gone', path: 'gone' }); lib.delete(m0); { const s2 = new MemorySink(), r2_ = await writeBackup(p, s2); ok('says which file is missing', r2_.lost.length === 1 && r2_.lost[0] === rec.name, r2_.lost.join()); }
    const again = await readBackup(file); lib.delete(m0); await app.openProject(again); ok('a backup brings back a file that was moved', psnr(pic, await still(lib.get(m0), 1.5, 180)) > 60); await app.home(); await store.del('projects', again);
    const before = JSON.stringify([await store.keys('projects'), await store.keys('media')]); await fails('half a file is refused', readBackup(new File([file.slice(0, file.size - 5000)], 'x')), /incomplete/); await fails('another kind of file is refused', readBackup(new File(['hello, this is not one of ours at all'], 'x')), /not a VideoPro backup/); await fails('an empty file is refused', readBackup(new File([], 'x')), /not a VideoPro backup/);
    const c = new AbortController(); c.abort(); await fails('can be stopped', readBackup(file, { signal: c.signal }), /Stopped/); ok('and none of that leaves anything behind', JSON.stringify([await store.keys('projects'), await store.keys('media')]) === before);
    document.querySelector('.proj [aria-label="More"], .proj .tiny').click(); await wait(100); ok('the menu offers it', [...document.querySelectorAll('.menu button')].some(b => /Save a backup/.test(b.textContent))); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); ok('and the first screen opens one', [...document.querySelectorAll('.home button')].some(b => /Open a backup/.test(b.textContent)));
  },
  /* AAC is taken away; the sound has to be Opus then, and still fit the pictures exactly */
  async opus() {
    await open({ w: 640, h: 360 }); const [m] = await app.act.take([await T.makeClip({ secs: 4 })]); ed.place([m]); await wait(200); ed.edit('cut', () => { P.setEnds(main(0).c, 0, 3.5); });
    const real = AudioEncoder.isConfigSupported, p = JSON.parse(JSON.stringify(ed.p)); AudioEncoder.isConfigSupported = async c => (/mp4a/.test(c.codec) ? { supported: false, config: c } : real.call(AudioEncoder, c));
    try {
      ok('falls back to Opus', (await audioConfig(192000))?.[1] === 'opus'); const s = new MemorySink(), r = await exportVideo(p, { w: 640, h: 360, fps: 30, codec: 'h264', bitrate: bitrateFor(640, 360, 30, 'h264') }, s, { env: app.player.env() }), b = s.blob('video/mp4'), x = await probe(new File([b], 'o.mp4', { type: 'video/mp4' })); ok('video with Opus', r.sound === 'opus' && x.rec.sound && near(x.dur, 3.5, 0.03), `${r2(x.dur)} s`);
      const [l] = await read(x, 0, 48000 * 3.5), mine = beeps(l, 48000); ok('beeps where they belong', mine.length === 4 && sit(mine), mine.map(r2).join(' ')); const f = await still(x, 2.01, 360); ok('and the pictures', readNumber(f, f.width, f.height) === 60, readNumber(f, f.width, f.height));
      const ac = new OfflineAudioContext(2, 48000, 48000), d = await ac.decodeAudioData(await b.arrayBuffer()), theirs = beeps(d.getChannelData(0), 48000); ok('the browser hears them at the same time', theirs.length === 4 && sit(theirs), `${theirs.map(r2).join(' ')} in ${r2(d.duration)} s`);
      const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(b); await new Promise((y, n) => { v.onloadeddata = y; v.onerror = () => n(new Error(v.error?.message)); setTimeout(n, 6000, new Error('slow')); }).then(() => ok('and plays it', near(v.duration, 3.5, 0.05), r2(v.duration)), e => ok('and plays it', false, e.message));
      const s2 = new MemorySink(); await exportSound(p, 'm4a', s2); const y = await probe(new File([s2.blob('audio/mp4')], 'o.m4a')), [l2] = await read(y, 0, 48000 * 3), b2 = beeps(l2, 48000); ok('sound alone', y.kind === 'audio' && near(y.dur, 3.5, 0.03) && b2.length === 3 && sit(b2), `${r2(y.dur)} s ${b2.map(r2).join(' ')}`);
      const { exportDialog } = await import('/js/ui/exportui.js'), hint = () => document.querySelector('.dialog.export .warn'); exportDialog(app); await wait(400); ok('says so before the export', !hint().hidden && /Opus/.test(hint().textContent)); [...document.querySelectorAll('.dialog.export button')].find(q => /Cancel/.test(q.textContent)).click(); await wait(250);
      AudioEncoder.isConfigSupported = real; exportDialog(app); await wait(900); ok('but not where there is AAC', hint().hidden, hint().textContent); [...document.querySelectorAll('.dialog.export button')].find(q => /Cancel/.test(q.textContent)).click();
    } finally { AudioEncoder.isConfigSupported = real; }
  }
});
export const run = go;
