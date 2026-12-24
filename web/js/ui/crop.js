/* The crop window: the whole picture with a frame to drag */
import { ed, isMain } from '../core/editor.js';
import { srcAt } from '../core/project.js';
import { clamp, clone } from '../core/util.js';
import { lib, still } from '../media/media.js';
import { el, seg, dialog, track, toast } from './dom.js';

const SHAPES = [['', 'Free'], ['o', 'As filmed'], ['c', 'As the video'], ['1', '1:1'], ['0.5625', '9:16'], ['1.7778', '16:9'], ['0.8', '4:5'], ['0.75', '3:4'], ['1.3333', '4:3'], ['2.35', '2.35:1']];
export async function cropDialog(id) {
  const r = ed.row(id); if (!r) return; const c = r.c, m = lib.get(c.media); if (!m) return;
  const pic = await still(m, m.kind === 'video' ? srcAt(c, clamp(ed.t - r.start, 0, r.dur - 0.02)) : 0, 900).catch(() => null); if (!pic) { toast('This picture could not be opened', { kind: 'bad' }); return; }
  const W = m.rec.w, H = m.rec.h, o = c.crop || [0, 0, 0, 0]; let b = [o[0], o[1], 1 - o[2], 1 - o[3]], shape = '';   // left, top, right, bottom as shares of the picture
  const want = () => (shape === 'o' ? W / H : shape === 'c' ? ed.p.w / ed.p.h : +shape || 0), MIN = 0.04;
  const frame = el('div', { class: 'cropf', tabindex: '0', 'aria-label': 'Crop frame. Arrow keys move it.' }, el('i', { class: 'g1' }), el('i', { class: 'g2' }), ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(k => el('u', { class: k, 'data-k': k }))), hole = el('div', { class: 'cropb' }, pic, frame), size = el('p', { class: 'note' });
  const show = () => { Object.assign(frame.style, { left: b[0] * 100 + '%', top: b[1] * 100 + '%', width: (b[2] - b[0]) * 100 + '%', height: (b[3] - b[1]) * 100 + '%' }); size.textContent = `${Math.round((b[2] - b[0]) * W)} × ${Math.round((b[3] - b[1]) * H)}`; };
  const fit = () => { const a = want(); if (!a) return; const k = a * H / W, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; let h = Math.min(1, 1 / k), w = h * k; const big = Math.max((b[2] - b[0]) / w, (b[3] - b[1]) / h); h *= Math.min(1, big); w *= Math.min(1, big); const x = clamp(cx - w / 2, 0, 1 - w), y = clamp(cy - h / 2, 0, 1 - h); b = [x, y, x + w, y + h]; };
  hole.addEventListener('pointerdown', e => {
    const k = e.target.dataset?.k || (e.target.closest('.cropf') ? 'move' : ''); if (!k) return; e.preventDefault(); const R = hole.getBoundingClientRect(), b0 = [...b], x0 = e.clientX, y0 = e.clientY, a = want() * H / W;
    track(e, ev => {
      const dx = (ev.clientX - x0) / R.width, dy = (ev.clientY - y0) / R.height;
      if (k === 'move') { const w = b0[2] - b0[0], h = b0[3] - b0[1], x = clamp(b0[0] + dx, 0, 1 - w), y = clamp(b0[1] + dy, 0, 1 - h); b = [x, y, x + w, y + h]; show(); return; }
      let [l, t, rr, bb] = b0; if (k.includes('w')) l = clamp(l + dx, 0, rr - MIN); if (k.includes('e')) rr = clamp(rr + dx, l + MIN, 1); if (k.includes('n')) t = clamp(t + dy, 0, bb - MIN); if (k.includes('s')) bb = clamp(bb + dy, t + MIN, 1);
      if (a) {                                         // keeps the chosen shape: the side that moved most leads
        let w = rr - l, h = bb - t; if (k === 'n' || k === 's' || (k.length === 2 && h * a > w)) w = h * a; else h = w / a;
        const mw = k.includes('w') ? b0[2] : k.includes('e') ? 1 - b0[0] : 2 * Math.min((b0[0] + b0[2]) / 2, 1 - (b0[0] + b0[2]) / 2), mh = k.includes('n') ? b0[3] : k.includes('s') ? 1 - b0[1] : 2 * Math.min((b0[1] + b0[3]) / 2, 1 - (b0[1] + b0[3]) / 2), q = Math.min(1, mw / w, mh / h); w *= q; h *= q;
        const cx = (b0[0] + b0[2]) / 2, cy = (b0[1] + b0[3]) / 2; l = k.includes('w') ? b0[2] - w : k.includes('e') ? b0[0] : cx - w / 2; t = k.includes('n') ? b0[3] - h : k.includes('s') ? b0[1] : cy - h / 2; rr = l + w; bb = t + h;
      }
      b = [l, t, rr, bb]; show();
    });
  });
  frame.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); const w = b[2] - b[0], h = b[3] - b[1], x = clamp(b[0] + d[0] * 0.01, 0, 1 - w), y = clamp(b[1] + d[1] * 0.01, 0, 1 - h); b = [x, y, x + w, y + h]; show(); });
  hole.style.aspectRatio = pic.width + '/' + pic.height; hole.style.setProperty('--a', pic.width / pic.height); show();
  const body = [el('div', { class: 'cropw' }, hole), seg({ options: SHAPES, get: () => shape, set: v => { shape = v; fit(); show(); }, cls: 'wrap' }), size];
  const ok = await dialog({ title: 'Crop', body, cls: 'crop', actions: [{ text: 'Whole picture', on: () => { b = [0, 0, 1, 1]; shape = ''; show(); body[1].sync(); return false; } }, { text: 'Cancel', value: false }, { text: 'Crop', main: true, value: true }] }).done;
  const n = ok && ed.clip(id); if (!n) return;
  const crop = [b[0], b[1], 1 - b[2], 1 - b[3]].map(v => (v < 0.002 ? 0 : v));
  ed.edit('Crop', p => {
    // an overlay keeps the size its picture had; a main clip fills the frame again
    if (!isMain(p, id)) { const k = q => (n.fit === 'fill' ? Math.max : Math.min)(p.w / (W * (1 - q[0] - q[2])), p.h / (H * (1 - q[1] - q[3]))), s = k(o) / k(crop); n.scale = (n.scale ?? 1) * s; if (n.kf) n.kf = clone(n.kf).map(q => (q.scale === undefined ? q : { ...q, scale: q.scale * s })); }
    if (crop.some(v => v)) n.crop = crop; else delete n.crop;
  });
}
