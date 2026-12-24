/* Shows the project on the stage: any single moment exactly, or playing with sound. */
import { Compositor } from '../render/compositor.js';
import { Sources } from '../render/sources.js';
import { Speaker, warm } from '../audio/mixer.js';
import { describe } from './project.js';
import { clamp } from './util.js';
import { pref } from './store.js';

export class Player {
  constructor(ed, canvas) {
    this.ed = ed; this.canvas = canvas; this.speaker = new Speaker(); this.rate = 1; this.auto = 1; this.box = [0, 0];
    this.start();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.src.destroy(); this.start(); this.draw(); });
    ed.on('change', () => { if (this.playing) this.speaker.p = ed.p; else this.draw(); });
    ed.on('time', how => { if (how === 'play') return; if (this.playing) this.play(ed.t); else this.draw(); });
  }
  start() {
    const old = this.comp; this.comp = new Compositor(this.canvas); if (old) { this.comp.luts = old.luts; this.comp.fontRev = old.fontRev; }
    this.src = new Sources(this.comp.g, { cut: this.makeCut ? this.makeCut(this.comp.g) : null }); this.src.onready = () => this.draw();
  }
  get playing() { return !!this.on; }
  /* the size of the picture on the screen, in real pixels */
  fit(w, h) { this.box = [w, h]; this.resize(); }
  resize() {
    const p = this.ed.p; if (!p) return;
    const q = pref.get('quality', 'auto'), k = q === 'high' ? 1 : q === 'medium' ? 0.66 : q === 'low' ? 0.4 : this.playing ? this.auto : 1, cap = q === 'high' ? 2160 : 1440;
    let w = this.box[0] * k, h = this.box[1] * k; const s = Math.min(1, cap / Math.min(w, h), p.w / w); w = Math.max(16, Math.round(w * s)); h = Math.max(16, Math.round(h * s));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.comp.size(w, h); if (!this.playing) this.draw(); }
  }

  /* ---------- one moment ---------- */
  /* draws the current moment; asking again while busy just moves the target */
  draw() {
    this.need = true; this.tries = 0; clearTimeout(this.again); if (this.on) return;
    if (!this.busy) this.settle(); else if (performance.now() - this.began > 160) this.src.hurry();      // a picture deep inside a long stretch: don't finish it if nobody waits for it
  }
  async settle() {
    this.busy = true;
    while (this.need && !this.on) {
      this.need = false; this.began = performance.now();
      const p = this.ed.p; if (!p || this.lost) break;
      const d = describe(p, this.shown(this.peek ?? this.ed.t)); let bad = false;
      await Promise.race([this.src.exact(d).catch(e => { bad = true; this.ed.emit('trouble', e); }), new Promise(r => setTimeout(r, 6000))]);
      if (this.on || !this.ed.p) break;
      this.paint(describe(this.ed.p, d.t));
      if (bad && !this.need && ++this.tries < 4) this.again = setTimeout(() => { if (!this.on && !this.busy) { this.need = true; this.settle(); } }, 4500);       // perhaps the video chip is free by then
      if (this.need) await new Promise(r => { const h = setTimeout(r, 40); requestAnimationFrame(() => { clearTimeout(h); r(); }); });
    }
    this.busy = false;
    if (!this.on && this.ed.p) { this.src.tidy(8000); this.ed.emit('settled'); if (this.need && !this.lost) this.draw(); }
  }
  /* shows another moment without moving the playhead, for trimming; null goes back */
  look(t) { if (this.peek === t) return; this.peek = t ?? undefined; this.draw(); }
  shown(t) { const T = this.ed.total; return t >= T - 1e-4 ? Math.max(0, T - 0.5 / (this.ed.p?.fps || 30)) : t + 1e-5; }
  paint(d) { if (this.lost) return; try { this.comp.render(this.ed.p, d, this.src); this.ed.emit('painted', d); } catch (e) { console.error(e); this.ed.emit('trouble', e); } }

  /* ---------- playing ---------- */
  toggle() { this.playing ? this.pause() : this.play(); }
  async play(from = this.ed.t, rate = this.rate) {
    const ed = this.ed, p = ed.p; if (!p || !ed.total) return;
    if (from >= ed.total - 0.03) from = 0;
    const g = this.gen = (this.gen || 0) + 1, was = this.playing; this.rate = rate; this.on = true; ed.t = from; if (!was) ed.emit('playing', true);
    this.speaker.stop(); warm(p, from);
    const d = describe(p, from + 1e-5);
    const [ok] = await Promise.all([this.speaker.start(p, from, rate).catch(() => false), Promise.race([this.src.exact(d).catch(() => {}), new Promise(r => setTimeout(r, 1500))])]);
    if (g !== this.gen) return;
    if (!ok) { this.clock = performance.now(); this.from = from; }
    this.soundless = !ok; this.slow = 0; this.prev = 0; this.frame(g);
  }
  now() { return this.soundless ? this.from + (performance.now() - this.clock) / 1000 * this.rate : this.speaker.time(); }
  frame(g) {
    if (g !== this.gen || !this.on) return;
    const ed = this.ed, p = ed.p, t = this.now(), T = ed.total;
    const next = () => { this.raf = requestAnimationFrame(() => this.frame(g)); };
    if (t === null) { next(); return; }
    const end = this.stopAt ?? T;
    if (t >= end) { if (this.loop) { this.play(this.loopFrom || 0); return; } this.pause(); ed.seek(Math.min(end, T)); return; }
    ed.t = clamp(t, 0, T);
    const d = describe(p, t + 1e-5); this.src.advance(d); this.paint(d);
    if ((this.n = (this.n || 0) + 1) % 8 === 0) { this.src.prefetch(p, t); this.src.tidy(); warm(p, t); }
    // a slow graphics chip gets a smaller picture while playing
    const n = performance.now(); if (this.prev) { const gap = n - this.prev; this.slow = this.slow * 0.96 + (gap > 40 ? 1 : 0) * 0.04; if (this.slow > 0.45 && this.auto > 0.4 && pref.get('quality', 'auto') === 'auto') { this.auto *= 0.75; this.slow = 0; this.resize(); } } this.prev = n;
    ed.emit('time', 'play'); next();
  }
  pause() {
    if (!this.playing) return; const t = this.speaker.on || this.soundless ? this.now() : null; this.gen++; this.on = false; this.stopAt = undefined; cancelAnimationFrame(this.raf); this.speaker.stop(); this.rate = 1;
    this.ed.emit('playing', false); this.resize(); this.ed.seek(t ?? this.ed.t);
  }
  /* small picture of the project, for its card on the home screen. Nobody should wait for it: when it takes too long, the old one stays */
  async cover() {
    const ed = this.ed, p = ed.p; if (!p || !ed.total || this.lost) return null; this.pause();
    const d = describe(p, Math.min(0.5, ed.total / 2)), k = 300 / Math.max(p.w, p.h), c = document.createElement('canvas'); c.width = Math.round(p.w * k); c.height = Math.round(p.h * k);
    const ready = await Promise.race([this.src.exact(d).then(() => true), new Promise(r => setTimeout(r, ed.cover ? 400 : 1500, false))]); if (ed.p !== p || (!ready && ed.cover)) return null; this.comp.render(p, d, this.src);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(this.canvas, 0, 0, c.width, c.height); this.draw(); return c.toDataURL('image/webp', 0.8);
  }
  env() { return { luts: this.comp.luts, fontRev: this.comp.fontRev, cut: this.makeCut }; }
}
