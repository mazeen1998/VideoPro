/* Ways for clips, text and stickers to arrive, leave and move while they are on screen.
   o starts as { x:0, y:0, sx:1, sy:1, rot:0, op:1, blur:0, wipe:null }; x and y are shares of the canvas. */
import { EASE, clamp, hash } from '../core/util.js';
const { out, inOut, back, elastic, bounce } = EASE;
const A = (id, name, f, d = 0.5) => ({ id, name, f, d });
const wipe = (x, y) => (k, o) => { o.wipe = [x, y, inOut(k)]; };

/* k runs 0 to 1 as it arrives; leaving plays the same thing backwards */
export const ANIM_IN = [
  A('fade', 'Fade', (k, o) => { o.op *= k; }),
  A('up', 'Rise', (k, o) => { o.y += 0.1 * (1 - out(k)); o.op *= Math.min(1, k * 1.6); }),
  A('down', 'Drop in', (k, o) => { o.y -= 0.1 * (1 - out(k)); o.op *= Math.min(1, k * 1.6); }),
  A('left', 'Slide left', (k, o) => { o.x += 0.14 * (1 - out(k)); o.op *= Math.min(1, k * 1.6); }),
  A('right', 'Slide right', (k, o) => { o.x -= 0.14 * (1 - out(k)); o.op *= Math.min(1, k * 1.6); }),
  A('flyl', 'Fly from right', (k, o) => { o.x += 1.1 * (1 - out(k)); }, 0.6),
  A('flyr', 'Fly from left', (k, o) => { o.x -= 1.1 * (1 - out(k)); }, 0.6),
  A('flyu', 'Fly from below', (k, o) => { o.y += 1.1 * (1 - out(k)); }, 0.6),
  A('flyd', 'Fly from above', (k, o) => { o.y -= 1.1 * (1 - out(k)); }, 0.6),
  A('zoom', 'Grow', (k, o) => { const s = 0.5 + 0.5 * out(k); o.sx *= s; o.sy *= s; o.op *= Math.min(1, k * 2); }),
  A('shrink', 'Shrink in', (k, o) => { const s = 1.7 - 0.7 * out(k); o.sx *= s; o.sy *= s; o.op *= Math.min(1, k * 2); }),
  A('pop', 'Pop', (k, o) => { const s = Math.max(0, back(k)); o.sx *= s; o.sy *= s; }),
  A('elastic', 'Elastic', (k, o) => { const s = Math.max(0, elastic(k)); o.sx *= s; o.sy *= s; }, 0.9),
  A('bounce', 'Bounce', (k, o) => { o.y -= 0.6 * (1 - bounce(k)); o.op *= Math.min(1, k * 5); }, 0.9),
  A('spin', 'Spin', (k, o) => { o.rot -= 360 * (1 - out(k)); const s = 0.2 + 0.8 * out(k); o.sx *= s; o.sy *= s; o.op *= Math.min(1, k * 2); }, 0.7),
  A('swing', 'Swing', (k, o) => { o.rot += 28 * (1 - k) * Math.cos(k * 14); o.op *= Math.min(1, k * 4); }, 0.9),
  A('flipx', 'Flip', (k, o) => { o.sx *= Math.max(0.001, Math.sin(out(k) * Math.PI / 2)); o.op *= Math.min(1, k * 3); }),
  A('flipy', 'Flip up', (k, o) => { o.sy *= Math.max(0.001, Math.sin(out(k) * Math.PI / 2)); o.op *= Math.min(1, k * 3); }),
  A('blur', 'Focus in', (k, o) => { o.blur = 1 - out(k); o.op *= Math.min(1, k * 1.8); }, 0.6),
  A('whip', 'Whip', (k, o) => { o.x += 0.7 * (1 - back(k)); o.sx *= 1 + 0.35 * (1 - k); o.op *= Math.min(1, k * 4); }),
  A('roll', 'Roll in', (k, o) => { o.x -= 0.5 * (1 - out(k)); o.rot -= 200 * (1 - out(k)); o.op *= Math.min(1, k * 2.4); }, 0.7),
  A('wiper', 'Wipe right', wipe(1, 0)), A('wipel', 'Wipe left', wipe(-1, 0)), A('wiped', 'Wipe down', wipe(0, 1)), A('wipeu', 'Wipe up', wipe(0, -1))
];
/* t seconds since it appeared, p how far through its time on screen, s speed */
export const ANIM_LOOP = [
  A('kbin', 'Slow zoom in', (t, o, p, s) => { const k = 1 + 0.18 * p * s; o.sx *= k; o.sy *= k; }),
  A('kbout', 'Slow zoom out', (t, o, p, s) => { const k = 1 + 0.18 * (1 - p) * s; o.sx *= k; o.sy *= k; }),
  A('panl', 'Drift left', (t, o, p, s) => { const k = 1 + 0.16 * s; o.sx *= k; o.sy *= k; o.x += 0.07 * s * (0.5 - p); }),
  A('panr', 'Drift right', (t, o, p, s) => { const k = 1 + 0.16 * s; o.sx *= k; o.sy *= k; o.x -= 0.07 * s * (0.5 - p); }),
  A('panu', 'Drift up', (t, o, p, s) => { const k = 1 + 0.16 * s; o.sx *= k; o.sy *= k; o.y += 0.07 * s * (0.5 - p); }),
  A('pulse', 'Pulse', (t, o, p, s) => { const k = 1 + 0.07 * Math.sin(t * s * 6.2832); o.sx *= k; o.sy *= k; }),
  A('heart', 'Heartbeat', (t, o, p, s) => { const b = (t * s * 1.1) % 1, k = 1 + 0.14 * Math.exp(-((b - 0.12) ** 2) / 0.003) + 0.1 * Math.exp(-((b - 0.34) ** 2) / 0.004); o.sx *= k; o.sy *= k; }),
  A('float', 'Float', (t, o, p, s) => { o.y += 0.014 * Math.sin(t * s * 2.6); o.x += 0.006 * Math.sin(t * s * 1.7); }),
  A('sway', 'Sway', (t, o, p, s) => { o.rot += 7 * Math.sin(t * s * 3.4); }),
  A('shake', 'Shake', (t, o, p, s) => { const n = Math.floor(t * s * 22); o.x += (hash('x' + n) / 4294967296 - 0.5) * 0.018; o.y += (hash('y' + n) / 4294967296 - 0.5) * 0.012; o.rot += (hash('r' + n) / 4294967296 - 0.5) * 3; }),
  A('jelly', 'Jelly', (t, o, p, s) => { const k = 0.09 * Math.sin(t * s * 8); o.sx *= 1 + k; o.sy *= 1 - k; }),
  A('spin', 'Rotate', (t, o, p, s) => { o.rot += (t * s * 120) % 360; }),
  A('bounce', 'Bounce', (t, o, p, s) => { o.y -= 0.045 * Math.abs(Math.sin(t * s * 5)); }),
  A('blink', 'Blink', (t, o, p, s) => { o.op *= (t * s * 1.6) % 1 < 0.55 ? 1 : 0.08; }),
  A('breathe', 'Glow in and out', (t, o, p, s) => { o.op *= 0.62 + 0.38 * Math.cos(t * s * 4); }),
  A('orbit', 'Orbit', (t, o, p, s) => { o.x += 0.03 * Math.cos(t * s * 3); o.y += 0.02 * Math.sin(t * s * 3); })
];
/* animations that work letter by letter, word by word or line by line. dx, dy are in letter heights. */
const U = (id, name, by, f, d = 0.8, share = 0.5) => ({ id, name, by, f, d, share, unit: true });
export const TEXT_IN = [
  U('type', 'Typewriter', 'letter', (k, u) => { u.op = k > 0 ? 1 : 0; }, 1.2, 0.02),
  U('lfade', 'Letters fade', 'letter', (k, u) => { u.op = k; }, 0.9),
  U('lrise', 'Letters rise', 'letter', (k, u) => { u.dy = 0.7 * (1 - out(k)); u.op = Math.min(1, k * 1.7); }, 0.9),
  U('ldrop', 'Letters drop', 'letter', (k, u) => { u.dy = -1.6 * (1 - bounce(k)); u.op = Math.min(1, k * 5); }, 1.1),
  U('lpop', 'Letters pop', 'letter', (k, u) => { u.s = Math.max(0, back(k)); }, 0.9, 0.4),
  U('lspin', 'Letters spin', 'letter', (k, u) => { u.rot = -180 * (1 - out(k)); u.s = out(k); u.op = k; }, 1),
  U('scatter', 'Gather', 'letter', (k, u, i) => { const a = hash('a' + i) / 4294967296 * 6.283; u.dx = Math.cos(a) * 3 * (1 - out(k)); u.dy = Math.sin(a) * 3 * (1 - out(k)); u.rot = (hash('b' + i) / 4294967296 - 0.5) * 240 * (1 - out(k)); u.op = k; }, 1, 0.7),
  U('wfade', 'Words fade', 'word', (k, u) => { u.op = k; }, 0.9),
  U('wrise', 'Words rise', 'word', (k, u) => { u.dy = 0.8 * (1 - out(k)); u.op = Math.min(1, k * 1.7); }, 0.9),
  U('wpop', 'Words pop', 'word', (k, u) => { u.s = Math.max(0, back(k)); u.op = Math.min(1, k * 3); }, 0.9, 0.4),
  U('wstamp', 'Words stamp', 'word', (k, u) => { u.s = 1 + 1.6 * (1 - out(k)); u.op = Math.min(1, k * 2); }, 0.9, 0.35),
  U('lslide', 'Lines slide', 'line', (k, u, i) => { u.dx = (i % 2 ? 5 : -5) * (1 - out(k)); u.op = k; }, 0.8, 0.7)
];
export const TEXT_LOOP = [
  { id: 'wave', name: 'Wave', by: 'letter', unit: true, f: (t, u, i) => { u.dy += 0.16 * Math.sin(t * 5 - i * 0.55); } },
  { id: 'rainbow', name: 'Rainbow', by: 'letter', unit: true, f: (t, u, i) => { u.color = `hsl(${((i * 24 - t * 160) % 360 + 360) % 360} 92% 62%)`; } },
  { id: 'jump', name: 'Jumping letters', by: 'letter', unit: true, f: (t, u, i, n) => { const p = (t * 1.1 - i * 0.07) % 1; u.dy -= p > 0 && p < 0.35 ? 0.42 * Math.sin(p / 0.35 * Math.PI) : 0; } },
  { id: 'flicker', name: 'Neon flicker', by: 'letter', unit: true, f: (t, u, i) => { const n = hash('f' + i + '_' + Math.floor(t * 15)) / 4294967296; u.op *= n > 0.93 - (i % 5 === 2 ? 0.25 : 0) ? 0.25 : 1; } },
  { id: 'wobble', name: 'Wobble', by: 'letter', unit: true, f: (t, u, i) => { u.rot += 9 * Math.sin(t * 7 + i * 1.7); } }
];
const byId = (...lists) => new Map(lists.flat().map(a => [a.id, a]));
export const INMAP = byId(ANIM_IN, TEXT_IN), LOOPMAP = byId(ANIM_LOOP, TEXT_LOOP);

/* how a layer is shifted, sized and faded by its animations at this moment */
export function motion(c, lt, dur) {
  const o = { x: 0, y: 0, sx: 1, sy: 1, rot: 0, op: 1, blur: 0, wipe: null };
  const a = c.aIn && INMAP.get(c.aIn.id), b = c.aOut && INMAP.get(c.aOut.id), l = c.aLoop && LOOPMAP.get(c.aLoop.id);
  if (l && !l.unit) l.f(Math.max(0, lt), o, clamp(lt / dur, 0, 1), c.aLoop.s || 1);
  if (a && !a.unit && lt < c.aIn.d) a.f(clamp(lt / c.aIn.d, 0, 1), o);
  if (b && !b.unit && lt > dur - c.aOut.d) { const w = o.wipe; b.f(clamp((dur - lt) / c.aOut.d, 0, 1), o); if (o.wipe && o.wipe !== w) o.wipe = [-o.wipe[0], -o.wipe[1], o.wipe[2]]; }
  return o;
}
