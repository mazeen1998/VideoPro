/* Keeps the picture each clip needs right now on the graphics card, and gets the next ones ready. */
import { openCursor, AnimCursor, short } from '../media/frames.js';
import { lib, SIDE, FULL, ROOM } from '../media/media.js';
import { steadyOf, known, loadRuns } from '../media/steady.js';
import { srcAt, pictured, describe, layout, transDur } from '../core/project.js';
import { phone } from '../core/host.js';
import { fmtTime } from '../core/util.js';

const OPEN = phone ? 3 : 6;                         // decoders that may stay open without being used
export class Sources {
  constructor(g, { steady = false, ahead = 5, cut = null } = {}) { this.g = g; this.steady = steady; this.side = steady ? FULL : SIDE; this.ahead = ahead; this.busy = new Set(); this.map = new Map(); this.images = new Map(); this.cutter = cut; this.spare = () => { for (const [k, e] of this.map) if (e.cur?.film && !this.busy.has(k)) { this.close(e); this.map.delete(k); } }; short.add(this.spare); }
  /* reversed clips read from a copy that was saved backwards */
  where(it) { const c = it.c, s = it.src ?? srcAt(c, it.lt); return c.rev ? [c.rev.media, Math.max(0, c.rev.b - s)] : [c.media, s]; }
  async entry(it) {
    const c = it.c, [mid, t] = this.where(it), m = lib.get(mid), key = c.id;
    let e = this.map.get(key);
    if (e && e.mid !== mid) { this.close(e); this.map.delete(key); e = null; }
    if (!e) e = this.adopt(key, mid, t);
    if (!e) {
      if (!m) return null;
      e = { mid, m, cur: null, tex: null, tex2: null, ver: -1, used: performance.now() };
      this.map.set(key, e);
      e.ready = m.kind === 'video' ? m.open().then(() => { if (!e.dead) e.cur = openCursor(m.video, m.source(), { steady: this.steady, ahead: this.ahead }); }) : m.kind === 'anim' ? m.anim().then(a => { e.cur = new AnimCursor(a); }) : m.bitmap(this.side).then(b => { e.still = b; });
      e.ready.catch(x => { e.err = x; });
    }
    e.used = performance.now(); e.t = t;
    return e;
  }
  /* when a video was split, the next piece goes on with the decoder of the piece before it */
  adopt(key, mid, t) {
    for (const [k, e] of this.map) if (e.mid === mid && e.cur?.film && !this.busy.has(k) && e.cur.cur && Math.abs(e.cur.cur.timestamp / 1e6 - t) < 0.15) { this.map.delete(k); this.map.set(key, e); return e; }
    return null;
  }
  put(e, f) {
    if (!f) return;
    const g = this.g, rot = e.m.kind === 'video' ? e.m.video.rot : 0;
    if (e.ver !== e.cur.version || !e.tex) { e.tex = g.upload(e.tex, f, f.displayWidth || f.width, f.displayHeight || f.height); e.ver = e.cur.version; e.rot = rot; e.ts = f.timestamp; e.fresh = true; }
  }
  /* waits until every picture for this moment is exactly right */
  async exact(d) {
    const now = pictured(d), used = []; let bad = null; this.busy = new Set(now.map(i => i.c.id));
    const one = async it => {
      const e = await this.entry(it); if (!e) return; used.push(e);
      await e.ready; if (it.c.steady && !known(it.c.media)) await loadRuns(it.c.media);
      if (e.still) { this.still(e); if (it.c.cut?.on && this.cutter) await this.cutter.mask(e, e.still, true); return; }
      if (!e.cur) return;
      e.cur.want = e.t;
      const f = await e.cur.exact(e.t).catch(x => { throw this.steady ? new Error(`“${e.m.name}” can’t be read at ${fmtTime(e.t)}. Try again. If it stops at the same place, cut that moment out or replace the clip.`, { cause: x }) : x; });
      if (e.dead) return;
      this.put(e, f);
      if (it.c.smooth && e.cur.film) { await e.cur.next(); this.blendNext(e); } else e.mix = 0;
      if (it.c.cut?.on && this.cutter && f) await this.cutter.mask(e, f, true);
    };
    await Promise.all(now.map(it => one(it).catch(x => { bad = bad || x; })));                    // one that fails doesn't hold up the others
    for (const e of used) e.used = performance.now();                    // however long it took, these are the ones in use
    if (bad) throw bad;
  }
  /* gives up on pictures still being fetched, so a newer request can start */
  hurry() { for (const e of this.map.values()) if (e.cur?.film && e.cur.want !== undefined) e.cur.want = NaN; }
  /* the best pictures available without waiting */
  advance(d) {
    let ok = true;
    const now = pictured(d); this.busy = new Set(now.map(i => i.c.id));
    for (const it of now) {
      this.entry(it).then(() => {});
      const e = this.map.get(it.c.id);
      if (!e || (!e.cur && !e.still)) { ok = false; continue; }
      if (e.still) { this.still(e); if (it.c.cut?.on && this.cutter) this.cutter.mask(e, e.still, false); continue; }
      e.cur.want = undefined;
      const f = e.cur.advance(e.t); if (!f) { ok = false; continue; }
      this.put(e, f);
      if (it.c.smooth && e.cur.film) this.blendNext(e); else e.mix = 0;
      if (it.c.cut?.on && this.cutter) this.cutter.mask(e, f, false);
      if (e.cur.film && f.timestamp / 1e6 < e.t - 0.25) ok = false;
    }
    return ok;
  }
  blendNext(e) {
    const a = e.cur.cur, b = e.cur.frames[0];
    e.mix = 0;
    if (!a || !b || b.timestamp - a.timestamp > 2e5) return;
    if (e.ts2 !== b.timestamp) { e.tex2 = this.g.upload(e.tex2, b, b.displayWidth, b.displayHeight); e.ts2 = b.timestamp; }
    e.mix = Math.min(1, Math.max(0, (e.t * 1e6 - a.timestamp) / (b.timestamp - a.timestamp)));
  }
  still(e) { if (!e.tex) { e.tex = this.photo(e.mid, e.still); e.shared = true; e.rot = 0; } e.tex.used = performance.now(); }
  /* photos are shared by all clips that show them */
  photo(id, b) { let x = this.images.get(id); if (!x?.tex) this.images.set(id, x = this.g.upload(null, b, b.width, b.height)); x.used = performance.now(); return x; }
  get(it) {
    const e = this.map.get(it.c.id);
    if (!e || !e.tex) return null; const s = e.shared ? e.tex : e.m.rec, two = e.mix > 0.02, st = it.c.steady && e.cur?.film ? steadyOf(it.c, e.ts, s.fps) : null;
    return { tex: e.tex, w: s.w, h: s.h, rot: e.rot || 0, tex2: two ? e.tex2 : null, mix: e.mix, cut: it.c.cut?.on ? e.cut : null, st, st2: st && two ? steadyOf(it.c, e.ts2, s.fps) : null };
  }
  /* a still picture used as the canvas background */
  image(id) {
    const x = this.images.get(id), m = lib.get(id);
    if (x && x.tex) { x.used = performance.now(); return { tex: x, w: x.w, h: x.h, rot: 0 }; }
    if (m && !x) { this.images.set(id, { waiting: true }); m.bitmap(this.side).then(b => { this.photo(id, b); if (this.onready) this.onready(); }, () => {}); }
    return null;
  }
  async imageReady(id) { const m = lib.get(id), x = this.images.get(id); if (x?.tex) x.used = performance.now(); else if (m) this.photo(id, await m.bitmap(this.side)); }
  /* opens the clips that come up within the next moment, so cuts play without a pause */
  prefetch(p, t, ahead = 1.2) {
    const now = pictured(describe(p, t)), goesOn = c => now.some(n => n.c.media === c.media && n.c.id !== c.id && n.c.type === 'video' && !n.c.rev && !c.rev && !n.c.trans && Math.abs(n.c.out - c.in) < 0.1);
    const L = layout(p), lead = c => { const r = L.byId.get(c.id), b = L.main[r?.i - 1]; return b && L.main[r.i] === r ? transDur(b, r) / 2 : 0; };      // a clip that is blended in shows before its own beginning
    for (const s of [ahead * 0.4, ahead]) for (const it of pictured(describe(p, t + s))) {
      const open = this.map.get(it.c.id); if (open) { open.used = performance.now(); continue; } if (goesOn(it.c)) continue;
      const first = { c: it.c, lt: Math.max(-lead(it.c), it.lt - s) };
      this.entry(first).then(async e => { if (!e) return; await e.ready.catch(() => {}); if (e.dead) return; if (e.still) this.still(e); else if (e.cur) e.cur.prime(e.t).catch(() => {}); });
    }
  }
  /* decoders and photos that nobody has looked at for a while are let go */
  tidy(ms = 2500, max = OPEN) {
    const now = performance.now(), live = [...this.map].filter(([, e]) => e.cur?.film).sort((a, b) => a[1].used - b[1].used);
    live.forEach(([k, e], i) => { const idle = now - e.used; if (idle > ms || (live.length - i > max && idle > 120)) { this.close(e); this.map.delete(k); } });
    for (const [k, e] of this.map) if (!e.cur?.film && now - e.used > ms) { this.close(e); this.map.delete(k); }
    const l = [...this.images].filter(([, x]) => x.tex); let px = l.reduce((a, [, x]) => a + x.w * x.h, 0); if (px <= ROOM) return;
    const held = new Set([...this.map.values()].map(e => e.tex)); l.sort((a, b) => a[1].used - b[1].used);
    for (const [id, x] of l) { if (px <= ROOM) break; if (held.has(x) || now - x.used < Math.min(ms, 1000)) continue; this.g.free(x); this.images.delete(id); px -= x.w * x.h; }
  }
  forget(ids) { for (const [k, e] of this.map) if (!ids || ids.has(k)) { this.close(e); this.map.delete(k); } }
  close(e) { e.dead = true; if (e.cur) e.cur.close(); if (!e.shared) this.g.free(e.tex); this.g.free(e.tex2); this.g.free(e.cut); }
  destroy() { short.delete(this.spare); this.forget(); for (const x of this.images.values()) if (x.tex) this.g.free(x); this.images.clear(); }
}
