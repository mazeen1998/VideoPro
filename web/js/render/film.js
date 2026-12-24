/* Takes a finished picture off the graphics card as video data for an encoder: the brightness of every dot, then the colour
   of every four (NV12). An encoder would also accept the picture where it is, on the card. But a video chip may then read it
   before all of it has arrived: on one PC one H.264 picture in twenty had black patches, and waiting first didn't help. What
   comes from main memory is always whole. */
const HEAD = `uniform sampler2D tex; uniform vec2 px; const vec3 L = vec3(.2126, .7152, .0722);
vec3 at(int x, int y){ return texelFetch(tex, min(ivec2(x, y), ivec2(px)), 0).rgb; }
float light(int x, int y){ return (16. + 219. * dot(at(x, y), L)) / 255.; }
vec2 tint(int x, int y){ vec3 c = (at(x, y) + at(x + 1, y) + at(x, y + 1) + at(x + 1, y + 1)) * .25; return (128. + 224. * (c.br - dot(c, L)) / vec2(1.8556, 1.5748)) / 255.; }
`;
const LIGHT = HEAD + 'void main(){ ivec2 p = ivec2(gl_FragCoord.xy); int x = p.x * 4; o = vec4(light(x, p.y), light(x + 1, p.y), light(x + 2, p.y), light(x + 3, p.y)); }';
const TINT = HEAD + 'void main(){ ivec2 p = ivec2(gl_FragCoord.xy) * ivec2(4, 2); o = vec4(tint(p.x, p.y), tint(p.x + 2, p.y)); }';

const row = w => Math.ceil(w / 4) * 4;                   // bytes in a row, always whole groups of four
export const filmSize = (w, h) => row(w) * h * 3 / 2;
/* the data as a picture an encoder takes. o: timestamp and duration */
export const filmFrame = (data, w, h, o) => new VideoFrame(data, { format: 'NV12', codedWidth: w, codedHeight: h, layout: [{ offset: 0, stride: row(w) }, { offset: row(w) * h, stride: row(w) }], colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }, ...o });

export class Film {
  /* w and h are even */
  constructor(g, w, h) { this.g = g; this.w = w; this.h = h; this.a = g.surface(row(w) / 4, h); this.b = g.surface(row(w) / 4, h / 2); }
  /* the data of a picture of this size drawn on a surface */
  take(from, out = new Uint8Array(filmSize(this.w, this.h))) {
    const g = this.g, gl = g.gl, v = { tex: from, px: [this.w - 1, this.h - 1] }; g.draw(LIGHT, this.a, v); g.draw(TINT, this.b, v);
    g.into(this.a); gl.readPixels(0, 0, this.a.w, this.a.h, gl.RGBA, gl.UNSIGNED_BYTE, out, 0);
    g.into(this.b); gl.readPixels(0, 0, this.b.w, this.b.h, gl.RGBA, gl.UNSIGNED_BYTE, out, row(this.w) * this.h);
    return out;
  }
}
