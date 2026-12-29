/* Run inside the Windows app, off the screen:
     VideoPro-Setup.exe --test tests\windows.js --tests tests --out <folder> --pick <folder>\made.mp4
   Checks what differs from a browser: files on the disk, writing, the real frame rate, all cores, then the usual tests. */
(async () => {
  const host = await import('/js/core/host.js'), { call, onHost, saver, pickFiles } = host, wait = ms => new Promise(r => setTimeout(r, ms)); let bad = 0;
  const say = text => call('report', { text }), ok = (name, good, note = '') => { if (!good) bad++; return say(`${good ? 'ok  ' : 'FAIL'} ${name}${note !== '' ? '  [' + note + ']' : ''}`); }, shot = name => new Promise(r => { onHost('shot', r); call('shot', { name }); }), n1 = v => Math.round(v * 10) / 10;
  const errors = []; addEventListener('error', e => errors.push(e.message)); addEventListener('unhandledrejection', e => errors.push(String(e.reason?.stack || e.reason))); addEventListener('securitypolicyviolation', e => errors.push('blocked by the policy: ' + e.violatedDirective + ' ' + e.blockedURI));
  window.SHOT = shot; window.HOST = call;
  // host, files, edit:<names of tests in edit.js joined by +>, more:<names of tests in more.js>, added:, keep:, fixes:, say: and ai: the same with their files
  const list = (window.PARTS || 'host,files,edit:edit+touch+play+seek+jobs+save+export,ai:follow+cut+captions').split(','), parts = list.map(p => p.split(':')[0]), of = k => list.find(p => p.startsWith(k + ':')).split(':')[1].split('+');
  try {
    const { app, ed } = await T.ready(); await say(navigator.userAgent.match(/Edg\/[\d.]+/)?.[0] + ', ' + location.href);
    if (parts.includes('host')) {
      ok('knows it is the Windows app', host.kind === 'windows', host.kind); ok('all cores for the speech model', crossOriginIsolated && navigator.hardwareConcurrency > 1, `${crossOriginIsolated}, ${navigator.hardwareConcurrency}`);
      let n = 0; const t0 = performance.now(); await new Promise(r => { const f = () => { n++; performance.now() - t0 < 1500 ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); }); ok('pictures keep coming off the screen', n > 60, `${Math.round(n / 1.5)} a second`);
      const gl = document.createElement('canvas').getContext('webgl2'), dbg = gl.getExtension('WEBGL_debug_renderer_info'); ok('uses the graphics chip', !/swiftshader|basic render/i.test(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)), gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
      const can = async (what, codec, w, h, extra) => { const l = []; for (const hw of ['prefer-hardware', 'prefer-software']) { const r = await what.isConfigSupported({ codec, hardwareAcceleration: hw, ...(what === VideoEncoder ? { width: w, height: h, bitrate: 2e7, framerate: 30 } : { codedWidth: w, codedHeight: h }), ...extra }).catch(() => null); if (r?.supported) l.push(hw.slice(7)); } return l.join('+') || 'no'; };
      for (const [n, c] of [['H.264', 'avc1.640034'], ['H.265', 'hvc1.1.6.L153.B0'], ['H.265 10 bit', 'hvc1.2.4.L153.B0'], ['VP9', 'vp09.00.51.08'], ['AV1', 'av01.0.12M.08']]) await say(`     ${n}: reads ${await can(VideoDecoder, c, 3840, 2160)}, makes ${await can(VideoEncoder, c, 3840, 2160)}`);
      const w = new Worker(URL.createObjectURL(new Blob([`fetch('${location.origin}/index.html').then(r => r.text()).then(t => postMessage(t.length), e => postMessage(String(e)))`], { type: 'text/javascript' }))), g = await new Promise(r => { w.onmessage = e => r(e.data); w.onerror = e => r(e.message); setTimeout(() => r('late'), 4000); }); ok('workers can read the app’s files', g > 100, g);
      ok('the internet is out of reach', await fetch('https://example.com/').then(() => false, () => true)); await wait(100); errors.length = 0;
      ok('missing files say so', (await fetch('/nothing.js')).status === 404); ok('fonts of the PC', await (window.queryLocalFonts ? queryLocalFonts().then(l => l.length, e => e.message) : 'none'));
    }
    if (parts.includes('files')) {
      { const s = await saver('speed.mp4'), b = new Uint8Array(8 << 20); for (let i = 0; i < b.length; i += 4096) b[i] = i >> 12; const t0 = performance.now(); for (let i = 0; i < 20; i++) await s.write(i * b.length, b); await s.write(0, new Uint8Array([1, 2, 3, 4])); const took = (performance.now() - t0) / 1000; ok('writing faster than the biggest video needs', took < 8, `${Math.round(160 / took)} MB a second`); await s.abort(); }
      const f = await T.scene({ secs: 6, hue: 160 }), s = await saver('made.mp4'); await s.write(0, new Uint8Array(await f.arrayBuffer())); await s.close(); ok('saved under its name', /made\.mp4$/.test(s.where), s.where);
      const l = await pickFiles('', true, 'any'); ok('picked from the disk', l.length === 1 && l[0].size === f.size && l[0].path === s.where, l.map(q => `${q.name} ${q.size} ${q.type}`).join());
      const a = new Uint8Array(await f.arrayBuffer()), c = new Uint8Array(await (await fetch(l[0].url, { headers: { Range: 'bytes=1000-70999' } })).arrayBuffer()); ok('parts of a file', c.length === 70000 && c.every((v, i) => v === a[1000 + i]), c.length); const whole = new Uint8Array(await (await fetch(l[0].url)).arrayBuffer()); ok('whole files', whole.length === a.length && whole.every((v, i) => v === a[i]), whole.length);
      { const t0 = performance.now(); let n = 0; for (let i = 0; i < 150; i++) { const o = (i * 7919 * 4096) % Math.max(1, f.size - (1 << 20)); n += (await (await fetch(l[0].url, { headers: { Range: `bytes=${o}-${o + (1 << 20) - 1}` } })).arrayBuffer()).byteLength; } ok('reading', true, `${Math.round(n / 1048576 / ((performance.now() - t0) / 1000))} MB a second in pieces of 1 MB`); }
      await app.start(null); const m = await app.act.take(l); ok('opens a file from the disk', m.length === 1 && m[0].kind === 'video' && !m[0].rec.blob, m[0]?.rec.url.slice(0, 60)); ed.place(m); await wait(500); ed.seek(3); await wait(600); await shot('disk.png');
      const id = ed.p.id; await app.home(); await wait(300); await shot('home.png'); (await import('/js/media/media.js')).lib.clear(); await app.openProject(id); ed.seek(2); await wait(500); ok('found again when the project is opened', ed.L.main.length === 1 && n1(ed.total) === 6, ed.total);
      await call('saveAs', { name: 'folder/that/is/not/there.mp4', ext: 'mp4', label: 'MP4 video' }).then(() => ok('a bad place is refused', false), e => ok('a bad place is refused', true, e.message));
    }
    const run = async (file, ...names) => { const t = await (await import(file)).run(...names); bad += (t.match(/^FAIL/gm) || []).length; await say(t); };
    if (parts.includes('edit')) { await T.project(); await wait(500); await shot('editor.png'); await run('/tests/edit.js', ...of('edit')); }
    if (parts.includes('more')) await run('/tests/more.js', ...of('more'));
    if (parts.includes('added')) await run('/tests/added.js', ...of('added'));
    if (parts.includes('keep')) await run('/tests/keep.js', ...of('keep'));
    if (parts.includes('fixes')) await run('/tests/fixes.js', ...of('fixes'));
    if (parts.includes('say')) await run('/tests/say.js', ...of('say'));
    if (parts.includes('ai')) { await run('/tests/ai.js', ...of('ai')); await shot('ai.png'); }
    if (errors.length) { bad++; await say('ERRORS\n' + errors.join('\n')); }
  } catch (e) { bad++; await say('FAIL stopped: ' + (e.stack || e)); }
  await say(bad ? bad + ' FAILED' : 'ALL PASSED'); call('quit', { code: bad ? 1 : 0, soft: true });
})();
