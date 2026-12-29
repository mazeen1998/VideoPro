/* Mixes the sound of the project for any stretch of time. Playback and export both ask here, so they sound the same. */
import { sounding, srcAt, clipDur, volumeAt, layout, edgeSpeed } from '../core/project.js';
import { clamp } from '../core/util.js';
import { Thread } from '../core/thread.js';
import { lib } from '../media/media.js';
import { RATE, read, presence } from '../media/pcm.js';
import { limit } from './dsp.js';

let worker = null, seq = 0;
const calls = new Map();
export function ask(msg, transfer) {
  if (!worker) { worker = new Thread(new URL('./worker.js', import.meta.url)); worker.onmessage = ({ data }) => { const c = calls.get(data.id); if (c) c(data); }; worker.onerror = e => { for (const c of calls.values()) c({ error: e.message || 'The sound engine stopped' }); }; }
  worker.postMessage(msg, transfer || []);
}
export const once = (msg, transfer) => new Promise((ok, no) => { const id = 'c' + ++seq; calls.set(id, d => { calls.delete(id); d.error ? no(new Error(d.error)) : ok(d); }); ask({ ...msg, id }, transfer); });

export const needsWork = c => !!(c.rev || c.curve || (c.speed || 1) !== 1 || c.voice || c.dn > 0 || (c.eq && c.eq.some(x => x)));

/* a clip whose sound has been changed. The work runs ahead in the background and is kept until the clip changes. */
const LEAD = 1.6, ROOM = 8191;                             // LEAD: seconds on each side of the clip, for a transition of up to 3 s. ROOM: as in worker.js
class Worked {
  constructor(c, m) { this.key = keyOf(c); this.l = []; this.r = []; this.starts = []; this.len = 0; this.wait = []; this.id = 'w' + ++seq; this.run(JSON.parse(JSON.stringify(c)), m).catch(e => { this.err = e; this.ring(); }); }
  ring() { const w = this.wait; this.wait = []; for (const f of w) f(); }
  async run(c, m) {
    const srcLead = LEAD * Math.max(0.1, edgeSpeed(c, 0)), tail = LEAD * Math.max(0.1, edgeSpeed(c, 1)), span = c.out - c.in, N = RATE * 2;
    let left = 0, idle = null;
    calls.set(this.id, d => { if (d.error) { this.err = new Error(d.error); this.done = true; } else { this.starts.push(this.len); this.l.push(d.l); this.r.push(d.r); this.len += d.l.length; if (d.done) this.done = true; } left--; if (idle) idle(); this.ring(); if (this.done) calls.delete(this.id); });
    ask({ do: 'open', id: this.id, clip: { ...c, rev: null }, lead: LEAD, srcLead, rate: RATE });
    const total = Math.ceil((srcLead + span + tail) * RATE);
    for (let p = 0; p < total && !this.dead && !this.err; p += N) {
      const n = Math.min(N, total - p), at = p - Math.round(srcLead * RATE);
      let l, r;
      if (c.rev) { [l, r] = await read(m, Math.round(c.out * RATE) - at - n, n); l.reverse(); r.reverse(); } else [l, r] = await read(m, Math.round(c.in * RATE) + at, n);
      while (left > 3) await new Promise(q => { idle = q; });
      left++; ask({ do: 'push', id: this.id, l, r }, [l.buffer, r.buffer]);
    }
    left++; ask({ do: this.dead ? 'drop' : 'end', id: this.id });
    if (this.dead) { calls.delete(this.id); this.l = []; this.r = []; this.starts = []; this.len = 0; this.ring(); }           // nobody answers any more, so nothing must wait or be kept
  }
  /* samples counted from the start of the clip */
  async read(start, n) {
    const a = start + LEAD * RATE, l = new Float32Array(n), r = new Float32Array(n);
    while (!this.done && !this.err && !this.dead && this.len < a + n) await new Promise(q => this.wait.push(q));
    for (let i = 0; i < this.l.length; i++) {
      const s = this.starts[i], e = s + this.l[i].length; if (e <= a) continue; if (s >= a + n) break;
      for (let j = Math.max(a, s), z = Math.min(a + n, e); j < z; j++) { l[j - a] = this.l[i][j - s] / ROOM; r[j - a] = this.r[i][j - s] / ROOM; }
    }
    return [l, r];
  }
  ready(start, n) { return this.done || this.err || this.len >= start + LEAD * RATE + n; }
}
const keyOf = c => JSON.stringify([c.media, c.in, c.out, c.speed, c.curve, c.cr, !!c.rev, c.pitch, c.voice, c.dn, c.eq]);
const works = new Map();
function worked(c, m) {
  let w = works.get(c.id);
  if (!w || w.key !== keyOf(c)) { if (w) w.dead = true; works.set(c.id, w = new Worked(c, m)); }
  w.used = performance.now(); if (works.size > 24) for (const [k, o] of works) { if (works.size <= 24) break; if (w.used - o.used > 10000) { o.dead = true; works.delete(k); } }           // never one that is playing
  return w;
}
/* starts the slow work for clips near a moment, so it is ready when playback gets there */
export function warm(p, t, ahead = 8) { for (const s of sounding(p, t, t + ahead)) { const m = lib.get(s.c.media); if (m && m.rec.sound && needsWork(s.c)) worked(s.c, m); } }

const FADE = 0.25;                                         // music goes down and up this gently where a clip with speech begins or ends
export async function mix(p, t0, n, { rate = RATE } = {}) {
  const L = new Float32Array(n), R = new Float32Array(n), t1 = t0 + n / RATE, all = sounding(p, t0, t1).filter(s => lib.get(s.c.media)?.rec.sound);
  const ducks = all.some(s => s.c.duck > 0) ? await Promise.all(sounding(p, t0 - FADE, t1 + FADE).filter(s => !s.c.duck && (s.c.vol ?? 1) > 0.05 && lib.get(s.c.media)?.rec.sound).map(async s => ({ s, p: await presence(lib.get(s.c.media)).catch(() => null) }))) : null;
  // a voice-over can turn all other sound down: a little before it starts, and back up slowly after it ends
  const leads = p.items.some(c => c.lead > 0) ? sounding(p, t0 - 0.5, t1 + 0.25).filter(s => s.c.lead > 0 && lib.get(s.c.media)?.rec.sound) : [];
  const under = t => { let v = 0; for (const s of leads) v = Math.max(v, s.c.lead * clamp(Math.min((t - s.start) / 0.25, (s.start + s.dur - t) / 0.5) + 1, 0, 1)); return Math.max(0, 1 - v); };
  await Promise.all(all.map(async s => {
    const c = s.c, m = lib.get(c.media), off = Math.round((t0 - s.start) * RATE), len = Math.round(s.dur * RATE);
    // each end has a short ramp: across the cut where there is a neighbour, otherwise just inside the clip
    const near = 72, bf = Math.round(s.before * RATE), af = Math.round(s.after * RATE), bi = bf || near, ai = af || near, a = Math.max(0, -bf - off), b = Math.min(n, len + af - off);
    if (b <= a) return;
    const [l, r] = needsWork(c) ? await worked(c, m).read(off + a, b - a) : await read(m, Math.round(c.in * RATE) + off + a, b - a);
    const pan = clamp(c.pan || 0, -1, 1), gl = pan > 0 ? Math.cos(pan * Math.PI / 2) : 1, gr = pan < 0 ? Math.cos(pan * Math.PI / 2) : 1;
    const STEP = 96;
    let g0 = null;
    const gain = i => {
      const lt = (off + i) / RATE; let g = volumeAt(c, clamp(lt, 0, s.dur), s.dur);
      if (ducks && c.duck > 0) { let v = 0; for (const d of ducks) if (d.p) { const q = t0 + i / RATE - d.s.start; const e = clamp(Math.min(q, d.s.dur - q) / FADE + 1, 0, 1); if (e > 0) v = Math.max(v, e * (d.p[Math.min(d.p.length - 1, Math.max(0, Math.floor(srcAt(d.s.c, clamp(q, 0, d.s.dur)) * 20)))] || 0)); } g *= 1 - c.duck * 0.85 * v; }
      if (leads.length && !(c.lead > 0)) g *= under(t0 + i / RATE);
      const x = off + i;
      if (x < bi) { const k = clamp((x + bf) / (bf + bi), 0, 1); g *= s.before > 0.01 ? Math.sin(k * Math.PI / 2) : k; }
      if (x > len - ai) { const k = clamp((len + af - x) / (af + ai), 0, 1); g *= s.after > 0.01 ? Math.sin(k * Math.PI / 2) : k; }
      return g;
    };
    for (let i = a, e; i < b; i = e) {
      e = Math.min(b, i + STEP); for (const k of [bi - off, len - ai - off]) if (k > i && k < e) e = k;       // ramps start and stop exactly on time
      if (g0 === null) g0 = gain(i);
      const g1 = gain(e), d = (g1 - g0) / (e - i);
      if (g0 || g1) for (let j = i, g = g0; j < e; j++, g += d) { L[j] += l[j - a] * g * gl; R[j] += r[j - a] * g * gr; }
      g0 = g1;
    }
  }));
  const v = p.master?.vol ?? 1; if (v !== 1) for (let i = 0; i < n; i++) { L[i] *= v; R[i] *= v; }
  limit(L, R);
  return [L, R];
}

/* ---------- playback: small mixed pieces are queued a little ahead on the device's own clock ---------- */
const PIECE = 0.12;
export class Speaker {
  constructor() { this.on = false; this.gen = 0; this.level = [0, 0]; }
  ensure() { if (!this.ctx) { this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }); this.out = this.ctx.createGain(); this.meter = [0, 1].map(() => { const a = this.ctx.createAnalyser(); a.fftSize = 1024; return a; }); const s = this.ctx.createChannelSplitter(2); this.out.connect(s); s.connect(this.meter[0], 0); s.connect(this.meter[1], 1); this.out.connect(this.ctx.destination); } return this.ctx; }
  /* begins at project time t; resolves when the first piece is ready to be heard */
  async start(p, t, rate = 1) {
    this.stop(); const x = this.ensure(), g = ++this.gen; if (x.state !== 'running') await x.resume().catch(() => {});
    this.p = p; this.rate = rate; this.nodes = new Set(); this.next = t; const first = [];
    for (let i = 0; i < 2; i++) { first.push(await this.make(this.next)); this.next += PIECE * rate; if (g !== this.gen) return false; }
    this.on = true; this.t0 = t; this.at = x.currentTime + 0.05; this.when = this.at;
    for (const b of first) this.play(b);
    this.loop(g);
    return true;
  }
  async make(t) { const n = Math.round(PIECE * this.rate * RATE), [l, r] = await mix(this.p, t, n), b = this.ctx.createBuffer(2, n, RATE); b.copyToChannel(l, 0); b.copyToChannel(r, 1); return b; }
  play(b) { const s = this.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = this.rate; s.connect(this.out); s.start(Math.max(this.when, this.ctx.currentTime)); this.nodes.add(s); s.onended = () => this.nodes.delete(s); this.when += PIECE; }
  async loop(g) {
    while (g === this.gen) {
      if (this.when - this.ctx.currentTime < 0.45) {
        const b = await this.make(this.next).catch(() => null); if (g !== this.gen) return; this.next += PIECE * this.rate;
        if (this.when < this.ctx.currentTime + 0.005) { this.late = (this.late || 0) + 1; const skip = this.ctx.currentTime + 0.05 - this.when; this.when += skip; this.at += skip; }      // fell behind: picture waits for sound
        if (b) this.play(b); else this.when += PIECE;
      } else await new Promise(r => setTimeout(r, 25));
    }
  }
  /* the project time being heard now */
  time() { return this.on ? this.t0 + Math.max(0, this.ctx.currentTime - this.at - (this.ctx.outputLatency || 0)) * this.rate : null; }
  levels() { if (!this.on) return [0, 0]; const a = new Float32Array(1024); return this.meter.map(m => { m.getFloatTimeDomainData(a); let v = 0; for (const x of a) v = Math.max(v, Math.abs(x)); return v; }); }
  stop() { this.gen++; this.on = false; if (this.nodes) for (const s of this.nodes) { try { s.stop(); } catch { /* already over */ } } this.nodes = new Set(); }
}

/* loudest point of a clip, for evening out volumes */
export async function loudest(c) {
  const { peaks, PPS, level } = await import('../media/pcm.js'), p = await peaks(lib.get(c.media)); let v = 0;
  for (let i = Math.floor(c.in * PPS); i < Math.min(p.length, c.out * PPS); i++) v = Math.max(v, level(p[i]));
  return v;
}
export { clipDur, layout };
