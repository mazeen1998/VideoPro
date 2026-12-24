/* The split screen: choosing pictures and an arrangement, and changing one that is there */
import { ed, isMain } from '../core/editor.js';
import { clipDur, layout, changed, groupOf, laneKey, RATIOS, sizeFor } from '../core/project.js';
import { LAYOUTS, layoutsFor, partOf, fitCell, uncell, wholeZ, MOST } from '../core/cells.js';
import { clone, uid } from '../core/util.js';
import { pref } from '../core/store.js';
import { lib } from '../media/media.js';
import { el, btn, icon, slider, seg, select, toggle, toast } from './dom.js';

const FILES = 'video/*,image/*,.mkv,.mov,.webm', film = c => c.type === 'video' || c.type === 'image', st = { p: null, ids: [], fresh: false };
const pc = { fmt: v => Math.round(v * 100) + '%', parse: s => parseFloat(s) / 100 };
/* the clips of one split screen, and the parts they fill */
export const cellRows = g => [...ed.L.main, ...ed.L.items].filter(r => r.c.cell?.g === g);
const filled = rows => [...new Set(rows.map(r => r.c.cell.i))].sort((a, b) => a - b);
const seen = (t = ed.t) => { const L = ed.L, at = Math.min(t, ed.total - 1e-3), on = r => at >= r.start - 1e-4 && at < r.end - 1e-4 && film(r.c) && !ed.locked(r.c); return [...L.main.filter(on), ...L.items.filter(r => on(r) && groupOf(r.c) === 'v' && !ed.p.lanes[laneKey(r.c)]?.hide).sort((a, b) => (a.c.lane || 0) - (b.c.lane || 0))]; };
const groupNow = () => (ed.p && !st.fresh && ((ed.one?.c.cell || seen().find(r => r.c.cell)?.c.cell)?.g)) || null;

/* ---------- making and changing ---------- */
/* list: files, in the order of the parts. long: lasts as long as the longest video, and shorter ones begin again. hush: only the first one is heard */
export function makeSplit(list, id, { long = true, hush = false } = {}) {
  const p = ed.p, n = LAYOUTS.get(id).n, g = uid(), f = 1 / p.fps; list = list.slice(0, n);
  if (p.auto && !p.main.length) { const v = list.find(m => m.rec.fps); if (v) p.fps = [24, 25, 30, 50, 60].reduce((b, r) => (Math.abs(r - v.rec.fps) < Math.abs(b - v.rec.fps) ? r : b), 30); p.auto = false; }
  for (const m of list) if (!p.bin.includes(m.id)) p.bin.push(m.id);
  const clips = list.map(m => ed.clipOf(m)), lens = clips.filter(c => c.type === 'video').map(clipDur), D = lens.length ? (long ? Math.max : Math.min)(...lens) : Math.max(...clips.map(clipDur)); let heard = false;
  const rows = clips.map((c, i) => {
    c.cell = { g, id, i, gap: 0.012, out: 0, r: 0, z: 1, px: 0, py: 0, ...pref.get('split', {}) }; if (c.type !== 'video') { c.dur = D; return [c]; } if (hush) { if (heard) c.mute = true; else heard = !!list[i].rec.sound; }
    const d = clipDur(c), out = []; for (let t = 0; t < D - f / 2 && out.length < 60; t += d) { const q = out.length ? { ...clone(c), id: uid() } : c; if (t + d > D) q.out = q.in + (D - t); out.push(q); } return out;
  });
  const at = ed.cutIndex(); ed.rippled(q => { q.main.splice(at, 0, ...rows[0]); }); const t0 = ed.row(rows[0][0].id).start;
  for (const r of rows.slice(1)) { let t = t0, lane; for (const c of r) { ed.put(c, t, lane); lane = c.lane; t += clipDur(c); } }
  for (const c of rows.flat()) fitCell(p, c); changed(p); ed.seek(t0 + (at && ed.t < t0 ? f : 0)); ed.select(null); ed.commit('Split screen'); return g;
}
/* the clips that are on the screen take their places side by side, whatever their length */
export function arrangeSeen(id) { const rows = seen().slice(0, LAYOUTS.get(id).n), g = uid(); ed.edit('Split screen', p => { rows.forEach((r, i) => { delete r.c.crop; r.c.cell = { g, id, i, gap: 0.012, out: 0, r: 0, z: 1, px: 0, py: 0, ...pref.get('split', {}) }; r.c.rot = 0; fitCell(p, r.c); }); }); return g; }
/* another arrangement for the same pictures */
export function rearrange(g, id) { ed.edit('Another arrangement', p => { const rows = cellRows(g), I = filled(rows); for (const { c } of rows) { const { dx, dy, k, ...q } = c.cell; c.cell = { ...q, id, i: I.indexOf(q.i) }; fitCell(p, c); } }); }
const share = (g, v) => { for (const { c } of cellRows(g)) { c.cell = { ...c.cell, ...v }; fitCell(ed.p, c); } };
/* two pictures trade places */
export function trade(g, i, j) {
  const p = ed.p, R = cellRows(g), A = R.filter(r => r.c.cell.i === i), B = R.filter(r => r.c.cell.i === j), L = LAYOUTS.get(R[0].c.cell.id); if (i === j || !A.length) return;
  const a = A[0].c.cell, b = B[0]?.c.cell || {}, to = (r, i, q) => { r.c.cell = { ...r.c.cell, i, px: 0, py: 0, dx: q.dx || 0, dy: q.dy || 0, k: q.k || 1 }; }; for (const r of A) to(r, j, b); for (const r of B) to(r, i, a);
  if (L.small && B.length && !(i && j)) {                          // the big picture has to stay underneath the small ones
    const [low, high] = i ? [A, B] : [B, A], lane = low[0].c.lane;
    if (isMain(p, high[0].c.id)) { const at = p.main.indexOf(high[0].c), H = new Set(high.map(r => r.c)), W = new Set(low.map(r => r.c)); p.main = p.main.filter(c => !H.has(c)); p.items = p.items.filter(c => !W.has(c)); for (const c of W) { delete c.start; delete c.lane; } for (const r of high) { delete r.c.trans; r.c.start = r.start; r.c.lane = lane; } p.main.splice(at, 0, ...W); p.items.push(...H); }
    else { const l2 = high[0].c.lane; for (const r of low) r.c.lane = l2; for (const r of high) r.c.lane = lane; }
  }
  changed(p); for (const r of R) fitCell(p, r.c);
}
/* one more picture, for as long as the others */
async function another(p, g) {
  const go = async l => {
    const m = l[0], rows = cellRows(g); if (!m || !rows.length) return; const I = filled(rows), n = I.length + 1, a = Math.min(...rows.map(r => r.start)), b = Math.max(...rows.map(r => r.end)), id = layoutsFor(n)[0].id;
    ed.edit('Add to the split screen', q => { for (const { c } of rows) { c.cell = { ...c.cell, id, i: I.indexOf(c.cell.i) }; fitCell(q, c); } const shared = rows[0].c.cell; let t = a, lane; for (let k = 0; t < b - 0.5 / q.fps && k < 60; k++) { const c = ed.clipOf(m); c.cell = { ...shared, i: n - 1, z: 1, px: 0, py: 0 }; if (c.type === 'video') c.out = Math.min(c.out, c.in + b - t); else c.dur = b - t; ed.put(c, t, lane); lane = c.lane; t += clipDur(c); fitCell(q, c); } }); if (!p.gone) p.build();
  };
  p.env.act.import({ accept: FILES, what: 'visual', multiple: false, then: go });
}

/* ---------- pieces of the panels ---------- */
/* an arrangement as a small drawing. on: the part to point out */
function drawing(id, { on = -1, size = 46, tap } = {}) {
  const k = 480 / Math.max(ed.p.w, ed.p.h), w = Math.round(ed.p.w * k), h = Math.round(ed.p.h * k), L = LAYOUTS.get(id);
  return `<svg viewBox="0 0 ${w} ${h}" width="${Math.round(w * size / 480)}" height="${Math.round(h * size / 480)}" aria-hidden="true">${Array.from({ length: L.n }, (_, i) => { const [x, y, a, b] = partOf({ id, i, gap: 0.05 }, w, h); return `<rect x="${x}" y="${y}" width="${a}" height="${b}" rx="10" data-i="${i}" class="${(L.small && i ? 'over ' : '') + (i === on ? 'on' : '')}"/>${tap ? `<text x="${x + a / 2}" y="${y + b / 2}">${i + 1}</text>` : ''}`; }).join('')}</svg>`;
}
const choices = (n, get, pick) => { const box = el('div', { class: 'lays', role: 'group', 'aria-label': 'Arrangement' }, layoutsFor(n).map((l, i) => el('button', { type: 'button', 'data-id': l.id, 'aria-label': 'Arrangement ' + (i + 1), html: drawing(l.id), onclick: () => pick(l.id) }))); box.sync = () => { const v = get?.(); for (const b of box.children) { b.classList.toggle('on', b.dataset.id === v); b.setAttribute('aria-pressed', String(b.dataset.id === v)); } }; box.sync(); return box; };
/* what all the pictures of one split screen have in common */
function together(p, g) {
  const first = () => cellRows(g)[0]?.c.cell || {}, rows = cellRows(g), n = filled(rows).length, S = (label, k, max) => p.add(slider({ label, min: 0, max, step: 0.002, def: 0, ...pc, get: () => first()[k] || 0, set: v => { share(g, { [k]: v }); ed.touch(); }, done: () => { const { gap, out, r } = first(); pref.set('split', { gap, out, r }); ed.commit(label); } }));
  if (n > 1) p.add(choices(n, () => first().id, id => { rearrange(g, id); if (!p.gone) p.build(); })); else p.note('Only one picture is left in this split screen.');
  S('Space between', 'gap', 0.08); S('Space around', 'out', 0.12); S('Round corners', 'r', 1); p.buttons({ icon: 'drop', text: 'Background', cls: 'grow', on: () => { ed.select(cellRows(g).find(r => isMain(ed.p, r.c.id))?.c.id ?? null); p.env.act.prop('bg'); } }, n < MOST && { icon: 'plus', text: 'Add a picture', cls: 'grow', on: () => another(p, g) });
}

/* the panel in the library */
export function splitPanel(p) {
  if (st.p !== ed.p?.id) Object.assign(st, { p: ed.p?.id, ids: [], fresh: false }); const g = groupNow(), redo = () => requestAnimationFrame(() => { if (!p.gone) p.build(); }); let was = g; p.on(() => { if (groupNow() !== was) { was = groupNow(); redo(); } });
  if (g) { p.note(p.env.phone ? 'Drag a picture to move it inside its part, or onto another one to trade places. Two fingers make it bigger.' : 'Drag a picture to move it inside its part, or onto another one to trade places. Drag its corner to make it bigger.'); together(p, g); p.buttons({ icon: 'plus', text: 'New split screen', cls: 'grow', on: () => { st.fresh = true; ed.select(null); p.build(); } }); return; }
  st.ids = st.ids.filter(i => lib.get(i)); const files = (ed.p?.bin || []).map(i => lib.get(i)).filter(m => m && m.kind !== 'audio').reverse(), n = st.ids.length, now = seen(), done = () => { st.ids = []; st.fresh = false; if (!p.gone) p.build(); };
  p.on(() => { const s = (ed.p?.bin || []).length + '|' + seen().length + '|' + ed.p?.w + ed.p?.h; if (p.sig && s !== p.sig) redo(); p.sig = s; });
  p.note('Choose two to nine videos or photos, then an arrangement.'); p.add(btn({ icon: 'plus', text: 'Import videos and photos', cls: files.length ? 'wide' : 'wide main-soft', on: () => p.env.act.import({ accept: FILES, what: 'visual', then: l => { for (const m of l) if (!st.ids.includes(m.id) && st.ids.length < MOST) st.ids.push(m.id); if (!p.gone) p.build(); } }) }));
  if (files.length) p.at.append(el('div', { class: 'cards media picks' }, files.map(m => { const k = st.ids.indexOf(m.id); return el('button', { type: 'button', class: 'card file' + (k >= 0 ? ' on' : ''), title: m.name, 'aria-pressed': String(k >= 0), onclick: () => { if (k >= 0) st.ids.splice(k, 1); else if (n >= MOST) { toast(`Up to ${MOST} pictures fit in a split screen`); return; } else st.ids.push(m.id); p.build(); } }, el('span', { class: 'cv' }, m.rec.thumb ? el('img', { src: m.rec.thumb, alt: '', draggable: 'false' }) : icon('film'), k >= 0 && el('u', {}, String(k + 1))), el('em', {}, m.name)); })));
  if (n > 1 || now.length > 1) p.add(select({ label: 'Shape of the video', options: RATIOS.map(([r, , , hint]) => [r, `${r}  ${hint}`]).concat(RATIOS.some(([, a, b]) => Math.abs(ed.p.w / ed.p.h / (a / b) - 1) < 0.004) ? [] : [['', `${ed.p.w} × ${ed.p.h}`]]), get: () => RATIOS.find(([, a, b]) => Math.abs(ed.p.w / ed.p.h / (a / b) - 1) < 0.004)?.[0] || '', set: v => { const r = RATIOS.find(q => q[0] === v); if (r) { const [w, h] = sizeFor(r[1], r[2]); ed.setCanvas(w, h); p.build(); } } }));
  if (n > 1) {
    const list = st.ids.map(i => lib.get(i)), films = list.filter(m => m.kind === 'video'); p.add(choices(n, null, id => { makeSplit(list, id, { long: pref.get('splitLong', true), hush: pref.get('splitHush', false) }); done(); }));
    if (films.length > 1 && films.some(m => Math.abs(m.dur - films[0].dur) > 0.1)) { p.add(seg({ label: 'Length', options: [[true, 'Longest video'], [false, 'Shortest']], get: () => pref.get('splitLong', true), set: v => pref.set('splitLong', v) })); p.note('With the longest, shorter videos start again when they end.'); }
    if (films.filter(m => m.rec.sound).length > 1) p.add(toggle({ label: 'Hear only the first video', get: () => pref.get('splitHush', false), set: v => pref.set('splitHush', v) }));
  } else if (n === 1) p.note('Choose at least one more.');
  if (!n && now.length > 1 && now.length <= MOST && !now.some(r => r.c.cell)) p.group(`Or arrange the ${now.length} pictures that are on the screen now`, () => p.add(choices(now.length, null, id => { arrangeSeen(id); done(); })));
}

splitPanel.leave = () => { st.fresh = false; };

/* the panel for one picture in a split screen */
export const cellPanel = {
  title: 'Split screen', icon: 'layouts', when: c => !!c.cell, targets: p => { const q = p.c?.cell; return q && ed.sel.size <= 1 ? cellRows(q.g).filter(r => r.c.cell.i === q.i) : null; },
  build(p) {
    const q = p.c.cell, g = q.g, move = (k, sign) => [c => c.cell?.[k] ?? (k === 'z' ? 1 : 0), (c, v) => { if (c.cell) { c.cell = { ...c.cell, [k]: v }; fitCell(ed.p, c); } }], now = (label, fn) => p.now(label, c => { fn(c); fitCell(ed.p, c); });
    const map = el('div', { class: 'cellmap', html: drawing(q.id, { on: q.i, size: 116, tap: true }) }); map.addEventListener('click', e => { const i = e.target.dataset?.i; if (i !== undefined && +i !== p.c?.cell?.i) { trade(g, p.c.cell.i, +i); ed.commit('Trade places'); if (!p.gone) p.build(); } }); p.row(map, el('p', { class: 'note' }, 'Tap another part to trade places with it.')); let sig = q.id + q.i; p.on(() => { const c = p.c?.cell; if (c && c.id + c.i !== sig) { sig = c.id + c.i; map.innerHTML = drawing(c.id, { on: c.i, size: 116, tap: true }); } });
    p.slide('Size in its part', ...move('z'), { min: 0.1, max: 6, log: true, step: 0.01, def: 1, ...pc }); p.slide('Across', ...move('px'), { min: -1, max: 1, step: 0.01, def: 0 }); p.slide('Up and down', ...move('py'), { min: -1, max: 1, step: 0.01, def: 0 });
    p.row(el('div', { class: 'icons' }, btn({ icon: 'fliph', tip: 'Mirror', on: () => now('Mirror', c => { c.flipX = !c.flipX; }) }), btn({ icon: 'flipv', tip: 'Turn upside down', on: () => now('Flip', c => { c.flipY = !c.flipY; }) }), btn({ icon: 'rotate', tip: 'Turn a quarter', on: () => now('Rotate', c => { c.rot = (c.rot || 0) + 90; }) }), btn({ text: 'Whole', tip: 'Show the whole picture', on: () => now('Whole picture', c => { c.cell = { ...c.cell, z: wholeZ(ed.p, c), px: 0, py: 0 }; }) }), btn({ text: 'Fill', tip: 'Fill the part', on: () => now('Fill the part', c => { c.cell = { ...c.cell, z: 1, px: 0, py: 0 }; }) })));
    if (p.env.phone) p.group('All pictures together', () => together(p, g)); else p.buttons({ icon: 'layouts', text: 'Arrangement, space and corners', cls: 'grow', on: () => p.env.act.library('split') }); p.buttons({ icon: 'x', text: 'Take this one out', tip: 'It becomes an ordinary clip again', cls: 'grow', on: () => { p.now('Take out of the split screen', c => { uncell(c); Object.assign(c, { rot: 0, scale: isMain(ed.p, c.id) ? 1 : 0.5 }); if (isMain(ed.p, c.id)) Object.assign(c, { x: 0, y: 0 }); }); p.env.act.prop('pose'); } });
  }
};
export { layout };
