/* The drawing programs every layer goes through. uv (0,0) is the top left corner. */

export const LIB = `
const float PI = 3.14159265;
float luma(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return v; }
vec3 hsv(vec3 c){ vec3 p = abs(fract(c.xxx + vec3(1., 2./3., 1./3.)) * 6. - 3.); return c.z * mix(vec3(1.), clamp(p - 1., 0., 1.), c.y); }
vec3 rgb2hsv(vec3 c){ vec4 K = vec4(0., -1./3., 2./3., -1.); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g)); vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y); return vec3(abs(q.z + (q.w - q.y) / (6. * d + 1e-6)), d / (q.x + 1e-6), q.x); }
mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
`;

/* a soft dark shape behind a floating picture */
export const SHADOW = `uniform vec2 size, quad; uniform float r, blur, op; void main(){ vec2 q = abs((uv - .5) * quad) - size * .5 + r; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; o = vec4(0., 0., 0., op * (1. - smoothstep(-blur, blur, d))); }`;
export const COPY = `uniform sampler2D tex; uniform float op; void main(){ o = texture(tex, uv) * op; }`;
export const FILL = `uniform vec4 color; void main(){ o = color; }`;
export const GRADIENT = `uniform vec3 c1, c2; uniform float ang, asp; uniform int kind; void main(){ vec2 p = uv - .5; float t; if (kind == 1) t = clamp(length(p * vec2(asp, 1.)) / length(vec2(asp, 1.) * .5), 0., 1.); else { vec2 d = vec2(cos(ang), sin(ang)); t = dot(p, d) / (abs(d.x) + abs(d.y)) + .5; } o = vec4(mix(c1, c2, t), 1.); }`;

/* one direction of a soft blur; run twice */
export const BLUR = `uniform sampler2D tex; uniform vec2 dir; void main(){
  o = texture(tex, uv) * .19648; o += (texture(tex, uv + dir * 1.41176) + texture(tex, uv - dir * 1.41176)) * .29691; o += (texture(tex, uv + dir * 3.29412) + texture(tex, uv - dir * 3.29412)) * .09447; o += (texture(tex, uv + dir * 5.17647) + texture(tex, uv - dir * 5.17647)) * .01038; }`;

/* brings a source picture into a layer: turn, crop, clean shrink, cut-out, and all colour work.
   Pieces that aren't used are left out of the program. */
export function layerProgram(f) {
  return LIB + `
uniform sampler2D tex; uniform vec4 crop; uniform vec2 flip; uniform int rot; uniform vec2 foot, px; uniform float op;
${f.cut ? 'uniform sampler2D cut; uniform vec2 cutSoft;' : ''}
${f.key ? 'uniform vec3 keyC; uniform vec4 keyP;' : ''}
${f.adj ? 'uniform float A[16];' : ''}${f.clar ? 'uniform sampler2D soft; uniform float clarK;' : ''}${f.sharp ? 'uniform float sharpK; uniform vec2 sharpD;' : ''}
${f.hsl ? 'uniform float H[24];' : ''}
${f.curves ? 'uniform sampler2D curveT;' : ''}
${f.lut ? 'uniform sampler3D lut; uniform vec2 lutK;' : ''}
${f.lut2 ? 'uniform sampler3D lutB; uniform vec2 lutBK;' : ''}
${f.mix ? 'uniform sampler2D tex2; uniform float mixK;' : ''}${f.steady ? 'uniform vec4 stA, stB; uniform vec2 stD, stE; vec4 gA; vec2 gD;' : ''}
vec2 src(vec2 p){ p = mix(p, 1. - p, flip); p = crop.xy + p * crop.zw; if (rot == 1) p = vec2(p.y, 1. - p.x); else if (rot == 2) p = 1. - p; else if (rot == 3) p = vec2(1. - p.y, p.x); ${f.steady ? 'p -= .5; p = vec2(dot(gA.xy, p), dot(gA.zw, p)) + .5 + gD; ' : ''}return p; }
vec4 get(sampler2D t, vec2 p){
${f.taps > 1 ? `vec4 s = vec4(0.); for (int y = 0; y < ${f.taps}; y++) for (int x = 0; x < ${f.taps}; x++) s += texture(t, src(p + (vec2(x, y) + .5 - ${(f.taps / 2).toFixed(1)}) / ${f.taps.toFixed(1)} * foot)); return s / ${(f.taps * f.taps).toFixed(1)};` : 'return texture(t, src(p));'} }
${f.key ? 'vec2 cc(vec3 c){ return vec2(-.168736*c.r - .331264*c.g + .5*c.b, .5*c.r - .418688*c.g - .081312*c.b); }' : ''}
${f.adj ? `vec3 grade(vec3 c){
  c *= exp2(A[0] * 1.6); if (A[0] > 0.) c = mix(c, .8 + .2 * (1. - exp(-(c - .8) / .2)), step(.8, c));   // exposure, rolling off before white
  c += A[1] * .3 * (1. - abs(2. * clamp(c, 0., 1.) - 1.) * .55);  // brightness, gentle at the ends
  c = (c - .5) * (A[2] >= 0. ? 1. + A[2] * .9 : 1. + A[2] * .65) + .5;
  float l = clamp(luma(c), 0., 1.);
  float hi = smoothstep(.35, 1., l), lo = 1. - smoothstep(0., .6, l);
  c += A[3] * .32 * hi * (A[3] > 0. ? 1. - l * .55 : 1.);
  c += A[4] * .34 * lo * (A[4] > 0. ? .25 + l * 1.6 : .35 + l);
  c += A[5] * .25 * smoothstep(.6, 1., l) * l; c += A[6] * .22 * (1. - smoothstep(0., .35, l));
  c.r += A[7] * .115; c.g += A[7] * .02; c.b -= A[7] * .125;      // warmth
  c.g -= A[8] * .09; c.r += A[8] * .045; c.b += A[8] * .045;      // tint
  l = luma(c); float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), sat = clamp(mx - mn, 0., 1.);
  c = mix(vec3(l), c, 1. + A[9]); c = mix(vec3(l), c, 1. + A[10] * (1. - sat) * (A[10] > 0. ? 1.3 : .9));
  if (A[11] != 0.) { float a = A[11] * PI, s = sin(a), k = cos(a); c = c * k + cross(vec3(.57735), c) * s + vec3(.57735) * dot(vec3(.57735), c) * (1. - k); }
  c = mix(c, c * (1. - .28) + .16, A[12]);                        // fade
  return c; }` : ''}
${f.hsl ? `vec3 bands(vec3 c){ vec3 h = rgb2hsv(clamp(c, 0., 1.)); float C[8]; C[0]=0.; C[1]=.0833; C[2]=.1667; C[3]=.3333; C[4]=.5; C[5]=.6111; C[6]=.75; C[7]=.8889;
  vec3 d = vec3(0.); float W = 0.; for (int i = 0; i < 8; i++) { float a = abs(h.x - C[i]); a = min(a, 1. - a); float L = i == 0 ? .1111 : C[i] - C[i-1], R = i == 7 ? .1111 : C[i+1] - C[i]; float w = max(0., 1. - a / max(L, R)); w *= w * (3. - 2. * w); d += w * vec3(H[i*3], H[i*3+1], H[i*3+2]); W += w; }
  d /= max(W, .001); float k = smoothstep(.04, .2, h.y); h.x = fract(h.x + d.x * .0833 * k + 1.); h.y = clamp(h.y * (1. + d.y), 0., 1.); vec3 r = hsv(h); return clamp(r + d.z * .35 * k * r * (1.4 - r), 0., 1.); }` : ''}
void main(){
  ${f.steady ? 'gA = stA; gD = stD; ' : ''}vec4 c = get(tex, uv);
${f.mix ? `  ${f.steady ? 'gA = stB; gD = stE; ' : ''}c = mix(c, get(tex2, uv), mixK);${f.steady ? ' gA = stA; gD = stD;' : ''}` : ''}
${f.cut ? '  { float a = texture(cut, src(uv)).r; a = smoothstep(cutSoft.x, cutSoft.y, a); c *= a; }' : ''}
${f.key ? `  { vec3 k = c.a > 0. ? c.rgb / c.a : c.rgb; float d = distance(cc(k), cc(keyC)); float a = smoothstep(keyP.x, keyP.x + keyP.y + .001, d);
    float sp = 1. - smoothstep(keyP.x, keyP.x + keyP.y + .22, d); vec3 kc = keyC / max(max(keyC.r, keyC.g), max(keyC.b, .01)); float m = max(k.r, max(k.g, k.b));
    if (kc.g > .8 && kc.r < .8) k.g = mix(k.g, min(k.g, max(k.r, k.b)), clamp(keyP.z * (.35 + sp), 0., 1.)); else if (kc.b > .8 && kc.r < .8) k.b = mix(k.b, min(k.b, max(k.r, k.g)), clamp(keyP.z * (.35 + sp), 0., 1.)); else k = mix(k, vec3(luma(k)), keyP.z * sp);
    c = vec4(k * c.a, c.a) * a; }` : ''}
${f.adj || f.hsl || f.curves || f.lut || f.lut2 || f.clar || f.sharp ? `  if (c.a > .001) { vec3 q = c.rgb / c.a;
${f.sharp ? '    { vec4 s = get(tex, uv + vec2(sharpD.x, 0.)) + get(tex, uv - vec2(sharpD.x, 0.)) + get(tex, uv + vec2(0., sharpD.y)) + get(tex, uv - vec2(0., sharpD.y)); if (s.a > .01) { float e = luma(q) - luma(s.rgb / s.a); q += clamp(e * sharpK, -.22, .22); } }' : ''}${f.clar ? '    { vec4 s = texture(soft, uv); vec3 b = s.a > .001 ? s.rgb / s.a : q; float l = luma(q); q += (l - luma(b)) * clarK * (1. - abs(2. * clamp(l, 0., 1.) - 1.) * .8); }' : ''}
${f.adj ? '    q = grade(q);' : ''}
${f.hsl ? '    q = bands(q);' : ''}
${f.curves ? '    q = clamp(q, 0., 1.); q = vec3(texture(curveT, vec2(q.r * .99609 + .00195, .5)).r, texture(curveT, vec2(q.g * .99609 + .00195, .5)).g, texture(curveT, vec2(q.b * .99609 + .00195, .5)).b);' : ''}
${f.lut2 ? '    { vec3 p = clamp(q, 0., 1.); q = mix(p, texture(lutB, p * (lutBK.y - 1.) / lutBK.y + .5 / lutBK.y).rgb, lutBK.x); }' : ''}
${f.lut ? '    { vec3 p = clamp(q, 0., 1.); q = mix(p, texture(lut, p * (lutK.y - 1.) / lutK.y + .5 / lutK.y).rgb, lutK.x); }' : ''}
${f.adj ? `    { vec2 v = (uv - .5) * vec2(px.x / px.y, 1.); float r = length(v) / length(vec2(px.x / px.y, 1.) * .5); q *= A[13] >= 0. ? 1. - A[13] * smoothstep(.35, 1.05, r) * .9 : 1.; if (A[13] < 0.) q = mix(q, vec3(1.), -A[13] * smoothstep(.35, 1.05, r) * .9);
      if (A[14] > 0.) q += (hash(floor(uv * px / max(1., px.y / 720.)) + fract(A[15]) * 917.) - .5) * A[14] * .32 * (1. - .5 * luma(q)); }` : ''}
    c.rgb = clamp(q, 0., 1.) * c.a; }` : ''}
  o = c * op; }`;
}

/* puts a finished layer on the scene: outline shape, rounded corners, edge line, and blending with what is below */
export const MASKS = ['none', 'line', 'band', 'circle', 'rect', 'heart', 'star', 'text'];
export const BLENDS = [['normal', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['add', 'Add'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['soft', 'Soft light'], ['hard', 'Hard light'], ['dodge', 'Colour dodge'], ['burn', 'Colour burn'], ['diff', 'Difference'], ['excl', 'Exclusion'], ['lum', 'Luminosity'], ['color', 'Colour']];
const BLEND_GLSL = {
  multiply: 's*d', screen: '1.-(1.-s)*(1.-d)', overlay: 'mix(2.*s*d, 1.-2.*(1.-s)*(1.-d), step(.5,d))', add: 'min(s+d,1.)', darken: 'min(s,d)', lighten: 'max(s,d)',
  soft: 'mix(d-(1.-2.*s)*d*(1.-d), d+(2.*s-1.)*(mix(((16.*d-12.)*d+4.)*d, sqrt(d), step(.25,d))-d), step(.5,s))', hard: 'mix(2.*s*d, 1.-2.*(1.-s)*(1.-d), step(.5,s))',
  dodge: 'min(d/max(1.-s,.001),1.)', burn: '1.-min((1.-d)/max(s,.001),1.)', diff: 'abs(s-d)', excl: 's+d-2.*s*d', lum: 'clamp(d+luma(s)-luma(d),0.,1.)', color: 'clamp(s+luma(d)-luma(s),0.,1.)'
};
export function placeProgram(f) {
  return LIB + `
uniform sampler2D tex; uniform float op; uniform vec2 size;
${f.mask ? 'uniform vec4 mBox; uniform vec4 mPar; uniform int mKind;' : ''}
${f.edge ? 'uniform vec4 edge; uniform vec3 edgeC;' : ''}
${f.wipe ? 'uniform vec4 wipe;' : ''}${f.dots ? 'uniform vec2 dots;' : ''}${f.zoom ? 'uniform vec3 zoom;' : ''}${f.flat ? 'uniform vec3 flatC;' : ''}
${f.blend ? 'uniform sampler2D under; uniform vec2 view;' : ''}
float box(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
${f.mask ? `float heart(vec2 p){ p.x = abs(p.x); p.y = .5 - p.y; if (p.y + p.x > 1.) return sqrt(dot(p - vec2(.25, .75), p - vec2(.25, .75))) - sqrt(2.) / 4.; vec2 a = p - vec2(0., 1.), b = p - .5 * max(p.x + p.y, 0.); return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y); }
float star(vec2 p){ const vec2 k1 = vec2(.809016994, -.587785252), k2 = vec2(-.809016994, -.587785252); p.y = -p.y; p.x = abs(p.x); p -= 2. * max(dot(k1, p), 0.) * k1; p -= 2. * max(dot(k2, p), 0.) * k2; p.x = abs(p.x); p.y -= .5; vec2 ba = .45 * vec2(-k1.y, k1.x) - vec2(0, 1); float h = clamp(dot(p, ba) / dot(ba, ba), 0., .5); return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y); }
float shape(vec2 q){ q -= mBox.xy * size; q = rot2(mPar.x) * q; vec2 b = max(mBox.zw * size, 1.); float s = min(size.x, size.y); float d;
  if (mKind == 1) d = q.y / s; else if (mKind == 2) d = (abs(q.y) - b.y * .5) / s; else if (mKind == 3) { vec2 n = q / (b * .5); d = (length(n) - 1.) * min(b.x, b.y) * .5 / s; } else if (mKind == 4) d = box(q, b * .5, mPar.z * min(b.x, b.y) * .5) / s;
  else if (mKind == 5) d = heart(q / b * 1.15) * min(b.x, b.y) / s; else d = star(q / b) * min(b.x, b.y) / s;
  float w = .0015 + mPar.y * .35; float a = 1. - smoothstep(-w, w, d); return mPar.w > .5 ? 1. - a : a; }` : ''}
void main(){
  vec2 q = (uv - .5) * size; vec4 c = ${f.flat ? 'vec4(flatC, 1.)' : f.dots ? 'texture(tex, (floor(uv * dots) + .5) / dots)' : f.zoom ? 'texture(tex, zoom.xy + (uv - zoom.xy) * zoom.z)' : 'texture(tex, uv)'};
${f.edge ? `  { float d = box(q, size * .5, edge.x), aa = 1.; vec4 line = vec4(edgeC, 1.) * edge.z; float a = 1. - smoothstep(-aa, aa * .2, d); float in_ = edge.y > 0. ? 1. - smoothstep(-edge.y - aa, -edge.y, d) : 1.; c = (c * in_ + line * (1. - in_) * step(.001, edge.y)) * a; }` : ''}
${f.mask ? '  c *= shape(q);' : ''}
${f.wipe ? '  { float w = dot(uv - .5, wipe.xy) + .5; float e = wipe.z * (1. + wipe.w); c *= 1. - smoothstep(e - wipe.w, e + .0001, w); }' : ''}
  c *= op;
${f.blend ? `  vec4 u = texture(under, gl_FragCoord.xy / view); vec3 s = c.a > 0. ? c.rgb / c.a : vec3(0.), d = u.a > 0. ? u.rgb / u.a : vec3(0.); vec3 b = clamp(${BLEND_GLSL[f.blend]}, 0., 1.); o = vec4(mix(s, b, u.a) * c.a + u.rgb * (1. - c.a), c.a + u.a * (1. - c.a));` : '  o = c;'} }`;
}
