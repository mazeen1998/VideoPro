/* Ways to get from one clip to the next. A(p) is the clip that ends, B(p) the one that begins, p runs 0 to 1. */
import { LIB } from './shaders.js';

const X = (id, name, cat, glsl, d = 0.6) => ({ id, name, cat, glsl, d });
const io = 'float e = p < .5 ? 4. * p * p * p : 1. - pow(-2. * p + 2., 3.) / 2.;';
const push = (x, y) => io + `vec2 d = vec2(${x}., ${y}.); vec2 q1 = uv - d * e; vec2 q2 = uv + d * (1. - e); return q1.x >= 0. && q1.x <= 1. && q1.y >= 0. && q1.y <= 1. ? A(q1) : B(q2);`;
const slide = (x, y) => io + `vec2 q2 = uv + vec2(${x}., ${y}.) * (1. - e); bool in2 = q2.x >= 0. && q2.x <= 1. && q2.y >= 0. && q2.y <= 1.; vec4 a = A(uv + vec2(${x}., ${y}.) * e * -.25); a.rgb *= 1. - .45 * e; return in2 ? B(q2) : a;`;
const wipe = v => `float w = ${v}; float f = .06; float m = smoothstep(p * (1. + f) - f, p * (1. + f), w); return mix(B(uv), A(uv), m);`;
const whip = (x, y) => io + `vec2 d = vec2(${x}., ${y}.); float sp = sin(p * PI); vec4 c = vec4(0.); float j = hash(uv * res); for (int i = 0; i < 20; i++) { vec2 q1 = uv - d * e * 2. - d * ((float(i) + j) / 20. - .5) * sp * .55; c += e < .5 ? A(mir(q1)) : B(mir(q1)); } return c / 20.;`;
const spin = g => io + `float sp = sin(p * PI), a = ${g} (e < .5 ? e : e - 1.) * PI * 1.1; float z = 1. - .28 * sp; vec4 c = vec4(0.); float j = hash(uv * res); for (int i = 0; i < 20; i++) { vec2 v = .5 + rot2(a + ${g} ((float(i) + j) / 20. - .5) * sp * .7) * q * z / vec2(asp, 1.); c += e < .5 ? A(mir(v)) : B(mir(v)); } return c / 20.;`;
const open = d => `float f = .018; float R = ${d}; float r = p * (1. + 2. * f) - f; return mix(B(uv), A(uv), smoothstep(r - f, r + f, R));`;

export const TRANS = [
  X('dissolve', 'Dissolve', 'Basic', 'return mix(A(uv), B(uv), p);'),
  X('black', 'Through black', 'Basic', 'vec4 k = vec4(0., 0., 0., 1.); return p < .5 ? mix(A(uv), k, smoothstep(0., 1., p * 2.)) : mix(k, B(uv), smoothstep(0., 1., p * 2. - 1.));', 0.8),
  X('white', 'Through white', 'Basic', 'vec4 k = vec4(1.); return p < .5 ? mix(A(uv), k, smoothstep(0., 1., p * 2.)) : mix(k, B(uv), smoothstep(0., 1., p * 2. - 1.));', 0.8),
  X('blur', 'Blur', 'Basic', 'float w = sin(p * PI) * .045; vec4 c = vec4(0.); float j = hash(uv * res) * 6.283; for (int i = 0; i < 28; i++) { float a = float(i) * 2.39996 + j, r = sqrt((float(i) + .5) / 28.) * w; vec2 v = uv + vec2(cos(a) / asp, sin(a)) * r; c += mix(A(v), B(v), smoothstep(.3, .7, p)); } return c / 28.;'),
  X('add', 'Bright mix', 'Basic', 'vec4 a = A(uv), b = B(uv); vec4 c = mix(a, b, p); c.rgb += (a.rgb * b.rgb + .15) * sin(p * PI) * .8; return clamp(c, 0., 1.);'),
  X('luma', 'Light first', 'Basic', 'vec4 a = A(uv), b = B(uv); float l = luma(b.rgb); return mix(a, b, smoothstep(0., .3, p * 1.3 - (1. - l)));'),

  X('pushl', 'Push left', 'Move', push(-1, 0)), X('pushr', 'Push right', 'Move', push(1, 0)), X('pushu', 'Push up', 'Move', push(0, -1)), X('pushd', 'Push down', 'Move', push(0, 1)),
  X('slidel', 'Slide over left', 'Move', slide(-1, 0)), X('slider', 'Slide over right', 'Move', slide(1, 0)), X('slideu', 'Slide over up', 'Move', slide(0, -1)), X('slided', 'Slide over down', 'Move', slide(0, 1)),
  X('stack', 'Card stack', 'Move', io + 'float z = 1. + .22 * e; vec2 q1 = .5 + (uv - .5) * z; vec4 a = A(q1) * (1. - .5 * e) * step(0., q1.x) * step(q1.x, 1.) * step(0., q1.y) * step(q1.y, 1.); a.a = 1.; vec2 q2 = uv - vec2(0., 1. - e); return q2.y >= 0. ? B(q2) : a;'),
  X('strips', 'Strips', 'Move', io + 'float n = floor(uv.y * 8.), g = mod(n, 2.) * 2. - 1.; float k = clamp(e * 1.4 - n * .05, 0., 1.); vec2 q1 = uv - vec2(g * k, 0.), q2 = uv + vec2(g * (1. - k), 0.); return q1.x >= 0. && q1.x <= 1. ? A(q1) : B(q2);'),

  X('zoomin', 'Zoom in', 'Camera', io + 'vec4 c = vec4(0.); float sp = sin(p * PI), j = hash(uv * res); for (int i = 0; i < 20; i++) { float f = ((float(i) + j) / 20. - .5) * sp * .35; vec2 a = .5 + (uv - .5) * (1. - e * .75 + f), b = .5 + (uv - .5) * (1.75 - e * .75 + f); c += e < .5 ? A(a) : B(mir(b)); } return c / 20.;'),
  X('zoomout', 'Zoom out', 'Camera', io + 'vec4 c = vec4(0.); float sp = sin(p * PI), j = hash(uv * res); for (int i = 0; i < 20; i++) { float f = ((float(i) + j) / 20. - .5) * sp * .35; vec2 a = .5 + (uv - .5) * (1. + e * .75 + f), b = .5 + (uv - .5) * (.25 + e * .75 + f); c += e < .5 ? A(mir(a)) : B(b); } return c / 20.;'),
  X('whipl', 'Whip left', 'Camera', whip(-1, 0), 0.5), X('whipr', 'Whip right', 'Camera', whip(1, 0), 0.5), X('whipu', 'Whip up', 'Camera', whip(0, -1), 0.5), X('whipd', 'Whip down', 'Camera', whip(0, 1), 0.5),
  X('spinl', 'Spin left', 'Camera', spin('-')), X('spinr', 'Spin right', 'Camera', spin('')),
  X('shake', 'Shake cut', 'Camera', 'float n = floor(p * 14.), w = sin(p * PI) * .09; vec2 d = (hash2(vec2(n, 2.)) - .5) * w; vec2 v = .5 + (uv - .5) * (1. - w) + d; vec4 c = p < .5 ? A(v) : B(v); c.r = (p < .5 ? A(v + w * .12) : B(v + w * .12)).r; return c;', 0.5),
  X('cube', 'Cube', 'Camera', io + 'float x = 1. - e; vec2 v; if (uv.x < x) { float w = max(x, .001); float s1 = uv.x / w; float g = mix(1., 1. - (1. - x) * .32, 1. - s1); v = vec2(s1, .5 + (uv.y - .5) / g); vec4 c = A(v) * step(0., v.y) * step(v.y, 1.); c.rgb *= mix(1., .35, 1. - x); c.a = 1.; return c; } float w = max(1. - x, .001); float s2 = (uv.x - x) / w; float g = mix(1., 1. - x * .32, s2); v = vec2(s2, .5 + (uv.y - .5) / g); vec4 c = B(v) * step(0., v.y) * step(v.y, 1.); c.rgb *= mix(1., .35, x); c.a = 1.; return c;', 0.8),
  X('flip', 'Flip', 'Camera', io + 'float a = e * PI, k = cos(a), z = .35 * sin(a); vec2 v = uv - .5; float s1 = v.x / max(abs(k), .001); float g = 1. + z * s1 * sign(k); vec2 w = vec2(s1, v.y * g / (1. - z * .15)); w += .5; bool in1 = w.x >= 0. && w.x <= 1. && w.y >= 0. && w.y <= 1.; vec4 c = in1 ? (k > 0. ? A(w) : B(w)) : vec4(0.); c.rgb *= .6 + .4 * abs(k); c.a = 1.; return c;', 0.8),

  X('wipel', 'Wipe left', 'Wipe', wipe('1. - uv.x')), X('wiper', 'Wipe right', 'Wipe', wipe('uv.x')), X('wipeu', 'Wipe up', 'Wipe', wipe('1. - uv.y')), X('wiped', 'Wipe down', 'Wipe', wipe('uv.y')), X('diag', 'Diagonal', 'Wipe', wipe('(uv.x + uv.y) * .5')),
  X('clock', 'Clock', 'Wipe', wipe('fract(atan(q.x, -q.y) / (2. * PI) + 1.)')),
  X('circle', 'Circle opens', 'Wipe', open('length(q) / length(vec2(asp, 1.) * .5)')),
  X('circlec', 'Circle closes', 'Wipe', open('1. - length(q) / length(vec2(asp, 1.) * .5)')),
  X('diamond', 'Diamond', 'Wipe', open('(abs(q.x) + abs(q.y)) / (asp * .5 + .5)')),
  X('heart', 'Heart', 'Wipe', 'float r = p * p * 2.4 * max(asp, 1. / asp) + .0001; vec2 v = q / r; v.y = -v.y + .08; v.x = abs(v.x); float d = length(vec2(v.x, v.y - .55 * sqrt(v.x))); return mix(B(uv), A(uv), smoothstep(.485, .5, d));', 0.8),
  X('doors', 'Doors', 'Wipe', io + 'float x = abs(uv.x - .5) * 2.; vec2 v = uv; v.x += (uv.x < .5 ? 1. : -1.) * e * .5; return x > e ? A(v) : B(.5 + (uv - .5) * (1.15 - .15 * e));'),
  X('blinds', 'Blinds', 'Wipe', wipe('fract(uv.y * 9.) * .75 + uv.y * .25')),
  X('checker', 'Checkers', 'Wipe', 'vec2 n = vec2(floor(8. * asp + .5), 8.), i = floor(uv * n); float h = (i.x / n.x) * .5 + mod(i.x + i.y, 2.) * .2; vec2 f = abs(fract(uv * n) - .5) * 2.; float r = clamp((p * 1.35 - h) / .55, 0., 1.); return max(f.x, f.y) < r * 1.01 ? B(uv) : A(uv);'),
  X('bricks', 'Random blocks', 'Wipe', 'vec2 n = vec2(floor(12. * asp + .5), 12.); float h = hash(floor(uv * n)); return mix(A(uv), B(uv), smoothstep(h * .8, h * .8 + .2, p));'),

  X('glitch', 'Glitch', 'Digital', 'float w = sin(p * PI), n = floor(p * 16.); float row = floor(uv.y * (6. + 26. * hash(vec2(n, 1.)))); vec2 v = uv; v.x += (hash(vec2(row, n)) - .5) * step(.5, hash(vec2(row + 3., n))) * w * .35; float d = w * .035; bool b2 = hash(vec2(row, n + 9.)) < p * p * (3. - 2. * p); vec4 c = b2 ? B(v) : A(v); c.r = (b2 ? B(v + vec2(d, 0.)) : A(v + vec2(d, 0.))).r; c.b = (b2 ? B(v - vec2(d, 0.)) : A(v - vec2(d, 0.))).b; return c;', 0.5),
  X('rgb', 'Colour split', 'Digital', 'float w = sin(p * PI) * .11; vec4 c = mix(A(uv), B(uv), p); c.r = mix(A(uv + vec2(w, 0.)), B(uv + vec2(w, 0.)), p).r; c.b = mix(A(uv - vec2(w, 0.)), B(uv - vec2(w, 0.)), p).b; return c;', 0.5),
  X('pixel', 'Pixels', 'Digital', 'float w = sin(p * PI); vec2 n = vec2(asp, 1.) * mix(400., 12., sqrt(w)); vec2 v = w > .02 ? (floor(uv * n) + .5) / n : uv; return p < .5 ? A(v) : B(v);'),
  X('static', 'Static', 'Digital', 'float w = sin(p * PI); vec4 c = p < .5 ? A(uv) : B(uv); float n = hash(floor(uv * res / u / 3.) + floor(p * 20.)); c.rgb = mix(c.rgb, vec3(n), smoothstep(.25, 1., w)); return c;', 0.5),
  X('scan', 'Scan', 'Digital', 'float x = p * 1.2 - .1; vec4 c = uv.y < x ? B(uv) : A(uv); float g = exp(-abs(uv.y - x) * 60.); c.rgb += vec3(.35, .85, 1.) * g; c.rgb = mix(c.rgb, vec3(.35, .85, 1.) * luma(c.rgb) * 1.6, smoothstep(.12, 0., abs(uv.y - x)) * .6); return c;'),

  X('flash', 'Flash', 'Light', 'vec4 c = p < .5 ? A(uv) : B(uv); float f = exp(-abs(p - .5) * 13.); c.rgb = 1. - (1. - c.rgb) * (1. - f); return c;', 0.5),
  X('leak', 'Light leak', 'Light', 'vec4 c = mix(A(uv), B(uv), smoothstep(.35, .65, p)); float w = sin(p * PI); float n = fbm(vec2(uv.x * 1.3 - p * 2.2, uv.y * 1.1 + p)); vec3 L = mix(vec3(1., .33, .05), vec3(1., .82, .4), n) * smoothstep(.75 - w * .75, 1.1 - w * .6, n + .25) * 1.5; c.rgb = 1. - (1. - c.rgb) * (1. - clamp(L * w, 0., 1.)); return c;', 0.9),
  X('burn', 'Film burn', 'Light', 'float n = fbm(uv * vec2(asp, 1.) * 4.) * .75 + .12; float d = n - p; vec4 c = d > 0. ? A(uv) : B(uv); float g = smoothstep(.13, 0., abs(d)) * step(.001, p) * step(p, .999); c.rgb = mix(c.rgb, mix(vec3(1., .2, .02), vec3(1., .92, .6), smoothstep(.07, 0., abs(d))), g); return c;', 0.9),
  X('glow', 'Glow through', 'Light', 'float w = sin(p * PI); vec4 c = vec4(0.); for (int i = 0; i < 16; i++) { float a = float(i) * 2.39996, r = sqrt((float(i) + .5) / 16.) * .06 * w; vec2 v = uv + vec2(cos(a) / asp, sin(a)) * r; c += p < .5 ? A(v) : B(v); } c /= 16.; vec4 m = p < .5 ? A(uv) : B(uv); c.rgb = mix(m.rgb, 1. - (1. - m.rgb) * (1. - c.rgb * 1.5), w); return clamp(c, 0., 1.);'),

  X('ripple', 'Ripple', 'Warp', 'float r = length(q), w = sin(p * PI); vec2 d = q / (r + .001) * sin(r * 40. - p * 16.) * .045 * w / vec2(asp, 1.); return mix(A(uv + d), B(uv + d), smoothstep(.25, .75, p));', 0.8),
  X('swirl', 'Swirl', 'Warp', 'float r = length(q), a = sin(p * PI) * 6. * smoothstep(.75, 0., r); vec2 v = .5 + rot2(a) * q / vec2(asp, 1.); return mix(A(v), B(v), smoothstep(.35, .65, p));', 0.8),
  X('morph', 'Morph', 'Warp', 'vec4 a = A(uv), b = B(uv); vec2 d1 = (a.rg + a.b - 1.) * .13, d2 = (b.rg + b.b - 1.) * .13; return mix(A(uv + d2 * p), B(uv + d1 * (1. - p)), smoothstep(.2, .8, p));', 0.8),
  X('melt', 'Melt', 'Warp', 'float n = noise(vec2(uv.x * 18., 1.)) * .5 + noise(vec2(uv.x * 50., 3.)) * .2; float k = clamp(p * 1.7 - n, 0., 1.); vec2 v = uv - vec2(0., k * 1.05); return v.y >= 0. ? A(v) : B(uv);', 0.9),
  X('liquid', 'Liquid', 'Warp', 'vec2 n = vec2(fbm(uv * 4.), fbm(uv * 4. + 7.)) - .5; float w = sin(p * PI); return mix(A(uv + n * p * .55), B(uv - n * (1. - p) * .55), smoothstep(.2 + n.x * .5 * w, .8 + n.x * .5 * w, p));', 0.8),
  X('kaleido', 'Kaleidoscope', 'Warp', 'float w = sin(p * PI), r = length(q), a = atan(q.y, q.x) + p * 2.; float n = 2. * PI / 6.; float a2 = abs(mod(a, n) - n * .5); vec2 v = mix(uv, mir(vec2(cos(a2), sin(a2)) * r + .5), smoothstep(0., .4, w)); return mix(A(v), B(v), smoothstep(.35, .65, p));', 0.8),
  X('page', 'Page turn', 'Warp', io + 'float x = 1.15 - e * 1.35 + (uv.y - .5) * .18 * sin(p * PI); float r = .1; if (uv.x < x - r) return A(uv); if (uv.x > x) { vec4 c = B(uv); c.rgb *= 1. - .45 * exp(-(uv.x - x) * 22.) * step(.001, 1. - e); return c; } float th = asin(clamp((uv.x - x + r) / r, 0., 1.)); vec2 back = vec2(x - r + (PI - th) * r, uv.y); vec4 c = back.x <= 1. ? A(back) : A(vec2(x - r + th * r, uv.y)); if (back.x <= 1.) c.rgb = mix(c.rgb, vec3(1.), .55); c.rgb *= .72 + .28 * cos(th); if (back.x > 1. && x - r + th * r > 1.) return B(uv); return c;', 0.9)
];
export const TRMAP = new Map(TRANS.map(x => [x.id, x]));
export const transProgram = x => x.prog || (x.prog = LIB + `uniform sampler2D ta, tb; uniform vec2 res; uniform float p;
vec4 A(vec2 v){ return texture(ta, v); } vec4 B(vec2 v){ return texture(tb, v); }
vec2 mir(vec2 v){ return 1. - abs(1. - mod(v, 2.)); }
vec4 tr(vec2 uv, float asp, float u, vec2 q){ ${x.glsl} }
void main(){ float asp = res.x / res.y; o = tr(uv, asp, min(res.x, res.y) / 1080., (uv - .5) * vec2(asp, 1.)); }`);
