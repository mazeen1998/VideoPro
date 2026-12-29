/* The export window: choose, watch it being made, then open or share it */
import { ed } from '../core/editor.js';
import { fmtTime, fmtSize, clamp } from '../core/util.js';
import { pref } from '../core/store.js';
import { SIZES, RATES, CODECS, outSize, bitrateFor, videoConfig, audioConfig, exportVideo, exportGif, exportSound, exportStill } from '../export/exporter.js';
import { kind, saver, awake, progress, canShare, share, reveal, openFile } from '../core/host.js';
import { el, btn, icon, seg, select, slider, toggle, dialog, toast, ask } from './dom.js';

const QUAL = [['small', 'Small', 0.55], ['normal', 'Good', 1], ['high', 'Best', 1.9], ['own', 'Own', 1]];
export function exportDialog(app) {
  const p = ed.p, one = ed.one, o = { what: 'video', short: 1080, fps: p.fps, q: 'normal', mbps: 12, codec: 'h264', sound: true, range: 'all', gw: 480, gfps: 12, sk: 'm4a', pic: 'png', ...pref.get('export', {}), what: 'video', range: 'all' }; o.fps = p.fps;
  const box = el('div'), keep = () => { const { short, q, mbps, codec, sound, gw, gfps, sk, pic } = o; pref.set('export', { short, q, mbps, codec, sound, gw, gfps, sk, pic }); };
  const span = () => (o.range === 'clip' && one ? [one.start, Math.min(one.end, ed.total)] : [0, ed.total]), rate = () => { const [w, h] = outSize(p, o.short); return o.q === 'own' ? o.mbps * 1e6 : bitrateFor(w, h, o.fps, o.codec, QUAL.find(q => q[0] === o.q)[2]); };
  /* browsers on Linux have no AAC, and some have no H.264 either. That is said before the work begins, not after */
  const hint = el('p', { class: 'note warn', hidden: true }); let asked = 0, films = true;
  const doubt = async () => {
    const n = ++asked, heard = o.what === 'video' ? o.sound : o.what === 'sound' && o.sk === 'm4a', a = heard ? await audioConfig(192000).catch(() => null) : null; if (n !== asked) return;
    const say = [o.what === 'video' && !films && `This device can’t make ${o.codec === 'hevc' ? 'H.265 video. Choose H.264' : 'H.264 video' + (kind === 'web' ? '. Open this page in Google Chrome' : '')}.`, heard && !a && 'This device can’t make compressed sound, so the file would be silent.', a?.[1] === 'opus' && 'This browser can’t make AAC sound, so it is saved as Opus. That plays in browsers, in VLC and on Android, but may be silent on iPhones, TVs and some websites.'].filter(Boolean).join(' ');
    hint.textContent = say; hint.hidden = !say;
  };
  const info = el('p', { class: 'note big' }), tell = () => { doubt(); const [a, b] = span(), s = b - a; if (o.what === 'video') { const [w, h] = outSize(p, o.short); info.textContent = `${w} × ${h}, ${fmtTime(s, { tenths: s < 60 })}, about ${fmtSize((rate() + (o.sound ? 192000 : 0)) / 8 * s)}`; } else if (o.what === 'gif') { const k = gifSize(p, o.gw); info.textContent = `${k[0]} × ${k[1]}, ${fmtTime(s, { tenths: true })}, ${Math.round(s * o.gfps)} pictures${s > 20 ? '. Long GIFs get very large; a video is better.' : ''}`; } else if (o.what === 'sound') info.textContent = `${fmtTime(ed.total)}, about ${fmtSize((o.sk === 'wav' ? 1536000 : 256000) / 8 * ed.total)}`; else info.textContent = `The picture at ${fmtTime(ed.t, { frames: p.fps })}`; };
  const S = (label, k, options, extra = {}) => seg({ label, options, get: () => o[k], set: v => { o[k] = v; extra.then?.(); tell(); }, ...extra });
  let sizes;
  /* sizes this device can't make are switched off */
  const check = async () => { const bs = sizes ? [...sizes.querySelectorAll('button')] : [], codec = o.codec, can = await Promise.all(SIZES.map(async ([, s], i) => { const [w, h] = outSize(p, s), ok = await videoConfig(o.codec, w, h, o.fps, bitrateFor(w, h, o.fps, o.codec)).catch(() => null); if (bs[i]) { bs[i].disabled = !ok; bs[i].title = ok ? '' : 'This device can’t make this size'; } return !!ok; })); if (codec === o.codec && o.what === 'video') { films = can.some(Boolean); doubt(); } };
  const build = () => {
    const kids = [S(null, 'what', [['video', 'Video'], ['gif', 'GIF'], ['sound', 'Sound'], ['pic', 'Picture']], { then: build, cls: 'tabs' })];
    const range = one && o.what !== 'sound' && o.what !== 'pic' ? S('What to export', 'range', [['all', 'Everything'], ['clip', 'The selected clip']]) : null;
    if (o.what === 'video') { sizes = S('Size', 'short', SIZES.map(([n, v]) => [v, n])); kids.push(sizes, S('Frames a second', 'fps', RATES.map(f => [f, String(f)]), { then: check }), S('Quality', 'q', QUAL.map(q => [q[0], q[1]]), { then: build })); if (o.q === 'own') kids.push(slider({ label: 'Data rate', min: 1, max: 120, log: true, step: 0.5, def: 12, fmt: v => v.toFixed(1) + ' Mbps', parse: parseFloat, get: () => o.mbps, set: v => { o.mbps = v; tell(); } })); kids.push(S('Format', 'codec', CODECS.map(([v, n]) => [v, n]), { then: check }), toggle({ label: 'With sound', get: () => o.sound, set: v => { o.sound = v; tell(); } }), range); check(); }
    if (o.what === 'gif') kids.push(S('Width', 'gw', [[320, '320'], [480, '480'], [640, '640'], [800, '800']]), S('Pictures a second', 'gfps', [[8, '8'], [12, '12'], [15, '15'], [20, '20']]), range);
    if (o.what === 'sound') kids.push(S('Format', 'sk', [['m4a', 'M4A, small'], ['wav', 'WAV, exact']])); if (o.what === 'pic') kids.push(S('Format', 'pic', [['png', 'PNG, exact'], ['jpg', 'JPG, small']]), S('Size', 'short', SIZES.slice(1).map(([n, v]) => [v, n])));
    box.replaceChildren(...kids.filter(Boolean), info, hint); tell();
  };
  build();
  dialog({ title: 'Export', cls: 'export', body: box, actions: [{ text: 'Cancel', value: null }, { text: 'Export', main: true, on: () => { keep(); run(app, { ...o, span: span(), rate: rate() }); } }] });
}
const gifSize = (p, w) => { const k = Math.min(1, w / Math.max(p.w, 1)), W = Math.round(p.w * k), H = Math.round(p.h * k), q = Math.min(1, w * 1.25 / H); return [Math.max(2, Math.round(W * q)), Math.max(2, Math.round(H * q))]; };

async function run(app, o) {
  const p = JSON.parse(JSON.stringify(ed.p)), safe = (p.name || 'Video').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim().slice(0, 80) || 'Video', ext = { video: 'mp4', gif: 'gif', sound: o.sk, pic: o.pic }[o.what], name = `${safe}.${ext}`; let s;
  try { s = await saver(name); } catch (e) { toast(e.message, { kind: 'bad', ms: 8000 }); return; } if (!s) return;
  const room = Math.min(1, 360 / (220 * p.w / p.h)), stop = new AbortController(), cv = el('canvas', { class: 'ecv', width: Math.round(220 * p.w / p.h * room), height: Math.round(220 * room) }), fill = el('b'), pct = el('strong', {}, '0%'), left = el('span', {}, 'Starting'), body = el('div', { class: 'making' }, cv, el('div', { class: 'prog', role: 'progressbar' }, fill), el('div', { class: 'pline' }, pct, left)); let over = false, seen = 0;
  const d = dialog({ title: 'Exporting', cls: 'export', close: false, body, actions: [{ text: 'Cancel', on: async () => { if (over) return true; if (await ask('Stop exporting?', 'The unfinished file is thrown away.', 'Stop', true)) stop.abort(); return false; } }] });
  const t0 = performance.now(), show = (k, secs, pic) => { progress(clamp(k, 0, 1)); fill.style.width = clamp(k, 0, 1) * 100 + '%'; pct.textContent = Math.floor(k * 100) + '%'; if (performance.now() - t0 > 1500 && secs > 0) left.textContent = secs < 60 ? `About ${Math.max(1, Math.ceil(secs))} seconds left` : `About ${Math.ceil(secs / 60)} minutes left`; if (pic && performance.now() - seen > 220) { seen = performance.now(); cv.getContext('2d').drawImage(pic, 0, 0, cv.width, cv.height); } };
  const opt = { onProgress: show, signal: stop.signal, env: app.player.env() }; let r = null, bad = null; awake(true); app.player.src.forget();
  try {
    if (o.what !== 'sound' && app.wantsCut()) { try { await app.startCut(); } catch (e) { console.error(e); throw new Error('Background removal could not be started, so nothing was exported. Switch it off on the clips that use it, or try again.'); } opt.env = app.player.env(); }
    if (o.what === 'video') { const [w, h] = outSize(p, o.short); r = await exportVideo(p, { w, h, fps: o.fps, codec: o.codec, bitrate: o.rate, sound: o.sound, from: o.span[0], to: o.span[1] }, s, opt); }
    else if (o.what === 'gif') { const [w, h] = gifSize(p, o.gw), b = await exportGif(p, { w, h, fps: o.gfps, from: o.span[0], to: o.span[1] }, opt); await s.write(0, new Uint8Array(await b.arrayBuffer())); r = { size: b.size }; }
    else if (o.what === 'sound') r = await exportSound(p, o.sk, s, opt);
    else { const [w, h] = outSize(p, o.short), b = await exportStill(p, app.player.shown(ed.t), w, h, o.pic === 'jpg' ? 'image/jpeg' : 'image/png', opt.env); await s.write(0, new Uint8Array(await b.arrayBuffer())); r = { size: b.size }; }
    await s.close();
  } catch (e) { bad = e; try { await s.abort(); } catch { /* nothing was written */ } }
  over = true; awake(false); d.close(); app.player.draw();
  if (bad) { if (stop.signal.aborted) { toast('Export stopped'); return; } console.error(bad); dialog({ title: 'The export did not finish', body: el('p', {}, bad.message || String(bad)), cls: 'small', actions: [{ text: 'OK', main: true, value: true }] }); return; }
  const took = (performance.now() - t0) / 1000, where = kind === 'windows' ? s.where : s.where === 'Downloads' ? 'Saved to your downloads' : kind === 'android' ? `Saved to ${s.where}` : `Saved as ${s.where}`;
  dialog({ title: 'Done', cls: 'export small', body: el('div', { class: 'made' }, el('div', { class: 'okmark' }, icon('check')), el('p', { class: 'where' }, where), el('p', { class: 'note' }, `${fmtSize(r.size)}, made in ${took < 60 ? Math.max(1, Math.round(took)) + ' s' : fmtTime(took)}`), el('div', { class: 'prow' }, (kind === 'windows' || canShare) && btn({ icon: 'play', text: canShare ? 'Watch' : 'Open', cls: 'grow', on: () => openFile(canShare ? s.ref : s.where).catch(e => toast(e.message, { kind: 'bad' })) }), kind === 'windows' && btn({ icon: 'folder', text: 'Show in folder', cls: 'grow', on: () => reveal(s.where).catch(e => toast(e.message, { kind: 'bad' })) }), canShare && btn({ icon: 'share', text: 'Share', cls: 'grow main-soft', on: () => share(s.ref).catch(e => toast(e.message, { kind: 'bad' })) }))), actions: [{ text: 'Done', main: true, value: true }] });
}
export { select };
