/* Small helpers shared by every part of VideoPro */

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const uid = () => Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 8);
export const clone = o => JSON.parse(JSON.stringify(o));
export const sleep = ms => new Promise(r => setTimeout(r, ms));
/* lets the page answer clicks during long work. Unlike a timer, this isn't slowed down when the window is behind others. */
const line = new MessageChannel(), waiting = []; line.port1.onmessage = () => waiting.shift()?.();
export const breathe = () => new Promise(r => { waiting.push(r); line.port2.postMessage(0); });
export const mod = (a, n) => ((a % n) + n) % n;

/* 1:02:03 or 02:03, with tenths or frames when asked */
export function fmtTime(t, { frames = 0, tenths = false } = {}) {
  t = Math.max(0, t || 0);
  if (frames) t = Math.floor(t * frames + 1e-4) / frames;
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = Math.floor(t + 1e-6) % 60, p = n => String(n).padStart(2, '0');
  let r = (h ? h + ':' : '') + p(m) + ':' + p(s);
  if (tenths) r += '.' + Math.floor((t * 10 + 1e-6) % 10);
  if (frames) r += ':' + p(Math.floor((t - Math.floor(t + 1e-6)) * frames + 1e-3));
  return r;
}
export const fmtSize = b => (b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB' : (b / 1073741824).toFixed(2) + ' GB');

export class Emitter {
  constructor() { this.map = new Map(); }
  on(names, fn) {
    for (const n of names.split(' ')) { if (!this.map.has(n)) this.map.set(n, new Set()); this.map.get(n).add(fn); }
    return () => { for (const n of names.split(' ')) this.map.get(n)?.delete(fn); };
  }
  emit(name, arg) { const s = this.map.get(name); if (s) for (const fn of [...s]) fn(arg); }
}

export function debounce(fn, ms) {
  let h = 0;
  const f = (...a) => { clearTimeout(h); h = setTimeout(() => { h = 0; fn(...a); }, ms); };
  f.flush = (...a) => { if (h) { clearTimeout(h); h = 0; fn(...a); } };
  return f;
}
/* runs at most once per screen refresh, with the latest arguments */
export function rafThrottle(fn) {
  let h = 0, last;
  return (...a) => { last = a; if (!h) h = requestAnimationFrame(() => { h = 0; fn(...last); }); };
}

/* ---------- easing ---------- */
const bounceOut = t => {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75;
  if (t < 2.5 / 2.75) return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375;
  return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375;
};
export const EASE = {
  linear: t => t,
  in: t => t * t * t,
  out: t => 1 - (1 - t) ** 3,
  inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  back: t => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  elastic: t => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1),
  bounce: bounceOut,
  hold: () => 0
};
export const EASE_NAMES = { linear: 'Linear', in: 'Ease in', out: 'Ease out', inOut: 'Ease in and out', back: 'Overshoot', elastic: 'Elastic', bounce: 'Bounce', hold: 'Hold' };

/* ---------- colour ---------- */
export function rgbOf(hex) {
  let h = String(hex || '#000').replace('#', '');
  if (h.length === 3) h = [...h].map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export const hexOf = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v * 255), 0, 255).toString(16).padStart(2, '0')).join('');
export const rgba = (hex, a) => { const [r, g, b] = rgbOf(hex); return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`; };
export function hsv2rgb(h, s, v) {
  const f = n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}
export function rgb2hsv(r, g, b) {
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  let h = 0;
  if (d) h = v === r ? ((g - b) / d) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [mod(h / 6, 1), v ? d / v : 0, v];
}

/* repeatable random numbers: the same seed always gives the same list */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; }

/* index of the last entry in a sorted list that is not above v, or -1 */
export function lastAtOrBelow(arr, v, n = arr.length) {
  let a = 0, b = n;
  while (a < b) { const m = (a + b) >> 1; if (arr[m] <= v) a = m + 1; else b = m; }
  return a - 1;
}
