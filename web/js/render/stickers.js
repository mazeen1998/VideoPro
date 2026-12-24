/* Stickers drawn by code: emoji, shapes, and little animations that repeat for as long as they are on screen.
   Every drawing works in a 100 by 100 space with its middle at 0,0 and t in seconds. */
import { EASE, clamp, hash } from '../core/util.js';
const PI = Math.PI, TAU = PI * 2;
const G = (id, name, col, f, o = {}) => ({ id, name, col, f, ar: 1, ...o });
const path = (x, s) => x.fill(new Path2D(s));
const heartPath = new Path2D('M0 38C-52 4-46-34-22-36-8-37-1-27 0-20 1-27 8-37 22-36 46-34 52 4 0 38Z');
const starPath = (x, r1, r2, n = 5) => { x.beginPath(); for (let i = 0; i < n * 2; i++) { const a = -PI / 2 + i * PI / n, r = i % 2 ? r2 : r1; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); };
const spark = (x, s) => { x.beginPath(); x.moveTo(0, -s); x.quadraticCurveTo(0, 0, s, 0); x.quadraticCurveTo(0, 0, 0, s); x.quadraticCurveTo(0, 0, -s, 0); x.quadraticCurveTo(0, 0, 0, -s); x.fill(); };
const word = (x, s, px, c, max) => { x.fillStyle = c; x.font = `900 ${px}px "Segoe UI Black", "Arial Black", Roboto, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; const w = x.measureText(s).width; if (max && w > max) { x.font = x.font.replace(/[\d.]+px/, (px * max / w) + 'px'); } x.fillText(s, 0, px * 0.05); };
const line = (x, w, c) => { x.lineWidth = w; x.strokeStyle = c; x.lineCap = x.lineJoin = 'round'; };
const pop = t => clamp(EASE.back(clamp(t / 0.35, 0, 1)), 0, 1.3);
const rnd = (i, k) => hash(k + '_' + i) / 4294967296;

export const SHAPES = [
  G('rect', 'Rectangle', '#ff8a3c', (x, t, c) => { x.beginPath(); x.roundRect(-46, -30, 92, 60, 3); x.fill(); }, { ar: 1.5 }),
  G('round', 'Rounded', '#4f7dff', (x, t, c) => { x.beginPath(); x.roundRect(-46, -30, 92, 60, 18); x.fill(); }, { ar: 1.5 }),
  G('circle', 'Circle', '#ff4f6d', x => { x.beginPath(); x.arc(0, 0, 46, 0, TAU); x.fill(); }),
  G('ring', 'Ring', '#ffe11a', (x, t, c) => { line(x, 7, c); x.beginPath(); x.arc(0, 0, 42, 0, TAU); x.stroke(); }),
  G('tri', 'Triangle', '#3ddc84', x => { x.beginPath(); x.moveTo(0, -42); x.lineTo(46, 38); x.lineTo(-46, 38); x.closePath(); x.fill(); }),
  G('star', 'Star', '#ffd23c', x => { starPath(x, 47, 20); x.fill(); }),
  G('heart', 'Heart', '#ff3d68', x => x.fill(heartPath)),
  G('burst', 'Burst', '#ff5a3c', x => { starPath(x, 47, 36, 16); x.fill(); }),
  G('arrow', 'Arrow', '#ff3d3d', x => path(x, 'M-46-11H8V-32L47 0 8 32V11H-46Z')),
  G('arrowc', 'Curved arrow', '#ffffff', (x, t, c) => { line(x, 8, c); x.beginPath(); x.moveTo(-40, 28); x.bezierCurveTo(-36, -26, 8, -40, 34, -10); x.stroke(); x.beginPath(); x.moveTo(38, -34); x.lineTo(35, -8); x.lineTo(9, -13); x.stroke(); }),
  G('line', 'Line', '#ffffff', x => { x.beginPath(); x.roundRect(-48, -2.5, 96, 5, 2.5); x.fill(); }, { ar: 6 }),
  G('check', 'Tick', '#3ddc84', (x, t, c) => { line(x, 13, c); x.beginPath(); x.moveTo(-36, 4); x.lineTo(-10, 30); x.lineTo(38, -28); x.stroke(); }),
  G('cross', 'Cross', '#ff3d3d', (x, t, c) => { line(x, 13, c); x.beginPath(); x.moveTo(-30, -30); x.lineTo(30, 30); x.moveTo(30, -30); x.lineTo(-30, 30); x.stroke(); }),
  G('bubble', 'Speech bubble', '#ffffff', x => path(x, 'M-32-36H32Q46-36 46-22V10Q46 24 32 24H-4L-26 42V24H-32Q-46 24-46 10V-22Q-46-36-32-36Z')),
  G('think', 'Thought bubble', '#ffffff', x => { for (const [a, b, r] of [[-20, -10, 20], [4, -20, 22], [26, -6, 18], [8, 6, 20], [-14, 8, 17], [-28, 30, 7], [-38, 42, 4]]) { x.beginPath(); x.arc(a, b, r, 0, TAU); x.fill(); } }),
  G('frame', 'Frame', '#ffffff', (x, t, c) => { line(x, 4, c); x.strokeRect(-44, -44, 88, 88); }),
  G('brush', 'Brush stroke', '#ffe11a', x => path(x, 'M-47 6C-30-9 10-12 46-13L49-5 40 0 48 5C20 4-16 8-40 15L-49 13Z'), { ar: 2.6 })
];
export const ANIMATED = [
  G('sub', 'Subscribe', '#ff1f2e', (x, t, c, o) => { const p = pop(t), k = t % 2.6, press = k > 1.4 && k < 1.55 ? 0.93 : 1, on = k > 1.5; x.scale(p * press, p * press); x.fillStyle = on ? '#3a3a3a' : c; x.beginPath(); x.roundRect(-48, -13, 96, 26, 6); x.fill(); word(x, on ? 'SUBSCRIBED' : o.text || 'SUBSCRIBE', 12, '#fff', 84); const m = EASE.out(clamp((k - 0.8) / 0.6, 0, 1)); x.translate(44 - 18 * m, 34 - 30 * m); x.fillStyle = '#fff'; line(x, 1.6, '#111'); const h = new Path2D('M0 0L0 17 4.4 13 7.6 20 11 18.4 7.8 11.6 13.6 11.6Z'); x.fill(h); x.stroke(h); }, { ar: 2.4 }),
  G('like', 'Like', '#ff3d68', (x, t, c) => { const k = t % 1.6, s = 0.75 + 0.25 * EASE.elastic(clamp(k / 0.8, 0, 1)); x.save(); x.scale(s, s); x.fill(heartPath); x.restore(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + 0.4, r = 30 + 20 * EASE.out(clamp(k / 0.7, 0, 1)); x.globalAlpha = clamp(1.2 - k * 1.5, 0, 1); x.beginPath(); x.arc(Math.cos(a) * r, Math.sin(a) * r, 2.6, 0, TAU); x.fill(); } }),
  G('hearts', 'Heart shower', '#ff4f81', (x, t, c) => { for (let i = 0; i < 9; i++) { const k = (t * 0.55 + rnd(i, 'h')) % 1, s = 0.12 + 0.2 * rnd(i, 's'); x.save(); x.globalAlpha = clamp(k * 6, 0, 1) * clamp((1 - k) * 2.4, 0, 1); x.translate((rnd(i, 'x') - 0.5) * 70 + Math.sin(k * 7 + i) * 6, 46 - k * 92); x.rotate(Math.sin(k * 6 + i) * 0.3); x.scale(s, s); x.fill(heartPath); x.restore(); } }),
  G('stars', 'Twinkle', '#ffe680', (x, t, c) => { for (let i = 0; i < 7; i++) { const k = (t * 0.8 + rnd(i, 'k')) % 1, n = Math.floor(t * 0.8 + rnd(i, 'k')); x.save(); x.translate((rnd(i + n * 9, 'a') - 0.5) * 78, (rnd(i + n * 9, 'b') - 0.5) * 78); spark(x, 15 * Math.sin(k * PI) * (0.5 + rnd(i, 'z'))); x.restore(); } }),
  G('boom', 'Impact lines', '#ffffff', (x, t, c) => { const n = Math.floor(t * 12); line(x, 3, c); for (let i = 0; i < 22; i++) { const a = i * TAU / 22 + rnd(i + n, 'j') * 0.15, r = 27 + rnd(i + n * 3, 'r') * 9; x.lineWidth = 1 + 2.5 * rnd(i + n, 'w'); x.beginPath(); x.moveTo(Math.cos(a) * r, Math.sin(a) * r); x.lineTo(Math.cos(a) * 48, Math.sin(a) * 48); x.stroke(); } }),
  G('point', 'Bouncing arrow', '#ff3d3d', x => 0, { f2: 1 }),
  G('circleit', 'Circle it', '#ff2d2d', (x, t, c) => { line(x, 4.5, c); const k = EASE.inOut(clamp(t / 0.7, 0, 1)); x.beginPath(); for (let i = 0; i <= 90 * k; i++) { const a = -2.2 + i / 90 * (TAU + 0.7); x.lineTo(Math.cos(a) * (45 - i * 0.04), Math.sin(a) * (31 + i * 0.05)); } x.stroke(); }, { ar: 1.4 }),
  G('underline', 'Underline', '#ffe11a', (x, t, c) => { line(x, 6, c); const k = EASE.out(clamp(t / 0.5, 0, 1)); x.beginPath(); for (let i = 0; i <= 40 * k; i++) { const a = i / 40; x.lineTo(-46 + 92 * a, Math.sin(a * 5) * 2.5 - a * 3); } x.stroke(); }, { ar: 5 }),
  G('scribble', 'Scribble', '#ff8a3c', (x, t, c) => { line(x, 4, c); const k = clamp(t / 0.9, 0, 1), n = Math.floor(t * 7); x.beginPath(); for (let i = 0; i <= 120 * k; i++) { const a = i / 120; x.lineTo(-44 + 88 * a + Math.sin(a * 60) * 7, Math.cos(a * 60) * 20 + rnd(Math.floor(i / 4) + n, 'q') * 2); } x.stroke(); }, { ar: 2 }),
  G('rec', 'Recording', '#ff2d2d', (x, t, c) => { x.globalAlpha = t % 1 < 0.6 ? 1 : 0.15; x.beginPath(); x.arc(-32, 0, 9, 0, TAU); x.fill(); x.globalAlpha = 1; x.save(); x.translate(12, 0); word(x, 'REC', 26, '#fff'); x.restore(); }, { ar: 2.6 }),
  G('live', 'Live', '#ff2d2d', (x, t, c, o) => { x.beginPath(); x.roundRect(-46, -16, 92, 32, 7); x.fill(); x.globalAlpha = 0.55 + 0.45 * Math.sin(t * 6); x.fillStyle = '#fff'; x.beginPath(); x.arc(-29, 0, 5.5, 0, TAU); x.fill(); x.globalAlpha = 1; x.save(); x.translate(12, 0); word(x, o.text || 'LIVE', 22, '#fff', 58); x.restore(); }, { ar: 2.5 }),
  G('bars', 'Sound bars', '#3df0c2', (x, t, c) => { for (let i = 0; i < 9; i++) { const h = 8 + 34 * Math.abs(Math.sin(t * (3.1 + rnd(i, 'f') * 5) + i * 1.3)) * (0.5 + 0.5 * rnd(i, 'g')); x.beginPath(); x.roundRect(-46 + i * 10.6, -h, 7, h * 2, 3.5); x.fill(); } }),
  G('waveform', 'Sound wave', '#ff8a3c', (x, t, c) => { line(x, 3.4, c); x.beginPath(); for (let i = 0; i <= 80; i++) { const a = i / 80; x.lineTo(-46 + 92 * a, Math.sin(a * 22 - t * 9) * 22 * Math.sin(a * PI) * (0.6 + 0.4 * Math.sin(t * 5 + a * 9))); } x.stroke(); }, { ar: 1.8 }),
  G('load', 'Progress bar', '#3d8bff', (x, t, c, o) => { const k = clamp(o.p ?? (t % 3) / 3, 0, 1); x.save(); x.globalAlpha = 0.35; x.fillStyle = '#fff'; x.beginPath(); x.roundRect(-48, -4, 96, 8, 4); x.fill(); x.restore(); x.fillStyle = c; x.beginPath(); x.roundRect(-48, -4, Math.max(8, 96 * k), 8, 4); x.fill(); }, { ar: 6, whole: 1 }),
  G('timer', 'Countdown', '#ffffff', (x, t, c, o) => { const left = Math.max(0, (o.dur ?? 5) - t), k = left - Math.floor(left); line(x, 6, 'rgba(255,255,255,.25)'); x.beginPath(); x.arc(0, 0, 42, 0, TAU); x.stroke(); line(x, 6, c); x.beginPath(); x.arc(0, 0, 42, -PI / 2, -PI / 2 + TAU * k); x.stroke(); word(x, String(Math.ceil(left)), 46, c); }, { whole: 1 }),
  G('confetti', 'Party popper', '#ff4f81', (x, t, c) => { const k = t % 2; for (let i = 0; i < 46; i++) { const a = -PI / 2 + (rnd(i, 'a') - 0.5) * 2.2, v = 55 + 70 * rnd(i, 'v'), px = Math.cos(a) * v * k * 0.9, py = 40 + Math.sin(a) * v * k * 1.4 + 62 * k * k; x.save(); x.globalAlpha = clamp((1.9 - k) * 2, 0, 1); x.fillStyle = `hsl(${rnd(i, 'c') * 360} 90% 62%)`; x.translate(px, py); x.rotate(k * 9 * (rnd(i, 'r') - 0.5) + i); x.scale(1, Math.cos(k * 11 + i)); x.fillRect(-2.6, -1.7, 5.2, 3.4); x.restore(); } }),
  G('fire', 'Flame', '#ff7a1a', (x, t, c) => { for (const [k, col, s] of [[0, c, 1], [1, '#ffc02e', 0.68], [2, '#fff2b0', 0.36]]) { const a = Math.sin(t * 9 + k) * 5, b = Math.sin(t * 13 + k * 2) * 4; x.fillStyle = col; x.save(); x.translate(0, 42); x.scale(s, s); path(x, `M0 0C-34 0-36-34-20-50-18-40-12-36-8-38-14-58 ${a}-72 ${8 + a}-88 ${10 + b}-66 34-54 32-26 30-6 16 0 0 0Z`); x.restore(); } }),
  G('new', 'New', '#ff3d68', (x, t, c, o) => { x.rotate(Math.sin(t * 4) * 0.12); const p = pop(t); x.scale(p, p); starPath(x, 47, 38, 14); x.fill(); word(x, o.text || 'NEW', 27, '#fff', 66); }),
  G('sale', 'Sale tag', '#ffd21a', (x, t, c, o) => { x.rotate(-0.2 + Math.sin(t * 3.4) * 0.09); path(x, 'M-46-20H24L46 0 24 20H-46Z'); x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.arc(32, 0, 3.6, 0, TAU); x.fill(); x.translate(-10, 0); word(x, o.text || 'SALE', 24, '#1a1208', 60); }, { ar: 1.7 }),
  G('pin', 'Location pin', '#ff3d3d', (x, t, c) => { const b = Math.abs(Math.sin(t * 4)); x.save(); x.globalAlpha = 0.3; x.fillStyle = '#000'; x.beginPath(); x.ellipse(0, 42, 13 - 5 * b, 3.6, 0, 0, TAU); x.fill(); x.restore(); x.translate(0, -9 * b); path(x, 'M0 40C-10 18-28 8-28-14A28 28 0 0 1 28-14C28 8 10 18 0 40Z'); x.fillStyle = '#fff'; x.beginPath(); x.arc(0, -14, 11, 0, TAU); x.fill(); }),
  G('tick', 'Done', '#2fd672', (x, t, c) => { const k = t % 2.4, p = pop(k); x.save(); x.scale(p, p); x.beginPath(); x.arc(0, 0, 42, 0, TAU); x.fill(); x.restore(); line(x, 9, '#fff'); x.setLineDash([80]); x.lineDashOffset = 80 * (1 - EASE.out(clamp((k - 0.25) / 0.4, 0, 1))); x.beginPath(); x.moveTo(-20, 2); x.lineTo(-5, 17); x.lineTo(21, -14); x.stroke(); }),
  G('wrong', 'Wrong', '#ff3030', (x, t, c) => { const k = t % 2.4; x.translate(Math.sin(k * 40) * 3 * clamp(1 - k * 2, 0, 1), 0); line(x, 13, c); const a = EASE.out(clamp(k / 0.2, 0, 1)), b = EASE.out(clamp((k - 0.2) / 0.2, 0, 1)); x.beginPath(); x.moveTo(-30, -30); x.lineTo(-30 + 60 * a, -30 + 60 * a); x.stroke(); if (b) { x.beginPath(); x.moveTo(30, -30); x.lineTo(30 - 60 * b, -30 + 60 * b); x.stroke(); } }),
  G('q', 'Question marks', '#ffd21a', (x, t, c) => { for (let i = 0; i < 3; i++) { x.save(); x.translate((i - 1) * 28, Math.sin(t * 5 + i) * 6); x.rotate(Math.sin(t * 4 + i * 2) * 0.2); word(x, '?', 40 + (i === 1 ? 16 : 0), c); x.restore(); } }),
  G('wow', 'Wow', '#ff3d8b', (x, t, c, o) => { const s = 1 + 0.06 * Math.sin(t * 9); x.scale(s, s); x.rotate(-0.12); const f = c; line(x, 9, '#111'); x.font = '900 40px "Segoe UI Black", "Arial Black", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; const s1 = o.text || 'WOW!'; const w = x.measureText(s1).width; if (w > 92) x.scale(92 / w, 92 / w); x.strokeText(s1, 0, 0); x.lineWidth = 4; x.strokeStyle = '#fff'; x.strokeText(s1, 0, 0); x.fillStyle = f; x.fillText(s1, 0, 0); }, { ar: 1.9 }),
  G('bell', 'Bell', '#ffcb2e', (x, t, c) => { x.translate(0, -34); x.rotate(Math.sin(t * 16) * 0.28 * clamp(1 - (t % 1.6) / 1.1, 0, 1)); x.translate(0, 34); path(x, 'M0-40C18-40 26-26 26-8 26 12 34 18 38 24H-38C-34 18-26 12-26-8-26-26-18-40 0-40Z'); x.beginPath(); x.arc(0, 30, 9, 0, PI); x.fill(); }),
  G('eyes', 'Look here', '#ffffff', (x, t, c) => { const a = Math.sin(t * 2.4) * 8, bl = t % 3 < 0.12 ? 0.1 : 1; for (const s of [-1, 1]) { x.save(); x.translate(s * 22, 0); x.scale(1, bl); x.fillStyle = c; x.beginPath(); x.ellipse(0, 0, 19, 26, 0, 0, TAU); x.fill(); x.fillStyle = '#111'; x.beginPath(); x.arc(a, 3, 10, 0, TAU); x.fill(); x.restore(); } }, { ar: 1.4 }),
  G('type', 'Typing dots', '#ffffff', (x, t, c) => { path(x, 'M-30-24H30Q46-24 46-8V6Q46 22 30 22H-18L-36 36V22Q-46 20-46 6V-8Q-46-24-30-24Z'); for (let i = 0; i < 3; i++) { x.fillStyle = '#7a7f8a'; x.beginPath(); x.arc(-18 + i * 18, -1 - 7 * Math.max(0, Math.sin(t * 7 - i * 0.8)), 5.4, 0, TAU); x.fill(); } }, { ar: 1.25 }),
  G('coin', 'Spinning coin', '#ffc72e', (x, t, c) => { const k = Math.cos(t * 5); x.scale(Math.max(0.06, Math.abs(k)), 1); x.beginPath(); x.arc(0, 0, 42, 0, TAU); x.fill(); x.globalAlpha = 0.35; line(x, 5, '#8a5400'); x.beginPath(); x.arc(0, 0, 33, 0, TAU); x.stroke(); x.globalAlpha = 1; word(x, '$', 48, '#8a5400'); }),
  G('swipe', 'Swipe up', '#ffffff', (x, t, c) => { for (let i = 0; i < 3; i++) { x.save(); const k = (t * 0.9 + i / 3) % 1; x.globalAlpha = Math.sin(k * PI); line(x, 7, c); x.translate(0, 30 - k * 66); x.beginPath(); x.moveTo(-20, 10); x.lineTo(0, -8); x.lineTo(20, 10); x.stroke(); x.restore(); } })
];
ANIMATED.find(s => s.id === 'point').f = (x, t, c) => { x.translate(0, Math.sin(t * 7) * 9 - 2); path(x, 'M-13-40H13V4H34L0 40-34 4H-13Z'); };
export const SMAP = new Map([...SHAPES, ...ANIMATED].map(s => [s.id, s]));
export const isAnimated = st => st.kind === 'art' && ANIMATED.some(a => a.id === st.id);

export const EMOJI = [
  ['Faces', '😀😂🤣😊😍🥰😘😎🤩🥳😜🤪😏😇🤔🤨😮😱😭😢😤😡🤯🥺😴🤤🤢🤮🥶🥵🤠👻💀👽🤖💩'],
  ['Hands and people', '👍👎👏🙌🙏💪👊✌️🤞🤟🤘👌👈👉👆👇☝️✋👋🤙💅👀🧠💃🕺🏃🙈🙉🙊👑'],
  ['Hearts', '❤️🧡💛💚💙💜🖤🤍💔❣️💕💞💓💗💖💘💝💋💯💢💥💫💦💨'],
  ['Things', '🔥⭐🌟✨⚡🎉🎊🎁🎂🎈🏆🥇🎯🎮🎧🎤🎬📷📸📱💻💡💰💸💎🔔📣📌📍🔒🔑✅❌❓❗⚠️🚫🆕🆓🔝'],
  ['Food', '🍕🍔🍟🌮🍣🍜🍰🍩🍪🍫🍿☕🍵🥤🍺🍷🍓🍎🍌🍉🥑🌶️🍗🥘'],
  ['Nature and travel', '🌞🌙☁️🌈❄️🌊🌴🌵🌸🌹🌻🍀🐶🐱🐼🐵🦁🐯🐸🐥🦄🐝🦋🐬✈️🚗🏍️🚀🏖️🏔️🗽🌍']
];

/* draws at px pixels tall (for its 100 unit space). Returns the size it takes on the video canvas. */
/* Areas that change what lies below them: name, icon, what the button says, how a new one begins. The compositor draws them. */
export const COVERS = {
  blur: ['Blurred area', 'soft', 'Blur', { shape: 'circle', w: 0.4, h: 0.4, k: 0.5 }],
  pixel: ['Pixelated area', 'pixels', 'Pixelate', { shape: 'rect', w: 0.45, h: 0.3, r: 0.15, k: 0.4 }],
  zoom: ['Magnified area', 'search', 'Magnify', { shape: 'circle', w: 0.42, h: 0.42, k: 0.25, line: 0.1 }]
};
export function drawSticker(cv, c, W, H, scale, lt, dur) {
  const st = c.st, base = (st.size || 0.3) * Math.min(W, H), full = base * scale, px = Math.min(1400, full), f = full / px / scale;
  const x = cv.getContext('2d');
  if (st.kind === 'emoji') {
    const s = Math.ceil(px * 1.3); if (cv.width !== s || cv.height !== s) { cv.width = s; cv.height = s; }
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, s, s); x.font = `${px * 0.92}px "Segoe UI Emoji", "Noto Color Emoji", "Apple Color Emoji", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.fillText(st.e, s / 2, s / 2 + px * 0.06);
    return { w: s * f, h: s * f, iw: base, ih: base };
  }
  const g = SMAP.get(st.id); if (!g) return { w: 1, h: 1, iw: 1, ih: 1 };
  const wide = Math.ceil(px * 1.24); if (cv.width !== wide || cv.height !== wide) { cv.width = wide; cv.height = wide; }
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, wide, wide); x.translate(wide / 2, wide / 2); x.scale(px / 100, px / 100); x.globalAlpha = 1; x.setLineDash([]);
  if (st.shadow) { x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = px * 0.05; x.shadowOffsetY = px * 0.015; }
  x.fillStyle = st.c || g.col;
  x.save(); g.f(x, Math.max(0, lt), st.c || g.col, { text: st.text, p: g.whole ? lt / dur : undefined, dur }); x.restore();
  return { w: wide * f, h: wide * f, iw: base, ih: base / Math.max(1, g.ar) };
}
