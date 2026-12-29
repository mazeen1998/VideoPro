/* Everything that can be done to a project, with undo. The screens change a project only through here. */
import { Emitter, clone, uid, clamp, debounce, lerp } from './util.js';
import * as store from './store.js';
import { layout, changed, clipDur, srcAt, localAt, setEnds, groupOf, freeLane, packLanes, frameT, newClip, newProject, keyed, volumeAt, POSE_KEYS, TIMED, VISUAL, LAYERFX, sizeFor, RATIOS, laneKey, mediaIds } from './project.js';
import { lib, loadMedia, addMedia, still } from '../media/media.js';
import { loadRuns, steadyOf } from '../media/steady.js';

const { pref } = store, STEPS = 160;

/* how much of the file a clip may use */
export function limits(c) { if (c.rev) return [c.rev.a, c.rev.b]; const m = lib.get(c.media); return [0, m ? Math.max(m.dur, 0.05) : c.out]; }
export const isMain = (p, id) => p.main.some(c => c.id === id);
const HALF = { inOut: ['in', 'out'], in: ['in', 'linear'], out: ['linear', 'out'] };

/* the keys between two moments, counted from the first; a key is added at a cut that falls between two keys */
function cutKeys(K, from, to, at) {
  const near = (a, b) => Math.abs(a - b) < 1e-3, inside = K.filter(k => k.t >= from - 1e-3 && k.t <= to + 1e-3).map(k => ({ ...k, t: Math.max(0, k.t - from) }));
  const before = K.filter(k => k.t < from - 1e-3).pop(), after = K.find(k => k.t > to + 1e-3);
  if (before && !(inside[0] && near(inside[0].t, 0))) inside.unshift({ ...at(from), t: 0, e: (HALF[before.e || 'inOut'] || [])[1] || before.e });
  if (after && !(inside.length && near(inside[inside.length - 1].t, to - from))) { const l = inside[inside.length - 1]; if (l && l.e !== undefined) l.e = (HALF[l.e || 'inOut'] || [])[0] || l.e; inside.push({ ...at(to), t: to - from, e: 'inOut' }); }
  return inside;
}
const poseKey = (c, t) => { const v = keyed(c, t), o = {}; for (const n of POSE_KEYS) { const x = v[n] ?? c[n]; if (x !== undefined) o[n] = x; } return o; };
/* keeps only the part of a clip's inside timing between two moments of its own time */
function window_(c, old, a, b) {
  if (old.kf) c.kf = cutKeys(old.kf, a, b, t => poseKey(old, t));
  if (old.vk) c.vk = cutKeys(old.vk, a, b, t => ({ v: volumeAt({ vk: old.vk }, t, 1e9) })).map(({ t, v }) => ({ t, v }));
  if (old.path) c.path = { ...old.path, t0: old.path.t0 - a };
  if (old.words && a) c.words = old.words.map(w => ({ ...w, t: w.t - a }));
}
/* moves one end of a clip on project p. t is the wanted place on the timeline. main: on the main track, where the
   start is fixed by the clips before it. Gives back how much was cut from the beginning. */
export function trimClip(p, r, side, t, main) {
  const c = r.c, old = clone(c), f = 1 / p.fps, lim = TIMED.has(c.type) ? limits(c) : null;
  if (side === 'l') {
    let lt = Math.min(t - r.start, r.dur - f);
    if (!main) lt = Math.max(lt, -r.start);
    if (lim) { let s = srcAt(c, lt); s = c.rev ? Math.min(s, lim[1]) : Math.max(s, lim[0]); lt = localAt(c, s); c.rev ? setEnds(c, c.in, s) : setEnds(c, s, c.out); }
    else { c.dur = r.dur - lt; if (lib.get(c.media)?.kind === 'anim') c.off = (c.off || 0) + lt; }
    if (!main) c.start = Math.max(0, c.start + lt);
    window_(c, old, lt, Infinity);
    return lt;
  }
  const lt = Math.max(f, t - r.start);
  if (lim) { let s = srcAt(c, lt); s = c.rev ? Math.max(s, lim[0]) : Math.min(s, lim[1]); c.rev ? setEnds(c, s, c.out) : setEnds(c, c.in, s); } else c.dur = lt;
  return 0;
}

import { fitCell, fitCells, uncell, regroup } from './cells.js';
const LOOK = ['filter', 'adj', 'hsl', 'curves', 'lut', 'fx', 'style', 'blend', 'mask', 'key', 'aIn', 'aOut', 'aLoop'];
export class Editor extends Emitter {
  constructor() {
    super();
    this.p = null; this.sel = new Set(); this.t = 0; this.past = []; this.future = [];
    this.save = debounce(() => this.saveNow(), 900);
  }

  /* ---------- opening and saving ---------- */
  async open(p) {
    if (!p.bin) p.bin = [];
    await loadMedia(mediaIds(p)); await Promise.all([...p.main, ...p.items].filter(c => c.steady).map(c => loadRuns(c.media)));
    this.p = p; this.sel.clear(); this.t = 0; this.past = []; this.future = []; changed(p); this.now = JSON.stringify(p); this.cover = p.cover;
    this.emit('open'); this.emit('select'); this.emit('change'); this.emit('history');
  }
  /* the time and the cover go on the copy: on the project itself they would look like a change that can be undone. Gives back whether it worked */
  async saveNow() {
    const p = this.p, now = this.now; if (!p) return true; const q = { ...clone(p), updated: Date.now() }; if (this.cover) q.cover = this.cover;
    try { await store.put('projects', p.id, q); this.failed = false; if (this.now === now) this.saved = true; this.emit('saved'); return true; } catch (e) { this.failed = true; this.emit('savefail', e); return false; }
  }
  /* moving pictures and short sounds are kept whole in memory, so they go with the project */
  close() { this.save.flush(); this.p = null; this.failed = false; this.sel.clear(); for (const m of lib.values()) m.moving?.then(a => a?.frames.forEach(f => f.close?.()), () => {}); lib.clear(); }

  /* ---------- undo ---------- */
  touch() { changed(this.p); this.emit('change', 'live'); }
  commit(label = 'Change') {
    const p = this.p; packLanes(p); changed(p);
    const s = JSON.stringify(p);
    if (s !== this.now) { this.past.push({ s: this.now, label }); if (this.past.length > STEPS) this.past.shift(); this.future = []; this.now = s; this.saved = false; this.save(); this.emit('history'); }
    this.prune(); this.emit('change');
  }
  /* a change that is saved but isn't a step to undo: the name, or files that were brought in */
  quietly(fn) { fn(this.p); changed(this.p); this.now = JSON.stringify(this.p); this.saved = false; this.save(); this.emit('change'); }
  edit(label, fn) { const r = fn(this.p); this.commit(label); return r; }
  prune() { const L = layout(this.p); let cut = false; for (const id of this.sel) if (!L.byId.has(id)) { this.sel.delete(id); cut = true; } if (this.t > L.total) this.seek(L.total); if (cut) this.emit('select'); }
  /* files that were imported stay in the project whatever is undone. 'step' tells the panels that a clip may now have other parts than they show */
  step(from, to) { const e = from.pop(); if (!e) return null; to.push({ s: this.now, label: e.label }); const { bin, name } = this.p; this.p = JSON.parse(e.s); this.p.bin = [...new Set([...bin, ...this.p.bin])]; this.p.name = name; this.now = JSON.stringify(this.p); changed(this.p); this.saved = false; this.save(); this.prune(); this.emit('change'); this.emit('history'); this.emit('step'); return e.label; }
  undo() { return this.step(this.past, this.future); }
  redo() { return this.step(this.future, this.past); }
  /* a drag: every move starts again from how things were, so nothing adds up */
  begin() {
    const base = JSON.stringify(this.p); this.dragging = true;
    return { apply: fn => { this.p = JSON.parse(base); changed(this.p); const r = fn(this.p); changed(this.p); this.emit('change', 'live'); return r; }, end: label => { this.dragging = false; this.commit(label); }, cancel: () => { this.dragging = false; this.p = JSON.parse(base); changed(this.p); this.emit('change'); } };
  }

  /* ---------- where we are ---------- */
  get L() { return layout(this.p); }
  get total() { return this.p ? this.L.total : 0; }
  row(id) { return this.L.byId.get(id); }
  clip(id) { return this.row(id)?.c || null; }
  seek(t, how) { this.t = clamp(how === 'raw' ? t : frameT(this.p, t), 0, this.total); this.emit('time', how); }
  select(ids, add) {
    const list = ids == null ? [] : Array.isArray(ids) ? ids : [ids];
    if (add) for (const i of list) this.sel.has(i) ? this.sel.delete(i) : this.sel.add(i);
    else { if (list.length === this.sel.size && list.every(i => this.sel.has(i))) return; this.sel = new Set(list); }
    this.emit('select');
  }
  /* the one clip the panels work on */
  get one() { const L = this.L; for (const id of this.sel) { const r = L.byId.get(id); if (r) return r; } return null; }
  get chosen() { const L = this.L; return [...this.sel].map(i => L.byId.get(i)).filter(Boolean); }
  mainRow(t = this.t) { const m = this.L.main; return m.find(r => t < r.end - 1e-4) || m[m.length - 1] || null; }
  local(r) { return clamp(this.t - r.start, 0, r.dur); }
  locked(c) { const k = isMain(this.p, c.id) ? 'main' : laneKey(c); return !!this.p.lanes[k]?.lock; }

  /* ---------- keeping things attached ---------- */
  /* Overlays, text and short sounds belong to the main clip under their beginning, and follow it when clips before it
     get longer, shorter or move. Long music stays where it is. */
  rippled(fn) {
    const p = this.p, notes = [];
    if (p.ripple) { const L = layout(p); for (const r of L.items) { if (p.lanes[laneKey(r.c)]?.lock) continue; const m = L.main.find(x => r.start >= x.start - 1e-4 && r.start < x.end - 1e-4); if (m && (groupOf(r.c) === 'v' || r.end <= m.end + 1.5)) notes.push([r.c, m.c.id, srcAt(m.c, r.start - m.start)]); } }
    const out = fn(p); changed(p);
    const N = layout(p);
    for (const [c, id, src] of notes) { const m = N.byId.get(id); if (m && N.main.includes(m)) c.start = Math.max(0, frameT(p, m.start + clamp(localAt(m.c, src), 0, Math.max(0, m.dur - 1 / p.fps)))); }
    if (notes.length) this.untangle();
    changed(p);
    return out;
  }
  /* two things can't be in one place: later ones move to a lane of their own */
  untangle(first = new Set()) {
    const p = this.p, done = [];
    for (const i of [...p.items].sort((a, b) => (first.has(b.id) - first.has(a.id)) || (a.lane || 0) - (b.lane || 0) || a.start - b.start)) {
      const g = groupOf(i), d = clipDur(i), hit = lane => done.some(o => groupOf(o) === g && (o.lane || 0) === lane && o.start < i.start + d - 1e-4 && o.start + clipDur(o) > i.start + 1e-4);
      let lane = i.lane || 0; while (hit(lane)) lane++;
      i.lane = lane; done.push(i);
    }
  }

  /* ---------- adding ---------- */
  clipOf(m) {
    const f = this.p.fps, whole = d => Math.max(1, Math.floor(d * f + 1e-3)) / f;
    if (m.kind === 'video') return newClip('video', { media: m.id, in: 0, out: whole(m.video ? Math.min(m.dur, m.video.end) : m.dur), ...(m.rec.flip ? { flipX: true } : {}) });
    if (m.kind === 'audio') return newClip('audio', { media: m.id, in: 0, out: m.dur });
    return newClip('image', { media: m.id, dur: m.kind === 'anim' ? Math.max(3, whole(m.dur)) : pref.get('photo', 3) });
  }
  /* the canvas takes the shape and rate of the first clip, unless a shape was chosen */
  fitCanvas(m) {
    const p = this.p; if (!p.auto || p.main.length || m.kind === 'audio') return;
    const { w, h } = m.rec, a = w / h, r = RATIOS.find(([, x, y]) => Math.abs(a / (x / y) - 1) < 0.03);
    [p.w, p.h] = r ? sizeFor(r[1], r[2]) : sizeFor(Math.min(3, Math.max(1 / 3, a)), 1);
    if (m.rec.fps) p.fps = [24, 25, 30, 50, 60].reduce((b, f) => (Math.abs(f - m.rec.fps) < Math.abs(b - m.rec.fps) ? f : b), 30);
    p.auto = false;
  }
  cutIndex(t = this.t) { let i = 0; for (const r of this.L.main) if (t > r.start + r.dur / 2 - 1e-6) i = r.i + 1; return i; }
  /* the lowest lane that is above everything else at that time */
  topLane(start, dur) { const L = this.L; let top = -1; for (const r of L.items) if (groupOf(r.c) === 'v' && r.start < start + dur - 1e-4 && r.end > start + 1e-4) top = Math.max(top, r.c.lane || 0); return freeLane(this.p, 'v', start, dur, null, top + 1); }
  put(c, start = this.t, lane) {
    const p = this.p, d = clipDur(c); c.start = Math.max(0, frameT(p, start));
    c.lane = lane ?? (groupOf(c) === 'v' ? this.topLane(c.start, d) : freeLane(p, 'a', c.start, d));
    p.items.push(c); changed(p); return c;
  }
  addItem(c, label = 'Add', start) { this.put(c, start); this.select(c.id); this.commit(label); return c; }
  /* files onto the timeline. how: 'main', 'over' or 'auto' (sound goes to a sound lane, the rest to the main track) */
  place(list, { how = 'auto', at = this.t, index, lane } = {}) {
    const p = this.p, made = []; let i = index ?? this.cutIndex(at), t = at, first = null;
    this.rippled(() => {
      for (const m of list) {
        if (!p.bin.includes(m.id)) p.bin.push(m.id);
        const c = this.clipOf(m);
        if (m.kind === 'audio') { this.put(c, t, lane !== undefined && this.isFree('a', lane, t, clipDur(c)) ? lane : undefined); t += clipDur(c); }
        else if (how === 'over') { c.scale = 0.5; this.put(c, t, lane !== undefined && this.isFree('v', lane, t, clipDur(c)) ? lane : undefined); t += clipDur(c); }
        else { this.fitCanvas(m); p.main.splice(i++, 0, c); first = first || c; }
        made.push(c);
      }
    });
    this.select(made.length === 1 ? made[0].id : null); this.commit(made.length > 1 ? `Add ${made.length} clips` : 'Add ' + (made[0]?.type || 'clip'));
    if (first) this.seek(this.row(first.id).start);
    return made;
  }
  isFree(g, lane, start, dur, skip) { return !this.p.lanes[g + lane]?.lock && !this.p.items.some(i => i.id !== skip && !(skip instanceof Set && skip.has(i.id)) && groupOf(i) === g && (i.lane || 0) === lane && i.start < start + dur - 1e-4 && i.start + clipDur(i) > start + 1e-4); }

  /* ---------- cutting ---------- */
  /* cuts a clip in two; gives back the second part */
  halve(p, r, t) {
    const c = r.c, lt = t - r.start, f = 0.5 / p.fps; if (lt < f || r.dur - lt < f) return null;
    const old = clone(c), b = clone(c); b.id = uid();
    if (TIMED.has(c.type)) { const s = srcAt(old, lt); if (c.rev) { setEnds(c, s, old.out); setEnds(b, old.in, s); } else { setEnds(c, old.in, s); setEnds(b, s, old.out); } }
    else { c.dur = lt; b.dur = r.dur - lt; if (lib.get(c.media)?.kind === 'anim') b.off = (c.off || 0) + lt; }
    window_(c, old, 0, lt); window_(b, old, lt, Infinity);
    if (c.text && old.words) { const ws = c.text.match(/\S+\s*/g) || [], k = old.words.findIndex(w => w.t >= lt - 0.05); if (k > 0 && ws.length === old.words.length) { c.text = ws.slice(0, k).join('').trim(); c.words = old.words.slice(0, k); b.text = ws.slice(k).join('').trim(); b.words = old.words.slice(k).map(w => ({ ...w, t: Math.max(0, w.t - lt) })); } }
    delete c.aOut; delete b.aIn; delete c.trans; if (c.fadeOut) c.fadeOut = 0; if (b.fadeIn) b.fadeIn = 0;
    const i = p.main.indexOf(c); if (i >= 0) p.main.splice(i + 1, 0, b); else { b.start = t; p.items.splice(p.items.indexOf(c) + 1, 0, b); }
    changed(p); return b;
  }
  split(t = this.t, all = false) {
    const under = r => t > r.start + 0.4 / this.p.fps && t < r.end - 0.4 / this.p.fps && !this.locked(r.c);
    let rows = all ? [...this.L.main, ...this.L.items].filter(under) : this.chosen.filter(under);
    if (!rows.length && !all) { const m = this.L.main.find(under); if (m) rows = [m]; }
    if (!rows.length) return null;
    const made = rows.map(r => this.halve(this.p, r, t)).filter(Boolean);
    this.sel = new Set(made.slice(0, all ? 0 : undefined).map(c => c.id)); this.emit('select'); this.commit('Split'); return made;
  }
  /* removes everything on one side of the playhead from a clip */
  trimHere(side) {
    const r = this.chosen.find(x => this.t > x.start && this.t < x.end) || this.L.main.find(x => this.t > x.start + 1e-4 && this.t < x.end - 1e-4); if (!r || this.locked(r.c)) return;
    const main = isMain(this.p, r.c.id), at = r.start; this.rippled(p => trimClip(p, r, side, this.t, main));
    if (side === 'l' && main) this.seek(at); this.commit('Trim');
  }
  remove(ids = [...this.sel]) {
    const s = new Set(ids.filter(i => { const c = this.clip(i); return c && !this.locked(c); })); if (!s.size) return;
    this.rippled(p => { p.main.forEach((c, i) => { if (s.has(c.id) && i && !s.has(p.main[i - 1].id)) delete p.main[i - 1].trans; }); p.main = p.main.filter(c => !s.has(c.id)); p.items = p.items.filter(c => !s.has(c.id)); });
    this.commit(s.size > 1 ? `Delete ${s.size} clips` : 'Delete');
  }
  duplicate() {
    const made = [];
    for (const r of this.chosen) { const c = clone(r.c), i = this.p.main.indexOf(r.c); c.id = uid(); if (i >= 0) { delete c.trans; this.rippled(p => p.main.splice(i + 1, 0, c)); } else { const lane = this.isFree(groupOf(c), c.lane || 0, r.end, r.dur) ? c.lane || 0 : undefined; this.put(c, r.end, lane); } made.push(c.id); }
    const cells = made.map(i => this.clip(i)).filter(c => c.cell); if (new Set(cells.map(c => c.cell.i)).size > 1) regroup(cells);
    if (made.length) { this.select(made); this.commit('Duplicate'); }
  }
  copy() { const L = this.L, rows = this.chosen; if (!rows.length) return 0; const t0 = Math.min(...rows.map(r => r.start)); pref.set('clipboard', rows.map(r => ({ c: r.c, main: L.main.includes(r), at: r.start - t0 }))); return rows.length; }
  async paste() {
    const list = pref.get('clipboard', []); if (!list.length) return 0;
    const all = list.map(x => x.c); await loadMedia(mediaIds({ main: all, items: [] })); await Promise.all(all.filter(c => c.steady).map(c => loadRuns(c.media))); if (!this.p) return 0;
    const made = [], copies = list.map(x => ({ ...clone(x.c), id: uid() })); let i = this.cutIndex(); regroup(copies);
    this.rippled(p => { copies.forEach((c, k) => { if (c.media && !p.bin.includes(c.media)) p.bin.push(c.media); if (list[k].main) p.main.splice(i++, 0, c); }); });
    copies.forEach((c, k) => { if (!list[k].main) { this.put(c, this.t + list[k].at); made.push(c.id); } }); fitCells(this.p);
    this.select(made); this.commit('Paste'); return list.length;
  }
  copyLook() { const r = this.one; if (!r) return; const o = {}; for (const k of LOOK) if (r.c[k] !== undefined) o[k] = r.c[k]; if (r.c.tx) o.tx = r.c.tx; pref.set('look', o); }
  pasteLook(ids = [...this.sel]) { const o = pref.get('look', null); if (!o) return false; this.edit('Paste look', () => { for (const id of ids) { const c = this.clip(id); if (!c || c.type === 'audio') continue; for (const k of LOOK) if (o[k] !== undefined) c[k] = clone(o[k]); else delete c[k]; if (VISUAL.has(c.type)) c.blend = c.blend || 'normal'; if (o.tx && c.tx) c.tx = clone(o.tx); } }); return true; }

  /* ---------- moving ---------- */
  reorder(id, to) { this.rippled(p => { const i = p.main.findIndex(c => c.id === id); const [c] = p.main.splice(i, 1); p.main.splice(to > i ? to - 1 : to, 0, c); }); }
  toOver(id) { const r = this.row(id); if (!r || !isMain(this.p, id)) return; if (this.p.main.length < 2) return 'last'; this.rippled(p => { p.main = p.main.filter(c => c !== r.c); }); delete r.c.trans; this.put(r.c, r.start); this.commit('Move to overlay'); }
  toMain(id) { const r = this.row(id); if (!r || isMain(this.p, id) || !r.c.media || r.c.type === 'audio') return; const c = r.c, i = this.cutIndex(r.start); this.rippled(p => { p.items = p.items.filter(x => x !== c); delete c.start; delete c.lane; delete c.path; if (c.cell) uncell(c); Object.assign(c, { x: 0, y: 0, scale: 1, rot: 0 }); delete c.kf; p.main.splice(i, 0, c); }); this.commit('Move to main track'); }
  lane(id, by) { const c = this.clip(id); if (!c || isMain(this.p, id)) return; const g = groupOf(c), l = Math.max(0, (c.lane || 0) + by), d = clipDur(c); if (l === (c.lane || 0)) return; for (const o of this.p.items) if (o !== c && groupOf(o) === g && (o.lane || 0) === l && o.start < c.start + d - 1e-4 && o.start + clipDur(o) > c.start + 1e-4) o.lane = c.lane || 0; c.lane = l; this.untangle(new Set([id])); this.commit(by > 0 ? 'Bring forward' : 'Send back'); }

  /* ---------- speed ---------- */
  /* keeps keys on the same pictures while fn changes how fast the clip runs */
  retime(c, fn) {
    const K = c.kf?.map(k => srcAt(c, k.t)), V = c.vk?.map(k => srcAt(c, k.t)), P = c.path && [srcAt(c, c.path.t0), srcAt(c, c.path.t0 + c.path.dt)];
    this.rippled(() => { fn(c); if (K) c.kf.forEach((k, i) => { k.t = localAt(c, K[i]); }); if (V) c.vk.forEach((k, i) => { k.t = localAt(c, V[i]); }); if (P) { c.path.t0 = localAt(c, P[0]); c.path.dt = Math.max(1e-3, localAt(c, P[1]) - c.path.t0); } });
    if (!isMain(this.p, c.id)) { this.untangle(new Set([c.id])); changed(this.p); }
  }

  /* ---------- pose and keys ---------- */
  keyNear(c, lt) { return c.kf?.find(k => Math.abs(k.t - lt) < 0.55 / this.p.fps); }
  /* sets position, size and so on. With keys on the clip, the change is remembered at this moment. */
  pose(r, vals) {
    const c = r.c; if (!c.kf?.length) { Object.assign(c, vals); return; }
    const lt = this.local(r); let k = this.keyNear(c, lt);
    if (!k) { k = { ...poseKey(c, lt), t: lt, e: 'inOut' }; c.kf.push(k); c.kf.sort((a, b) => a.t - b.t); }
    Object.assign(k, vals);
  }
  toggleKey(r = this.one) {
    if (!r || r.c.type === 'audio') return; const c = r.c, lt = this.local(r), k = this.keyNear(c, lt);
    if (k) { c.kf = c.kf.filter(x => x !== k); if (!c.kf.length) { const { t, e, ...v } = k; Object.assign(c, v); delete c.kf; } }
    else { const v = poseKey(c, lt); if (LAYERFX.has(c.type) && v.k === undefined) v.k = 1; (c.kf = c.kf || []).push({ ...v, t: lt, e: 'inOut' }); c.kf.sort((a, b) => a.t - b.t); }
    this.commit(k ? 'Remove keyframe' : 'Add keyframe');
  }
  /* the times of every key on a clip, for jumping between them */
  hop(dir) {
    const r = this.one, T = new Set([0, this.total]);
    if (r) { T.add(r.start); T.add(r.end); for (const k of [...(r.c.kf || []), ...(r.c.vk || [])]) T.add(r.start + k.t); } else for (const m of this.L.main) T.add(m.start);
    for (const m of this.p.markers) T.add(m.t);
    const s = [...T].sort((a, b) => a - b), e = 0.6 / this.p.fps, n = dir > 0 ? s.find(x => x > this.t + e) : s.reverse().find(x => x < this.t - e); if (n !== undefined) this.seek(n);
  }
  mark() { const p = this.p, i = p.markers.findIndex(m => Math.abs(m.t - this.t) < 0.6 / p.fps); if (i >= 0) p.markers.splice(i, 1); else { p.markers.push({ t: this.t }); p.markers.sort((a, b) => a.t - b.t); } this.commit(i >= 0 ? 'Remove marker' : 'Add marker'); }

  /* ---------- bigger jobs ---------- */
  async freeze(secs = 3) {
    const r = this.chosen.find(x => x.c.type === 'video' && this.t >= x.start && this.t < x.end) || this.mainRow(); if (!r || r.c.type !== 'video') return false;
    const c = r.c, t = this.t, m = lib.get(c.media), cv = await still(m, srcAt(c, t - r.start) + (c.rev ? -0.5 / (m.rec.fps || 30) : 1e-4), Math.min(2160, m.rec.h), c.steady ? us => steadyOf({ ...c, rev: null }, us) : null); if (!cv) return false;
    const blob = await new Promise(q => cv.toBlob(q, 'image/jpeg', 0.95)), { probe } = await import('../media/media.js'), f = await addMedia(await probe(new File([blob], 'Freeze frame.jpg', { type: 'image/jpeg' })));
    const now = this.row(c.id); if (!now) return false;
    const img = newClip('image', { media: f.id, dur: secs }); for (const k of ['x', 'y', 'scale', 'rot', 'op', 'blend', 'flipX', 'flipY', 'crop', 'fit', 'bg', 'filter', 'adj', 'hsl', 'curves', 'lut', 'mask', 'style', 'cell']) if (c[k] !== undefined) img[k] = clone(c[k]);
    Object.assign(img, poseKey(c, t - now.start)); if (img.cell) fitCell(this.p, img);
    if (!this.p.bin.includes(f.id)) this.p.bin.push(f.id);
    if (isMain(this.p, c.id)) this.rippled(p => { const b = this.halve(p, now, t), i = p.main.indexOf(c); p.main.splice(b || t > now.start + now.dur / 2 ? i + 1 : i, 0, img); }); else this.put(img, t);
    this.select(img.id); this.commit('Freeze frame'); return true;
  }
  detach(r = this.one) {
    const c = r?.c; if (!c || c.type !== 'video' || !lib.get(c.media)?.rec.sound) return null;
    const a = newClip('audio', { media: c.media, in: c.in, out: c.out, vol: c.vol ?? 1 }); for (const k of ['speed', 'curve', 'cr', 'pitch', 'pan', 'vk', 'fadeIn', 'fadeOut', 'voice', 'dn', 'eq', 'rev']) if (c[k] !== undefined) a[k] = clone(c[k]);
    c.mute = true; this.put(a, r.start); this.select(a.id); this.commit('Detach sound'); return a;
  }
  /* the same sound again and again, without a gap, until the video ends */
  repeat(r = this.one) {
    const p = this.p, end = this.L.mainEnd, c = r?.c; if (!c || c.type !== 'audio' || r.dur < 0.1 || r.end > end - 0.05 || this.locked(c)) return 0;
    const lane = this.isFree('a', c.lane || 0, r.end, end - r.end) ? c.lane || 0 : freeLane(p, 'a', r.end, end - r.end), out = c.fadeOut || 1; let t = r.end, n = 0, last = c; c.fadeOut = 0;
    for (; t < end - 0.02 && n < 500; n++, t += r.dur) { last = clone(c); last.id = uid(); last.fadeIn = 0; this.put(last, t, lane); last.start = t; }
    changed(p); const rest = this.halve(p, layout(p).byId.get(last.id), end); if (rest) p.items.splice(p.items.indexOf(rest), 1);
    last.fadeOut = Math.min(out, clipDur(last)); changed(p); this.commit('Repeat the sound'); return n;
  }
  /* swaps the file of a clip and keeps its place, look and length */
  swap(id, m) {
    const c = this.clip(id), p = this.p; if (!c) return; const d = clipDur(c); if (!p.bin.includes(m.id)) p.bin.push(m.id);
    this.rippled(() => {
      if (!lib.get(c.media)?.rec.flip !== !m.rec.flip) c.flipX = !c.flipX;
      const still_ = m.kind === 'image' || m.kind === 'anim';
      delete c.rev; delete c.off; delete c.path; delete c.steady; if (c.cut && still_ === false) c.cut = { ...c.cut };
      if (still_) { c.type = 'image'; c.dur = d; for (const k of ['in', 'out', 'speed', 'curve', 'cr']) delete c[k]; }
      else { const v = c.type === 'audio' ? 1 : averageOf(c); c.type = m.kind === 'audio' ? 'audio' : 'video'; delete c.dur; c.in = 0; c.speed = v; delete c.curve; delete c.cr; c.out = Math.min(m.dur, d * v); if (c.vol === undefined) c.vol = 1; if (c.pitch === undefined) c.pitch = true; }
      c.media = m.id; if (c.cell) fitCell(p, c);
    });
    this.commit('Replace'); this.emit('step');
  }
  setCanvas(w, h, label = 'Change shape') { this.p.w = w; this.p.h = h; this.p.auto = false; fitCells(this.p); this.commit(label); }
  /* Takes stretches out of clips and closes the gaps. list: [{ id, cuts }], the cuts in seconds of the file. Text, effects
     and overlays keep to their place in the video, and get shorter by what was taken out under them. */
  cutOut(list, label = 'Cut out the pauses') {
    const p = this.p, f = 1 / p.fps, L0 = layout(p), old = L0.main.map(r => ({ id: r.c.id, start: r.start, end: r.end, c: clone(r.c) })), end0 = L0.mainEnd, parts = new Map(), owner = new Map(); let n = 0;
    const tied = p.ripple ? L0.items.filter(r => !p.lanes[laneKey(r.c)]?.lock && old.some(m => r.start >= m.start - 1e-4 && r.start < m.end - 1e-4 && (groupOf(r.c) === 'v' || r.end <= m.end + 1.5))).map(({ c, start, end }) => ({ c, start, end })) : [];
    for (const { id, cuts } of list) {
      const r0 = layout(p).byId.get(id); if (!r0 || this.locked(r0.c)) continue; const c0 = clone(r0.c), main = isMain(p, id), whole = v => Math.round((r0.start + v) * p.fps) / p.fps - r0.start, all = main ? p.main : p.items, made = []; let head = r0.c;
      const T = cuts.map(([a, b]) => [localAt(c0, a), localAt(c0, b)].sort((x, y) => x - y)).map(([a, b]) => [a < f * 0.6 ? 0 : whole(a), b > r0.dur - f * 0.6 ? r0.dur : whole(b)]).filter(([a, b]) => b - a > f * 0.6 && b - a < r0.dur - f * 0.6).sort((x, y) => y[0] - x[0]);
      for (const [a, b] of T) {                                   // from the last to the first, so what comes before stays where it is
        const cut = t => this.halve(p, layout(p).byId.get(head.id), r0.start + t), rest = b < r0.dur - 1e-6 && (made.length ? b < localAt(c0, c0.rev ? head.in : head.out) - 1e-6 : true) ? cut(b) : null, gone = a > 0 ? cut(a) : head; if (!gone || (!rest && gone === head)) continue;
        all.splice(all.indexOf(gone), 1); if (rest) { if (gone === head) { rest.id = id; head = rest; } else made.unshift(rest); } if (!main) for (const q of new Set([rest, ...made])) if (q) q.start -= b - a; n++; changed(p);
      }
      parts.set(id, [head, ...made]);
    }
    if (!n) return 0; changed(p); const N = layout(p), own = m => parts.get(m.id) || [N.byId.get(m.id)?.c]; for (const m of old) for (const c of own(m)) if (c) owner.set(c.id, m);
    /* where a moment of the old timeline is now, and the other way round */
    const to = t => { const m = old.find(r => t < r.end - 1e-6) || old[old.length - 1]; if (!m) return t; if (t >= end0) return N.mainEnd + t - end0; const s = srcAt(m.c, t - m.start); let last = m.start; for (const c of own(m)) { const q = N.byId.get(c.id), l = localAt(c, s); if (l < 0) return q.start; if (l <= q.dur) return q.start + l; last = q.end; } return last; };
    const back = t => { const q = N.main.find(r => t < r.end - 1e-6) || N.main[N.main.length - 1], m = q && owner.get(q.c.id); return m ? m.start + localAt(m.c, srcAt(q.c, t - q.start)) : t; };
    const t = to(this.t);
    for (const { c, start, end } of tied) {
      const a = Math.max(0, frameT(p, to(start))); if (parts.has(c.id)) { for (const q of parts.get(c.id)) q.start += a - start; continue; } c.start = a; if (TIMED.has(c.type)) continue;
      const d = Math.max(f, frameT(p, to(end)) - a); if (Math.abs(d - (end - start)) < 1e-4) continue;
      if (c.kf) c.kf = c.kf.map(k => ({ ...k, t: to(start + k.t) - a })).filter((k, i, K) => !i || k.t > K[i - 1].t + 1e-3); if (c.words) c.words = c.words.map(w => ({ ...w, t: Math.max(0, to(start + w.t) - a) }));
      if (c.path) { const P = c.path, I = Array.from({ length: Math.ceil(d / P.dt) + 1 }, (_, j) => clamp(Math.round((back(a + j * P.dt) - start - P.t0) / P.dt), 0, P.xs.length - 1)), pick = l => l && I.map(i => l[i]); c.path = { ...P, t0: 0, xs: pick(P.xs), ys: pick(P.ys), ss: pick(P.ss) }; } c.dur = d;
    }
    changed(p); if (tied.length) this.untangle(); this.commit(label); this.seek(t); return n;
  }
  /* trims the main clips so every cut falls on a beat */
  cutToBeats(times) {
    const p = this.p, T = times.filter(t => t > 0.05); if (!T.length || p.main.length < 2) return 0; let n = 0;
    this.rippled(() => {
      for (let i = 0; i < p.main.length - 1; i++) {
        changed(p); const r = layout(p).main[i], c = r.c, room = TIMED.has(c.type) ? localAt(c, limits(c)[c.rev ? 0 : 1]) : 1e9; let best = null;
        for (const t of T) { const d = t - r.start; if (d < 0.34 || d > room + 1e-3) continue; if (best === null || Math.abs(d - r.dur) < Math.abs(best - r.dur)) best = d; }
        if (best !== null) { trimClip(p, r, 'r', r.start + best, true); n++; }
      }
    });
    this.commit('Cut to the beat'); return n;
  }
}
const averageOf = c => (c.type === 'video' && !c.curve ? c.speed || 1 : 1);

export const ed = new Editor();
export async function blankProject(o = {}) { const p = newProject(o); p.bin = []; return p; }
export { lerp };
