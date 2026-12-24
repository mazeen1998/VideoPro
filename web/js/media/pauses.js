/* Finds the parts of a recording in which nobody speaks, so that they can be cut out. It goes by loudness alone: what is
   much quieter than the speech, for long enough, is a pause. */
import { PPS } from './pcm.js';

const DB = Float32Array.from({ length: 256 }, (_, v) => (v ? Math.max(-70, 40 * Math.log10(v / 255)) : -70));
export const PAUSES = { gate: 0.5, shortest: 0.5, room: 0.12 };

/* values: how loud it is, 100 times a second, as peaks() gives it. a, b: the used part, in seconds of the file.
   gate: from 0 to 1, how loud something may be and still count as quiet. shortest: shorter gaps stay, in seconds.
   room: what is left before and after words, in seconds. Gives the stretches to cut */
export function pausesIn(values, a, b, { gate, shortest, room } = PAUSES) {
  const i0 = Math.max(0, Math.floor(a * PPS)), n = Math.min(values.length, Math.ceil(b * PPS)) - i0; if (n < 20) return { cuts: [], gone: 0 };
  const d = new Float32Array(n); for (let i = 0; i < n; i++) { const k = i0 + i; d[i] = Math.max(DB[values[k]], i ? DB[values[k - 1]] - 3 : -70, i < n - 1 ? DB[values[k + 1]] - 3 : -70); }
  const s = Float32Array.from(d).sort(), floor = s[Math.floor(n * 0.08)], top = s[Math.floor(n * 0.97)]; if (top - floor < 9 || top < -52) return { cuts: [], gone: 0, flat: true };
  const on = floor + (top - floor) * (0.2 + 0.44 * gate), off = on - Math.min(4, (top - floor) * 0.1), runs = []; let from = -1;               // runs of sound; it has to get a little quieter again before it counts as over
  for (let i = 0; i <= n; i++) { if (from < 0 ? i < n && d[i] > on : i === n || d[i] <= off) { if (from < 0) from = i; else { runs.push([from, i]); from = -1; } } }
  // a click or a smack of the lips on its own isn't speech
  const words = runs.filter(([x, y], i) => y - x >= 7 || (i && x - runs[i - 1][1] < 18) || (i < runs.length - 1 && runs[i + 1][0] - y < 18)), cuts = []; if (!words.length) return { cuts: [], gone: 0, flat: true };
  const gap = (x, y, first, last) => { if ((y - x) / PPS < shortest) return; const p = first ? a : (i0 + x) / PPS + room + 0.06, q = last ? b : (i0 + y) / PPS - room - 0.04; if (q - p >= 0.1) cuts.push([p, q]); };              // words end softly and begin softly
  gap(0, words[0][0], true, false); for (let i = 1; i < words.length; i++) gap(words[i - 1][1], words[i][0]); gap(words[words.length - 1][1], n, false, true);
  return { cuts, gone: cuts.reduce((t, [x, y]) => t + y - x, 0) };
}
