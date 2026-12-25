/* Panels that change the selected clip, and the project itself when nothing is selected */
import { ed, isMain, limits } from '../core/editor.js';
import { VISUAL, LAYERFX, TIMED, RATIOS, sizeFor, speedAt, averageSpeed, clipDur, srcAt, localAt, volumeAt, poseAt } from '../core/project.js';
import { clamp, clone, EASE_NAMES, fmtTime } from '../core/util.js';
import { pref } from '../core/store.js';
import { lib, addMedia, probe } from '../media/media.js';
import { beats } from '../media/beat.js';
import { covered, enlarged } from '../media/steady.js';
import { autoLook } from '../media/auto.js';
import { peaks, level } from '../media/pcm.js';
import { PAUSES, pausesIn } from '../media/pauses.js';
import { loudest } from '../audio/mixer.js';
import { VOICES, EQ_BANDS, EQ_PRESETS } from '../audio/dsp.js';
import { BLENDS } from '../render/shaders.js';
import { ADJ, HUES, FMAP } from '../render/filters.js';
import { FX, FXMAP } from '../render/fx.js';
import { ANIM_IN, ANIM_LOOP, TEXT_IN, TEXT_LOOP, INMAP } from '../render/anim.js';
import { TX, TEXT_STYLES, CAPTION_STYLES } from '../render/text.js';
import { SMAP, SHAPES, ANIMATED, COVERS } from '../render/stickers.js';
import { RATES } from '../export/exporter.js';
import { curveEditor, speedEditor } from './panel.js';
import { el, btn, icon, toast, slider, seg, select, toggle, menu, color, pop, closeMenu, ask } from './dom.js';
import { fontList, fontName, importFonts, luts, importLut } from './assets.js';
import { captionRows, retext, showOff, LIBRARY } from './library.js';
import * as looks from './looks.js';
import { cellPanel } from './split.js';
import { sayPanel, canSpeak } from './say.js';

const tab = { hue: 0, curve: 'm', anim: 'aIn' }, err = e => toast(e?.message || 'That did not work', { kind: 'bad', ms: 6000 });
const pc = { fmt: v => Math.round(v * 100) + '%', parse: s => parseFloat(s) / 100 }, deg = { fmt: v => Math.round(v) + '°', parse: parseFloat }, secs = { fmt: v => v.toFixed(2) + ' s', parse: parseFloat };
const hasSound = c => c.type === 'audio' || (c.type === 'video' && !!lib.get(c.media)?.rec.sound), pic = c => c.type === 'video' || c.type === 'image' || c.type === 'color', filmed = c => c.type === 'video' || c.type === 'image';
/* captions change together unless that is switched off */
export const capPeers = r => (r && r.c.cap && pref.get('capAll', true) ? captionRows() : null);
const capTargets = p => (ed.sel.size <= 1 ? capPeers(p.r) : null);

/* a slider that starts every step from how things were, for changes that move other clips */
function drag(p, label, get, set, o = {}) { let d = null; return p.add(slider({ label, get: () => (p.c ? get(p.c, p.r) : o.def ?? 0), set: v => { d = d || ed.begin(); d.apply(() => { for (const r of p.targets) set(r.c, v, r); }); }, done: () => { if (d) { const q = d; d = null; q.end(o.what || label); } }, ...o })); }

/* the row with the diamond: remembers position, size and so on at this moment */
function keyRow(p) {
  const near = () => p.r && ed.keyNear(p.c, ed.local(p.r)), at = () => { const K = p.c?.kf, t = p.r ? ed.local(p.r) + 1e-3 : 0; return K?.length ? [...K].reverse().find(k => k.t <= t) || K[0] : null; };
  const dia = btn({ icon: 'kf', text: 'Keyframe', tip: 'Add or remove a keyframe here', key: 'K', cls: 'kfb', on: () => ed.toggleKey(p.r) }), hop = d => { const K = p.c?.kf; if (!K) return; const t = ed.local(p.r), k = d > 0 ? K.find(x => x.t > t + 0.01) : [...K].reverse().find(x => x.t < t - 0.01); if (k) ed.seek(p.r.start + k.t); };
  const b1 = btn({ icon: 'back', tip: 'Previous keyframe', cls: 'tiny', on: () => hop(-1) }), b2 = btn({ icon: 'right', tip: 'Next keyframe', cls: 'tiny', on: () => hop(1) }), ease = select({ options: Object.entries(EASE_NAMES), get: () => at()?.e || 'inOut', set: v => { const k = at(); if (k) { k.e = v; ed.commit('Easing'); } } });
  const row = p.row(dia, b1, b2, ease); ease.title = 'How it moves from this keyframe to the next'; p.on(() => { const n = p.c?.kf?.length || 0, k = near(); dia.classList.toggle('lit', !!k); dia.firstChild.innerHTML = icon(k ? 'kfon' : 'kf').innerHTML; b1.disabled = b2.disabled = !n; ease.style.visibility = n > 1 ? '' : 'hidden'; }); return row;
}
const quarter = r => { const v = (r + 90) % 360; return v > 180 ? v - 360 : v; };

export const PROPS = {
  /* ---------- picture ---------- */
  cell: cellPanel,
  pose: {
    title: 'Position and size', icon: 'canvas', when: c => VISUAL.has(c.type) && !c.cell,
    build(p) {
      keyRow(p);
      p.pose('Size', 'scale', { min: 0.05, max: 8, log: true, step: 0.01, def: 1, ...pc }); p.pose('Rotate', 'rot', { min: -180, max: 180, step: 1, def: 0, ...deg }); p.pose('Across', 'x', { min: -1, max: 1, step: 0.002, def: 0 }); p.pose('Up and down', 'y', { min: -1, max: 1, step: 0.002, def: 0 });
      const mv = (label, v) => () => { for (const r of p.targets) ed.pose(r, typeof v === 'function' ? v(r) : v); ed.commit(label); };
      const edge = (ax, s) => mv('Align', r => { const b = p.env.player.comp.boxes.get(r.c.id), k = p.env.stage.own(r, 'scale'), n = b ? (ax === 'x' ? b.w : b.h) * k : 0; return { [ax]: s * (0.5 - n / 2) }; });
      p.row(el('div', { class: 'icons' }, btn({ icon: 'alignl', tip: 'Align left', on: edge('x', -1) }), btn({ icon: 'aligncx', tip: 'Centre across', on: mv('Centre', { x: 0 }) }), btn({ icon: 'alignr', tip: 'Align right', on: edge('x', 1) }), btn({ icon: 'alignt', tip: 'Align top', on: edge('y', -1) }), btn({ icon: 'aligncy', tip: 'Centre up and down', on: mv('Centre', { y: 0 }) }), btn({ icon: 'alignb', tip: 'Align bottom', on: edge('y', 1) })));
      p.row(el('div', { class: 'icons' }, btn({ icon: 'fliph', tip: 'Mirror', on: () => p.now('Mirror', c => { c.flipX = !c.flipX; }) }), btn({ icon: 'flipv', tip: 'Turn upside down', on: () => p.now('Flip', c => { c.flipY = !c.flipY; }) }), btn({ icon: 'rotate', tip: 'Turn a quarter', on: mv('Rotate', r => ({ rot: quarter(p.env.stage.own(r, 'rot')) })) }), p.c && filmed(p.c) && btn({ icon: 'crop', tip: 'Crop', on: () => p.env.act.crop(p.id) }), btn({ text: 'Reset', tip: 'Back to the middle at full size', on: () => p.now('Reset position', c => { delete c.kf; delete c.path; Object.assign(c, { x: 0, y: 0, scale: isMain(ed.p, c.id) || !filmed(c) ? 1 : 0.5, rot: 0, flipX: false, flipY: false }); }) })));
      if (p.c && filmed(p.c)) p.seg('Shape', [['', 'Whole picture'], ['fill', 'Fill the frame']], c => c.fit || '', (c, v) => { if (v) c.fit = v; else delete c.fit; }, { what: 'Fit' });
      if (p.c && !isMain(ed.p, p.id) && p.c.st?.kind !== 'cover') follow(p);
    }
  },
  blend: {
    title: 'Opacity and blending', icon: 'blend', when: c => VISUAL.has(c.type),
    build(p) { p.pose('Opacity', 'op', { min: 0, max: 1, step: 0.01, def: 1, ...pc }); p.select('Blend', BLENDS, c => c.blend || 'normal', (c, v) => { c.blend = v; }); }
  },
  frame: {
    title: 'Corners, border and shadow', icon: 'canvas', when: pic,
    build(p) {
      const s = (k, d) => [c => c.style?.[k] ?? d, (c, v) => { c.style = { ...c.style, [k]: v }; }]; if (!p.c.cell) p.slide('Round corners', ...s('r', 0)); p.slide('Border', ...s('line', 0)); p.color('Border colour', ...s('lc', '#ffffff')); p.slide('Shadow', ...s('sh', 0));
    }
  },
  steady: {
    title: 'Steady the picture', icon: 'stab', when: c => c.type === 'video',
    build(p) {
      const go = () => p.env.act.steady(p.targets.map(r => r.c.id)); if (!p.c.steady) { p.buttons({ icon: 'stab', text: 'Steady this clip', cls: 'grow main-soft', on: go }); p.note('Calms the shake of a camera held by hand. The picture is enlarged a little, so its edges stay out of sight.'); return; }
      p.slide('Strength', c => c.steady?.k ?? 0.5, (c, v) => { if (c.steady) c.steady = { ...c.steady, k: v }; }, { def: 0.5 }); p.toggle('As if on a tripod', c => c.steady?.still, (c, v) => { if (c.steady) c.steady = { ...c.steady, still: v }; });
      const n = p.note(''); p.on(() => { if (p.c?.steady) n.textContent = `Enlarged to ${Math.round(enlarged(p.c) * 100)}%. The tripod is for shots where the camera stays in one place.`; });
      p.buttons(!covered(p.c.media, p.c.in, p.c.out) && { icon: 'stab', text: 'Measure the rest of the clip', cls: 'grow main-soft', on: go }, { icon: 'x', text: 'Remove', cls: 'grow', on: () => { p.now('Remove steadying', c => { delete c.steady; }); p.build(); } });
    }
  },
  color: {
    title: 'Colour', icon: 'drop', when: c => c.type === 'color',
    build(p) { p.color('Colour', c => c.color, (c, v) => { c.color = v; }); p.color('Second colour', c => c.color2, (c, v) => { if (v) c.color2 = v; else delete c.color2; }, { none: true }); p.slide('Direction', c => c.ang ?? 90, (c, v) => { c.ang = v; }, { min: 0, max: 360, step: 1, def: 90, ...deg }); p.toggle('Round fade', c => c.round, (c, v) => { c.round = v; }); }
  },
  bg: {
    title: 'Background', icon: 'drop', when: c => pic(c),
    build(p) {
      const main = p.id && isMain(ed.p, p.id), own = () => main && p.c?.bg, B = () => own() || ed.p.bg, set = (label, v) => { Object.assign(B(), v); label ? ed.commit(label) : ed.touch(); };
      if (main) p.add(toggle({ label: 'Only for this clip', get: () => !!p.c?.bg, set: v => { if (v) p.c.bg = clone(ed.p.bg); else delete p.c.bg; ed.commit('Background'); p.build(); } }));
      p.add(seg({ options: [['color', 'Colour'], ['blur', 'Blur'], ['grad', 'Fade'], ['image', 'Picture']], get: () => B().type, set: v => { if (v === 'grad' && !B().color2) B().color2 = '#3d8bff'; if (v === 'image' && !B().media) { pickBg(); return; } set('Background', { type: v }); p.build(); } }));
      const pickBg = () => p.env.act.import({ accept: 'image/*', what: 'image', quiet: true, then: ([m]) => { if (m) { set('Background picture', { type: 'image', media: m.id }); p.build(); } } }), t = B().type, tint = (label, k, d) => p.add(color({ label, get: () => B()[k] || d, set: v => set('', { [k]: v }), done: () => ed.commit('Background colour') }));
      if (t === 'color') { tint('Colour', 'color', '#000000'); p.row(el('div', { class: 'sws' }, ['#000000', '#ffffff', '#1c1c1e', '#f3e9dc', '#ffd23c', '#ff8a3c', '#ff5a5f', '#ff5fa8', '#8a5cff', '#3d8bff', '#2fc6e0', '#3ddc84'].map(c => el('button', { type: 'button', class: 'sw', title: c, style: 'background:' + c, onclick: () => set('Background colour', { color: c }) })))); }
      if (t === 'blur') { p.add(slider({ label: 'Blur', def: 0.5, get: () => B().k ?? 0.5, set: v => set('', { k: v }), done: () => ed.commit('Blur') })); p.add(slider({ label: 'Darken', def: 0.18, max: 0.9, get: () => B().dim ?? 0.18, set: v => set('', { dim: v }), done: () => ed.commit('Darken') })); }
      if (t === 'grad') { tint('From', 'color', '#ff5a3c'); tint('To', 'color2', '#3d8bff'); p.add(slider({ label: 'Direction', min: 0, max: 360, step: 1, def: 90, ...deg, get: () => B().ang ?? 90, set: v => set('', { ang: v }), done: () => ed.commit('Background') })); }
      if (t === 'image') p.add(btn({ icon: 'image', text: 'Choose another picture', cls: 'wide', on: pickBg }));
      p.note('Shows wherever the clip does not cover the frame, and behind a cut-out person.');
    }
  },

  /* ---------- colour ---------- */
  adjust: {
    title: 'Adjust', icon: 'adjust', when: c => pic(c) || c.type === 'filter' || c.type === 'adjust',
    build(p) {
      if (LAYERFX.has(p.c.type)) { keyRow(p); p.pose('Whole layer', 'k', { min: 0, max: 1, step: 0.01, def: 1, ...pc }); }
      p.group('Filter', () => { const c = p.c; if (c.filter?.id) p.slide(FMAP.get(c.filter.id)?.name || 'Filter', q => q.filter?.k ?? 1, (q, v) => { if (q.filter) q.filter.k = v; }, { def: 1, what: 'Filter strength', ...pc }); p.buttons({ icon: 'filter', text: c.filter?.id ? 'Change filter' : 'Choose a filter', cls: 'grow', on: () => p.env.act.library('filters') }, c.filter?.id && { icon: 'x', tip: 'Remove filter', on: () => { p.now('Remove filter', q => { delete q.filter; }); p.build(); } }); });
      const reset = (k, l) => btn({ text: 'Reset', cls: 'link', on: () => { p.now(l, c => { delete c[k]; }); p.build(); } });
      p.group('Light and colour', () => { if (p.c?.media) p.buttons({ icon: 'fx', text: 'Automatic', cls: 'grow main-soft', on: async () => { const list = p.targets.map(r => r.c.id), got = []; for (const id of list) { const c = ed.clip(id), a = c?.media && await autoLook(c).catch(() => null); if (a) got.push([id, a]); } if (!got.length) return; ed.edit('Automatic light and colour', () => { for (const [id, a] of got) { const c = ed.clip(id); if (c) c.adj = { ...c.adj, ...a }; } }); } }); for (const [k, n, pos] of ADJ) p.slide(n, c => c.adj?.[k] || 0, (c, v) => { c.adj = { ...c.adj, [k]: v }; }, { min: pos ? 0 : -1, max: 1, step: 0.01 }); }, { extra: reset('adj', 'Reset adjustments') });
      p.group('One colour at a time', () => {
        const bar = el('div', { class: 'hues', role: 'radiogroup', 'aria-label': 'Colour to change' }, HUES.map(([n, c], i) => el('button', { type: 'button', title: n, 'aria-label': n, style: 'background:' + c, onclick: () => { tab.hue = i; mark(); for (const f of p.syncs) f(); } }))), mark = () => [...bar.children].forEach((b, i) => { b.classList.toggle('on', i === tab.hue); b.classList.toggle('used', !!p.c?.hsl?.[i]?.some(x => x)); }); p.at.append(bar); p.on(mark);
        ['Hue', 'Colour strength', 'Lightness'].forEach((n, j) => p.slide(n, c => c.hsl?.[tab.hue]?.[j] || 0, (c, v) => { const h = Array.from({ length: 8 }, (_, i) => c.hsl?.[i] || [0, 0, 0]); h[tab.hue] = h[tab.hue].map((x, q) => (q === j ? v : x)); c.hsl = h; }, { min: -1, max: 1, step: 0.01, what: 'Change one colour' }));
      }, { extra: reset('hsl', 'Reset colours') });
      p.group('Curves', () => {
        const ink = { m: '#e9e7e3', r: '#ff6b5e', g: '#62d38a', b: '#6ea8ff' }, get = () => p.c?.curves?.[tab.curve] || [[0, 0], [1, 1]]; p.add(seg({ options: [['m', 'All'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']], get: () => tab.curve, set: v => { tab.curve = v; ce.sync(); } }));
        const ce = curveEditor({ get, set: P => p.each(c => { c.curves = { ...c.curves, [tab.curve]: P }; }), done: () => ed.commit('Curves'), tint: () => ink[tab.curve] }); p.add(ce);
      }, { extra: reset('curves', 'Reset curves') });
      p.group('Colour table (LUT)', () => {
        const names = [['', 'None'], ...[...luts].map(([i, l]) => [i, l.title])]; p.select('Table', names, c => c.lut?.id || '', (c, v) => { if (v) c.lut = { id: v, k: c.lut?.k ?? 1 }; else delete c.lut; }); p.slide('Strength', c => c.lut?.k ?? 1, (c, v) => { if (c.lut) c.lut.k = v; }, { def: 1, ...pc });
        p.buttons({ icon: 'plus', text: 'Open .cube file', cls: 'grow', on: async () => { try { const id = await importLut(); if (id) { p.now('Colour table', c => { c.lut = { id, k: 1 }; }); p.build(); } } catch (e) { err(e); } } });
      });
      if (p.c && !LAYERFX.has(p.c.type)) p.buttons({ icon: 'copy', text: 'Same look on every clip', cls: 'grow', on: () => { const s = p.c; ed.edit('Same look on every clip', q => { for (const c of q.main) if (c !== s) for (const k of ['filter', 'adj', 'hsl', 'curves', 'lut']) if (s[k] !== undefined) c[k] = clone(s[k]); else delete c[k]; }); toast('Every clip now has this look'); } });
    }
  },

  /* ---------- time ---------- */
  speed: {
    title: 'Speed and length', icon: 'speed', when: () => true,
    build(p) {
      const c0 = p.c; if (!TIMED.has(c0.type)) { drag(p, 'Length', c => c.dur, (c, v) => ed.rippled(() => { c.dur = Math.max(1 / ed.p.fps, Math.round(v * ed.p.fps) / ed.p.fps); }), { min: 0.1, max: 60, log: true, step: 0.05, def: 3, ...secs }); if (isMain(ed.p, p.id)) p.buttons({ text: 'Same length for every photo', cls: 'grow', on: () => { const d = p.c.dur; pref.set('photo', Math.round(d * 100) / 100); ed.edit('Photo length', () => ed.rippled(q => { for (const c of q.main) if (c.type === 'image') c.dur = d; })); } }); return; }
      const video = c0.type === 'video'; if (video) p.tabs([['flat', 'Even'], ['curve', 'Curve']], () => (p.c?.curve ? 'curve' : 'flat'), v => { if (v === 'curve' && !p.c.curve) { ed.retime(p.c, c => { c.curve = clone(CURVES[0][1]); delete c.cr; }); ed.commit('Speed curve'); } else if (v === 'flat' && p.c.curve) { ed.retime(p.c, c => { c.speed = Math.round(averageSpeed(c) * 100) / 100; delete c.curve; delete c.cr; }); ed.commit('Even speed'); } });
      const put = (c, v) => ed.retime(c, q => { delete q.curve; delete q.cr; q.speed = v; });
      if (!c0.curve) {
        drag(p, 'Speed', c => c.speed || 1, put, { min: 0.1, max: 100, log: true, step: 0.05, def: 1, fmt: v => (v < 10 ? +v.toFixed(2) : Math.round(v)) + '×', parse: parseFloat });
        p.row(el('div', { class: 'chips' }, [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10].map(v => el('button', { type: 'button', onclick: () => { for (const r of p.targets) put(r.c, v); ed.commit('Speed'); } }, v + '×'))));
      } else {
        const bake = c => { if (!c.cr) return c.curve; const [a, b] = c.cr, k = x => (x - a) / (b - a), P = c.curve.filter(q => q[0] > a + 0.01 && q[0] < b - 0.01).map(([x, v]) => [k(x), v]); return [[0, speedAt(c.curve, a)], ...P, [1, speedAt(c.curve, b)]]; }; let d = null;
        p.add(speedEditor({ get: () => (p.c?.curve ? bake(p.c) : [[0, 1], [1, 1]]), set: P => { d = d || ed.begin(); d.apply(() => ed.retime(p.c, c => { c.curve = P; delete c.cr; })); }, done: () => { if (d) { const q = d; d = null; q.end('Speed curve'); } }, now: () => { const c = p.c, r = p.r; if (!c) return -1; const s = (srcAt(c, ed.t - r.start) - c.in) / (c.out - c.in); return c.rev ? 1 - s : s; } }));
        p.row(el('div', { class: 'chips' }, CURVES.map(([n, P]) => el('button', { type: 'button', onclick: () => { ed.retime(p.c, c => { c.curve = clone(P); delete c.cr; }); ed.commit('Speed curve'); for (const f of p.syncs) f(); showOff(p.env, p.r.start, 0, Math.min(p.r.dur, 6)); } }, n)))); p.note('Drag a point up for faster, down for slower. Click the line to add a point, double-click a point to remove it.');
      }
      const len = p.note(''); p.on(() => { if (p.c) len.textContent = `Length: ${fmtTime(p.r.dur, { tenths: true })}, from ${fmtTime(p.c.out - p.c.in, { tenths: true })} of the file`; });
      if (hasSound(c0)) p.toggle('Keep the voice natural', c => c.pitch !== false, (c, v) => { c.pitch = v; }); if (video) { p.toggle('Smooth slow motion', c => c.smooth, (c, v) => { c.smooth = v; }); p.buttons({ icon: 'reverse', text: c0.rev ? 'Play forwards again' : 'Reverse', cls: 'grow', on: () => p.env.act.reverse(p.id) }, { icon: 'freeze', text: 'Freeze here', cls: 'grow', on: () => p.env.act.freeze() }); }
    }
  },

  /* ---------- sound ---------- */
  sound: {
    title: 'Volume', icon: 'volume', when: hasSound,
    build(p) {
      const f = () => 0.55 / ed.p.fps, near = (c, r) => c.vk?.find(k => Math.abs(k.t - ed.local(r)) < f()), dia = btn({ icon: 'kf', tip: 'Remember the volume at this moment', cls: 'tiny', on: () => { const c = p.c, k = near(c, p.r), lt = ed.local(p.r); if (k) { c.vk = c.vk.filter(x => x !== k); if (!c.vk.length) { c.vol = k.v; delete c.vk; } } else { const v = volumeAt({ vol: c.vol, vk: c.vk }, lt, 1e9); (c.vk = c.vk || []).push({ t: lt, v }); c.vk.sort((a, b) => a.t - b.t); } ed.commit(k ? 'Remove volume point' : 'Volume point'); } });
      p.slide('Volume', (c, r) => volumeAt({ vol: c.vol, vk: c.vk }, r ? ed.local(r) : 0, 1e9), (c, v, r) => { if (!c.vk?.length) { c.vol = v; return; } let k = near(c, r); if (!k) { k = { t: ed.local(r), v }; c.vk.push(k); c.vk.sort((a, b) => a.t - b.t); } k.v = v; }, { min: 0, max: 3, step: 0.01, def: 1, ...pc, side: dia }); p.on(() => { const k = p.c && near(p.c, p.r); dia.classList.toggle('lit', !!k); dia.firstChild.innerHTML = icon(k ? 'kfon' : 'kf').innerHTML; });
      p.toggle('Mute', c => c.mute, (c, v) => { c.mute = v; }); const max = Math.min(10, p.r.dur); p.slide('Fade in', c => c.fadeIn || 0, (c, v) => { c.fadeIn = v; }, { min: 0, max, step: 0.05, ...secs }); p.slide('Fade out', c => c.fadeOut || 0, (c, v) => { c.fadeOut = v; }, { min: 0, max, step: 0.05, ...secs });
      p.slide('Left and right', c => c.pan || 0, (c, v) => { c.pan = v; }, { min: -1, max: 1, step: 0.02, fmt: v => (Math.abs(v) < 0.01 ? 'Middle' : (v < 0 ? 'L ' : 'R ') + Math.round(Math.abs(v) * 100)), parse: s => parseFloat(s) / 100 });
      if (p.c.type === 'audio') { p.slide('Quieter during speech', c => c.duck || 0, (c, v) => { c.duck = v; }, { min: 0, max: 1, step: 0.05, what: 'Quieter during speech' }); p.note('Turns this sound down while someone speaks in another clip.'); p.slide('Turn other sound down', c => c.lead || 0, (c, v) => { if (v > 0) c.lead = v; else delete c.lead; }, { min: 0, max: 1, step: 0.05, what: 'Turn other sound down' }); p.note('Turns everything else down while this one plays. Good for a voice-over.'); p.buttons({ icon: 'loop', text: 'Repeat until the video ends', cls: 'grow', on: () => { if (!ed.repeat(p.r)) toast('It already lasts until the video ends'); } }); }
      p.buttons({ icon: 'wave', text: 'Even out', tip: 'Makes the loudest moment as loud as it can be without distortion', cls: 'grow', on: async () => { try { const got = []; for (const r of p.targets) got.push([r.c.id, await loudest(r.c)]); if (ed.p) ed.edit('Even out volume', () => { for (const [id, v] of got) { const c = ed.clip(id); if (c && v > 0.001) { c.vol = clamp(0.92 / v, 0.1, 3); delete c.vk; } } }); } catch (e) { err(e); } } }, p.c.type === 'video' && { icon: 'detach', text: 'Detach sound', cls: 'grow', on: () => ed.detach(p.r) }, isMain(ed.p, p.id) && { text: 'Same for all clips', cls: 'grow', on: () => { const { vol = 1, mute } = p.c; ed.edit('Same volume for all clips', q => { for (const c of q.main) if (c.type === 'video') { c.vol = vol; c.mute = mute; delete c.vk; } }); toast('Every clip now has this volume'); } });
    }
  },
  voice: {
    title: 'Voice effects', icon: 'mic', when: hasSound,
    build(p) { p.row(el('div', { class: 'chips big' }, [{ id: '', name: 'None' }, ...VOICES].map(v => { const b = el('button', { type: 'button', onclick: () => { p.now(v.id ? 'Voice: ' + v.name : 'No voice effect', c => { if (v.id) c.voice = v.id; else delete c.voice; }); const r = p.r; showOff(p.env, clamp(ed.t, r.start, r.end - 0.5), 0, Math.min(3.5, r.dur)); } }, v.name); b.dataset.v = v.id; return b; }))); const box = p.at.lastChild.firstChild; p.on(() => { for (const b of box.children) b.classList.toggle('on', b.dataset.v === (p.c?.voice || '')); }); }
  },
  clean: {
    title: 'Clean and shape', icon: 'eq', when: hasSound,
    build(p) {
      p.buttons({ icon: 'mic', text: 'Make a voice clear', cls: 'grow main-soft', on: async () => { try { const got = []; for (const r of p.targets) got.push([r.c.id, await loudest(r.c)]); if (ed.p) ed.edit('Clear voice', () => { for (const [id, v] of got) { const c = ed.clip(id); if (!c) continue; c.dn = 0.6; c.eq = [...EQ_PRESETS.find(q => q[0] === 'Voice')[1]]; if (v > 0.001) { c.vol = clamp(0.8 / v, 0.1, 3); delete c.vk; } } }); } catch (e) { err(e); } } }); p.note('Removes noise, lifts the voice and evens out its loudness.');
      p.slide('Remove noise', c => c.dn || 0, (c, v) => { c.dn = v; }, { min: 0, max: 1, step: 0.05 }); p.note('Quietens hiss, fans and hum behind a voice.');
      p.group('Equaliser', () => { p.row(el('div', { class: 'chips' }, EQ_PRESETS.map(([n, v]) => el('button', { type: 'button', onclick: () => p.now('Equaliser: ' + n, c => { if (v.some(x => x)) c.eq = [...v]; else delete c.eq; }) }, n)))); EQ_BANDS.forEach((b, i) => p.slide(b[3], c => c.eq?.[i] || 0, (c, v) => { const e = [...(c.eq || [0, 0, 0, 0, 0])]; e[i] = v; c.eq = e; }, { min: -15, max: 15, step: 0.5, what: 'Equaliser', fmt: v => (v > 0 ? '+' : '') + v.toFixed(1) + ' dB', parse: parseFloat })); });
    }
  },
  pauses: {
    title: 'Cut out the pauses', icon: 'pauses', when: c => hasSound(c) && !c.mute,
    build(p) {
      const o = { ...PAUSES, ...pref.get('pauses', {}) }, W = 480, H = 88, strip = el('canvas', { class: 'pstrip', width: W, height: H, 'aria-hidden': 'true' }), x = strip.getContext('2d'); let sig = '', found = [];
      p.at.append(strip); const n = p.note('Listening'); n.setAttribute('role', 'status');
      const go = btn({ icon: 'pauses', text: 'Cut them out', cls: 'grow main-soft', off: true, on: () => { const secs0 = ed.total, k = ed.cutOut(found.filter(q => q.cuts.length)); if (k) toast(`${k} ${k === 1 ? 'pause' : 'pauses'} cut out, ${(secs0 - ed.total).toFixed(1)} s shorter`); } });
      const look = async () => {
        const rows = p.targets, s = JSON.stringify([o, rows.map(r => [r.c.id, r.c.in, r.c.out, r.c.speed, !!r.c.rev])]); if (s === sig || !rows.length) return; sig = s; const list = [];
        try { for (const r of rows) { const v = await peaks(lib.get(r.c.media)); if (p.gone || s !== sig) return; list.push({ id: r.c.id, r, v, ...pausesIn(v, r.c.in, r.c.out, o) }); } } catch { n.textContent = 'The sound of this clip can’t be read.'; return; }
        found = list.map(({ id, cuts }) => ({ id, cuts })); const all = list.reduce((k, q) => k + q.cuts.length, 0), less = list.reduce((k, q) => k + q.cuts.reduce((u, [a, b]) => u + Math.abs(localAt(q.r.c, b) - localAt(q.r.c, a)), 0), 0); go.disabled = !all;
        n.textContent = all ? `${all} ${all === 1 ? 'pause' : 'pauses'}, ${less.toFixed(1)} s in all` : list.every(q => q.flat) ? 'No pauses here: it is about equally loud throughout.' : 'No pauses found with these settings.';
        const { r, v, cuts } = list.find(q => q.id === p.id) || list[0], c = r.c; x.clearRect(0, 0, W, H); for (let i = 0; i < W; i += 4) { const a = srcAt(c, i / W * r.dur), b = srcAt(c, (i + 4) / W * r.dur), lo = Math.min(a, b), hi = Math.max(a, b); let m = 0; for (let j = Math.max(0, Math.floor(lo * 100)); j <= Math.min(v.length - 1, Math.ceil(hi * 100)); j++) m = Math.max(m, level(v[j])); const h = Math.max(3, Math.sqrt(m) * H * 0.94), mid = (lo + hi) / 2, out = cuts.some(([q, w]) => mid >= q && mid <= w); x.fillStyle = out ? '#4a4a4f' : '#ffb454'; x.fillRect(i, (H - h) / 2, 2.6, h); }
      };
      const S = (label, k, q) => p.add(slider({ label, get: () => o[k], set: v => { o[k] = v; look(); }, done: () => pref.set('pauses', o), def: PAUSES[k], ...q }));
      S('What counts as quiet', 'gate', { min: 0, max: 1, step: 0.01 }); S('Shortest pause', 'shortest', { min: 0.2, max: 2, step: 0.05, ...secs }); S('Space left around words', 'room', { min: 0, max: 0.4, step: 0.01, ...secs });
      p.row(go); p.note('The grey parts go. It listens for quiet, so words like “um” stay.'); p.on(look);
    }
  },
  beat: {
    title: 'Beats', icon: 'beat', when: c => c.type === 'audio',
    build(p) {
      const st = tab.beat || (tab.beat = { every: 2 }), n = p.c.beats?.length; p.note('Finds the beat of the music. Clips and text then snap to the yellow dots.');
      p.buttons({ icon: 'beat', text: n ? 'Find again' : 'Find the beats', cls: 'grow main-soft', on: async e => { const b = e.currentTarget; b.classList.add('wait'); try { const c = p.c, r = await beats(lib.get(c.media), c.in, Math.min(c.out, c.in + 900)), now = ed.clip(c.id); if (!r.beats.length) toast('No clear beat was found'); else if (now) { now.beats = r.beats.map(x => Math.round(x * 1000) / 1000); now.beatOne = r.one; ed.commit('Find beats'); toast(`${r.beats.length} beats, ${r.bpm} a minute`); } } catch (x) { err(x); } b.classList.remove('wait'); if (!p.gone) p.build(); } }, n && { icon: 'x', text: 'Remove', on: () => { p.now('Remove beats', c => { delete c.beats; delete c.beatOne; }); p.build(); } });
      // every 2nd, 4th or 8th beat is counted from the one that begins a bar
      const some = () => p.c.beats.filter((_, i) => (i - (p.c.beatOne || 0)) % st.every === 0);
      if (n) { p.add(seg({ label: 'Cut on', options: [[1, 'Every beat'], [2, 'Every 2nd'], [4, 'Every 4th'], [8, 'Every 8th']], get: () => st.every, set: v => { st.every = v; } })); p.buttons({ icon: 'split', text: 'Cut the video to the beat', cls: 'grow main-soft', on: () => { const r = p.r, T = some().map(b => r.start + localAt(p.c, b)).filter(t => t > r.start && t <= r.end), k = ed.cutToBeats(T); toast(k ? `${k} cuts now fall on the beat` : 'Add two or more clips first'); } }); p.buttons({ icon: 'marker', text: 'Add markers', cls: 'grow', on: () => { const r = p.r; ed.edit('Markers on beats', q => { for (const b of some()) { const t = r.start + localAt(p.c, b); if (t >= r.start && t <= r.end && !q.markers.some(m => Math.abs(m.t - t) < 0.02)) q.markers.push({ t }); } q.markers.sort((a, b) => a.t - b.t); }); } }); }
    }
  },

  /* ---------- movement ---------- */
  anim: {
    title: 'Animate', icon: 'anim', when: c => VISUAL.has(c.type),
    build(p) {
      const text = p.c.type === 'text', k = tab.anim, loop = k === 'aLoop', list = [...(text ? (loop ? TEXT_LOOP : TEXT_IN).map(a => ({ ...a, cat: 'Letters' })) : []), ...(loop ? ANIM_LOOP : ANIM_IN).map(a => ({ ...a, cat: text ? 'Whole text' : undefined }))];
      p.tabs([['aIn', 'In'], ['aOut', 'Out'], ['aLoop', 'All along']], () => tab.anim, v => { tab.anim = v; });
      if (loop) p.slide('Speed', c => c.aLoop?.s ?? 1, (c, v) => { if (c.aLoop) c.aLoop.s = v; }, { min: 0.2, max: 4, log: true, step: 0.05, def: 1, fmt: v => v.toFixed(2) + '×', parse: parseFloat, what: 'Animation speed' }); else p.slide('Length', c => c[k]?.d ?? 0.6, (c, v) => { if (c[k]) c[k].d = v; }, { min: 0.1, max: Math.max(0.5, Math.min(6, p.r.dur)), step: 0.05, def: 0.6, ...secs, what: 'Animation length' });
      const kind = (text ? { aIn: 'tIn', aOut: 'tOut', aLoop: 'tLoop' } : { aIn: 'aIn', aOut: 'aOut', aLoop: 'aLoop' })[k]; looks.sample(p.env.player);
      p.cards({ kind, items: list, none: 'None', cat: () => tab.acat, setCat: v => { tab.acat = v; }, get: () => p.c?.[k]?.id, pick: id => { p.now(id ? 'Animation' : 'Remove animation', c => { if (!id) delete c[k]; else c[k] = loop ? { id, s: c[k]?.s ?? 1 } : { id, d: Math.min(c[k]?.d ?? INMAP.get(id)?.d ?? 0.6, clipDur(c)) }; }); const r = p.r; if (id && r) k === 'aOut' ? showOff(p.env, r.end, Math.min(r.dur, r.c.aOut.d + 0.4), 0) : showOff(p.env, r.start, 0, loop ? Math.min(2.5, r.dur) : Math.min(r.dur, r.c.aIn.d + 0.5)); } });
    }
  },

  /* ---------- parts of the picture ---------- */
  mask: {
    title: 'Mask', icon: 'mask', when: c => pic(c), leave: p => { p.env.stage.mode = null; p.env.stage.redraw(); },
    build(p) {
      const S = p.env.stage, on = () => p.c?.mask && p.c.mask.kind !== 'none'; S.mode = on() ? 'mask' : null; S.redraw();
      const kinds = [['none', 'None', 'x'], ['line', 'Half', 'mline'], ['band', 'Band', 'mband'], ['circle', 'Circle', 'mcircle'], ['rect', 'Box', 'mrect'], ['heart', 'Heart', 'mheart'], ['star', 'Star', 'star']];
      p.seg(null, kinds, c => c.mask?.kind || 'none', (c, v, r) => { if (v === 'none') { delete c.mask; return; } const b = p.env.player.comp.boxes.get(c.id), a = b ? (b.w * ed.p.w) / (b.h * ed.p.h) : 1, q = ['circle', 'heart', 'star'].includes(v), h = q ? (a > 1 ? 0.8 : 0.8 * a) : 0.5, w = q ? h / a : v === 'rect' ? 0.7 : 0.6; c.mask = { x: 0, y: 0, rot: 0, soft: 0, r: v === 'rect' ? 0.1 : 0, inv: false, ...(c.mask || {}), kind: v, w, h }; }, { what: 'Mask', cls: 'icons7', rebuild: true });
      if (!on()) { p.note('Shows only part of the picture. Move, size and turn the mask on the picture itself.'); return; }
      const m = (k, d) => [c => c.mask?.[k] ?? d, (c, v) => { if (c.mask) c.mask = { ...c.mask, [k]: v }; }]; p.slide('Soft edge', ...m('soft', 0)); if (p.c.mask.kind === 'rect') p.slide('Round corners', ...m('r', 0)); p.slide('Rotate', ...m('rot', 0), { min: -180, max: 180, step: 1, ...deg }); p.toggle('Show the outside instead', ...m('inv', false));
    }
  },
  chroma: {
    title: 'Green screen', icon: 'key', when: filmed,
    build(p) {
      const pick = async () => { const c = await p.env.stage.eyedrop(p.id); if (c && p.c) p.now('Green screen', q => { q.key = { sim: 0.4, smooth: 0.2, spill: 0.5, ...q.key, color: c }; }); if (!p.gone) p.build(); };
      if (!p.c.key) { p.note('Makes one colour see-through, such as a green or blue wall. Then the clip underneath, or the background, shows there.'); p.add(btn({ icon: 'key', text: 'Pick the colour in the picture', cls: 'wide main-soft', on: pick })); p.buttons({ text: 'Green', cls: 'grow', on: () => { p.now('Green screen', c => { c.key = { color: '#00b140', sim: 0.45, smooth: 0.2, spill: 0.5 }; }); p.build(); } }, { text: 'Blue', cls: 'grow', on: () => { p.now('Blue screen', c => { c.key = { color: '#0047bb', sim: 0.45, smooth: 0.2, spill: 0.5 }; }); p.build(); } }); return; }
      const k = (n, d) => [c => c.key?.[n] ?? d, (c, v) => { if (c.key) c.key = { ...c.key, [n]: v }; }]; p.color('Colour', ...k('color', '#00b140')); p.slide('Strength', ...k('sim', 0.4), { def: 0.4 }); p.slide('Soft edge', ...k('smooth', 0.2), { def: 0.2 }); p.slide('Remove colour glow', ...k('spill', 0.5), { def: 0.5 });
      p.buttons({ icon: 'key', text: 'Pick again', cls: 'grow', on: pick }, { icon: 'x', text: 'Remove', cls: 'grow', on: () => { p.now('Remove green screen', c => { delete c.key; }); p.build(); } });
    }
  },
  cut: {
    title: 'Remove background', icon: 'person', when: filmed,
    build(p) {
      p.toggle('Keep only the person', c => c.cut?.on, (c, v) => { if (v) { c.cut = { soft: 0.3, edge: 0, ...c.cut, on: true }; p.env.act.warmCut(); } else delete c.cut; }, { rebuild: true });
      if (p.c.cut?.on) { const k = (n, d) => [c => c.cut?.[n] ?? d, (c, v) => { if (c.cut) c.cut = { ...c.cut, [n]: v }; }]; p.slide('Soft edge', ...k('soft', 0.3), { def: 0.3 }); p.slide('Tighter or wider', ...k('edge', 0), { min: -1, max: 1, def: 0 }); if (isMain(ed.p, p.id)) p.buttons({ icon: 'drop', text: 'Choose a new background', cls: 'grow', on: () => p.env.act.prop('bg') }); }
      p.note('Finds people without a green screen. It runs on this device and works best with one or two people who are easy to see.');
    }
  },
  clipfx: {
    title: 'Clip effects', icon: 'fx', when: c => pic(c) || c.type === 'sticker' || c.type === 'text',
    build(p) {
      fxList(p); looks.sample(p.env.player, { id: p.id, without: 'fx' });
      p.group(p.c.fx?.length ? 'Add another' : null, () => p.cards({ kind: 'fx', items: FX, cat: () => tab.fxcat, setCat: v => { tab.fxcat = v; }, pick: id => { p.now('Clip effect', c => { c.fx = [...(c.fx || []), { id, k: FXMAP.get(id).k, s: 1 }].slice(-6); }); p.build(); showOff(p.env, clamp(ed.t, p.r.start, p.r.end), 0, 1.6); } }));
    }
  },
  fxlayer: {
    title: 'Effect', icon: 'fx', when: c => c.type === 'fx',
    build(p) { fxList(p); p.group('Whole effect', () => { keyRow(p); p.pose('Strength', 'k', { min: 0, max: 1, step: 0.01, def: 1, ...pc }); fades(p); }); p.buttons({ icon: 'plus', text: 'Add another effect', cls: 'grow', on: e => { const b = e.currentTarget, box = el('div', { class: 'cards pops' }); for (const f of FX) { const c = el('canvas', { width: 132, height: 132 }); box.append(el('button', { type: 'button', class: 'card', title: f.name, onclick: () => { closeMenu(); p.now('Add effect', q => { q.fx = [...(q.fx || []), { id: f.id, k: f.k, s: 1 }].slice(-6); }); p.build(); } }, el('span', { class: 'cv' }, c), el('em', {}, f.name))); } pop(box, b); box.querySelectorAll('canvas').forEach((c, i) => looks.card('fx', FX[i].id, c)); } }); }
  },
  layer: { title: 'Fade', icon: 'anim', when: c => c.type === 'filter' || c.type === 'adjust', build: p => fades(p) },

  /* ---------- text ---------- */
  text: {
    title: 'Text', icon: 'text', when: c => c.type === 'text', targets: capTargets,
    build(p) {
      const a = el('textarea', { class: 'field words', rows: 3, 'aria-label': 'Text', spellcheck: 'true' }); a.value = p.c.text; a.addEventListener('keydown', e => e.stopPropagation()); a.addEventListener('input', () => { if (p.c) { retext(p.c, a.value); ed.touch(); } }); a.addEventListener('change', () => ed.commit('Edit text')); p.at.append(a); p.on(() => { if (document.activeElement !== a && p.c) a.value = p.c.text; }); p.words = a;
      if (p.c.cap) p.add(toggle({ label: 'Change every caption together', get: () => pref.get('capAll', true), set: v => pref.set('capAll', v) }));
      const t = (k, d) => [c => c.tx[k] ?? d, (c, v) => { c.tx = { ...c.tx, [k]: v }; }], bit = (ic, tip, k, on = true, off) => { const b = btn({ icon: ic, tip, on: () => p.now(tip, c => { c.tx = { ...c.tx, [k]: c.tx[k] ? off : on }; }) }); p.syncs.push(() => b.classList.toggle('lit', !!p.c?.tx[k])); return b; };
      const fb = el('button', { type: 'button', class: 'field fontb', onclick: () => fontPop(p, fb) }); p.at.append(fb); p.on(() => { if (p.c) { fb.textContent = fontName(p.c.tx.font); fb.style.fontFamily = p.c.tx.font; } });
      p.row(el('div', { class: 'icons' }, bit('bold', 'Bold', 'bold'), bit('italic', 'Italic', 'italic'), bit('under', 'Underline', 'under'), bit('strike', 'Strike through', 'strike'), btn({ text: 'AA', tip: 'Capital letters', on: () => p.now('Capital letters', c => { c.tx = { ...c.tx, upper: !c.tx.upper }; }) }))); for (const f of p.syncs) f();
      p.seg(null, [['left', 'Left', 'left'], ['center', 'Middle', 'center'], ['right', 'Right', 'rightal']], c => c.tx.align || 'center', (c, v) => { c.tx = { ...c.tx, align: v }; }, { what: 'Alignment' });
      p.slide('Letter size', ...t('size', 0.085), { min: 0.015, max: 0.5, log: true, step: 0.001, def: 0.085, fmt: v => String(Math.round(v * 1000)), parse: s => parseFloat(s) / 1000 }); p.color('Colour', c => c.tx.color, (c, v) => { const q = { ...c.tx, color: v }; delete q.grad; c.tx = q; });
      p.slide('Letter spacing', ...t('ls', 0), { min: -0.1, max: 0.6, step: 0.01, def: 0 }); p.slide('Line spacing', ...t('lh', 1.15), { min: 0.7, max: 2.5, step: 0.01, def: 1.15 }); p.slide('Line width', ...t('w', 0.86), { min: 0.1, max: 2, step: 0.01, def: 0.86, ...pc }); p.slide('Bend', ...t('arc', 0), { min: -1, max: 1, step: 0.02, def: 0 });
    }
  },
  say: sayPanel,
  style: {
    title: 'Style', icon: 'edit', when: c => c.type === 'text', targets: capTargets,
    build(p) {
      const set = (k, v) => c => { const q = { ...c.tx }; if (v === null) delete q[k]; else q[k] = { ...q[k], ...v }; c.tx = q; }, list = p.c.cap ? CAPTION_STYLES : TEXT_STYLES;
      p.cards({ items: list, draw: (c, id) => looks.textCard(c, list.find(s => s.id === id).tx, p.c?.cap ? 'Say it' : 'Text'), cls: 'texts', pick: id => { const s = list.find(x => x.id === id); p.now('Text style', c => { const { size, w, align } = c.tx; c.tx = { ...TX, ...clone(s.tx), size: s.tx.size && p.c.cap ? s.tx.size : size, w, align }; }); p.build(); } });
      const part = (title, k, first, fn) => { const on = !!p.c.tx[k], sw = toggle({ label: '', get: () => !!p.c?.tx[k], set: v => { p.now(title, set(k, v ? first : null)); p.build(); } }); p.group(title, () => { if (on) fn((n, d) => [c => c.tx[k]?.[n] ?? d, (c, v) => set(k, { [n]: v })(c)]); }, { extra: sw }); };
      part('Outline', 'stroke', { w: 0.06, c: '#000000' }, k => { p.slide('Width', ...k('w', 0.06), { min: 0, max: 0.25, step: 0.002, def: 0.06, fmt: v => String(Math.round(v * 400)), parse: s => parseFloat(s) / 400 }); p.color('Colour', ...k('c', '#000000')); });
      part('Second outline', 'stroke2', { w: 0.05, c: '#ffffff' }, k => { p.slide('Width', ...k('w', 0.05), { min: 0, max: 0.25, step: 0.002, def: 0.05, fmt: v => String(Math.round(v * 400)), parse: s => parseFloat(s) / 400 }); p.color('Colour', ...k('c', '#ffffff')); });
      part('Shadow', 'shadow', { c: '#000000', x: 0.03, y: 0.05, b: 0.15, op: 0.7 }, k => { p.color('Colour', ...k('c', '#000000')); p.slide('Strength', ...k('op', 0.7), { def: 0.7 }); p.slide('Blur', ...k('b', 0.15), { max: 0.6, def: 0.15 }); p.slide('Across', ...k('x', 0.03), { min: -0.3, max: 0.3, def: 0.03, step: 0.005 }); p.slide('Down', ...k('y', 0.05), { min: -0.3, max: 0.3, def: 0.05, step: 0.005 }); });
      part('Glow', 'glow', { c: '#ff2fa8', r: 0.3 }, k => { p.color('Colour', ...k('c', '#ff2fa8')); p.slide('Size', ...k('r', 0.3), { min: 0.05, max: 1, def: 0.3 }); });
      part('Fading colour', 'grad', { c1: '#ffd34d', c2: '#ff2e7e', ang: 90 }, k => { p.color('From', ...k('c1', '#ffd34d')); p.color('To', ...k('c2', '#ff2e7e')); p.color('Middle', c => c.tx.grad?.c3, (c, v) => { const g = { ...c.tx.grad }; if (v) g.c3 = v; else delete g.c3; c.tx = { ...c.tx, grad: g }; }, { none: true }); p.slide('Direction', ...k('ang', 90), { min: 0, max: 360, step: 1, def: 90, ...deg }); });
      part('Label behind', 'box', { c: '#000000', op: 0.7, pad: 0.3, r: 0.2 }, k => { p.color('Colour', ...k('c', '#000000')); p.slide('Strength', ...k('op', 0.7), { def: 0.7 }); p.slide('Space around', ...k('pad', 0.28), { max: 1, def: 0.28 }); p.slide('Round corners', ...k('r', 0.2), { max: 1.5, def: 0.2 }); p.seg(null, [['', 'One block'], ['line', 'Every line']], c => c.tx.box?.style || '', (c, v) => set('box', { style: v || undefined })(c), { what: 'Label shape' }); });
      if (p.c.cap || p.c.words) part('Spoken word', 'kar', { mode: 'color', c: '#ffe11a' }, k => { p.select('Look', [['color', 'Change colour'], ['pop', 'Colour and grow'], ['box', 'Box behind it'], ['fill', 'Fill like karaoke'], ['reveal', 'Appear word by word'], ['one', 'One word at a time']], c => c.tx.kar?.mode || 'color', (c, v) => set('kar', { mode: v })(c)); p.color('Colour', ...k('c', '#ffe11a')); });
    }
  },

  sticker: {
    title: 'Sticker', icon: 'sticker', when: c => c.type === 'sticker' && c.st.kind !== 'cover',
    build(p) {
      const s = SMAP.get(p.c.st.id), st = (k, d) => [c => c.st[k] ?? d, (c, v) => { c.st = { ...c.st, [k]: v }; }]; if (p.c.st.kind === 'art') { p.color('Colour', ...st('c', s?.col || '#ffffff')); if (['live', 'new', 'sale'].includes(p.c.st.id)) { const i = el('input', { class: 'field', value: p.c.st.text || '', placeholder: 'Own words', maxlength: '16', 'aria-label': 'Words on the sticker' }); i.addEventListener('keydown', e => e.stopPropagation()); i.addEventListener('input', () => p.each(c => { c.st = { ...c.st, text: i.value || undefined }; })); i.addEventListener('change', () => ed.commit('Sticker words')); p.at.append(i); } }
      p.toggle('Shadow', ...st('shadow', false));
      if (p.c.st.kind === 'art') p.group('Swap for another', () => { const moving = ANIMATED.some(a => a.id === p.c.st.id); p.cards({ items: moving ? ANIMATED : SHAPES, draw: (c, id) => looks.stickerCard(c, { kind: 'art', id }), get: () => p.c?.st.id, pick: id => { p.now('Change sticker', c => { c.st = { ...c.st, id }; delete c.st.c; }); p.build(); } }); }); else p.buttons({ icon: 'sticker', text: 'Choose another emoji', cls: 'grow', on: () => p.env.act.library('stickers') });
    }
  },

  cover: {
    title: 'Area', icon: 'soft', when: c => c.type === 'sticker' && c.st.kind === 'cover',
    build(p) {
      const st = (k, d) => [c => c.st[k] ?? d, (c, v) => { c.st = { ...c.st, [k]: v }; }], { how, inv, shape } = p.c.st, zoom = how === 'zoom', X = k => 1.2 + k * 3.8;
      p.seg(null, Object.entries(COVERS).map(([k, q]) => [k, q[2]]), ...st('how', 'blur'), { what: 'Change the area', rebuild: true });
      p.slide(zoom ? 'Enlarge' : 'Strength', ...st('k', 0.5), { def: 0.5, ...(zoom && { fmt: k => X(k).toFixed(1) + '×', parse: s => (parseFloat(s) - 1.2) / 3.8 }) });
      follow(p);
      p.group('Shape', () => {
        p.seg(null, [['circle', 'Circle', 'mcircle'], ['rect', 'Box', 'mrect'], ['heart', 'Heart', 'mheart'], ['star', 'Star', 'star']], ...st('shape', 'rect'), { what: 'Shape', rebuild: true });
        if (shape === 'rect') p.slide('Round corners', ...st('r', 0)); p.slide('Soft edge', ...st('soft', 0)); if (!zoom) p.toggle('Everything but this area', ...st('inv', false), { rebuild: true });
        if (!inv || zoom) { p.slide('Border', ...st('line', 0)); p.color('Border colour', ...st('lc', '#ffffff')); }
      });
      p.group('Time', () => fades(p));
    }
  },

  /* ---------- the project ---------- */
  ratio: {
    title: 'Shape of the video', icon: 'ratio', when: () => false,
    build(p) {
      const is = (a, b) => Math.abs(ed.p.w / ed.p.h / (a / b) - 1) < 0.004, box = el('div', { class: 'ratios' }, RATIOS.map(([n, a, b, hint]) => { const k = 30 / Math.max(a, b), e = el('button', { type: 'button', title: hint, onclick: () => { const [w, h] = sizeFor(a, b); ed.setCanvas(w, h); } }, el('i', { style: `width:${a * k}px;height:${b * k}px` }), el('b', {}, n), el('small', {}, hint)); e.ab = [a, b]; return e; })); p.at.append(box); p.on(() => { for (const b of box.children) b.classList.toggle('on', is(...b.ab)); });
      const num = k => { const i = el('input', { class: 'field', inputmode: 'numeric', 'aria-label': k === 'w' ? 'Width' : 'Height', maxlength: '4' }); i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); }); i.addEventListener('change', () => { const v = Math.round(clamp(parseInt(i.value, 10) || ed.p[k], 64, 4096) / 2) * 2; ed.setCanvas(k === 'w' ? v : ed.p.w, k === 'h' ? v : ed.p.h, 'Own size'); }); p.on(() => { if (document.activeElement !== i) i.value = ed.p[k]; }); return i; }; p.row(el('label', {}, 'Own size'), num('w'), el('span', {}, '×'), num('h'));
      p.buttons({ text: 'Fill the frame with every clip', cls: 'grow', on: () => ed.edit('Fill the frame', q => { for (const c of q.main) if (filmed(c)) c.fit = 'fill'; }) }, { text: 'Show whole pictures', cls: 'grow', on: () => ed.edit('Show whole pictures', q => { for (const c of q.main) delete c.fit; }) });
    }
  },
  project: {
    title: 'Project', icon: 'gear', when: () => false,
    build(p) {
      p.add(seg({ label: 'Frames a second', options: RATES.map(f => [f, String(f)]), get: () => ed.p.fps, set: v => { ed.p.fps = v; ed.p.auto = false; ed.commit('Frame rate'); } })); p.add(slider({ label: 'Volume of everything', min: 0, max: 2, step: 0.01, def: 1, ...pc, get: () => ed.p.master?.vol ?? 1, set: v => { ed.p.master = { ...ed.p.master, vol: v }; ed.touch(); }, done: () => ed.commit('Volume of everything') }));
      p.add(slider({ label: 'New photos last', min: 0.5, max: 10, step: 0.1, def: 3, ...secs, get: () => pref.get('photo', 3), set: v => pref.set('photo', v) })); p.add(select({ label: 'Preview', options: [['auto', 'Automatic'], ['high', 'Sharp'], ['medium', 'Lighter'], ['low', 'Lightest, for slow devices']], get: () => pref.get('quality', 'auto'), set: v => { pref.set('quality', v); p.env.player.auto = 1; p.env.stage.size(); } }));
      const n = p.note(''); p.on(() => { const L = ed.L; n.textContent = `${L.main.length + L.items.length} ${L.main.length + L.items.length === 1 ? 'item' : 'items'} on the timeline, ${fmtTime(L.total, { tenths: true })} long, ${ed.p.w} × ${ed.p.h}`; });
    }
  }
};
const CURVES = [['Montage', [[0, 0.9], [0.25, 5], [0.5, 0.5], [0.75, 5], [1, 0.9]]], ['Hero', [[0, 1], [0.3, 4], [0.45, 0.4], [0.62, 0.4], [0.78, 4], [1, 1]]], ['Bullet', [[0, 5], [0.35, 5], [0.48, 0.4], [0.6, 0.4], [0.72, 5], [1, 5]]], ['Jump', [[0, 0.6], [0.38, 0.6], [0.5, 7], [0.62, 0.6], [1, 0.6]]], ['Fast in', [[0, 6], [0.35, 4], [0.6, 1], [1, 1]]], ['Fast out', [[0, 1], [0.4, 1], [0.65, 4], [1, 6]]], ['Flat', [[0, 1], [0.25, 1], [0.5, 1], [0.75, 1], [1, 1]]]];
function fades(p) { const max = Math.max(0.5, p.r.dur / 2); p.slide('Fade in', c => c.fadeIn || 0, (c, v) => { c.fadeIn = v; }, { min: 0, max, step: 0.05, ...secs }); p.slide('Fade out', c => c.fadeOut || 0, (c, v) => { c.fadeOut = v; }, { min: 0, max, step: 0.05, ...secs }); }
function fxList(p) { (p.c.fx || []).forEach((f, i) => { const F = FXMAP.get(f.id); if (!F) return; p.group(F.name, () => { p.slide('Strength', c => c.fx?.[i]?.k ?? F.k, (c, v) => { if (c.fx?.[i]) c.fx[i].k = v; }, { def: F.k, ...pc }); if (/\bt\b/.test(F.glsl)) p.slide('Speed', c => c.fx?.[i]?.s ?? 1, (c, v) => { if (c.fx?.[i]) c.fx[i].s = v; }, { min: 0.1, max: 4, log: true, step: 0.05, def: 1, fmt: v => v.toFixed(2) + '×', parse: parseFloat }); }, { extra: btn({ icon: 'trash', tip: 'Remove ' + F.name, cls: 'tiny', on: () => { p.now('Remove effect', c => { c.fx = c.fx.filter((_, j) => j !== i); if (!c.fx.length && c.type !== 'fx') delete c.fx; }); if (p.c?.type === 'fx' && !p.c.fx.length) ed.remove([p.id]); else p.build(); } }) }); }); }
/* text, stickers and overlays can stay on something that moves in the video */
function follow(p) { p.group('Follow something', () => { if (p.c.path) p.buttons({ icon: 'target', text: 'Follow something else', cls: 'grow', on: () => p.env.act.track(p.id) }, { icon: 'x', text: 'Stop following', cls: 'grow', on: () => { p.now('Stop following', c => { const q = poseAt(c, clamp(ed.t - p.r.start, 0, p.r.dur)); delete c.path; if (!c.kf?.length) Object.assign(c, { x: q.x, y: q.y, scale: q.scale }); }); p.build(); } }); if (p.c.path) p.toggle('Grow and shrink with it', c => !!c.path?.size, (c, v) => { if (c.path) c.path.size = v; }); else { p.buttons({ icon: 'target', text: 'Choose what to follow', cls: 'grow', on: () => p.env.act.track(p.id) }); p.note('Tap a face, a car or anything with a clear shape and this layer moves along with it.'); } }); }

/* the font list, each name in its own letters */
function fontPop(p, at) {
  const q = el('input', { class: 'field', placeholder: 'Search fonts', 'aria-label': 'Search fonts' }), list = el('div', { class: 'fonts' }), fill = () => { const s = q.value.toLowerCase(); let last = ''; list.replaceChildren(...fontList().filter(f => f[1].toLowerCase().includes(s)).flatMap(([css, n, g]) => { const b = el('button', { type: 'button', style: `font-family:${css}`, class: p.c?.tx.font === css ? 'on' : '', onclick: () => { closeMenu(); p.now('Font', c => { c.tx = { ...c.tx, font: css }; }); } }, n), h = g !== last ? el('h3', {}, g) : null; last = g; return h ? [h, b] : [b]; })); };
  q.addEventListener('input', fill); q.addEventListener('keydown', e => e.stopPropagation()); fill(); pop(el('div', { class: 'fontpop' }, q, list, btn({ icon: 'plus', text: 'Add a font file', cls: 'wide', on: async () => { closeMenu(); try { const f = await importFonts(); if (f) p.now('Font', c => { c.tx = { ...c.tx, font: f }; }); } catch (e) { err(e); } } })), at); if (!p.env.phone) q.focus({ preventScroll: true });
}

/* ---------- which panels belong to what is selected, on a big screen ---------- */
export const TABS = c => {
  if (!c) return [['proj', 'Project', ['ratio', 'bg', 'project']]];
  const P = PROPS, ok = l => l.filter(k => P[k].when(c) || (k === 'bg' && isMain(ed.p, c.id)));
  if (c.type === 'text') return [['text', 'Text', ['text']], ['style', 'Style', ['style']], ['anim', 'Animate', ['anim']], ['pic', 'Place', ['pose', 'blend', 'speed']], ...(canSpeak ? [['say', 'Voice', ['say']]] : []), ['fx', 'Effects', ['clipfx']]];
  if (P.cover.when(c)) return [['st', 'Area', ['cover']], ['pic', 'Place', ['pose', 'speed']]];
  if (c.type === 'sticker') return [['st', 'Sticker', ['sticker']], ['pic', 'Place', ['pose', 'blend', 'speed']], ['anim', 'Animate', ['anim']], ['fx', 'Effects', ['clipfx']]];
  if (c.type === 'fx') return [['fxl', 'Effect', ['fxlayer', 'speed']]];
  if (c.type === 'filter' || c.type === 'adjust') return [['col', 'Colour', ['adjust']], ['time', 'Time', ['layer', 'speed']]];
  if (c.type === 'audio') return [['snd', 'Sound', ok(['sound', 'clean', 'pauses'])], ['voice', 'Voice', ['voice']], ['speed', 'Speed', ['speed']], ['beat', 'Beats', ['beat']]];
  return [['pic', 'Picture', ok(['color', 'cell', 'pose', 'steady', 'blend', 'frame', ...(isMain(ed.p, c.id) ? ['bg'] : [])])], ['col', 'Colour', ['adjust']], ['speed', c.type === 'video' ? 'Speed' : 'Time', ['speed']], ...(hasSound(c) ? [['snd', 'Sound', ok(['sound', 'voice', 'clean', 'pauses'])]] : []), ['anim', 'Animate', ['anim']], ...(filmed(c) ? [['cut', 'Cut-out', ['cut', 'chroma', 'mask']]] : [['cut', 'Mask', ['mask']]]), ['fx', 'Effects', ['clipfx']]];
};
/* several panels under one another behave as one */
export function joined(keys) {
  const list = keys.map(k => [k, PROPS[k]]); if (list.length === 1) return list[0][1];
  return { title: '', targets: p => { for (const [, d] of list) if (d.targets) { const t = d.targets(p); if (t) return t; } return null; }, build: p => { for (const [k, d] of list) p.group(d.title, () => d.build(p), { fold: 'fold.' + k }); }, leave: p => { for (const [, d] of list) d.leave?.(p); } };
}
export { limits, menu, ask, addMedia, probe, LIBRARY, fmtTime };
