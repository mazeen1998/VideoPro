/* Background removal. A small model on this device finds the people in a picture; the graphics chip then fits its rough
   outline to the edges that are really there. Nothing is uploaded. */
import { FilesetResolver, ImageSegmenter } from '../../lib/mediapipe/vision_bundle.mjs';
import { layerProgram } from '../render/shaders.js';

const N = 256, touch = matchMedia('(pointer: coarse)').matches, R = touch ? 2 : 3, at = p => new URL('../../' + p, import.meta.url).href;
const SHRINK = layerProgram({ taps: 4 });
/* every point takes its answer from the rough outline around it, and mostly from places that have its own colour */
const REFINE = `uniform sampler2D pic, low, rough; uniform vec4 turn; void main(){
  vec3 c = texture(pic, uv).rgb; vec2 d = uv - .5, q = vec2(dot(turn.xy, d), dot(turn.zw, d)) + .5; float s = 0., w = 0.;
  for (int y = -${R}; y <= ${R}; y++) for (int x = -${R}; x <= ${R}; x++) { vec2 p = q + vec2(x, y) * ${touch ? '1.3' : '1.'} / ${N}.; vec3 e = texture(low, p).rgb - c; float k = exp(-float(x * x + y * y) * .13 - dot(e, e) * 70.) + 1e-5; s += k * texture(rough, p).r; w += k; }
  o = vec4(vec3(s / w), 1.); }`;

class Cutter {
  constructor(g, find) { this.g = g; this.find = find; this.cost = 0; this.free = 0; }
  /* leaves the outline for this picture in e.cut. While playing, a slow device skips some pictures */
  mask(e, f, exact) {
    const ver = e.still ? 'still' : e.ver; if (!e.tex || (e.cut && e.cutVer === ver)) return;
    const now = performance.now(); if (!exact && e.cut && this.cost > 14 && now < this.free) return;
    const g = this.g, gl = g.gl, rot = e.rot || 0, pic = e.tex, low = g.target(N, N), t = f.timestamp;
    g.draw(SHRINK, low, { tex: pic, crop: [0, 0, 1, 1], flip: [0, 0], rot: rot / 90, foot: [1 / N, 1 / N], px: [N, N], op: 1 });
    const px = this.px || (this.px = new Uint8ClampedArray(N * N * 4)); gl.bindFramebuffer(gl.FRAMEBUFFER, low.fbo); gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const raw = this.find(new ImageData(px, N, N)), old = e.cutRaw && t !== undefined && t > e.cutAt && t - e.cutAt < 1e5 ? e.cutRaw : null, out = this.out || (this.out = new Uint8Array(N * N));
    // where the model is unsure, the picture before has a say; that keeps the outline from flickering
    if (old) for (let i = 0; i < raw.length; i++) { const u = raw[i] - 0.5; raw[i] += (old[i] - raw[i]) * 0.55 * Math.max(0, 1 - 4 * u * u) ** 2; }
    for (let i = 0; i < raw.length; i++) out[i] = raw[i] * 255 + 0.5;
    this.tex = g.bytes(this.tex, out, N, N, true); const k = Math.min(1, (e.still ? 1600 : touch ? 640 : 960) / Math.max(pic.w, pic.h)), w = Math.max(1, Math.round(pic.w * k)), h = Math.max(1, Math.round(pic.h * k)), a = rot * Math.PI / 180;
    if (!e.cut || e.cut.w !== w || e.cut.h !== h) { g.free(e.cut); e.cut = g.surface(w, h); }
    g.draw(REFINE, e.cut, { pic, low, rough: this.tex, turn: [Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a)] }); g.done(low);
    e.cutVer = ver; e.cutRaw = raw; e.cutAt = t; this.cost = this.cost * 0.7 + (performance.now() - now) * 0.3; this.free = performance.now() + this.cost * 1.2;
  }
}

export async function makeCutter() {
  const files = await FilesetResolver.forVisionTasks(at('lib/mediapipe')), make = delegate => ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: at('models/selfie_segmenter.tflite'), delegate }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
  const seg = await make('CPU'); let got = null;
  const find = img => { seg.segment(img, r => { const m = r.confidenceMasks; got = Float32Array.from(m[m.length - 1].getAsFloat32Array()); }); return got; };
  find(new ImageData(N, N));                                    // the first run sets everything up
  return g => new Cutter(g, find);
}
