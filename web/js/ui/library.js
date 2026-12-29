/* Panels that add things: media, sound, text, captions, stickers, effects, filters, transitions */
import { ed, isMain } from '../core/editor.js';
import { newClip, layout, transDur, groupOf, VISUAL } from '../core/project.js';
import { clamp, fmtTime, clone } from '../core/util.js';
import { pref } from '../core/store.js';
import { parseSrt, makeSrt } from '../core/srt.js';
import { lib } from '../media/media.js';
import { FX, FXMAP } from '../render/fx.js';
import { FILTERS } from '../render/filters.js';
import { TRANS, TRMAP } from '../render/transitions.js';
import { TX, TEXT_STYLES, CAPTION_STYLES, TITLES } from '../render/text.js';
import { SHAPES, ANIMATED, SMAP, EMOJI, COVERS } from '../render/stickers.js';
import { MUSIC, SFX, pcmOf, trackMedia, listen, hushed, Recorder } from '../audio/sounds.js';
import { musicLength } from '../audio/synth.js';
import { pickFiles, saveBlob } from '../core/host.js';
import { el, btn, icon, toast, slider, seg, select, toggle, menu, lazy, color, colorPicker, pop, closeMenu } from './dom.js';
import * as looks from './looks.js';
import { splitPanel } from './split.js';
import { canSpeak, captionVoice, scriptVoice, quiet, choice } from './say.js';

const tab = {};                                              // which part of each panel was open last
export const openTab = (panel, part) => { tab[panel] = part; };
const err = e => toast(e?.message || 'That did not work', { kind: 'bad', ms: 6000 });
export function addText(style, text = 'Your text', over = {}) { const s = style || TEXT_STYLES[1]; return ed.addItem(newClip('text', { text, tx: { ...TX, ...clone(s.tx) }, dur: 3, ...over }), 'Add text'); }
export function addFx(id, start = ed.t) { return ed.addItem(newClip('fx', { fx: [{ id, k: FXMAP.get(id).k, s: 1 }], dur: 3 }), 'Add effect', start); }
const underNow = () => { const r = ed.mainRow(); return r ? [r.start, r.dur] : [ed.t, 3]; };
export function addLayer(type, over = {}) { const [s, d] = underNow(); return ed.addItem(newClip(type, { dur: Math.max(0.5, d), ...over }), type === 'filter' ? 'Add filter' : 'Add adjustment', s); }
export function addSticker(st) { return ed.addItem(newClip('sticker', { st, dur: 3 }), 'Add sticker'); }
/* an area that hides or enlarges what is below it, until the clip there ends */
export function addCover(how) { const r = ed.mainRow(), left = r ? r.end - ed.t : 0; return ed.addItem(newClip('sticker', { st: { kind: 'cover', how, ...COVERS[how][3] }, dur: left > 0.5 ? left : 3 }), COVERS[how][2] + ' an area'); }
/* plays the few seconds around a moment, to show a change */
export function showOff(env, t, before = 0.7, after = 1) { env.player.stopAt = Math.min(ed.total, t + after); env.player.play(Math.max(0, t - before)); }

const drop = (kind, dur, fn) => ({ kind, dur, drop: fn });
export const LIBRARY = {
  media: {
    title: 'Media', icon: 'media',
    build(p) {
      const { act } = p.env; p.add(btn({ icon: 'plus', text: 'Import videos, photos or music', cls: 'wide main-soft', on: () => act.import() }));
      const grid = el('div', { class: 'cards media' }), draw = () => {
        const list = (ed.p?.bin || []).map(i => lib.get(i)).filter(Boolean).reverse(), sig = list.map(m => m.id).join(); if (sig === grid.sig) return; grid.sig = sig;
        grid.replaceChildren(...list.map(m => {
          const what = at => menu([{ text: m.kind === 'audio' ? 'Add to timeline' : 'Add to main track', icon: 'plus', on: () => ed.place([m]) }, m.kind !== 'audio' && { text: 'Add as overlay', icon: 'over', on: () => ed.place([m], { how: 'over' }) }, null, { text: 'Remove from this project', icon: 'trash', danger: true, on: () => act.dropFile(m) }], at);
          const b = el('div', { class: 'card file', title: m.name, tabindex: '0', role: 'group', 'aria-label': m.name, onclick: () => { if (p.env.phone) what(b); }, ondblclick: e => { if (!p.env.phone && !e.target.closest('.btn')) ed.place([m]); }, onkeydown: e => { if (e.key === 'Enter' && e.target === b) ed.place([m]); }, oncontextmenu: e => { e.preventDefault(); what({ x: e.clientX, y: e.clientY }); } },
            el('span', { class: 'cv' }, m.rec.thumb ? el('img', { src: m.rec.thumb, alt: '', draggable: 'false' }) : icon(m.kind === 'audio' ? 'audio' : 'film'), m.kind !== 'image' && el('b', {}, fmtTime(m.dur)), el('span', { class: 'quick' }, m.kind !== 'audio' && btn({ icon: 'over', tip: 'Add as overlay', cls: 'tiny solid', on: e => { e.stopPropagation(); ed.place([m], { how: 'over' }); } }), btn({ icon: 'plus', tip: m.kind === 'audio' ? 'Add to timeline' : 'Add to main track', cls: 'tiny solid', on: e => { e.stopPropagation(); ed.place([m]); } }))), el('em', {}, m.name));
          p.env.draggable(b, () => drop(m.kind === 'audio' ? 'a' : 'v', m.kind === 'image' ? pref.get('photo', 3) : m.dur, at => ed.place([m], at)), b.querySelector('img')); return b;
        })); empty.hidden = list.length > 0;
      };
      const empty = el('p', { class: 'note' }, p.env.phone ? 'Files you import show up here. Tap one to add it again or to remove it.' : 'Files you import show up here. You can also drop them anywhere on this window.'); p.at.append(grid, empty); p.on(draw);
      p.group('Plain clips', () => { const add = (c, c2) => ed.edit('Add colour', () => { const i = ed.cutIndex(), k = newClip('color', { color: c, color2: c2, ang: 60, dur: 3 }); ed.rippled(q => q.main.splice(i, 0, k)); ed.sel = new Set([k.id]); ed.emit('select'); }); p.row(el('div', { class: 'sws' }, [['#000000'], ['#ffffff'], ['#ff8a3c'], ['#3d8bff'], ['#3ddc84'], ['#ff5a3c', '#7a2bff'], ['#0f2027', '#2c7a8c'], ['#ffd23c', '#ff5fa8']].map(([a, b]) => el('button', { type: 'button', class: 'sw big', title: 'Add this colour as a clip', style: `background:${b ? `linear-gradient(120deg,${a},${b})` : a}`, onclick: () => add(a, b) })))); });
    }
  },

  split: { title: 'Split screen', icon: 'layouts', build: splitPanel, leave: () => splitPanel.leave() },

  audio: {
    title: 'Audio', icon: 'audio', leave: p => { quiet(); p.rec?.cancel(); },
    build(p) {
      p.tabs([['music', 'Music'], ['sfx', 'Effects'], ['mine', 'Yours'], ['voice', 'Voice']], () => tab.audio || 'music', v => { quiet(); p.rec?.cancel(); tab.audio = v; }); const t = tab.audio || 'music', ctx = () => p.env.player.speaker.ensure();
      const list = el('div', { class: 'tracks' }); let on = null;
      const row = (id, name, sub, len, play, add, dragged) => {
        const b = btn({ icon: 'play', tip: 'Listen', cls: 'round', on: async () => { if (on === b) { hushed(); return; } hushed(); p.env.player.pause(); on = b; b.classList.add('wait'); try { const { l, r } = await play(); b.classList.remove('wait'); if (on !== b || p.gone) return; b.firstChild.innerHTML = icon('pause').innerHTML; b.classList.add('on'); listen(ctx(), l, r, () => { b.firstChild.innerHTML = icon('play').innerHTML; b.classList.remove('on'); if (on === b) on = null; }); } catch (e) { b.classList.remove('wait'); on = null; err(e); } } });
        const plus = btn({ icon: 'plus', tip: 'Add ' + name, cls: 'round', on: async () => { plus.classList.add('wait'); try { await add(); } catch (e) { err(e); } plus.classList.remove('wait'); } }), r = el('div', { class: 'trackrow' }, b, el('div', {}, el('strong', {}, name), sub && el('small', {}, sub)), el('time', {}, len < 10 ? len.toFixed(1) + 's' : fmtTime(len)), plus); if (dragged) p.env.draggable(r, dragged); return r;
      };
      const put = async (id, at) => { const home = ed.p?.id, m = await trackMedia(id); if (ed.p && ed.p.id === home) ed.place([m], at); };
      if (t === 'music') { list.append(...MUSIC.map(m => row(m.id, m.name, m.mood, musicLength(m), () => pcmOf(m.id), () => put(m.id, { at: ed.t < 0.05 ? 0 : ed.t }), () => drop('a', musicLength(m), at => put(m.id, at).catch(err))))); p.at.append(list); p.note('Made by VideoPro itself, so you can use it anywhere without a licence.'); }
      else if (t === 'sfx') { const cats = [...new Set(SFX.map(s => s.cat))]; for (const c of cats) { list.append(el('h3', {}, c), ...SFX.filter(s => s.cat === c).map(s => row(s.id, s.name, '', s.secs, () => pcmOf(s.id), () => put(s.id), () => drop('a', s.secs, at => put(s.id, at).catch(err))))); } p.at.append(list); }
      else if (t === 'mine') {
        p.buttons({ icon: 'plus', text: 'Import sound', cls: 'grow', on: () => p.env.act.import({ accept: 'audio/*,.mp3,.m4a,.wav,.flac,.ogg,.opus,.aac', what: 'audio', then: l => ed.place(l) }) }, { icon: 'detach', text: 'Sound of a video', cls: 'grow', on: () => p.env.act.import({ accept: 'video/*,.mkv,.mov,.webm', what: 'video', then: l => { for (const m of l) if (m.rec.sound) { const c = newClip('audio', { media: m.id, in: 0, out: m.dur, name: m.name }); ed.addItem(c, 'Add sound'); } else toast(`${m.name} has no sound`); } }) });
        const { read } = p.env; p.at.append(list); p.on(() => { const L = (ed.p?.bin || []).map(i => lib.get(i)).filter(m => m && m.kind === 'audio').reverse(), sig = L.map(m => m.id).join(); if (sig === list.sig) return; list.sig = sig; list.replaceChildren(...L.map(m => row(m.id, m.name, '', m.dur, async () => { const [l, r] = await read(m, 0, Math.min(m.dur, 60) * 48000 | 0); return { l, r }; }, async () => ed.place([m]), () => drop('a', m.dur, at => ed.place([m], at))))); });
      } else voice(p);
    }
  },

  text: {
    title: 'Text', icon: 'text', leave: () => quiet(),
    build(p) {
      p.tabs([['styles', 'Text'], ['titles', 'Titles'], ['caps', 'Captions']], () => tab.text || 'styles', v => { tab.text = v; }); const t = tab.text || 'styles', open = c => p.env.act.edit(c.id);
      if (t === 'styles') { p.add(btn({ icon: 'plus', text: 'Add text', cls: 'wide main-soft', on: () => open(addText()) })); p.cards({ items: TEXT_STYLES, draw: (c, id) => looks.textCard(c, TEXT_STYLES.find(s => s.id === id).tx), pick: id => open(addText(TEXT_STYLES.find(s => s.id === id))), cls: 'texts', drag: s => drop('x', 3, at => { const c = newClip('text', { text: 'Your text', tx: { ...TX, ...clone(s.tx) }, dur: 3 }); ed.put(c, at.at, at.lane); ed.select(c.id); ed.commit('Add text'); }) }); }
      else if (t === 'titles') { p.note('Ready-made titles with movement. Tap one, then change the words.'); p.cards({ kind: 'title', items: TITLES, pick: id => { const T = TITLES.find(q => q.id === id), list = looks.titleClips(T, ed.t); for (const c of list) ed.put(c, c.start); ed.select(list[0].id); ed.commit('Add title'); showOff(p.env, list[0].start, 0, T.dur); }, cls: 'wides' }); }
      else captions(p);
    }
  },

  stickers: {
    title: 'Stickers', icon: 'sticker',
    build(p) {
      p.tabs([['emoji', 'Emoji'], ['anim', 'Animated'], ['shapes', 'Shapes'], ['mine', 'Yours']], () => tab.st || 'emoji', v => { tab.st = v; }); const t = tab.st || 'emoji';
      if (t === 'emoji') { const cut = s => (Intl.Segmenter ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(x => x.segment) : [...s]); for (const [n, s] of EMOJI) p.group(n, () => p.at.append(el('div', { class: 'emojis' }, cut(s).map(e => el('button', { type: 'button', 'aria-label': 'Add ' + e, onclick: () => addSticker({ kind: 'emoji', e, size: 0.26 }) }, e))))); }
      else if (t === 'mine') { p.add(btn({ icon: 'plus', text: 'Add a picture or GIF', cls: 'wide main-soft', on: () => p.env.act.import({ accept: 'image/*', what: 'image', then: l => ed.place(l, { how: 'over' }) }) })); p.note('Pictures with a see-through background, such as a logo in PNG, work best. GIF and animated WebP keep moving.'); }
      else p.cards({ items: t === 'anim' ? ANIMATED : SHAPES, draw: (c, id) => looks.stickerCard(c, { kind: 'art', id }), pick: id => addSticker({ kind: 'art', id, size: t === 'anim' ? 0.4 : 0.3 }), drag: s => drop('x', 3, at => { const c = newClip('sticker', { st: { kind: 'art', id: s.id, size: 0.35 }, dur: 3 }); ed.put(c, at.at, at.lane); ed.select(c.id); ed.commit('Add sticker'); }) });
    }
  },

  effects: {
    title: 'Effects', icon: 'fx',
    build(p) {
      looks.sample(p.env.player); const one = () => { const r = ed.one; return r && r.c.type === 'fx' ? r : null; };
      if (!one()) p.group('Only one area', () => { p.buttons(...Object.entries(COVERS).map(([how, [, ic, text]]) => ({ icon: ic, text, cls: 'grow', on: () => { addCover(how); if (p.env.phone) p.env.act.prop('cover'); } }))); p.note('Hides a face or a number plate, and can follow it.'); });
      p.group(one() ? null : 'The whole picture', () => p.note(p.env.phone ? 'An effect changes everything below it for as long as it lasts.' : 'Click to add at the playhead, or drag onto the timeline. An effect changes every track below it.'));
      p.cards({ kind: 'fx', items: FX, cat: () => tab.fx, setCat: v => { tab.fx = v; }, get: () => one()?.c.fx?.[0]?.id, pick: id => { const r = one(); if (r && p.env.phone) ed.edit('Change effect', () => { r.c.fx = [{ id, k: FXMAP.get(id).k, s: 1 }]; }); else addFx(id); showOff(p.env, ed.t, 0, 1.6); }, drag: f => drop('x', 3, at => { const c = newClip('fx', { fx: [{ id: f.id, k: f.k, s: 1 }], dur: 3 }); ed.put(c, at.at, at.lane); ed.select(c.id); ed.commit('Add effect'); }) });
    }
  },

  filters: {
    title: 'Filters', icon: 'filter',
    build(p) {
      const who = () => { const r = ed.one; if (r && (r.c.type === 'filter' || ['video', 'image', 'color'].includes(r.c.type))) return r; return pref.get('filterTo', 'clip') === 'clip' ? ed.mainRow() : null; }; looks.sample(p.env.player, { id: who()?.c.id, without: 'filter' });
      p.add(seg({ label: 'Put it on', options: [['clip', 'One clip'], ['layer', 'A layer above']], get: () => pref.get('filterTo', 'clip'), set: v => { pref.set('filterTo', v); p.build(); } }));
      p.add(slider({ label: 'Strength', def: 1, get: () => who()?.c.filter?.k ?? 1, set: v => { const f = who()?.c.filter; if (f) { f.k = v; ed.touch(); } }, done: () => ed.commit('Filter strength') }));
      p.cards({ kind: 'filter', items: FILTERS, none: 'None', cat: () => tab.fl, setCat: v => { tab.fl = v; }, hover: false, get: () => who()?.c.filter?.id, pick: id => { const r = who(), layer = pref.get('filterTo', 'clip') === 'layer' && r?.c.type !== 'filter'; if (layer) { if (id) addLayer('filter', { filter: { id, k: 1 } }); return; } if (!r) { toast('Add a video or photo first'); return; } ed.edit('Filter', () => { if (id) r.c.filter = { id, k: r.c.filter?.k ?? 1 }; else delete r.c.filter; }); }, drag: f => drop('x', 3, at => { const c = newClip('filter', { filter: { id: f.id, k: 1 }, dur: 3 }); ed.put(c, at.at, at.lane); ed.select(c.id); ed.commit('Add filter'); }) });
      p.buttons({ text: 'Same on every clip', cls: 'grow', on: () => { const f = who()?.c.filter; ed.edit('Filter on every clip', q => { for (const c of q.main) if (f) c.filter = clone(f); else delete c.filter; }); toast('Every clip now has this filter'); } }, { icon: 'adjust', text: 'Add adjustment layer', cls: 'grow', on: () => { const c = addLayer('adjust', { adj: {} }); p.env.act.edit(c.id); } });
    }
  },

  trans: {
    title: 'Transitions', icon: 'trans',
    build(p) {
      // the cut to work on: the one that was tapped, or the nearest to the playhead
      const L = ed.L.main, cut = () => { const M = ed.L.main; if (M.length < 2) return null; if (p.id) { const i = M.findIndex(r => r.c.id === p.id); if (i >= 0 && i < M.length - 1) return M[i]; } return M.slice(0, -1).reduce((b, r) => (Math.abs(r.end - ed.t) < Math.abs(b.end - ed.t) ? r : b)); };
      if (L.length < 2) { p.note('Transitions go between two clips. Add a second clip first.'); return; } looks.sample(p.env.player);
      p.add(slider({ label: 'Length', min: 0.1, max: 3, step: 0.05, def: 0.6, fmt: v => v.toFixed(2) + 's', parse: parseFloat, get: () => cut()?.c.trans?.d ?? pref.get('transD', 0.6), set: v => { pref.set('transD', v); const r = cut(); if (r?.c.trans) { r.c.trans.d = v; ed.touch(); } }, done: () => ed.commit('Transition length') }));
      p.cards({ kind: 'trans', items: TRANS, none: 'None', cat: () => tab.tr, setCat: v => { tab.tr = v; }, get: () => cut()?.c.trans?.id, pick: id => { const r = cut(); if (!r) return; ed.edit(id ? 'Transition' : 'Remove transition', () => { if (id) r.c.trans = { id, d: r.c.trans?.d ?? pref.get('transD', TRMAP.get(id).d || 0.6) }; else delete r.c.trans; }); if (id) { const n = ed.row(r.c.id); showOff(p.env, n.end, 0.7 + n.c.trans.d / 2, 0.5 + n.c.trans.d / 2); } } });
      p.buttons({ text: 'Same at every cut', cls: 'grow', on: () => { const t = cut()?.c.trans; ed.edit('Transition at every cut', q => q.main.forEach((c, i) => { if (t && i < q.main.length - 1) c.trans = clone(t); else delete c.trans; })); toast(t ? 'Every cut now has this transition' : 'All transitions removed'); } }, { text: 'Mix them up', cls: 'grow', on: () => ed.edit('Random transitions', q => { const ok = TRANS.filter(t => t.cat !== 'Digital'); q.main.forEach((c, i) => { if (i < q.main.length - 1) c.trans = { id: ok[Math.floor(Math.random() * ok.length)].id, d: pref.get('transD', 0.6) }; }); }) });
    }
  }
};

/* ---------- recording a voice-over ---------- */
function voice(p) {
  p.rec?.cancel(); let R = null, state = '', start = 0, raf = 0; const vol = () => p.env.player.speaker.out;
  // the words can be read from here while recording, or by a voice of the device
  const st = tab.say || (tab.say = { text: '' }), a = el('textarea', { class: 'field words script', rows: 4, 'aria-label': 'Your words', placeholder: canSpeak ? 'Your words. Read them from here while you record, or let a voice read them.' : 'Your words, to read from here while you record' }); a.value = st.text; a.addEventListener('input', () => { st.text = a.value; }); a.addEventListener('keydown', e => e.stopPropagation()); a.addEventListener('change', () => { if (canSpeak && !p.gone && !state && p.spoken && choice(a.value).lang !== p.spoken) setTimeout(() => { if (!p.gone && !state) p.build(); }, 300); }); p.at.append(a);          // other letters, another voice. Not at once: a button may just be pressed
  const mute = { v: pref.get('recMute', true) }, big = el('button', { type: 'button', class: 'recbtn', 'aria-label': 'Record' }), txt = el('p', { class: 'rectxt' }, 'Press to record from the playhead'), bar = el('div', { class: 'meter' }, el('b'));
  p.at.append(el('div', { class: 'recbox' }, big, txt, bar)); p.add(toggle({ label: 'Silence the video while recording', get: () => mute.v, set: v => { mute.v = v; pref.set('recMute', v); } })); p.add(toggle({ label: 'Turn other sound down where you speak', get: () => pref.get('recLead', true), set: v => pref.set('recLead', v) })); p.note('Wear headphones if the video has sound, so the microphone does not hear it. The recording lands on its own track.');
  const reset = () => { state = ''; cancelAnimationFrame(raf); big.className = 'recbtn'; txt.textContent = 'Press to record from the playhead'; bar.firstChild.style.width = 0; if (vol()) vol().gain.value = 1; R?.close(); R = null; };
  const meter = () => { if (!R) return; bar.firstChild.style.width = Math.min(100, Math.sqrt(R.level()) * 110) + '%'; if (state === 'rec') txt.textContent = fmtTime((performance.now() - start) / 1000, { tenths: true }); raf = requestAnimationFrame(meter); };
  const stop = async () => { if (state !== 'rec') return; state = 'save'; const f = await R.stop(); p.env.player.pause(); reset(); if (!f) return; try { const [m] = await p.env.act.take([f]); if (m) { const c = newClip('audio', { media: m.id, in: 0, out: m.dur, voiceover: true, name: 'Voice-over', ...(pref.get('recLead', true) ? { lead: 0.7 } : {}) }); ed.addItem(c, 'Voice-over', p.recAt); toast('Voice-over added'); } } catch (e) { err(e); } };
  p.rec = { cancel: () => { if (state === 'rec') stop(); else if (R && state !== 'save') { R.stop(); reset(); p.env.player.pause(); } } };
  big.onclick = async () => {
    if (state === 'rec') { stop(); return; } if (state) return; state = 'wait'; const me = R = new Recorder();
    try { const ctx = p.env.player.speaker.ensure(); await ctx.resume(); await me.open(ctx); if (R !== me) { me.close(); return; } } catch (e) { if (R !== me) return; reset(); err(e.name === 'NotAllowedError' ? new Error('Allow the microphone to record your voice') : e.name === 'NotFoundError' ? new Error('No microphone was found') : e); return; }
    meter(); for (const n of [3, 2, 1]) { if (R !== me) return; big.textContent = n; txt.textContent = 'Get ready'; await new Promise(r => setTimeout(r, 700)); } if (R !== me) return; big.textContent = '';
    p.recAt = ed.t; state = 'rec'; big.classList.add('on'); start = performance.now(); R.start(); if (ed.total && ed.t < ed.total - 0.05) { vol().gain.value = mute.v ? 0 : 1; p.env.player.play(ed.t); }
  };
  if (canSpeak) p.group('Let a voice read your words', () => scriptVoice(p, () => st.text));
}

/* ---------- captions ---------- */
export const captionRows = () => ed.L.items.filter(r => r.c.type === 'text' && r.c.cap).sort((a, b) => a.start - b.start);
export const LANGS = [['', 'Find out by itself'], ['en', 'English'], ['ta', 'Tamil'], ['hi', 'Hindi'], ['ar', 'Arabic'], ['ur', 'Urdu'], ['ml', 'Malayalam'], ['te', 'Telugu'], ['kn', 'Kannada'], ['bn', 'Bengali'], ['si', 'Sinhala'], ['ms', 'Malay'], ['id', 'Indonesian'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['tr', 'Turkish'], ['nl', 'Dutch'], ['pl', 'Polish'], ['vi', 'Vietnamese'], ['th', 'Thai'], ['fa', 'Persian'], ['uk', 'Ukrainian'], ['tl', 'Tagalog'], ['sw', 'Swahili']];
export function putCaptions(list, style, label) {
  const s = CAPTION_STYLES.find(x => x.id === style) || CAPTION_STYLES[0], old = captionRows()[0]?.c, look = old ? { tx: clone(old.tx), y: old.y, x: old.x, scale: old.scale } : { tx: { ...TX, ...clone(s.tx) }, y: 0.3 }, p = ed.p, made = [];
  p.items = p.items.filter(c => !(c.type === 'text' && c.cap)); ed.touch(); const end = ed.L.mainEnd || Infinity; let last = 0;
  for (const c of list) { const t = Math.max(last, Math.round(c.t * p.fps) / p.fps), d = Math.max(2 / p.fps, Math.round(c.d * p.fps) / p.fps); if (t >= end) break; made.push(newClip('text', { cap: true, start: t, dur: Math.min(d, end - t), text: c.text, words: c.words, ...clone(look) })); last = t + Math.min(d, end - t); }
  const lane = Math.max(-1, ...p.items.filter(i => groupOf(i) === 'v').map(i => i.lane || 0)) + 1; for (const c of made) c.lane = lane; p.items.push(...made); ed.select(null); ed.commit(label); return made.length;
}
function captions(p) {
  const st = tab.cap || (tab.cap = { lang: '', words: 6, style: 'c2', from: 'all' }), rows = captionRows();
  p.group(rows.length ? null : 'Captions from speech', () => {
    p.add(select({ label: 'Spoken language', options: LANGS, get: () => st.lang, set: v => { st.lang = v; } })); if (ed.L.items.some(r => r.c.type === 'audio')) p.add(select({ label: 'Listen to', options: [['all', 'Everything'], ['video', 'Sound of the videos'], ['voice', 'Voice-over and sound files']], get: () => st.from, set: v => { st.from = v; } })); p.add(slider({ label: 'Words together', min: 1, max: 12, step: 1, def: 6, fmt: String, parse: parseFloat, get: () => st.words, set: v => { st.words = v; } }));
    p.add(btn({ icon: 'cc', text: rows.length ? 'Make them again' : 'Make captions', cls: 'wide main-soft', on: () => p.env.act.captions(st, () => { if (!p.gone) p.build(); }) })); p.note('This works on your device. Nothing is uploaded. English and the big European languages come out best. Expect about as long as the video, less on a fast computer.');
  });
  p.group('Look', () => { p.cards({ items: CAPTION_STYLES, draw: (c, id) => looks.textCard(c, CAPTION_STYLES.find(s => s.id === id).tx, 'Say it'), get: () => st.style, pick: id => { st.style = id; const s = CAPTION_STYLES.find(x => x.id === id), R = captionRows(); if (R.length) { ed.edit('Caption look', () => { for (const r of R) r.c.tx = { ...TX, ...clone(s.tx) }; }); } }, cls: 'texts' }); });
  p.buttons({ icon: 'file', text: 'Open SRT', cls: 'grow', on: async () => { const [f] = await pickFiles('.srt,.vtt,text/plain', false); if (!f) return; const l = parseSrt(await f.text()); if (!l.length) { toast('No subtitles were found in that file'); return; } putCaptions(l, st.style, 'Open subtitles'); toast(l.length + ' subtitles added'); p.build(); } }, { icon: 'save', text: 'Save SRT', cls: 'grow', off: !rows.length, on: async () => { try { if (await saveBlob((ed.p.name || 'Captions') + '.srt', new Blob(['\ufeff' + makeSrt(captionRows().map(r => ({ t: r.start, d: r.dur, text: r.c.text })))], { type: 'application/x-subrip' }))) toast('Subtitles saved'); } catch (e) { err(e); } } });
  if (rows.length && canSpeak) p.group('Read them aloud', () => captionVoice(p), { fold: 'fold.capsay' });
  if (rows.length) p.group(rows.length + ' captions', () => {
    const list = el('div', { class: 'caps' }); p.at.append(list); let sig = '';
    p.on(() => { const R = captionRows(), s = R.map(r => r.c.id + r.start).join(); if (s !== sig) { sig = s; list.replaceChildren(...R.map(r => { const id = r.c.id, a = el('textarea', { rows: 1, 'aria-label': 'Caption at ' + fmtTime(r.start) }, r.c.text), grow = () => { a.style.height = 'auto'; a.style.height = a.scrollHeight + 'px'; }; a.value = r.c.text; a.addEventListener('focus', () => { const n = ed.row(id); if (n) { ed.seek(n.start + 0.02); ed.select(id); } }); a.addEventListener('input', () => { const c = ed.clip(id); if (!c) return; retext(c, a.value); ed.touch(); grow(); }); a.addEventListener('change', () => ed.commit('Edit caption')); a.addEventListener('keydown', e => e.stopPropagation()); requestAnimationFrame(grow); return el('div', { class: 'cap', 'data-id': id }, el('button', { type: 'button', onclick: () => { const n = ed.row(id); if (n) ed.seek(n.start + 0.02); } }, fmtTime(r.start, { tenths: true })), a, btn({ icon: 'trash', tip: 'Delete caption', cls: 'tiny', on: () => ed.remove([id]) })); })); } const now = R.find(r => ed.t >= r.start && ed.t < r.end)?.c.id; for (const d of list.children) { d.classList.toggle('on', d.dataset.id === now); const a = d.querySelector('textarea'), c = ed.clip(d.dataset.id); if (c && a !== document.activeElement && a.value !== c.text) a.value = c.text; } });
  }, { extra: btn({ text: 'Delete all', cls: 'link', on: () => { ed.remove(captionRows().map(r => r.c.id)); p.build(); } }) });
}
/* changes the words of a caption and keeps their timing as well as it can */
export function retext(c, text) { c.text = text; if (!c.words) return; const n = (text.match(/\S+/g) || []).length; if (n === c.words.length || !n) return; const a = c.words[0]?.t || 0, l = c.words[c.words.length - 1], z = l ? l.t + l.d : c.dur, d = (z - a) / n; c.words = Array.from({ length: n }, (_, i) => ({ t: a + i * d, d })); }
export { VISUAL, isMain, transDur, layout, SMAP, clamp, color, colorPicker, pop, closeMenu, lazy };
