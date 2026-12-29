/* Draws one moment of the project. The preview and the export both use this, at different sizes; every look is
   sized as a share of the canvas, so the two match. */
import { GL, place, FULL } from './gl.js';
import { COPY, FILL, GRADIENT, BLUR, SHADOW, layerProgram, placeProgram, MASKS } from './shaders.js';
import { FXMAP, fxProgram } from './fx.js';
import { TRMAP, transProgram } from './transitions.js';
import { FMAP, filterCube, CUBE, curveBytes, flatCurve } from './filters.js';
import { motion } from './anim.js';
import { drawText, textPhase } from './text.js';
import { drawSticker, isAnimated } from './stickers.js';
import { poseAt, keyed } from '../core/project.js';
import { clamp, rgbOf } from '../core/util.js';

const AKEYS = ['ex', 'br', 'co', 'hi', 'sh', 'wh', 'bl', 'wa', 'ti', 'sa', 'vi', 'hu', 'fa', 've', 'gr'];
const progs = new Map();
const cached = (make, f) => { const k = make.name + JSON.stringify(f); let p = progs.get(k); if (!p) progs.set(k, p = make(f)); return p; };

/* the size a picture takes on a W by H canvas before its own scale */
export function baseSize(c, pw, ph, W, H) {
  if (c.type === 'color') return [W, H];
  const r = c.crop || [0, 0, 0, 0], cw = Math.max(1e-3, pw * (1 - r[0] - r[2])), ch = Math.max(1e-3, ph * (1 - r[1] - r[3]));
  const k = (c.fit === 'fill' ? Math.max : Math.min)(W / cw, H / ch);
  return [cw * k, ch * k];
}

export class Compositor {
  constructor(canvas, opt) {
    this.g = new GL(canvas, opt); this.canvas = canvas;
    this.cubes = new Map(); this.drawn = new Map(); this.curves = new Map(); this.boxes = new Map();
    this.luts = null;                                  // set by the app: id -> { n, data }
    this.fontRev = 0;
  }
  size(w, h) { if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; } }

  cube(kind, id) {
    const k = kind + id;
    if (!this.cubes.has(k)) {
      if (kind === 'f') { const f = FMAP.get(id); this.cubes.set(k, f ? this.g.cube(filterCube(f), CUBE) : null); }
      else { const l = this.luts && this.luts.get(id); if (!l) return null; this.cubes.set(k, this.g.cube(l.data, l.n)); }
    }
    return this.cubes.get(k);
  }
  curve(cv) {
    const k = JSON.stringify(cv);
    let t = this.curves.get(k);
    if (!t) { t = this.g.bytes(null, curveBytes(cv), 256, 1); this.curves.set(k, t); if (this.curves.size > 40) { const [a, b] = this.curves.entries().next().value; this.g.free(b); this.curves.delete(a); } }
    return t;
  }
  /* halves a picture until it is not much bigger than w by h, so that no dot of it gets lost. Unless it is src itself, the caller gives it back */
  small(src, w, h) {
    const g = this.g; let cur = src;
    while (cur.w > w * 1.9 && cur.h > h * 1.9) { const n = g.target(cur.w / 2, cur.h / 2); g.draw(COPY, n, { tex: cur, op: 1 }); if (cur !== src) g.done(cur); cur = n; }
    return cur;
  }
  /* a blurred copy; r is the spread in pixels of the source. The caller gives it back with done() */
  blur(src, r) {
    const g = this.g, div = Math.max(1, r / 3), W = Math.max(8, Math.round(src.w / div)), H = Math.max(8, Math.round(src.h / div));
    const cur = this.small(src, W, H), s = Math.max(0.35, r / (src.w / W) / 2 / 1.41), a = g.target(W, H), b = g.target(W, H);
    g.draw(BLUR, a, { tex: cur, dir: [s / W, 0] }); g.draw(BLUR, b, { tex: a, dir: [0, s / H] });
    g.draw(BLUR, a, { tex: b, dir: [s / W, 0] }); g.draw(BLUR, b, { tex: a, dir: [0, s / H] });
    if (cur !== src) g.done(cur); g.done(a);
    return b;
  }
  /* which colour work a clip asks for, as shader pieces and their values */
  look(c, k, t, w, h) {
    const f = {}, v = { px: [w, h] }, unit = Math.min(w, h) / 1080, a = c.adj;
    if (a && AKEYS.some(n => a[n])) { f.adj = true; v.A = Float32Array.from([...AKEYS.map(n => (a[n] || 0) * k), t]); }
    if (a && a.sp) { f.sharp = true; v.sharpK = a.sp * 1.5 * k; v.sharpD = [1.3 * Math.max(unit, 0.5) / w, 1.3 * Math.max(unit, 0.5) / h]; }
    if (a && a.cl) { f.clar = true; v.clarK = a.cl * 0.75 * k; }
    if (c.hsl && c.hsl.some(x => x && (x[0] || x[1] || x[2]))) { f.hsl = true; v.H = Float32Array.from(Array.from({ length: 24 }, (_, i) => ((c.hsl[Math.floor(i / 3)] || [])[i % 3] || 0) * k)); }
    if (c.curves && !['m', 'r', 'g', 'b'].every(n => flatCurve(c.curves[n]))) { f.curves = true; v.curveT = this.curve(c.curves); }
    if (c.filter && c.filter.id) { const q = this.cube('f', c.filter.id); if (q) { f.lut = true; v.lut = q; v.lutK = [(c.filter.k ?? 1) * k, q.n]; } }
    if (c.lut) { const q = this.cube('u', c.lut.id); if (q) { f.lut2 = true; v.lutB = q; v.lutBK = [(c.lut.k ?? 1) * k, q.n]; } }
    return { f, v, any: Object.keys(f).length > 0 };
  }
  effects(src, list, t, k = 1) {
    const g = this.g;
    for (const e of list) {
      const f = FXMAP.get(e.id); if (!f) continue;
      const amt = clamp((e.k ?? f.k) * k, 0, 1), n = g.target(src.w, src.h);
      let soft = null;
      if (f.soft) soft = this.blur(src, Math.max(0.3, f.soft(amt) * Math.min(src.w, src.h) / 1080));
      g.draw(fxProgram(f), n, { tex: src, soft, res: [src.w, src.h], t, k: amt, s: e.s ?? 1 });
      if (soft) g.done(soft);
      g.done(src); src = n;
    }
    return src;
  }
  /* text and stickers are drawn once and kept until something about them changes */
  drawing(c, it, W, H, scale) {
    const q = c.kf && c.kf.length ? 2 ** (Math.ceil(Math.log2(Math.max(0.05, scale)) * 4) / 4) : Math.max(0.05, scale), text = c.type === 'text';
    const phase = text ? textPhase(c, it.lt, it.dur) : isAnimated(c.st) ? it.lt.toFixed(3) : '';
    const key = JSON.stringify(text ? c.tx : c.st) + (text ? c.text : '') + W + 'x' + H + '@' + q.toFixed(3) + phase + this.fontRev;
    let d = this.drawn.get(c.id);
    if (!d) this.drawn.set(c.id, d = { cv: document.createElement('canvas') });
    if (d.key !== key) {
      d.box = (text ? drawText : drawSticker)(d.cv, c, W, H, q, it.lt, it.dur);
      d.tex = this.g.upload(d.tex, d.cv, d.cv.width, d.cv.height); d.key = key;
    }
    d.at = this.count;
    return d;
  }

  /* one area of everything below, blurred, in big dots, or enlarged */
  cover(scene, it, pose, mo, op) {
    const g = this.g, c = it.c, st = c.st, W = scene.w, H = scene.h, least = Math.min(W, H), unit = least / 1080, bw = st.w * least, bh = st.h * least, w = bw * pose.scale * mo.sx, h = bh * pose.scale * mo.sy, k = clamp(st.k ?? 0.5, 0, 1);
    this.boxes.set(c.id, { w: bw / W, h: bh / H }); op *= clamp(Math.min(c.fadeIn > 0 ? it.lt / c.fadeIn : 1, c.fadeOut > 0 ? (it.dur - it.lt) / c.fadeOut : 1), 0, 1);
    if (op < 0.002 || w < 0.5 || h < 0.5) return;
    const x = pose.x + mo.x, y = pose.y + mo.y, inv = st.inv && st.how !== 'zoom', f = { mask: true };
    const area = (wider, soft) => ({ op, size: [W, H], mKind: Math.max(1, MASKS.indexOf(st.shape || 'rect')), mBox: [x, y, (w + wider) / W, (h + wider) / H], mPar: [(pose.rot + mo.rot) * Math.PI / 180, soft * Math.min(w, h) / least, st.r || 0, inv ? 1 : 0] }), v = area(0, st.soft || 0);
    let own;
    if (st.how === 'blur') own = this.blur(scene, (6 + k * 90) * unit);
    else if (st.how === 'zoom') { own = g.target(W, H); g.copy(scene, own); f.zoom = true; v.zoom = [0.5 + x, 0.5 + y, 1 / (1.2 + k * 3.8)]; }
    else { const cell = least * (0.014 + k * 0.1), nx = Math.max(2, Math.round(W / cell)), ny = Math.max(2, Math.round(H / cell)), s = this.small(scene, nx, ny); own = g.target(nx, ny); g.draw(COPY, own, { tex: s, op: 1 }); if (s !== scene) g.done(s); f.dots = true; v.dots = [nx, ny]; }
    if (st.line && !inv) g.draw(cached(placeProgram, { mask: true, flat: true }), scene, { ...area(st.line * 120 * unit, 0), flatC: rgbOf(st.lc || '#ffffff') }, { blend: true });
    g.draw(cached(placeProgram, f), scene, { ...v, tex: own }, { blend: true });
    g.done(own);
  }

  /* one clip, onto the scene */
  layer(scene, it, pics) {
    const g = this.g, c = it.c, W = scene.w, H = scene.h, pose = poseAt(c, it.lt), mo = motion(c, it.lt, it.dur), op = clamp(pose.op * mo.op, 0, 1), unit = Math.min(W, H) / 1080;
    if (c.st?.kind === 'cover') { this.cover(scene, it, pose, mo, op); return; }
    let tex, w, h, own = null, pic = null;
    if (c.type === 'text' || c.type === 'sticker') {
      const d = this.drawing(c, it, W, H, pose.scale);
      tex = d.tex; w = d.box.w * pose.scale; h = d.box.h * pose.scale;
      this.boxes.set(c.id, { w: d.box.iw / W, h: d.box.ih / H });
    } else {
      if (c.type !== 'color') { pic = pics.get(it); if (!pic) return; }
      const [bw, bh] = baseSize(c, pic ? pic.w : W, pic ? pic.h : H, W, H);
      w = bw * pose.scale; h = bh * pose.scale;
      this.boxes.set(c.id, { w: bw / W, h: bh / H });
    }
    if (op < 0.002 || w < 0.5 || h < 0.5) return;
    const cx = (0.5 + pose.x + mo.x) * W, cy = (0.5 + pose.y + mo.y) * H, rot = pose.rot + mo.rot;
    const m = place(W, H, cx, cy, w, h, rot, mo.sx, mo.sy), blend = c.blend && c.blend !== 'normal' ? c.blend : null;
    const mask = c.mask && c.mask.kind && c.mask.kind !== 'none' ? c.mask : null, sty = c.style || {}, fx = c.fx && c.fx.length ? c.fx : null;
    const turned = Math.abs(((rot % 90) + 90) % 90) > 0.01, needPlace = mask || sty.r || sty.line || mo.wipe || blend || fx || mo.blur > 0.01 || (turned && !tex) || (c.type === 'color');

    if (c.type === 'color') {
      own = g.target(Math.min(w, W * 1.5), Math.min(h, H * 1.5));
      if (c.color2) g.draw(GRADIENT, own, { c1: rgbOf(c.color), c2: rgbOf(c.color2), ang: (c.ang ?? 90) * Math.PI / 180, asp: w / h, kind: c.round ? 1 : 0 }); else g.into(own, [...rgbOf(c.color || '#000'), 1]);
      const lk = this.look(c, 1, it.lt, own.w, own.h);
      if (lk.any) { const n = this.graded(own, lk, 1); g.done(own); own = n; }
    } else if (pic) {
      // work at the size the layer has on screen, but no more than half as big again as the canvas
      const cap = Math.min(1, 1.5 * Math.max(W, H) / Math.max(w, h)), lw = Math.max(2, Math.round(w * cap)), lh = Math.max(2, Math.round(h * cap));
      const r = c.crop || [0, 0, 0, 0], lk = this.look(c, 1, it.lt, lw, lh), f = { taps: clamp(Math.ceil(pic.w * (1 - r[0] - r[2]) / lw * 0.75), 1, 4), ...lk.f };
      const v = { ...lk.v, tex: pic.tex, crop: [r[0], r[1], 1 - r[0] - r[2], 1 - r[1] - r[3]], flip: [c.flipX ? 1 : 0, c.flipY ? 1 : 0], rot: pic.rot / 90, foot: [1 / lw, 1 / lh], op: 1 };
      if (pic.cut) { f.cut = true; v.cut = pic.cut; const s = c.cut?.soft ?? 0.3, e = c.cut?.edge ?? 0; v.cutSoft = [clamp(0.5 + e * 0.4 - s * 0.45, 0, 0.98), clamp(0.5 + e * 0.4 + s * 0.45 + 0.02, 0.02, 1)]; }
      if (c.key) { f.key = true; v.keyC = rgbOf(c.key.color); v.keyP = [(c.key.sim ?? 0.4) * 0.42, 0.012 + (c.key.smooth ?? 0.2) * 0.3, c.key.spill ?? 0.5, 0]; }
      if (pic.tex2) { f.mix = true; v.tex2 = pic.tex2; v.mixK = pic.mix; }
      if (pic.st) { f.steady = true; v.stA = pic.st.A; v.stD = pic.st.D; v.stB = (pic.st2 || pic.st).A; v.stE = (pic.st2 || pic.st).D; }
      let soft = null;
      if (f.clar) { const s0 = g.target(lw / 4, lh / 4); g.draw(cached(layerProgram, { taps: Math.min(4, f.taps * 2), ...(f.steady && { steady: true }) }), s0, { ...v, foot: [4 / lw, 4 / lh] }); soft = this.blur(s0, 7 * unit * (lw / w)); g.done(s0); v.soft = soft; }
      const prog = cached(layerProgram, f);
      if (!needPlace) { v.op = op; g.draw(prog, scene, v, { m, blend: true }); if (soft) g.done(soft); return; }
      own = g.target(lw, lh); g.draw(prog, own, v); if (soft) g.done(soft);
    }
    if (own && fx) own = this.effects(own, fx, Math.max(0, it.lt), keyed(c, it.lt).k ?? 1);
    if (!own && fx) { own = g.target(Math.min(w, W * 1.5), Math.min(h, H * 1.5)); g.draw(COPY, own, { tex, op: 1 }); own = this.effects(own, fx, Math.max(0, it.lt)); }
    if (mo.blur > 0.01) { let s = own; if (!s) { s = g.target(Math.min(w, W * 1.5), Math.min(h, H * 1.5)); g.draw(COPY, s, { tex, op: 1 }); } const b = this.blur(s, mo.blur * 26 * unit); g.done(s); own = b; }
    const src = own || tex;
    if (sty.sh) { const b = 46 * unit * sty.sh, q = [w * mo.sx + b * 2, h * mo.sy + b * 2]; g.draw(SHADOW, scene, { size: [w * mo.sx, h * mo.sy], quad: q, r: (sty.r || 0) * Math.min(w, h) / 2, blur: b, op: op * 0.75 }, { m: place(W, H, cx, cy + b * 0.22, q[0], q[1], rot), blend: true }); }
    const f = {}, v = { tex: src, op, size: [w, h] };
    if (mask) { f.mask = true; v.mKind = MASKS.indexOf(mask.kind); v.mBox = [mask.x || 0, mask.y || 0, mask.w ?? 0.6, mask.h ?? 0.6]; v.mPar = [(mask.rot || 0) * Math.PI / 180, mask.soft || 0, mask.r || 0, mask.inv ? 1 : 0]; }
    if (sty.r || sty.line || (turned && c.type !== 'text' && c.type !== 'sticker')) { f.edge = true; v.edge = [(sty.r || 0) * Math.min(w, h) / 2, (sty.line || 0) * 60 * unit, 1, 0]; v.edgeC = rgbOf(sty.lc || '#ffffff'); }
    if (mo.wipe) { f.wipe = true; v.wipe = [...mo.wipe, 0.06]; }
    let under = null;
    if (blend) { f.blend = blend; under = g.target(W, H); g.copy(scene, under); v.under = under; v.view = [W, H]; }
    g.draw(cached(placeProgram, f), scene, v, { m, blend: !blend });
    if (under) g.done(under);
    if (own) g.done(own);
  }
  /* applies a look to a whole picture that is already drawn */
  graded(src, lk, taps) {
    const g = this.g, n = g.target(src.w, src.h), v = { ...lk.v, tex: src, crop: [0, 0, 1, 1], flip: [0, 0], rot: 0, foot: [1 / src.w, 1 / src.h], op: 1 };
    let soft = null; if (lk.f.clar) v.soft = soft = this.blur(src, 26 * Math.min(src.w, src.h) / 1080);
    g.draw(cached(layerProgram, { taps, ...lk.f }), n, v); if (soft) g.done(soft);
    return n;
  }
  background(scene, p, it, pics) {
    const g = this.g, bg = (it && it.c.bg) || p.bg || {}, W = scene.w, H = scene.h;
    if (bg.type === 'grad') { g.draw(GRADIENT, scene, { c1: rgbOf(bg.color), c2: rgbOf(bg.color2), ang: (bg.ang ?? 90) * Math.PI / 180, asp: W / H, kind: 0 }); return; }
    const pic = bg.type === 'image' ? pics.image(bg.media) : bg.type === 'blur' && it && it.c.type !== 'color' ? pics.get(it) : null;
    if (!pic) { g.into(scene, [...rgbOf(bg.type === 'color' ? bg.color : '#000'), 1]); return; }
    const small = bg.type === 'blur' ? Math.min(1, 300 / Math.min(W, H)) : 1, t = g.target(W * small, H * small), r = (bg.type === 'blur' && it.c.crop) || [0, 0, 0, 0];
    const cw = pic.w * (1 - r[0] - r[2]), ch = pic.h * (1 - r[1] - r[3]), k = Math.max(t.w / cw, t.h / ch) * (bg.type === 'blur' ? 1.12 : 1);
    g.into(t, [0, 0, 0, 1]);
    const st = bg.type === 'blur' && pic.st;
    g.draw(cached(layerProgram, { taps: clamp(Math.ceil(1 / k), 1, 4), ...(st && { steady: true }) }), t, { ...(st && { stA: st.A, stD: st.D }), tex: pic.tex, crop: [r[0], r[1], 1 - r[0] - r[2], 1 - r[1] - r[3]], flip: [bg.type === 'blur' && it.c.flipX ? 1 : 0, 0], rot: pic.rot / 90, foot: [1 / (cw * k), 1 / (ch * k)], px: [t.w, t.h], op: 1 }, { m: place(t.w, t.h, t.w / 2, t.h / 2, cw * k, ch * k, 0), blend: true });
    if (bg.type === 'blur') { const b = this.blur(t, (5 + (bg.k ?? 0.5) * 95) * Math.min(t.w, t.h) / 1080); g.draw(COPY, scene, { tex: b, op: 1 }); g.draw(FILL, scene, { color: [0, 0, 0, bg.dim ?? 0.18] }, { blend: true }); g.done(b); }
    else g.draw(COPY, scene, { tex: t, op: 1 });
    g.done(t);
  }
  base(p, it, pics, W, H) { const s = this.g.target(W, H); this.background(s, p, it, pics); if (it) this.layer(s, it, pics); return s; }

  /* draws everything and leaves the picture on the canvas. take(surface) gets it first; show: false leaves the canvas as it is */
  render(p, d, pics, { only, take, show = true } = {}) {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    this.count = (this.count || 0) + 1;
    let scene;
    if (d.trans) {
      const x = TRMAP.get(d.trans.id) || TRMAP.get('dissolve'), a = this.base(p, d.trans.a, pics, W, H), b = this.base(p, d.trans.b, pics, W, H);
      scene = g.target(W, H); g.draw(transProgram(x), scene, { ta: a, tb: b, res: [W, H], p: clamp(d.trans.p, 0, 1) });
      g.done(a); g.done(b);
    } else scene = this.base(p, d.main, pics, W, H);
    for (const it of d.items) {
      const c = it.c;
      if (only && !only(c)) continue;
      if (c.type === 'fx' || c.type === 'filter' || c.type === 'adjust') {
        const k = clamp(Math.min(c.fadeIn > 0 ? it.lt / c.fadeIn : 1, c.fadeOut > 0 ? (it.dur - it.lt) / c.fadeOut : 1), 0, 1) * (keyed(c, it.lt).k ?? 1);
        if (k < 0.002) continue;
        if (c.type === 'fx') scene = this.effects(scene, c.fx || [], it.lt, k);
        else { const lk = this.look(c, k, it.lt, W, H); if (lk.any) { const n = this.graded(scene, lk, 1); g.done(scene); scene = n; } }
      } else this.layer(scene, it, pics);
    }
    if (take) take(scene);
    if (show) g.draw(COPY, null, { tex: scene, op: 1 });
    g.done(scene);
    if (this.count % 240 === 0) for (const [id, x] of this.drawn) if (x.at < this.count - 200) { g.free(x.tex); this.drawn.delete(id); }
  }
  clear() { this.g.into(null, [0, 0, 0, 1]); }
  destroy() { this.g.destroy(); }
}
