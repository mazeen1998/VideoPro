/* A scene filmed by a hand that shakes. The way of the camera is known exactly, so what the stabilizer measures can be checked.
   A camera is [x, y, turn, size]: a point p of the scene shows at exp(size)·turn(p) + (x, y), all in shares of the picture's width. */
const BW = 2400, BH = 2000, U = 1000;                     // the painted scene, and how many of its dots make one picture width
let bg = null;
function scene() {
  if (bg) return bg; bg = new OffscreenCanvas(BW, BH); const x = bg.getContext('2d'); let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, g = x.createLinearGradient(0, 0, 0, BH);
  g.addColorStop(0, '#5d8fc4'); g.addColorStop(0.5, '#d9c7a4'); g.addColorStop(1, '#55683f'); x.fillStyle = g; x.fillRect(0, 0, BW, BH);
  for (let i = 0; i < 900; i++) { const q = 14 + r() * 90; x.fillStyle = `hsla(${r() * 360} ${20 + r() * 40}% ${25 + r() * 50}% / ${0.35 + r() * 0.5})`; x.save(); x.translate(r() * BW, r() * BH); x.rotate(r() * 3); if (r() < 0.5) x.fillRect(-q / 2, -q / 3, q, q / 1.5); else { x.beginPath(); x.arc(0, 0, q / 2, 0, 7); x.fill(); } x.restore(); }
  for (let i = 0; i < 26; i++) { const X = 60 + r() * (BW - 260), Y = BH * 0.35 + r() * BH * 0.35, w = 90 + r() * 130, h = 120 + r() * 170; x.fillStyle = `hsl(${20 + r() * 40} 30% ${45 + r() * 30}%)`; x.fillRect(X, Y, w, h); x.fillStyle = '#26303c'; for (let a = 14; a < w - 24; a += 34) for (let b = 14; b < h - 26; b += 42) x.fillRect(X + a, Y + b, 18, 24); }
  return bg;
}
/* paints what the camera sees at a time, with a person who walks through */
export function look(x, W, H, [cx, cy, r, s], t = 0, person = true) {
  const k = W / U * Math.exp(s); x.setTransform(1, 0, 0, 1, 0, 0); x.translate(W / 2 + cx * W, H / 2 + cy * W); x.rotate(r); x.scale(k, k); x.imageSmoothingQuality = 'high'; x.drawImage(scene(), -BW / 2, -BH / 2);
  if (person) { const px = -420 + t * 150, py = 60 + Math.abs(Math.sin(t * 7)) * 12, st = Math.sin(t * 7) * 40; x.lineCap = 'round'; x.strokeStyle = '#23304d'; x.lineWidth = 34; x.beginPath(); x.moveTo(px, py + 60); x.lineTo(px + st, py + 190); x.moveTo(px, py + 60); x.lineTo(px - st, py + 190); x.stroke(); x.strokeStyle = '#b5382c'; x.lineWidth = 70; x.beginPath(); x.moveTo(px, py - 50); x.lineTo(px, py + 40); x.stroke(); x.fillStyle = '#e3b18d'; x.beginPath(); x.arc(px, py - 130, 36, 0, 7); x.fill(); }
  x.setTransform(1, 0, 0, 1, 0, 0);
}
/* where the camera is at a time: a slow move with shake on top. rough: how strong the shake is */
export const hand = (t, rough = 1, move = 1) => {
  const S = (f, p) => Math.sin(2 * Math.PI * f * t + p); return [move * 0.05 * (t - 2) + rough * (0.010 * S(1.7, 0.3) + 0.007 * S(3.9, 1.1) + 0.004 * S(7.3, 2)), rough * (0.011 * S(1.3, 2.2) + 0.006 * S(4.7, 0.4) + 0.004 * S(8.1, 1)) - move * 0.01 * t, rough * (0.012 * S(1.1, 0.9) + 0.006 * S(3.3, 2.5)), move * 0.012 * t + rough * 0.004 * S(2.1, 1.4)];
};
/* the step from one camera to the next, seen from the middle of the picture: what the stabilizer adds up */
export function steps(cams) { let x = 0, y = 0; return cams.map((c, i) => { if (i) { const b = cams[i - 1], z = Math.exp(c[3] - b[3]), a = c[2] - b[2], C = Math.cos(a) * z, S = Math.sin(a) * z; x += c[0] - (C * b[0] - S * b[1]); y += c[1] - (S * b[0] + C * b[1]); } return [x, y, c[2] - cams[0][2], c[3] - cams[0][3]]; }); }
