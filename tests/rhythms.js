/* Made-up rhythms whose beats are known, for checking the beat finder: drums, bass and chords in sixteenth steps. */
const R = 48000;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
const KIT = {
  k: (x, i, v) => { let p = 0; for (let j = 0; j < R * 0.28 && i + j < x.length; j++) { const t = j / R; p += 2 * Math.PI * (48 + 110 * Math.exp(-t * 45)) / R; x[i + j] += Math.sin(p) * Math.exp(-t * 14) * v + rnd() * Math.exp(-t * 700) * v * 0.3; } },
  s: (x, i, v) => { let l = 0; for (let j = 0; j < R * 0.2 && i + j < x.length; j++) { const t = j / R, n = rnd(); l += 0.35 * (n - l); x[i + j] += (l * 0.9 * Math.exp(-t * 22) + Math.sin(2 * Math.PI * 190 * t) * 0.4 * Math.exp(-t * 35)) * v; } },
  h: (x, i, v) => { let l = 0; for (let j = 0; j < R * 0.05 && i + j < x.length; j++) { const t = j / R, n = rnd(); l += 0.5 * (n - l); x[i + j] += (n - l) * Math.exp(-t * 90) * v * 0.5; } },
  b: (x, i, v) => { for (let j = 0; j < R * 0.22 && i + j < x.length; j++) { const t = j / R; x[i + j] += Math.tanh(Math.sin(2 * Math.PI * 55 * t) * 1.6) * 0.6 * v * Math.min(1, t * 200) * Math.min(1, (0.22 - t) * 60); } },
  c: (x, i, v) => { for (let j = 0; j < R * 0.16 && i + j < x.length; j++) { const t = j / R; let y = 0; for (const f of [220, 277, 330]) y += ((f * t) % 1) - 0.5; x[i + j] += y * 0.22 * v * Math.exp(-t * 14) * Math.min(1, t * 300); } }
};
/* beats a minute, sixteenths in a bar, and who plays when: X loud, x softer, o quiet */
export const PATTERNS = {
  rock: [118, 16, { k: 'X.......X.x.....', s: '....X.......X...', h: 'x.x.x.x.x.x.x.x.', b: 'x.x.x.x.x.x.x.x.' }],
  trance: [134, 16, { k: 'X...X...X...X...', h: '..X...X...X...X.', b: '..X...X...X...X.', c: '..x..x..x..x..x.' }],
  dembow: [95, 16, { k: 'X...X...X...X...', s: '...X..X....X..X.', h: 'x.x.x.x.x.x.x.x.', b: 'X..X..X.X..X..X.' }],
  funk: [104, 16, { k: 'X..x......X.....', s: '....X..o.o..X..o', h: 'xxxxxxxxxxxxxxxx', b: 'X..x..x...X...x.' }],
  waltz: [170, 12, { k: 'X...........', c: '....X...X...', b: 'X...........' }],
  boombap: [90, 16, { k: 'X......x..X.....', s: '....X.......X...', h: 'x.x.x.x.x.x.x.x.', b: 'X......x..X..x..' }],
  dnb: [174, 16, { k: 'X.........X.....', s: '....X.......X...', h: 'x.x.x.x.x.x.x.x.', b: 'X.....x...X.....' }],
  onedrop: [148, 16, { k: '........X.......', s: '........X.......', c: '....X.......X...', h: 'x.x.x.x.x.x.x.x.', b: 'X..x..x.........' }],
  polka: [120, 16, { b: 'X...x...X...x...', c: '..X...X...X...X.', h: '..x...x...x...x.' }],
  trap: [146, 16, { k: 'X.....x...X..x..', s: '........X.......', h: 'x.x.x.x.x.xxx.x.', b: 'X.....x...X..x..' }]
};
/* makes one; `drift` 0.02 lets the speed swing by 2 % either way, over and over. The drums rest for four bars in every sixteen. */
export function rhythm(id, { secs = 46, drift = 0, turn = 30 } = {}) {
  const [bpm, len, p] = PATTERNS[id], x = new Float32Array(secs * R), beats = [], bars = [];
  for (let n = 0, t = 0; t < secs - 0.5; n++, t += 15 / (bpm * (1 + drift * Math.sin(2 * Math.PI * t / turn)))) {
    const bar = Math.floor(n / len), part = Math.floor(bar / 4) % 4; if (n % 4 === 0) beats.push(t); if (n % len === 0) bars.push(t);
    for (const [k, q] of Object.entries(p)) { if (part === 2 && (k === 'k' || k === 's')) continue; if (bar < 4 && k === 'h') continue; const ch = q[n % len]; if (ch !== '.') KIT[k](x, Math.round(t * R), { X: 1, x: 0.7, o: 0.35 }[ch] * (k === 'h' ? 0.6 : 0.8)); }
  }
  return { x, bpm, beats, bars };
}
/* how many of the found beats fall on a real one, 0 to 1. Counting twice as fast is fine too, then every second one is half-way between. */
export function hits(found, real, slack = 0.045) {
  const t = found.slice(3, -3), gap = l => { const g = l.slice(1).map((x, i) => x - l[i]).sort((a, b) => a - b); return g[g.length >> 1]; }; if (t.length < 4) return 0;
  const to = gap(t) < gap(real) * 0.7 ? real.flatMap((x, i) => i + 1 < real.length ? [x, (x + real[i + 1]) / 2] : [x]) : real; let ok = 0, i = 0;
  for (const x of t) { while (i + 1 < to.length && Math.abs(to[i + 1] - x) <= Math.abs(to[i] - x)) i++; if (Math.abs(to[i] - x) < slack) ok++; }
  return ok / t.length;
}
