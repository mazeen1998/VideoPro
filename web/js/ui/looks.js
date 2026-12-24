/* The little pictures on the cards. Each one is really made by the picture engine, from the frame the user is looking at. */
import { Compositor } from '../render/compositor.js';
import { FXMAP } from '../render/fx.js';
import { TX, TEXT_STYLES, TITLES, drawText } from '../render/text.js';
import { drawSticker } from '../render/stickers.js';
import { INMAP } from '../render/anim.js';
import { newProject, newClip, describe } from '../core/project.js';
import { ed } from '../core/editor.js';
import { pref } from '../core/store.js';

const N = 132, kept = new Map(), jobs = [];
let comp = null, cv = null, ta = null, tb = null, rev = 0, busy = false, live = null;

/* a drawn scene for when there is no picture yet */
function scene(v) {
  const c = new OffscreenCanvas(N * 2, N * 2), x = c.getContext('2d'), h = N * 2, g = x.createLinearGradient(0, 0, 0, h);
  for (const [k, s] of v ? [[0, '#1d2a52'], [0.6, '#b3506f'], [1, '#f0a06a']] : [[0, '#3f7fc4'], [0.62, '#f3cfa0'], [1, '#f8e8cc']]) g.addColorStop(k, s);
  x.fillStyle = g; x.fillRect(0, 0, h, h); x.fillStyle = v ? '#ffe9c4' : '#fff6d8'; x.beginPath(); x.arc(h * 0.72, h * 0.3, h * 0.09, 0, 7); x.fill();
  for (const [col, y, a, f] of v ? [['#4b3a6e', 0.66, 0.05, 0.31], ['#241d3c', 0.8, 0.05, 0.47]] : [['#7ba37c', 0.64, 0.05, 0.37], ['#38704b', 0.78, 0.05, 0.52]]) { x.fillStyle = col; x.beginPath(); x.moveTo(0, h); for (let i = 0; i <= 40; i++) x.lineTo(h * i / 40, h * (y + a * Math.sin(i * f + y * 20))); x.lineTo(h, h); x.fill(); }
  x.fillStyle = v ? '#1a1430' : '#c8402f'; x.beginPath(); x.moveTo(h * 0.2, h * 0.86); x.lineTo(h * 0.31, h * 0.56); x.lineTo(h * 0.42, h * 0.86); x.fill(); x.fillStyle = v ? '#ffcf70' : '#f7ead6'; x.beginPath(); x.moveTo(h * 0.27, h * 0.86); x.lineTo(h * 0.31, h * 0.66); x.lineTo(h * 0.35, h * 0.86); x.fill();
  return c;
}
function setup() { if (comp && !comp.g.lost()) return; cv = new OffscreenCanvas(N, N); comp = new Compositor(cv, { keep: true }); ta = comp.g.upload(null, scene(0), N * 2, N * 2); tb = comp.g.upload(null, scene(1), N * 2, N * 2); }
/* takes the picture now on the stage. without: a look to leave out of it, so a filter isn't shown twice */
export function sample(player, { id, without } = {}) {
  setup(); const p = ed.p; rev++; for (const [k, b] of kept) if (!k.startsWith(rev + ':')) { b.close(); kept.delete(k); }
  let src = scene(0);
  if (p && player && (p.main.length || p.items.length)) {
    const q = without && id ? { ...p, main: p.main.map(c => (c.id === id ? { ...c, [without]: undefined } : c)), items: p.items.map(c => (c.id === id ? { ...c, [without]: undefined } : c)) } : p, t = player.shown(ed.t), c = new OffscreenCanvas(N * 2, N * 2), x = c.getContext('2d', { willReadFrequently: true }), s = player.canvas, k = Math.max(c.width / s.width, c.height / s.height);
    try { player.comp.render(q, describe(q, t), player.src); x.drawImage(s, (c.width - s.width * k) / 2, (c.height - s.height * k) / 2, s.width * k, s.height * k); player.paint(describe(p, t)); const d = x.getImageData(0, 0, c.width, c.height).data; let sum = 0; for (let i = 0; i < d.length; i += 404) sum += d[i] + d[i + 1] + d[i + 2]; if (sum / (d.length / 404) > 40) src = c; } catch { /* the drawn scene will do */ }
  }
  ta = comp.g.upload(ta, src, N * 2, N * 2);
}
const pics = { get: it => ({ tex: it.c.media === 'b' ? tb : ta, w: N * 2, h: N * 2, rot: 0 }), image: () => null };
const vid = (o = {}) => newClip('video', { media: 'a', in: 0, out: 4, ...o }), P = o => Object.assign(newProject({ w: 1080, h: 1080 }), o), dark = { type: 'color', color: '#2a2a2d' };
/* moments at which a look can be seen best in a still picture; the others use a fixed one */
const FXAT = { shake: 2.67, glitch: 1.41, pulse: 1.51, spinz: 0.54, tv: 3.64, pulseblur: 1.51, leak: 3.83, bolt: 0.15, hue: 1.7, iris: 0.15 }, CUTAT = { black: 1.7, white: 1.7, whipd: 1.74, flash: 1.74, leak: 1.7 };
/* a tiny project for each kind of card: [project, moment for the still, from, to] */
function make(kind, id) {
  if (kind === 'fx') return [P({ main: [vid({ fx: [{ id, k: FXMAP.get(id)?.k, s: 1 }] })] }), FXAT[id] || 1.03, 0, 3.9];
  if (kind === 'filter') return [P({ main: [vid({ filter: id ? { id, k: 1 } : null })] }), 1, 1, 1];
  if (kind === 'trans') return [P({ main: [vid({ out: 2, trans: { id, d: 1 } }), vid({ out: 2, media: 'b' })] }), CUTAT[id] || 1.96, 1.3, 2.9];
  if (kind === 'aIn' || kind === 'aOut') { const d = INMAP.get(id)?.d || 0.6; return [P({ bg: dark, items: [vid({ start: 0, scale: 0.72, out: kind === 'aIn' ? 4 : d + 0.5, [kind]: { id, d } })] }), kind === 'aIn' ? d * 0.45 : 0.5 + d * 0.55, 0, d + 0.45]; }
  if (kind === 'aLoop') return [P({ bg: dark, items: [vid({ start: 0, scale: 0.72, aLoop: { id, s: 1 } })] }), 1.15, 0, 3.9];
  if (kind === 'tIn' || kind === 'tOut' || kind === 'tLoop') { const d = INMAP.get(id)?.d || 1, k = { tIn: 'aIn', tOut: 'aOut', tLoop: 'aLoop' }[kind]; return [P({ bg: dark, items: [newClip('text', { start: 0, dur: kind === 'tOut' ? d + 0.5 : 4, text: 'Hello', tx: { ...TX, size: 0.3 }, [k]: { id, d, s: 1 } })] }), kind === 'tIn' ? d * 0.5 : kind === 'tOut' ? 0.5 + d * 0.5 : 1.2, 0, kind === 'tLoop' ? 3.9 : d + 0.5]; }
  if (kind === 'title') { const T = TITLES.find(t => t.id === id); return [P({ w: 1920, h: 1080, bg: dark, items: titleClips(T, 0) }), T.dur * 0.55, 0, T.dur - 0.02, true]; }
  return null;
}
/* the text clips that make up a title */
export function titleClips(T, start) {
  return T.parts.map((q, i) => { const st = TEXT_STYLES.find(s => s.id === q.style) || TEXT_STYLES[0], o = q.pose || {}, a = q.anim || {}, one = v => (v ? { id: v[0], d: v[1] } : undefined); return newClip('text', { lane: i, start: start + (o.at || 0) * T.dur, dur: (o.len || 1 - (o.at || 0)) * T.dur, text: q.text, x: o.x || 0, y: o.y || 0, rot: o.rot || 0, tx: { ...TX, ...st.tx, ...q.over }, aIn: one(a.aIn), aOut: one(a.aOut), aLoop: a.aLoop ? { id: a.aLoop, s: 1 } : undefined }); });
}
function paint([p, , , , wide], t) { setup(); comp.size(N, wide ? Math.round(N * 9 / 16) : N); comp.render(p, describe(p, t), pics); }
function show(c, src) { if (c.width !== src.width) c.width = src.width; if (c.height !== src.height) c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); }

/* asks for a card's still picture; it appears when there is a free moment */
export function card(kind, id, canvas) { const k = `${rev}:${kind}:${id}`, b = kept.get(k); if (b) { show(canvas, b); return; } jobs.push([k, kind, id, canvas]); if (!busy) { busy = true; setTimeout(work, 0); } }
async function work() {
  while (jobs.length) {
    const t0 = performance.now();
    while (jobs.length && performance.now() - t0 < 14) { const [k, kind, id, c] = jobs.shift(); if (!c.isConnected || !k.startsWith(rev + ':')) continue; const m = make(kind, id); if (!m) continue; try { paint(m, m[1]); show(c, cv); kept.set(k, await createImageBitmap(cv)); } catch (e) { console.warn('card', kind, id, e.message); } }
    await new Promise(r => setTimeout(r, 6));
  }
  busy = false;
}
/* moves while the mouse is over the card */
export function play(kind, id, canvas) {
  stop(); const m = make(kind, id); if (!m || m[2] === m[3]) return; const me = live = { canvas, kind, id }, t0 = performance.now();
  const f = () => { if (live !== me || !canvas.isConnected) return; const t = m[2] + ((performance.now() - t0) / 1000) % (m[3] - m[2] + 0.3); paint(m, Math.min(t, m[3])); show(canvas, cv); requestAnimationFrame(f); }; f();
}
export function stop() { if (!live) return; const { kind, id, canvas } = live; live = null; card(kind, id, canvas); }

/* text looks and stickers are plain drawings */
const pad = document.createElement('canvas');
function centre(c, w, h, box) { c.width = w; c.height = h; const x = c.getContext('2d'), k = Math.min(1, w * 0.92 / pad.width, h * 0.92 / pad.height); x.drawImage(pad, (w - pad.width * k) / 2, (h - pad.height * k) / 2, pad.width * k, pad.height * k); return box; }
export function textCard(canvas, tx, text = 'Text') { const c = newClip('text', { text, tx: { ...TX, ...tx, size: 0.5, w: 9, arc: 0 }, words: tx.kar ? text.split(' ').map((_, i) => ({ t: i, d: 1 })) : undefined }); drawText(pad, c, 84, 84, 1, 0.6, 3); centre(canvas, 150, 84); }
export function stickerCard(canvas, st, t = 1.3) { drawSticker(pad, newClip('sticker', { st: { ...st, size: 0.86 } }), 110, 110, 1, t, 3); centre(canvas, 110, 110); }
export const photoSecs = () => pref.get('photo', 3);
