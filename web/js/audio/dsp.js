/* Sound processing. Every stage takes sound in pieces of any size and gives back what it has finished, so long clips
   can be worked through as they are read. A piece is [left, right]. */
const TAU = Math.PI * 2;
export const cat = parts => { let n = 0; for (const p of parts) n += p[0].length; const l = new Float32Array(n), r = new Float32Array(n); n = 0; for (const p of parts) { l.set(p[0], n); r.set(p[1], n); n += p[0].length; } return [l, r]; };

/* ---------- Fourier transform ---------- */
export class FFT {
  constructor(n) {
    this.n = n; this.rev = new Uint32Array(n); this.c = new Float32Array(n / 2); this.s = new Float32Array(n / 2);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.rev[i] = r; }
    for (let i = 0; i < n / 2; i++) { this.c[i] = Math.cos(TAU * i / n); this.s[i] = Math.sin(TAU * i / n); }
  }
  run(re, im, inverse) {
    const { n, rev, c, s } = this, g = inverse ? 1 : -1;
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) {
      const h = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < h; j++, k += step) {
        const a = i + j, b = a + h, wr = c[k], wi = g * s[k], xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
    if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
}

/* ---------- steady background noise ---------- */
export class Denoise {
  constructor(rate, amount) {
    const N = this.N = 1024; this.H = 256; this.f = new FFT(N); this.win = Float32Array.from({ length: N }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos(TAU * i / N)));
    this.over = 1 + amount * 4; this.floor = 0.32 * (1 - amount) + 0.025; this.ch = [0, 1].map(() => ({ in: new Float32Array(N), out: new Float32Array(N) }));
    const B = N / 2 + 1; this.pow = new Float32Array(B); this.gain = new Float32Array(B).fill(1); this.mins = Array.from({ length: 8 }, () => new Float32Array(B).fill(1e9)); this.noise = new Float32Array(B).fill(1e-9);
    this.fill = 0; this.seen = 0; this.drop = N - this.H; this.re = new Float32Array(N); this.im = new Float32Array(N);
  }
  /* both ears are done in one transform: left as the real part, right as the imaginary part */
  hop(out, at) {
    const { N, H, win, re, im, pow, gain, noise } = this, [a, b] = this.ch, B = N / 2;
    for (let i = 0; i < N; i++) { re[i] = a.in[i] * win[i]; im[i] = b.in[i] * win[i]; }
    this.f.run(re, im, false);
    // complete silence (before the file starts, or a muted gap) says nothing about the noise, so it is not learned from
    let loud = 0; for (let i = 0; i < N; i += 4) loud += a.in[i] * a.in[i] + b.in[i] * b.in[i];
    this.live = loud > 1e-9 * N ? (this.live || 0) + 1 : 0;
    const learn = this.live > 5, m = this.mins[Math.floor(this.seen / 56) % 8], fresh = this.seen % 56 === 0;
    for (let k = 0; k <= B; k++) {
      const j = (N - k) % N, e = re[k] * re[k] + im[k] * im[k] + re[j] * re[j] + im[j] * im[j];
      pow[k] = learn ? pow[k] * 0.7 + e * 0.3 : e;
      if (learn) m[k] = fresh ? pow[k] : Math.min(m[k], pow[k]);
    }
    if (learn && this.seen++ % 8 === 0) for (let k = 0; k <= B; k++) { let v = 1e9; for (const q of this.mins) if (q[k] < v) v = q[k]; noise[k] = v * 1.7; }
    let last = 1;
    for (let k = 0; k <= B; k++) { let g = 1 - this.over * noise[k] / (pow[k] + 1e-12); g = g < this.floor ? this.floor : g; g = 0.35 * last + 0.65 * g; last = g; gain[k] += (g - gain[k]) * (g > gain[k] ? 0.7 : 0.22); }
    for (let k = 0; k <= B; k++) { const g = gain[k], j = (N - k) % N; re[k] *= g; im[k] *= g; if (j !== k) { re[j] *= g; im[j] *= g; } }
    this.f.run(re, im, true);
    for (const [c, x, o] of [[a, re, out[0]], [b, im, out[1]]]) { for (let i = 0; i < N; i++) c.out[i] += x[i] * win[i] * 0.5; o.set(c.out.subarray(0, H), at); c.out.copyWithin(0, H); c.out.fill(0, N - H); c.in.copyWithin(0, H); }
  }
  push([l, r]) {
    const { N, H } = this, hops = Math.floor((this.fill + l.length) / H), out = [new Float32Array(hops * H), new Float32Array(hops * H)];
    let p = 0, w = 0;
    while (p < l.length) {
      const k = Math.min(H - this.fill, l.length - p), at = N - H + this.fill;
      this.ch[0].in.set(l.subarray(p, p + k), at); this.ch[1].in.set(r.subarray(p, p + k), at); this.fill += k; p += k;
      if (this.fill === H) { this.hop(out, w); w += H; this.fill = 0; }
    }
    const d = Math.min(this.drop, out[0].length); this.drop -= d;
    return [out[0].subarray(d), out[1].subarray(d)];
  }
  end() { return this.push([new Float32Array(this.N), new Float32Array(this.N)]); }
}

/* ---------- speed and pitch ----------
   map(out second) gives the source second; pitch raises or lowers the voice; keep holds the pitch steady when the
   speed changes. Short overlapping pieces are laid down, each one nudged to line up with the piece before it. */
export class Stretch {
  constructor(rate, map, total, { pitch = 1, keep = true } = {}) {
    Object.assign(this, { rate, map, pitch, keep, N: 2048, H: 1024, R: 480, total: Math.round(total * rate) });
    this.buf = [new Float32Array(0), new Float32Array(0)]; this.base = 0; this.made = 0; this.k = 0; this.prev = null;
    this.win = Float32Array.from({ length: this.N }, (_, i) => 0.5 - 0.5 * Math.cos(TAU * (i + 0.5) / this.N));
    this.tail = [new Float32Array(this.H), new Float32Array(this.H)]; this.mid = [new Float32Array(0), new Float32Array(0)]; this.midBase = 0;
  }
  add([l, r]) { const [a, b] = this.buf, x = new Float32Array(a.length + l.length), y = new Float32Array(x.length); x.set(a); x.set(l, a.length); y.set(b); y.set(r, b.length); this.buf = [x, y]; }
  trim(from) { const d = Math.floor(from - this.base); if (d > 65536) { this.buf = this.buf.map(b => b.slice(d)); this.base += d; } }
  push(p, last) {
    this.add(p);
    return this.keep || this.pitch !== 1 ? this.overlap(last) : this.plain(last);
  }
  end() { return this.push([new Float32Array(this.rate / 2), new Float32Array(this.rate / 2)], true); }
  /* no pitch keeping: like a tape running faster or slower */
  plain(last) {
    const [L, R] = this.buf, n = L.length, room = Math.min(this.total - this.made, n * 11 + 10), o = [new Float32Array(room), new Float32Array(room)], stop = this.made + room;
    let i = 0;
    for (; this.made < stop; this.made++, i++) {
      const s = this.map(this.made / this.rate) * this.rate, e = this.map((this.made + 1) / this.rate) * this.rate, x = s - this.base, w = Math.max(1, Math.min(64, Math.round(e - s)));
      if (x + w + 1 >= n && !last) break;
      let a = 0, b = 0;
      for (let j = 0; j < w; j++) { const q = x + j, f = Math.floor(q), k = q - f; if (f >= 0 && f + 1 < n) { a += L[f] * (1 - k) + L[f + 1] * k; b += R[f] * (1 - k) + R[f + 1] * k; } }
      o[0][i] = a / w; o[1][i] = b / w;
    }
    this.trim(this.map(this.made / this.rate) * this.rate - 100);
    return [o[0].subarray(0, i), o[1].subarray(0, i)];
  }
  overlap(last) {
    const { N, H, R, rate, pitch, win } = this, need = Math.ceil(this.total * pitch) + N, parts = [];
    for (;;) {
      const pos = this.k * H;                             // place in the stretched sound, before the pitch step
      if (pos > need) break;
      const ideal = this.map(pos / rate / pitch) * rate, n = this.buf[0].length;
      if (ideal + N + R + 2 > this.base + n && !last) break;
      let at = Math.round(ideal);
      if (this.prev !== null) at = this.match(at, this.prev + H);
      const seg = [new Float32Array(H), new Float32Array(H)];
      for (let c = 0; c < 2; c++) { const b = this.buf[c], t = this.tail[c], o = seg[c], q = at - this.base; for (let i = 0; i < H; i++) { o[i] = t[i] + (b[q + i] || 0) * win[i]; t[i] = (b[q + H + i] || 0) * win[H + i]; } }
      if (this.prev === null) for (let c = 0; c < 2; c++) for (let i = 0; i < H; i++) seg[c][i] = this.buf[c][at - this.base + i] || 0;
      parts.push(seg); this.prev = at; this.k++;
      this.trim(Math.min(at, ideal) - N - R);
    }
    if (parts.length) { const j = cat([this.mid, ...parts]); this.mid = j; }
    if (pitch === 1) { const k = Math.min(this.mid[0].length, this.total - this.made), o = [this.mid[0].subarray(0, k), this.mid[1].subarray(0, k)]; this.mid = this.mid.map(x => x.slice(k)); this.made += k; return o; }
    // the pitch step reads the stretched sound faster or slower
    const [A, B] = this.mid, len = A.length; let m = this.made, cnt = 0;
    const max = Math.min(this.total - this.made, Math.max(0, Math.floor((this.midBase + len - 2 - (pitch > 1 ? pitch : 1)) / pitch) - this.made));
    const x = [new Float32Array(max), new Float32Array(max)];
    const at = (X, q) => { const f = Math.floor(q), k = q - f; return (X[f] || 0) * (1 - k) + (X[f + 1] || 0) * k; }, half = pitch > 1.2 ? pitch / 2 : 0;
    for (; cnt < max; cnt++, m++) { const q = m * pitch - this.midBase; x[0][cnt] = half ? (at(A, q) + at(A, q + half)) / 2 : at(A, q); x[1][cnt] = half ? (at(B, q) + at(B, q + half)) / 2 : at(B, q); }
    this.made += cnt;
    const cut = Math.max(0, Math.floor(this.made * pitch - this.midBase) - 4); this.mid = this.mid.map(v => v.slice(cut)); this.midBase += cut;
    return x;
  }
  /* finds the nudge that lines the next piece up with where the last one was heading */
  match(at, want) {
    const { R, H } = this, [L, Q] = this.buf, w = want - this.base, a = at - this.base;
    if (Math.abs(at - want) < 2) return want;
    let best = 0, top = -Infinity;
    const score = (d, st, sp) => { let s = 0, e = 1e-9; for (let i = 0; i < H; i += sp) { const x = (L[a + d + i] || 0) + (Q[a + d + i] || 0); s += x * ((L[w + i] || 0) + (Q[w + i] || 0)); e += x * x; } return s / Math.sqrt(e); };
    for (let d = -R; d <= R; d += 8) { const s = score(d, 8, 8); if (s > top) { top = s; best = d; } }
    const c = best; top = -Infinity;
    for (let d = c - 8; d <= c + 8; d++) { const s = score(d, 1, 3); if (s > top) { top = s; best = d; } }
    return at + best;
  }
}

/* ---------- tone ---------- */
export class Biquad {
  constructor(type, rate, f, q = 0.707, gain = 0) {
    const w = TAU * Math.min(f, rate * 0.49) / rate, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = 10 ** (gain / 40), sq = 2 * Math.sqrt(A) * al; let b0, b1, b2, a0, a1, a2;
    if (type === 'low') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'high') { b0 = (1 + c) / 2; b1 = -1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'band') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else if (type === 'lowshelf') { b0 = A * (A + 1 - (A - 1) * c + sq); b1 = 2 * A * (A - 1 - (A + 1) * c); b2 = A * (A + 1 - (A - 1) * c - sq); a0 = A + 1 + (A - 1) * c + sq; a1 = -2 * (A - 1 + (A + 1) * c); a2 = A + 1 + (A - 1) * c - sq; }
    else { b0 = A * (A + 1 + (A - 1) * c + sq); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - sq); a0 = A + 1 - (A - 1) * c + sq; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - sq; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; this.z = new Float64Array(4);
  }
  run(x, ch = 0) { const { b0, b1, b2, a1, a2, z } = this, o = ch * 2; let z1 = z[o], z2 = z[o + 1]; for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; } z[o] = z1; z[o + 1] = z2; return x; }
  push(p) { this.run(p[0], 0); this.run(p[1], 1); return p; }
}
export const EQ_BANDS = [['lowshelf', 70, 0.8, 'Bass'], ['peak', 240, 0.9, 'Low mid'], ['peak', 1000, 0.9, 'Middle'], ['peak', 3600, 0.9, 'Presence'], ['highshelf', 9500, 0.8, 'Treble']];
export const EQ_PRESETS = [['Flat', [0, 0, 0, 0, 0]], ['Bass boost', [8, 3, 0, 0, 0]], ['Treble boost', [0, 0, 0, 3, 7]], ['Voice', [-6, -2, 2, 5, 2]], ['Warm', [4, 3, 0, -2, -3]], ['Loudness', [6, 1, -2, 2, 5]], ['Podcast', [-3, 2, 1, 4, 1]], ['Dance', [7, 0, -2, 2, 4]], ['Soft', [1, 1, 0, -4, -6]]];
const soft = x => (x > 0.8 ? 0.8 + 0.2 * Math.tanh((x - 0.8) * 5) : x < -0.8 ? -0.8 - 0.2 * Math.tanh((-x - 0.8) * 5) : x);

class Reverb {
  constructor(rate, { size = 0.8, damp = 0.35, wet = 0.35, dry = 0.8, pre = 0 }) {
    const k = rate / 44100; this.wet = wet; this.dry = dry; this.fb = 0.7 + size * 0.27; this.damp = damp;
    this.comb = [0, 23].map(s => [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map(n => ({ b: new Float32Array(Math.round((n + s) * k)), i: 0, z: 0 })));
    this.all = [0, 23].map(s => [556, 441, 341, 225].map(n => ({ b: new Float32Array(Math.round((n + s) * k)), i: 0 }))); this.pre = new Float32Array(Math.max(1, Math.round(pre * rate))); this.pi = 0;
  }
  push([l, r]) {
    const { fb, damp, wet, dry, pre } = this;
    for (let n = 0; n < l.length; n++) {
      const d = pre[this.pi]; pre[this.pi] = (l[n] + r[n]) * 0.015; if (++this.pi >= pre.length) this.pi = 0;
      const o = [0, 0];
      for (let c = 0; c < 2; c++) { let s = 0; for (const q of this.comb[c]) { const y = q.b[q.i]; q.z = y * (1 - damp) + q.z * damp; q.b[q.i] = d + q.z * fb; if (++q.i >= q.b.length) q.i = 0; s += y; } for (const q of this.all[c]) { const y = q.b[q.i]; q.b[q.i] = s + y * 0.5; s = y - s; if (++q.i >= q.b.length) q.i = 0; } o[c] = s; }
      l[n] = l[n] * dry + o[0] * wet * 3; r[n] = r[n] * dry + o[1] * wet * 3;
    }
    return [l, r];
  }
}
class Echo {
  constructor(rate, { time = 0.28, fb = 0.45, wet = 0.5, cross = false, lp = 0.5 }) { this.n = Math.round(time * rate); this.b = [new Float32Array(this.n), new Float32Array(this.n)]; this.i = 0; Object.assign(this, { fb, wet, cross, lp }); this.z = [0, 0]; }
  push(p) { const { b, n, fb, wet, cross, lp, z } = this; for (let i = 0; i < p[0].length; i++) { const a = b[0][this.i], c = b[1][this.i]; z[0] += (a - z[0]) * lp; z[1] += (c - z[1]) * lp; b[0][this.i] = p[0][i] + (cross ? z[1] : z[0]) * fb; b[1][this.i] = p[1][i] + (cross ? z[0] : z[1]) * fb; if (++this.i >= n) this.i = 0; p[0][i] += a * wet; p[1][i] += c * wet; } return p; }
}
const each = f => class { constructor(rate, o = {}) { this.rate = rate; this.o = o; this.n = 0; this.z = {}; } push(p) { for (let i = 0; i < p[0].length; i++, this.n++) { p[0][i] = f(p[0][i], this.n / this.rate, this.o, this.z, 0); p[1][i] = f(p[1][i], this.n / this.rate, this.o, this.z, 1); } return p; } };
const Ring = each((x, t, o) => x * (1 - o.k) + x * Math.sin(TAU * o.f * t) * o.k * 1.3);
const Drive = each((x, t, o) => Math.tanh(x * o.k) * o.g);
const Trem = each((x, t, o) => x * (1 - o.k * (0.5 + 0.5 * Math.sin(TAU * o.f * t))));
const Crush = each((x, t, o, z, c) => { const k = 'h' + c, m = 'm' + c; z[m] = (z[m] || 0) + 1; if (z[m] >= o.hold) { z[m] = 0; z[k] = Math.round(x * o.steps) / o.steps; } return z[k] || 0; });
const Hiss = each((x, t, o) => x + (Math.random() - 0.5) * o.k);
class Wobble {                                              // a delay whose length keeps changing: vibrato, chorus, flanging
  constructor(rate, { f = 5, depth = 0.002, base = 0.004, mix = 1, fb = 0 }) { Object.assign(this, { rate, f, depth, base, mix, fb }); this.n = Math.ceil((base + depth * 2) * rate) + 4; this.b = [new Float32Array(this.n), new Float32Array(this.n)]; this.i = 0; this.t = 0; }
  push(p) { const { b, n, rate } = this; for (let i = 0; i < p[0].length; i++, this.t++) { const d = (this.base + this.depth * (1 + Math.sin(TAU * this.f * this.t / rate))) * rate, q = (this.i - d + n * 2) % n, f = Math.floor(q), k = q - f; for (let c = 0; c < 2; c++) { const y = b[c][f % n] * (1 - k) + b[c][(f + 1) % n] * k; b[c][this.i] = p[c][i] + y * this.fb; p[c][i] = p[c][i] * (1 - this.mix) + y * this.mix; } if (++this.i >= n) this.i = 0; } return p; }
}
const B = (t, f, q, g) => r => new Biquad(t, r, f, q, g);
const V = (id, name, pitch, ...st) => ({ id, name, pitch, st });
export const VOICES = [
  V('chip', 'Chipmunk', 1.62), V('child', 'Child', 1.28, B('highshelf', 5000, 0.7, 3)), V('high', 'Higher', 1.14), V('low', 'Lower', 0.87), V('deep', 'Deep', 0.74, B('lowshelf', 160, 0.7, 4)),
  V('giant', 'Giant', 0.58, B('lowshelf', 120, 0.7, 6), r => new Reverb(r, { size: 0.6, wet: 0.22, dry: 0.9 })), V('monster', 'Monster', 0.62, r => new Drive(r, { k: 3.2, g: 0.6 }), r => new Wobble(r, { f: 0.7, depth: 0.004, base: 0.008, mix: 0.5 })),
  V('robot', 'Robot', 1, r => new Ring(r, { f: 52, k: 0.75 }), r => new Wobble(r, { f: 0.05, depth: 0.0002, base: 0.0095, mix: 0.5, fb: 0.72 })), V('alien', 'Alien', 1.2, r => new Ring(r, { f: 240, k: 0.5 }), r => new Wobble(r, { f: 5.5, depth: 0.0022, base: 0.003, mix: 0.6 })),
  V('phone', 'Telephone', 1, B('high', 420), B('high', 420), B('low', 3100), B('low', 3100), r => new Drive(r, { k: 2.2, g: 0.62 })), V('radio', 'Old radio', 1, B('high', 520), B('low', 3600), B('peak', 1500, 0.8, 6), r => new Drive(r, { k: 3, g: 0.5 }), r => new Hiss(r, { k: 0.012 })),
  V('mega', 'Megaphone', 1, B('high', 650), B('low', 4200), B('peak', 2000, 1.1, 9), r => new Drive(r, { k: 5, g: 0.42 }), r => new Echo(r, { time: 0.09, fb: 0.2, wet: 0.25 })),
  V('echo', 'Echo', 1, r => new Echo(r, { time: 0.3, fb: 0.46, wet: 0.5, cross: true })), V('hall', 'Concert hall', 1, r => new Reverb(r, { size: 0.86, damp: 0.3, wet: 0.34, dry: 0.78, pre: 0.02 })), V('room', 'Small room', 1, r => new Reverb(r, { size: 0.35, damp: 0.5, wet: 0.3, dry: 0.85 })), V('cave', 'Cave', 0.97, r => new Echo(r, { time: 0.19, fb: 0.5, wet: 0.4, cross: true }), r => new Reverb(r, { size: 0.96, damp: 0.15, wet: 0.42, dry: 0.65, pre: 0.03 })),
  V('stadium', 'Stadium', 1, B('high', 180), r => new Echo(r, { time: 0.42, fb: 0.35, wet: 0.4, cross: true, lp: 0.3 }), r => new Reverb(r, { size: 0.9, damp: 0.4, wet: 0.24, dry: 0.8 })),
  V('water', 'Under water', 0.95, B('low', 520), B('low', 620), r => new Wobble(r, { f: 2.3, depth: 0.0035, base: 0.003, mix: 0.8 }), B('lowshelf', 200, 0.7, 5)), V('tape', 'Worn tape', 1, r => new Wobble(r, { f: 0.9, depth: 0.0028, base: 0.002, mix: 1 }), B('low', 6500), r => new Hiss(r, { k: 0.008 })),
  V('game', 'Video game', 1, r => new Crush(r, { hold: 6, steps: 14 })), V('shiver', 'Shiver', 1, r => new Trem(r, { f: 8.5, k: 0.75 }), r => new Wobble(r, { f: 7, depth: 0.0012, base: 0.001, mix: 1 }))
];
export const VMAP = new Map(VOICES.map(v => [v.id, v]));

/* the whole chain for one clip */
export class Chain {
  constructor(rate, { map, total, keep, voice, dn, eq, speed = 1 }) {
    const v = VMAP.get(voice), high = v ? v.pitch : 1, tape = keep === false && high !== 1, pitch = tape ? Math.min(4, Math.max(0.25, high * speed)) : high; this.st = [];        // tape: the voice also gets higher with the speed
    if (dn > 0) this.st.push(new Denoise(rate, dn));
    if (map || pitch !== 1) this.st.push(new Stretch(rate, map || (t => t), total, { pitch, keep: tape || keep !== false }));
    if (v) for (const f of v.st) this.st.push(f(rate));
    if (eq && eq.some(x => x)) EQ_BANDS.forEach(([t, f, q], i) => { if (eq[i]) this.st.push(new Biquad(t, rate, f, q, eq[i])); });
  }
  push(p, from = 0) { for (let i = from; i < this.st.length; i++) p = this.st[i].push(p); return p; }
  end() { const out = []; this.st.forEach((s, i) => { if (s.end) { const p = s.end(); if (p[0].length) out.push(this.push(p, i + 1)); } }); return out.length ? cat(out) : [new Float32Array(0), new Float32Array(0)]; }
}
export function limit(l, r) { for (const x of [l, r]) for (let i = 0; i < x.length; i++) x[i] = soft(x[i]); }
