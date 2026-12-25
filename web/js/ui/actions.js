/* What the buttons, menus and shortcuts do. The screens differ; these don't. */
import { ed, isMain } from '../core/editor.js';
import { VISUAL, TIMED, mediaIds, clipDur } from '../core/project.js';
import { clamp, sleep } from '../core/util.js';
import { pref } from '../core/store.js';
import * as store from '../core/store.js';
import { lib, probe, addMedia, dropMedia, ACCEPT } from '../media/media.js';
import { measure, covered, runFor } from '../media/steady.js';
import { reverseClip } from '../export/exporter.js';
import { pickFiles, awake, keep, held } from '../core/host.js';
import { el, toast, dialog, ask, menu, vibrate } from './dom.js';
import { cropDialog } from './crop.js';

const err = e => { if (e?.stopped) return; console.error(e); toast(e?.message || 'That did not work', { kind: 'bad', ms: 7000 }); };
/* a job that takes a while: shows how far it is and can be stopped. fn(progress(0..1, words), signal) */
export async function work(title, fn, { hint = '', stop = 'Cancel', view = null } = {}) {
  const c = new AbortController(), fill = el('b'), txt = el('p', { class: 'note' }, hint), d = dialog({ title, cls: 'small work', close: false, body: [view, el('div', { class: 'prog', role: 'progressbar', 'aria-label': title }, fill), txt].filter(Boolean), actions: [{ text: stop, on: () => { c.abort(); } }] });
  awake(true);
  try { return await fn((k, words) => { if (k != null) { fill.style.width = clamp(k, 0, 1) * 100 + '%'; fill.parentNode.classList.remove('spin'); } else fill.parentNode.classList.add('spin'); if (words) txt.textContent = words; }, c.signal); } catch (e) { if (!c.signal.aborted) err(e); return null; } finally { awake(false); d.close(); }
}

export function makeActions(app) {
  const pl = () => app.player, S = () => app.screen;
  const act = {
    /* ---------- files ---------- */
    async take(files) {
      const home = ed.p?.id, out = [], bad = [], t = files.length ? toast(files.length > 1 ? `Reading 1 of ${files.length}` : 'Reading ' + (files[0].name || 'file'), { ms: 0 }) : null;
      for (const [i, f] of files.entries()) { if (files.length > 1) t.text(`Reading ${i + 1} of ${files.length}`); try { out.push(await addMedia(await probe(f))); } catch (e) { console.warn(f.name, e); bad.push([f.name, e.message]); } }
      for (let i = 0; ed.dragging && i < 300; i++) await sleep(50);                    // a drag puts everything back to how it began, with every move
      t?.close(); if (ed.p?.id !== home) { if (out.length) toast('The project was left before its files had been read, so they were not added.', { kind: 'bad', ms: 7000 }); return []; }
      if (out.length && ed.p) ed.quietly(p => { for (const m of out) if (!p.bin.includes(m.id)) p.bin.push(m.id); });
      if (bad.length === 1) toast(`${bad[0][0]}: ${bad[0][1]}`, { kind: 'bad', ms: 9000 }); else if (bad.length) dialog({ title: `${bad.length} files could not be opened`, body: el('ul', { class: 'plain' }, bad.map(([n, m]) => el('li', {}, el('b', {}, n), el('span', {}, m)))), actions: [{ text: 'OK', main: true, value: true }] });
      for (const { name, rec } of out) if (rec.mute) toast(`${name}: its sound (${rec.mute}) can’t be read here, so it is silent. Convert the sound to AAC to hear it.`, { kind: 'bad', ms: 10000 }); else if (rec.blind) toast(`${name}: its picture (${rec.blind}) can’t be read here, so only its sound was added. Convert it to H.264 MP4 to see it.`, { kind: 'bad', ms: 10000 });
      return out;
    },
    async import({ accept = ACCEPT, what = 'any', then, multiple = true } = {}) { let f; try { f = await pickFiles(accept, multiple, what); } catch (e) { err(e); return []; } if (!f.length) return []; const l = await act.take(f); if (l.length) { if (then) then(l); else if (!ed.p.main.length) ed.place(l); else if (S().phone) ed.place(l); else toast(l.length > 1 ? `${l.length} files added to Media` : 'Added to Media', { action: { text: 'Put on timeline', on: () => ed.place(l) } }); } return l; },
    add: () => act.import({ accept: 'video/*,image/*,.mkv,.mov,.webm', what: 'visual', then: l => ed.place(l) }),
    overlay: () => act.import({ accept: 'video/*,image/*,.mkv,.mov,.webm', what: 'visual', then: l => ed.place(l, { how: 'over' }) }),
    async dropped(files, at) { const l = await act.take(files); if (l.length) ed.place(l, at || {}); },
    async dropFile(m) { const used = [...ed.L.main, ...ed.L.items].filter(r => r.c.media === m.id).map(r => r.c.id); if (used.length && !(await ask('Remove this file?', `It is used ${used.length === 1 ? 'once' : used.length + ' times'} on the timeline. Those clips are removed too.`, 'Remove', true))) return; if (used.length) ed.remove(used); ed.quietly(p => { p.bin = p.bin.filter(i => i !== m.id); }); },
    replace: id => act.import({ accept: 'video/*,image/*,.mkv,.mov,.webm', what: 'visual', multiple: false, then: ([m]) => ed.swap(id, m) }),

    /* ---------- moving between the picture, the timeline and the panels ---------- */
    open: id => S().details(id), edit: (id, k) => { ed.select(id); S().details(id, k); }, cut: id => S().library('trans', id), library: k => S().library(k), prop: k => S().prop(k), zoomed: () => S().zoomed?.(),
    crop: id => { pl().pause(); if (ed.clip(id)?.cell) S().prop('cell'); else cropDialog(id).catch(err); },

    /* ---------- bigger changes ---------- */
    async freeze() { pl().pause(); try { if (!(await ed.freeze())) toast('Put the playhead on a video clip first'); } catch (e) { err(e); } },
    async reverse(id = ed.one?.c.id) {
      const c = ed.clip(id); if (!c || c.type !== 'video') { toast('Select a video clip first'); return; } pl().pause();
      if (c.rev) { ed.edit('Play forwards', () => { delete c.rev; }); return; }
      const m = lib.get(c.media), a = Math.max(0, c.in - 0.5), b = Math.min(m.video?.end || m.dur, c.out + 0.5);
      const f = await work('Reversing', (p, signal) => reverseClip(m, a, b, { onProgress: p, signal }), { hint: 'Saving the clip backwards once, so it plays smoothly.' }); if (!f) return;
      try { const n = await addMedia(await probe(f, { hidden: true })), now = ed.clip(id); if (now) ed.edit('Reverse', () => { now.rev = { media: n.id, a, b }; }); } catch (e) { err(e); }
    },
    /* measures how the camera moved in these clips, then calms them */
    async steady(ids) {
      const list = ids.map(i => ed.clip(i)).filter(c => c?.type === 'video'); if (!list.length) { toast('Select a video clip first'); return; } pl().pause(); const view = el('canvas', { class: 'ecv', width: 16, height: 9 }), todo = list.filter(c => !covered(c.media, c.in, c.out));
      const ok = !todo.length || await work('Steadying', async (progress, signal) => { for (const [i, c] of todo.entries()) if (!covered(c.media, c.in, c.out)) await measure(lib.get(c.media), c.in - 1.5, c.out + 1.5, { onProgress: k => progress((i + k) / todo.length), signal, view }); return true; }, { hint: 'Measuring how the camera moved, picture by picture.', view }); if (!ok) return;
      const good = list.filter(c => { const r = runFor(c.media, c.in, c.out); return r && r.lost < r.us.length * 0.5; }); if (!good.length) { toast('The movement can’t be measured here: the picture has too few details to hold on to.', { ms: 6000 }); return; }
      ed.edit('Steady the picture', () => { for (const { id } of good) { const c = ed.clip(id); if (c?.type === 'video') c.steady = c.steady || { k: 0.5 }; } }); (S().inspPanel || S().panel)?.build?.();
      const r = ed.row(list[0].id); if (r) { const from = ed.t >= r.start && ed.t < r.end - 1 ? ed.t : r.start; pl().stopAt = Math.min(r.end, from + 5); pl().play(from); }
    },
    async track(id) { const r = ed.row(id); if (!r) return; pl().pause(); try { const { follow } = await import('./follow.js'); await follow(app, id, work); } catch (e) { err(e); } },
    async captions(o, done) { pl().pause(); try { const { autoCaptions } = await import('./autocap.js'); await autoCaptions(app, o, work); } catch (e) { err(e); } done?.(); },
    async warmCut() { const t = toast('Getting the cut-out ready', { ms: 0 }); try { await app.startCut(); } catch (e) { err(new Error('Background removal is not available on this device')); console.error(e); } t.close(); pl().draw(); },
    export: async () => { if (!ed.total) { toast('Add a video or photo first'); return; } pl().pause(); const { exportDialog } = await import('./exportui.js'); exportDialog(app); },
    undo() { pl().pause(); const l = ed.undo(); if (l) toast('Undone: ' + l, { ms: 1300 }); }, redo() { pl().pause(); const l = ed.redo(); if (l) toast('Redone: ' + l, { ms: 1300 }); },
    split(all) { const was = ed.t; if (!ed.split(ed.t, all)) toast('Put the playhead inside a clip to split it'); else vibrate(8); ed.t = was; },
    paste: async () => { if (!(await ed.paste())) toast('Nothing has been copied yet'); },
    copy() { const n = ed.copy(); if (n) toast(n > 1 ? `${n} clips copied` : 'Copied', { ms: 1200 }); }, cutOut() { if (ed.copy()) ed.remove(); },

    /* the menu for a clip, a cut or an empty place */
    items(h) {
      const r = h.r ? ed.row(h.r.c.id) : null, k = S().phone ? {} : { split: 'S', del: 'Del', copy: 'Ctrl+C', paste: 'Ctrl+V', dup: 'Ctrl+D' };
      if (!r) return [{ text: 'Paste', icon: 'paste', key: k.paste, off: !pref.get('clipboard', []).length, on: () => { if (h.t != null) ed.seek(h.t); act.paste(); } }, { text: 'Add videos and photos', icon: 'media', on: act.add }, { text: 'Add marker here', icon: 'marker', key: S().phone ? '' : 'M', on: () => { if (h.t != null) ed.seek(h.t); ed.mark(); } }];
      const c = r.c, main = isMain(ed.p, c.id), film = c.type === 'video' || c.type === 'image', one = ed.sel.size < 2, snd = c.type === 'video' && lib.get(c.media)?.rec.sound;
      return [
        { text: 'Split at playhead', icon: 'split', key: k.split, on: () => act.split() }, { text: 'Copy', icon: 'copy', key: k.copy, on: act.copy }, { text: 'Paste', icon: 'paste', key: k.paste, off: !pref.get('clipboard', []).length, on: act.paste }, { text: 'Duplicate', icon: 'dup', key: k.dup, on: () => ed.duplicate() }, null,
        c.type !== 'audio' && one && { text: 'Copy look', icon: 'filter', on: () => { ed.copyLook(); toast('Look copied', { ms: 1200 }); } }, c.type !== 'audio' && { text: 'Paste look', icon: 'filter', off: !pref.get('look', null), on: () => ed.pasteLook() }, null,
        film && one && { text: 'Crop', icon: 'crop', on: () => act.crop(c.id) }, film && one && { text: 'Replace with another file', icon: 'swap', on: () => act.replace(c.id) }, c.type === 'video' && one && { text: c.rev ? 'Play forwards' : 'Reverse', icon: 'reverse', on: () => act.reverse(c.id) }, c.type === 'video' && one && { text: 'Freeze frame here', icon: 'freeze', on: act.freeze }, snd && one && !c.mute && { text: 'Detach sound', icon: 'detach', on: () => ed.detach(r) },
        main && film && one && { text: 'Move to overlay', icon: 'over', on: () => { if (ed.toOver(c.id) === 'last') toast('The main track needs at least one clip'); } }, !main && film && one && { text: 'Move to main track', icon: 'media', on: () => ed.toMain(c.id) }, !main && one && VISUAL.has(c.type) && { text: 'Bring forward', icon: 'front', on: () => ed.lane(c.id, 1) }, !main && one && VISUAL.has(c.type) && { text: 'Send back', icon: 'behind', on: () => ed.lane(c.id, -1) }, null,
        { text: ed.sel.size > 1 ? `Delete ${ed.sel.size} clips` : 'Delete', icon: 'trash', key: k.del, danger: true, on: () => ed.remove() }
      ];
    },
    context(at, h) { menu(act.items(h).filter(Boolean).length ? act.items(h) : [], at); }
  };
  return act;
}

/* files that no project uses any more are removed from this app's own storage. The originals are never touched. */
export async function tidyStore() {
  if (ed.p || await held()) return; const [projects, media] = await Promise.all([store.all('projects'), store.keys('media')]), used = mediaIds({ main: pref.get('clipboard', []).map(x => x.c), items: [] }); for (const p of projects) for (const i of mediaIds(p)) used.add(i);
  for (const id of media) { if (ed.p) return; if (!used.has(id)) await dropMedia(id); }
  if (!ed.p) keep((await store.all('media')).map(r => r.url).filter(Boolean));
}
export { TIMED, clipDur };
