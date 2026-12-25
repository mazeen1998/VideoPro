/* Draws text. The result is a picture just big enough for the words and their decoration. */
import { clamp, lerp, rgba } from '../core/util.js';
import { INMAP, LOOPMAP } from './anim.js';

export const TX = { font: 'Segoe UI, Roboto, sans-serif', size: 0.085, bold: true, align: 'center', color: '#ffffff', ls: 0, lh: 1.15, w: 0.86 };
/* scripts whose letters join up or stack: never drawn letter by letter */
const JOINED = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0fff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const seg = 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const letters = s => (seg ? [...seg.segment(s)].map(x => x.segment) : [...s]);
const WIDE = /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/;

let scratch = null;
const pen = () => scratch || (scratch = document.createElement('canvas').getContext('2d'));
export const fontCss = (t, px) => `${t.italic ? 'italic ' : ''}${t.bold === true ? 700 : t.bold || 400} ${px}px ${t.font.includes(',') || t.font.includes('"') ? t.font : `"${t.font}"`}, "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

/* breaks text into lines no wider than max. Each word keeps its place in the original, for captions. */
function lines(x, text, max) {
  const out = [];
  let index = 0;
  for (const para of text.split('\n')) {
    const words = para.match(/\S+\s*/g) || [''];
    let line = [], w = 0;
    const push = () => { out.push(line); line = []; w = 0; };
    for (const word of words) {
      const bare = word.trimEnd(), bw = x.measureText(bare).width, i = para.trim() ? index++ : -1;
      if (w && w + bw > max) push();
      if (bw > max && WIDE.test(bare)) {                 // languages written without spaces break anywhere
        let part = '';
        for (const ch of letters(bare)) { if (part && w + x.measureText(part + ch).width > max) { line.push({ s: part, i }); push(); part = ch; } else part += ch; }
        line.push({ s: part, i }); w += x.measureText(part).width;
        continue;
      }
      line.push({ s: word, i }); w += x.measureText(word).width;
    }
    push();
  }
  return out;
}

/* measures everything once: lines, words and letters with their places, in font pixels */
export function measure(c, px, W) {
  const t = c.tx, x = pen(), text = (t.upper ? c.text.toLocaleUpperCase() : c.text) || ' ';
  x.font = fontCss(t, px); x.letterSpacing = (t.ls || 0) * px + 'px';
  const m = x.measureText('Hg'), asc = m.fontBoundingBoxAscent || px * 0.95, desc = m.fontBoundingBoxDescent || px * 0.25;
  const rows = lines(x, text, Math.max(px, (t.w || 0.86) * W)).map(ws => {
    const s = ws.map(w => w.s).join('').trimEnd();
    return { ws, s, w: x.measureText(s).width - (t.ls || 0) * px, rtl: RTL.test(s) };
  });
  const width = Math.max(1, ...rows.map(r => r.w)), step = (asc + desc) * (t.lh || 1.15) * 0.9;
  rows.forEach((r, i) => { r.y = asc + i * step; r.x = t.align === 'left' ? 0 : t.align === 'right' ? width - r.w : (width - r.w) / 2; });
  return { t, text, rows, width, height: asc + desc + (rows.length - 1) * step, asc, desc, px, joined: JOINED.test(text) };
}
/* splits into letters, words or lines with a place for each */
function units(M, by) {
  const x = pen(), { t, px } = M, out = [];
  x.font = fontCss(t, px); x.letterSpacing = (t.ls || 0) * px + 'px';
  M.rows.forEach((r, li) => {
    if (by === 'line') { out.push({ s: r.s, x: r.x, w: r.w, y: r.y, li, wi: r.ws[0]?.i, rtl: r.rtl }); return; }
    let done = '';
    for (const w of r.ws) {
      const bare = w.s.trimEnd(), a = x.measureText(done).width, ww = x.measureText(bare).width;
      const wx = r.rtl ? r.x + r.w - a - ww : r.x + a;
      if (by === 'word' || M.joined) out.push({ s: bare, x: wx, w: ww, y: r.y, li, wi: w.i, rtl: r.rtl });
      else { let p = ''; for (const ch of letters(bare)) { const b = x.measureText(p).width; p += ch; out.push({ s: ch, x: wx + b, w: x.measureText(p).width - b, y: r.y, li, wi: w.i }); } }
      done += w.s;
    }
  });
  return out;
}

const round = (x, a, b, w, h, r) => { x.beginPath(); x.roundRect(a, b, w, h, Math.min(r, w / 2, h / 2)); };

/* does this text look different from one moment to the next? */
export function textPhase(c, lt, dur) {
  const a = c.aIn && INMAP.get(c.aIn.id), b = c.aOut && INMAP.get(c.aOut.id), l = c.aLoop && LOOPMAP.get(c.aLoop.id);
  if (l?.unit) return lt.toFixed(3);
  if (a?.unit && lt < c.aIn.d) return 'i' + lt.toFixed(3);
  if (b?.unit && lt > dur - c.aOut.d) return 'o' + (dur - lt).toFixed(3);
  if (c.words && c.tx.kar) { let i = -1; while (i + 1 < c.words.length && c.words[i + 1].t <= lt + 1e-4) i++; const w = c.words[i], k = w ? clamp((lt - w.t) / 0.12, 0, 1) : 1; return 'w' + i + (k < 1 ? '_' + k.toFixed(2) : c.tx.kar.mode === 'fill' && w ? '_' + clamp((lt - w.t) / Math.max(0.05, w.d), 0, 1).toFixed(2) : ''); }
  return '';
}

/* draws on a canvas and returns { w, h }: the size on the video canvas, W by H pixels */
const LONGEST = 8192, MOST = 3.2e7;                                          // a canvas, and a texture, can't be larger everywhere
export function drawText(cv, c, W, H, scale, lt, dur, less = 1) {
  if (!c.tx?.font) c = { ...c, tx: { ...TX, ...c.tx } };
  const t = c.tx, side = Math.min(W, H);
  let px = Math.max(4, t.size * side * scale);
  const over = Math.max(1, px / 700) * less; px /= over;                    // a very large title, or a very long text, is drawn smaller and enlarged
  const M = measure(c, px, W * scale / over), em = px;
  const st = t.stroke?.w ? t.stroke.w * em : 0, st2 = t.stroke2?.w ? t.stroke2.w * em : 0, sh = t.shadow, glow = t.glow ? t.glow.r * em : 0;
  const box = t.box, bp = box ? (box.pad ?? 0.28) * em : 0, arc = t.arc || 0;
  const pad = Math.ceil(Math.max(st + st2, glow * 1.6, sh ? Math.max(Math.abs(sh.x), Math.abs(sh.y)) * em + sh.b * em * 1.5 : 0, bp + (box?.line || 0) * em) + em * 0.22);
  const live = textPhase(c, lt, dur), aI = c.aIn && INMAP.get(c.aIn.id), aO = c.aOut && INMAP.get(c.aOut.id), aL = c.aLoop && LOOPMAP.get(c.aLoop.id);
  const inA = aI?.unit && lt < c.aIn.d ? aI : null, outA = aO?.unit && lt > dur - c.aOut.d ? aO : null, loop = aL?.unit ? aL : null, kar = c.words && t.kar;
  const extra = inA || outA || loop ? Math.ceil(em * 1.2) : kar ? Math.ceil(em * 0.25) : 0;
  // bent text sits on a circle; the box grows to hold it
  let R = 0, bend = 0;
  if (Math.abs(arc) > 0.02) { const ang = arc * Math.PI * 1.7; R = M.width / Math.abs(ang); bend = Math.abs(ang) > Math.PI ? R * 2 : R * (1 - Math.cos(ang / 2)); }
  const bw = R ? Math.min(M.width, 2 * R) + M.height * 2 : M.width, bh = M.height + bend;
  const w = Math.ceil(bw + (pad + extra) * 2), h = Math.ceil(bh + (pad + extra) * 2), big = Math.max(w / LONGEST, h / LONGEST, Math.sqrt(w * h / MOST));
  if (big > 1 && less < 40) return drawText(cv, c, W, H, scale, lt, dur, less * big * 1.03);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const x = cv.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h);
  x.translate(pad + extra + (bw - M.width) / 2, pad + extra);
  x.font = fontCss(t, px); x.letterSpacing = (t.ls || 0) * px + 'px'; x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.lineJoin = 'round'; x.miterLimit = 2;

  if (box && !(kar && kar.mode === 'one')) {
    x.save(); x.globalAlpha = box.op ?? 1; x.fillStyle = box.c;
    const r = (box.r ?? 0.2) * em;
    if (box.style === 'line') for (const row of M.rows) { if (row.s) { round(x, row.x - bp, row.y - M.asc * 0.92 - bp * 0.45, row.w + bp * 2, (M.asc + M.desc) * 0.94 + bp * 0.9, r); x.fill(); } }
    else { round(x, -bp, -bp * 0.7, M.width + bp * 2, M.height + bp * 1.4, r); x.fill(); if (box.line) { x.globalAlpha = 1; x.lineWidth = box.line * em; x.strokeStyle = box.lc || '#fff'; x.stroke(); } }
    x.restore();
  }
  let fill = t.color;
  if (t.grad) { const a = (t.grad.ang ?? 90) * Math.PI / 180, cx = M.width / 2, cy = M.height / 2, dx = Math.cos(a) * M.width / 2, dy = Math.sin(a) * M.height / 2; fill = x.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy); fill.addColorStop(0, t.grad.c1); if (t.grad.c3) fill.addColorStop(0.5, t.grad.c3); fill.addColorStop(1, t.grad.c2); }

  /* outline and shadow go under every letter before any letter is filled, so neighbours don't cut into each other */
  const paint = (list) => {
    const each = fn => { for (const u of list) { x.save(); x.direction = u.rtl ? 'rtl' : 'ltr';                    // puts the full stop on the right side in Arabic and Hebrew
      if (u.op !== undefined) x.globalAlpha *= clamp(u.op, 0, 1); if (u.place) u.place(); fn(u); x.restore(); } };
    if (sh) each(u => { x.shadowColor = rgba(sh.c, sh.op ?? 0.6); x.shadowBlur = sh.b * em; x.shadowOffsetX = sh.x * em; x.shadowOffsetY = sh.y * em; x.fillStyle = sh.c; if (st) { x.lineWidth = (st + st2) * 2; x.strokeStyle = sh.c; x.strokeText(u.s, u.x, u.y); } x.fillText(u.s, u.x, u.y); });
    if (glow) for (const k of [1, 0.45]) each(u => { x.shadowColor = t.glow.c; x.shadowBlur = glow * k * 1.6; if (t.hollow) { x.lineWidth = Math.max(1, st * 2); x.strokeStyle = t.glow.c; x.strokeText(u.s, u.x, u.y); x.strokeText(u.s, u.x, u.y); return; } x.fillStyle = t.glow.c; x.fillText(u.s, u.x, u.y); x.fillText(u.s, u.x, u.y); });
    if (st2) each(u => { x.lineWidth = (st + st2) * 2; x.strokeStyle = t.stroke2.c; x.strokeText(u.s, u.x, u.y); });
    if (st) each(u => { x.lineWidth = st * 2; x.strokeStyle = t.stroke.c; x.strokeText(u.s, u.x, u.y); });
    if (!t.hollow) each(u => { x.fillStyle = u.color || fill; x.fillText(u.s, u.x, u.y); });
    if (t.under || t.strike) each(u => { x.fillStyle = u.color || fill; const th = Math.max(1, em * 0.065); if (t.under) x.fillRect(u.x, u.y + em * 0.13, u.w, th); if (t.strike) x.fillRect(u.x, u.y - em * 0.28, u.w, th); });
  };
  const turn = (u, dx, dy, s, rot) => { const cx = u.x + u.w / 2, cy = u.y - em * 0.33; return () => { x.translate(cx + dx * em, cy + dy * em); if (rot) x.rotate(rot * Math.PI / 180); if (s !== 1) x.scale(s, s); x.translate(-cx, -cy); }; };

  if (R) {
    const list = units(M, 'letter'), cx = M.width / 2, up = arc > 0;
    for (const u of list) {
      const a = (u.x + u.w / 2 - cx) / R, d = u.y - M.asc, r = Math.max(1, up ? R - d : R + d);
      u.place = () => { x.translate(cx + Math.sin(a) * r, up ? M.asc + R - Math.cos(a) * r : M.asc + bend - R + Math.cos(a) * r); x.rotate(up ? a : -a); x.translate(-(u.x + u.w / 2), -u.y); };
    }
    paint(list);
  } else if (inA || outA || loop) {
    const A0 = inA || outA || loop, by = A0.by, list = units(M, by), n = list.length;
    list.forEach((u, i) => {
      const o = { dx: 0, dy: 0, s: 1, rot: 0, op: 1 };
      if (loop) loop.f(Math.max(0, lt), o, i, n);
      for (const [an, d, k0] of [[inA, c.aIn?.d, lt], [outA, c.aOut?.d, dur - lt]]) if (an) { const span = an.share, at = n > 1 ? i / (n - 1) * (1 - span) : 0, k = clamp((k0 / d - at) / span, 0, 1), q = { dx: 0, dy: 0, s: 1, rot: 0, op: 1 }; an.f(k0 / d >= at && !k ? 1e-4 : k, q, i, n); o.dx += q.dx; o.dy += q.dy; o.s *= q.s; o.rot += q.rot; o.op *= q.op; }
      u.op = o.op; u.color = o.color; if (o.dx || o.dy || o.s !== 1 || o.rot) u.place = turn(u, o.dx, o.dy, o.s, o.rot);
    });
    paint(list.filter(u => u.op > 0.002));
  } else if (kar) {
    let now = -1; while (now + 1 < c.words.length && c.words[now + 1].t <= lt + 1e-4) now++;
    const list = units(M, 'word'), w0 = c.words[now], k = w0 ? clamp((lt - w0.t) / 0.12, 0, 1) : 1, mode = kar.mode;
    if (mode === 'one') {                                  // one word at a time, in the middle
      const u = list.find(q => q.wi === Math.max(0, now));
      if (u) { u.x = (M.width - u.w) / 2; u.y = M.asc + (M.height - M.asc - M.desc) / 2; u.color = kar.c; const s = 0.75 + 0.25 * k; u.place = turn(u, 0, 0, s, 0); if (box) { x.save(); x.globalAlpha = box.op ?? 1; x.fillStyle = box.c; round(x, u.x - bp, u.y - M.asc * 0.92 - bp * 0.45, u.w + bp * 2, (M.asc + M.desc) * 0.94 + bp * 0.9, (box.r ?? 0.2) * em); x.fill(); x.restore(); } paint([u]); }
    } else {
      for (const u of list) {
        const on = u.wi === now, past = u.wi < now;
        if (mode === 'color' && on) u.color = kar.c;
        else if (mode === 'fill' && (on || past)) { if (past) u.color = kar.c; else { const f = clamp((lt - w0.t) / Math.max(0.05, w0.d), 0, 1), g = x.createLinearGradient(u.x, 0, u.x + u.w, 0), rt = JOINED.test(u.s) && RTL.test(u.s); if (rt) { g.addColorStop(clamp(1 - f, 0, 1), t.color); g.addColorStop(clamp(1 - f + 0.001, 0, 1), kar.c); } else { g.addColorStop(f, kar.c); g.addColorStop(Math.min(1, f + 0.001), t.color); } u.color = g; } }
        else if (mode === 'reveal') u.op = on ? k : past ? 1 : 0;
        else if (mode === 'pop' && on) { u.color = kar.c; u.place = turn(u, 0, 0, 1 + 0.16 * Math.sin(k * Math.PI / 2), 0); }
        else if (mode === 'box' && on) { x.save(); x.fillStyle = kar.c; const g = em * 0.12; round(x, u.x - g, u.y - M.asc * 0.86, u.w + g * 2, (M.asc + M.desc) * 0.88, em * 0.16); x.fill(); x.restore(); if (kar.tc) u.color = kar.tc; }
      }
      paint(list.filter(u => u.op !== 0));
    }
  } else paint(units(M, 'line'));
  const f = over / scale;
  return { w: w * f, h: h * f, iw: bw * f, ih: bh * f, live };
}

/* ---------- looks ---------- */
const P = (id, name, tx) => ({ id, name, tx });
const SANS = 'Segoe UI, Roboto, sans-serif', BLACK = 'Segoe UI Black, Arial Black, Roboto, sans-serif', IMPACT = 'Impact, sans-serif-condensed, sans-serif', COND = 'Bahnschrift, sans-serif-condensed, sans-serif', SERIF = 'Georgia, Noto Serif, serif', SCRIPT = 'Segoe Script, cursive', HAND = 'Ink Free, Segoe Print, casual, cursive', MONO = 'Consolas, Cascadia Mono, monospace', TIMES = 'Palatino Linotype, Times New Roman, serif';
export const TEXT_STYLES = [
  P('plain', 'Plain', { font: SANS, bold: true, color: '#ffffff' }),
  P('shadow', 'Soft shadow', { font: SANS, bold: true, color: '#ffffff', shadow: { c: '#000000', x: 0, y: 0.05, b: 0.18, op: 0.75 } }),
  P('outline', 'Outline', { font: BLACK, bold: false, color: '#ffffff', stroke: { w: 0.07, c: '#000000' } }),
  P('yellow', 'Social yellow', { font: BLACK, bold: false, color: '#ffe11a', stroke: { w: 0.075, c: '#000000' }, upper: true }),
  P('box', 'White label', { font: SANS, bold: true, color: '#111111', box: { c: '#ffffff', op: 1, pad: 0.3, r: 0.18, style: 'line' } }),
  P('dark', 'Dark label', { font: SANS, bold: true, color: '#ffffff', box: { c: '#000000', op: 0.65, pad: 0.35, r: 0.2 } }),
  P('red', 'Red label', { font: COND, bold: true, color: '#ffffff', upper: true, box: { c: '#e5252a', op: 1, pad: 0.3, r: 0.06, style: 'line' } }),
  P('neonp', 'Neon pink', { font: SCRIPT, bold: true, color: '#fff2fb', glow: { c: '#ff2fa8', r: 0.32 } }),
  P('neonb', 'Neon blue', { font: SANS, bold: true, color: '#effcff', glow: { c: '#12b7ff', r: 0.32 }, ls: 0.04 }),
  P('neong', 'Neon outline', { font: BLACK, bold: false, color: '#39ff9c', hollow: true, stroke: { w: 0.022, c: '#7dffc0' }, glow: { c: '#00d977', r: 0.2 } }),
  P('gold', 'Gold', { font: TIMES, bold: true, color: '#f5cf6b', grad: { c1: '#fff3c4', c3: '#d99a2b', c2: '#fbe08c', ang: 90 }, shadow: { c: '#3a2200', x: 0.02, y: 0.04, b: 0.06, op: 0.8 } }),
  P('chrome', 'Chrome', { font: BLACK, bold: false, color: '#dfe6ee', grad: { c1: '#ffffff', c3: '#7f8da0', c2: '#f2f6fb', ang: 90 }, stroke: { w: 0.03, c: '#27313d' } }),
  P('sunset', 'Sunset', { font: BLACK, bold: false, color: '#ff7a4d', grad: { c1: '#ffd34d', c2: '#ff2e7e', ang: 90 } }),
  P('ice', 'Ice', { font: BLACK, bold: false, color: '#bfeaff', grad: { c1: '#ffffff', c2: '#46b4ff', ang: 90 }, stroke: { w: 0.04, c: '#0c4a8a' } }),
  P('meme', 'Meme', { font: IMPACT, bold: false, color: '#ffffff', upper: true, stroke: { w: 0.055, c: '#000000' }, lh: 1.05 }),
  P('comic', 'Comic', { font: BLACK, bold: false, italic: true, color: '#ffe11a', stroke: { w: 0.05, c: '#e0242a' }, stroke2: { w: 0.05, c: '#101010' }, upper: true }),
  P('sticker', 'Sticker', { font: BLACK, bold: false, color: '#ff4f81', stroke: { w: 0.09, c: '#ffffff' }, shadow: { c: '#000000', x: 0, y: 0.05, b: 0.12, op: 0.45 } }),
  P('retro', 'Retro 3D', { font: BLACK, bold: false, color: '#ffefc9', stroke: { w: 0.03, c: '#d9482b' }, shadow: { c: '#17415a', x: 0.07, y: 0.07, b: 0, op: 1 } }),
  P('hand', 'Handwritten', { font: HAND, bold: true, color: '#ffffff', shadow: { c: '#000000', x: 0.02, y: 0.03, b: 0.08, op: 0.6 } }),
  P('serif', 'Elegant', { font: SERIF, bold: false, italic: true, color: '#ffffff', ls: 0.01 }),
  P('film', 'Film title', { font: TIMES, bold: false, color: '#ffffff', upper: true, ls: 0.28, size: 0.052 }),
  P('news', 'Headline', { font: COND, bold: true, color: '#ffffff', upper: true, ls: 0.01, box: { c: '#123a8c', op: 1, pad: 0.3, r: 0, style: 'line' } }),
  P('mono', 'Terminal', { font: MONO, bold: false, color: '#54ff8e', size: 0.058, align: 'left', box: { c: '#07130c', op: 0.86, pad: 0.5, r: 0.14 } }),
  P('hollow', 'Hollow', { font: BLACK, bold: false, color: '#ffffff', hollow: true, stroke: { w: 0.018, c: '#ffffff' }, upper: true }),
  P('candy', 'Candy', { font: BLACK, bold: false, color: '#ff8ad4', grad: { c1: '#ff9ad9', c2: '#8f7bff', ang: 0 }, stroke: { w: 0.05, c: '#ffffff' } }),
  P('pill', 'Pill', { font: SANS, bold: true, color: '#ffffff', size: 0.06, box: { c: '#5a4bff', op: 1, pad: 0.42, r: 2 } }),
  P('note', 'Sticky note', { font: HAND, bold: true, color: '#3a2f12', box: { c: '#ffe873', op: 1, pad: 0.55, r: 0.04 }, size: 0.065 }),
  P('ring', 'Framed', { font: COND, bold: false, color: '#ffffff', upper: true, ls: 0.12, size: 0.06, box: { c: '#000000', op: 0.001, pad: 0.6, r: 0, line: 0.045, lc: '#ffffff' } })
];
/* caption looks: how the word being spoken stands out */
export const CAPTION_STYLES = [
  P('c1', 'Clean', { font: SANS, bold: true, color: '#ffffff', size: 0.062, shadow: { c: '#000000', x: 0, y: 0.04, b: 0.16, op: 0.9 } }),
  P('c2', 'Bold yellow word', { font: BLACK, bold: false, color: '#ffffff', size: 0.07, stroke: { w: 0.075, c: '#000000' }, kar: { mode: 'color', c: '#ffe11a' } }),
  P('c3', 'Green pop', { font: BLACK, bold: false, color: '#ffffff', size: 0.07, upper: true, stroke: { w: 0.075, c: '#000000' }, kar: { mode: 'pop', c: '#3dff7a' } }),
  P('c4', 'Box on word', { font: SANS, bold: 800, color: '#ffffff', size: 0.066, shadow: { c: '#000000', x: 0, y: 0.03, b: 0.12, op: 0.8 }, kar: { mode: 'box', c: '#ff3d68', tc: '#ffffff' } }),
  P('c5', 'Subtitle bar', { font: SANS, bold: false, color: '#ffffff', size: 0.05, box: { c: '#000000', op: 0.7, pad: 0.32, r: 0.12, style: 'line' } }),
  P('c6', 'Karaoke', { font: SANS, bold: true, color: '#ffffff', size: 0.066, stroke: { w: 0.05, c: '#1b1b3a' }, kar: { mode: 'fill', c: '#34d6ff' } }),
  P('c7', 'Word by word', { font: BLACK, bold: false, color: '#ffffff', size: 0.07, stroke: { w: 0.07, c: '#000000' }, kar: { mode: 'reveal', c: '#ffffff' } }),
  P('c8', 'One big word', { font: BLACK, bold: false, color: '#ffffff', size: 0.12, upper: true, stroke: { w: 0.07, c: '#000000' }, kar: { mode: 'one', c: '#ffffff' } })
];
export const FONTS = [['Segoe UI, Roboto, sans-serif', 'Default'], ['Segoe UI Black, Arial Black, Roboto, sans-serif', 'Black'], ['Bahnschrift, sans-serif-condensed, sans-serif', 'Condensed'], ['Impact, sans-serif-condensed, sans-serif', 'Impact'], ['Georgia, Noto Serif, serif', 'Serif'], ['Palatino Linotype, Times New Roman, serif', 'Classic'], ['Segoe Script, cursive', 'Script'], ['Ink Free, Segoe Print, casual, cursive', 'Handwritten'], ['Consolas, Cascadia Mono, monospace', 'Typewriter']];
/* only the names of fonts this device really has */
export function hasFont(name) {
  const x = pen(), s = 'mmmmmwwwwwlliiQ@#8', w = f => { x.letterSpacing = '0px'; x.font = `72px ${f}`; return x.measureText(s).width; };
  return ['monospace', 'serif'].some(b => w(`"${name}", ${b}`) !== w(b));
}
export const KNOWN_FONTS = ['Arial', 'Arial Black', 'Bahnschrift', 'Bodoni MT', 'Book Antiqua', 'Bookman Old Style', 'Brush Script MT', 'Calibri', 'Cambria', 'Candara', 'Century Gothic', 'Comic Sans MS', 'Consolas', 'Constantia', 'Cooper Black', 'Corbel', 'Courier New', 'Franklin Gothic Medium', 'Gabriola', 'Garamond', 'Georgia', 'Impact', 'Ink Free', 'Javanese Text', 'Leelawadee UI', 'Lucida Console', 'Lucida Handwriting', 'Malgun Gothic', 'Microsoft Uighur', 'Microsoft YaHei', 'Mongolian Baiti', 'Nirmala UI', 'Palatino Linotype', 'Rockwell', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'Segoe UI Black', 'Segoe UI Light', 'Sitka Text', 'Sylfaen', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Yu Gothic', 'Arabic Typesetting', 'Urdu Typesetting', 'Sakkal Majalla', 'Traditional Arabic', 'Aldhabi', 'Andalus', 'Aparajita', 'Kokila', 'Latha', 'Vijaya', 'Roboto', 'Noto Serif', 'Noto Sans', 'Dancing Script', 'Coming Soon', 'Cutive Mono', 'Carrois Gothic SC'];

/* titles made of several pieces. x, y are places on the canvas; at and dur are shares of the title's length. */
const T = (text, style, over = {}, pose = {}, anim = {}) => ({ text, style, over, pose, anim });
export const TITLES = [
  { id: 'open', name: 'Big opener', dur: 3.5, parts: [T('YOUR TITLE', 'plain', { font: BLACK, bold: false, size: 0.13, upper: true }, { y: -0.03 }, { aIn: ['wstamp', 0.7], aOut: ['fade', 0.3] }), T('add a line here', 'plain', { bold: false, size: 0.045, ls: 0.18, upper: true }, { y: 0.07 }, { aIn: ['lfade', 1], aOut: ['fade', 0.3] })] },
  { id: 'lower', name: 'Name bar', dur: 4, parts: [T('Your Name', 'plain', { size: 0.062, align: 'left', box: { c: '#ffffff', op: 1, pad: 0.35, r: 0, style: 'line' }, color: '#111111' }, { x: -0.2, y: 0.3 }, { aIn: ['wiper', 0.5], aOut: ['wiper', 0.4] }), T('What you do', 'plain', { size: 0.04, bold: false, align: 'left', box: { c: '#ff8a3c', op: 1, pad: 0.4, r: 0, style: 'line' }, color: '#111111' }, { x: -0.22, y: 0.355 }, { aIn: ['wiper', 0.7], aOut: ['wiper', 0.3] })] },
  { id: 'cinema', name: 'Film title', dur: 4.5, parts: [T('the story of', 'serif', { size: 0.045 }, { y: -0.06 }, { aIn: ['fade', 1], aOut: ['fade', 0.8] }), T('SOMETHING', 'film', { size: 0.09, ls: 0.3 }, { y: 0 }, { aIn: ['blur', 1.4], aOut: ['blur', 0.8] })] },
  { id: 'chapter', name: 'Chapter', dur: 3, parts: [T('01', 'hollow', { size: 0.26 }, { y: -0.07 }, { aIn: ['zoom', 0.6], aOut: ['fade', 0.3] }), T('CHAPTER NAME', 'plain', { size: 0.06, ls: 0.12 }, { y: 0.07 }, { aIn: ['lrise', 0.8], aOut: ['fade', 0.3] })] },
  { id: 'quote', name: 'Quote', dur: 5, parts: [T('\u201c', 'serif', { size: 0.3, italic: false, color: '#ff8a3c' }, { y: -0.14 }, { aIn: ['pop', 0.5], aOut: ['fade', 0.3] }), T('Write something worth remembering.', 'serif', { size: 0.075, w: 0.74 }, { y: 0 }, { aIn: ['wfade', 1.6], aOut: ['fade', 0.4] }), T('\u2014 someone', 'plain', { size: 0.036, bold: false }, { y: 0.14 }, { aIn: ['fade', 1.8], aOut: ['fade', 0.3] })] },
  { id: 'sale', name: 'Sale', dur: 3, parts: [T('MEGA', 'plain', { font: IMPACT, bold: false, size: 0.13, color: '#ffffff' }, { y: -0.1, rot: -4 }, { aIn: ['flyr', 0.4], aOut: ['flyr', 0.3] }), T('SALE', 'plain', { font: IMPACT, bold: false, size: 0.24, color: '#ffe11a' }, { y: 0.02, rot: -4 }, { aIn: ['pop', 0.5], aLoop: 'pulse', aOut: ['zoom', 0.3] }), T('up to 50% off', 'red', { size: 0.055 }, { y: 0.15, rot: -4 }, { aIn: ['flyl', 0.5], aOut: ['flyl', 0.3] })] },
  { id: 'vlog', name: 'Vlog day', dur: 3, parts: [T('day one', 'neonp', { size: 0.12 }, { y: -0.03 }, { aIn: ['lfade', 1], aLoop: 'flicker', aOut: ['fade', 0.3] }), T('SUMMER 2026', 'plain', { size: 0.036, ls: 0.4 }, { y: 0.06 }, { aIn: ['up', 0.6], aOut: ['fade', 0.3] })] },
  { id: 'glitch', name: 'Shake title', dur: 2.5, parts: [T('NO SIGNAL', 'retro', { size: 0.12, shadow: { c: '#ff0050', x: 0.05, y: 0, b: 0, op: 1 }, stroke: { w: 0, c: '#000000' }, color: '#c8fffb' }, {}, { aIn: ['scatter', 0.5], aLoop: 'shake', aOut: ['scatter', 0.3] })] },
  { id: 'count', name: 'Get ready', dur: 3, parts: [T('3', 'outline', { size: 0.36 }, { at: 0, len: 0.333 }, { aIn: ['shrink', 0.25] }), T('2', 'outline', { size: 0.36 }, { at: 0.333, len: 0.333 }, { aIn: ['shrink', 0.25] }), T('1', 'outline', { size: 0.36 }, { at: 0.666, len: 0.334 }, { aIn: ['shrink', 0.25] })] },
  { id: 'thanks', name: 'Thank you', dur: 4, parts: [T('Thanks for watching', 'plain', { size: 0.085 }, { y: -0.04 }, { aIn: ['wrise', 0.9], aOut: ['fade', 0.4] }), T('Follow for more', 'pill', { size: 0.045 }, { y: 0.07 }, { aIn: ['pop', 0.9], aLoop: 'pulse', aOut: ['fade', 0.4] })] },
  { id: 'place', name: 'Location', dur: 3.5, parts: [T('\ud83d\udccd', 'plain', { size: 0.09 }, { x: -0.33, y: 0.3 }, { aIn: ['bounce', 0.8], aOut: ['fade', 0.3] }), T('Somewhere nice', 'shadow', { size: 0.055, align: 'left' }, { x: 0.03, y: 0.3 }, { aIn: ['type', 1], aOut: ['fade', 0.3] })] },
  { id: 'price', name: 'Price tag', dur: 3, parts: [T('NEW', 'red', { size: 0.045 }, { x: 0.18, y: -0.24, rot: 8 }, { aIn: ['pop', 0.6], aOut: ['fade', 0.2] }), T('$29', 'yellow', { size: 0.16 }, { x: 0.18, y: -0.16, rot: 8 }, { aIn: ['elastic', 0.9], aOut: ['fade', 0.2] })] }
];
