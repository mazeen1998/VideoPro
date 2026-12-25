/* A thin layer over WebGL2. Pictures are always stored with their top row first and colour multiplied by alpha. */

const VERT = `#version 300 es
in vec2 a; uniform mat3 m; uniform float up; out vec2 uv;
void main(){ uv = a; vec3 q = m * vec3(a, 1.); gl_Position = vec4(q.x, q.y * up, 0., 1.); }`;
const HEAD = `#version 300 es
precision highp float; precision highp sampler3D; in vec2 uv; out vec4 o;\n`;
export const FULL = new Float32Array([2, 0, 0, 0, 2, 0, -1, -1, 1]);

export class GL {
  constructor(canvas, { keep = false } = {}) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: keep, powerPreference: 'high-performance', desynchronized: false });
    if (!gl) throw new Error('This device has no WebGL2, which VideoPro needs to draw video.');
    this.progs = new Map(); this.pool = []; this.live = 0;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.white = this.texture(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.clear0 = this.texture(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
  texture(filter) {
    const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter || gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter || gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  /* copies a picture (video frame, bitmap, canvas) to the graphics card */
  upload(t, src, w, h) {
    const gl = this.gl;
    if (!t) t = { tex: this.texture(), w: 0, h: 0 };
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    // a video picture is always sent as a new one: replacing the old takes a detour through the processor, three times as long
    if (t.w === w && t.h === h && !(src instanceof VideoFrame)) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); t.w = w; t.h = h; }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    return t;
  }
  bytes(t, data, w, h, one) {
    const gl = this.gl;
    if (!t) t = { tex: this.texture(), w: 0, h: 0 };
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R8 : gl.RGBA, w, h, 0, one ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, data);
    t.w = w; t.h = h; return t;
  }
  /* a colour table with n steps on each side */
  cube(data, n) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + 7); gl.bindTexture(gl.TEXTURE_3D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, n, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return { tex: t, n, cube: true };
  }
  free(t) { if (t) { this.gl.deleteTexture(t.tex); if (t.fbo) this.gl.deleteFramebuffer(t.fbo); } }

  /* drawing surfaces are handed out and returned, so sizes in use settle to a small set */
  target(w, h) {
    w = Math.max(1, Math.min(this.maxTex, Math.round(w))); h = Math.max(1, Math.min(this.maxTex, Math.round(h)));
    const i = this.pool.findIndex(t => t.w === w && t.h === h);
    this.live++;
    return i >= 0 ? this.pool.splice(i, 1)[0] : this.surface(w, h);
  }
  /* a surface to draw on that its maker keeps, and frees */
  surface(w, h) {
    const gl = this.gl, tex = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }
  done(t) {
    if (!t || !t.fbo) return;
    this.live--; this.pool.push(t);
    // a zoom with keyframes asks for another size with every picture, so what is kept has a limit in pixels too
    let px = 0; for (const q of this.pool) px += q.w * q.h; const room = Math.max(24e6, 8 * this.gl.drawingBufferWidth * this.gl.drawingBufferHeight);
    while (this.pool.length > 24 || (px > room && this.pool.length > 1)) { const o = this.pool.shift(); px -= o.w * o.h; this.gl.deleteTexture(o.tex); this.gl.deleteFramebuffer(o.fbo); }
  }
  into(t, clear) {
    const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    gl.viewport(0, 0, t ? t.w : this.canvas.width, t ? t.h : this.canvas.height);
    if (clear) { gl.clearColor(...clear); gl.clear(gl.COLOR_BUFFER_BIT); }
  }
  copy(from, to) {
    const gl = this.gl; gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo);
    gl.blitFramebuffer(0, 0, from.w, from.h, 0, 0, to.w, to.h, gl.COLOR_BUFFER_BIT, from.w === to.w && from.h === to.h ? gl.NEAREST : gl.LINEAR);
  }
  program(frag) {
    let p = this.progs.get(frag);
    if (p) return p;
    const gl = this.gl, sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('Shader: ' + gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ' ' + l).join('\n'));
      return s;
    };
    const id = gl.createProgram(); gl.attachShader(id, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(id, sh(gl.FRAGMENT_SHADER, HEAD + frag));
    gl.bindAttribLocation(id, 0, 'a'); gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('Shader link: ' + gl.getProgramInfoLog(id));
    p = { id, u: {}, tex: [] };
    for (let i = 0, n = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const a = gl.getActiveUniform(id, i), name = a.name.replace('[0]', '');
      p.u[name] = { at: gl.getUniformLocation(id, a.name), type: a.type, size: a.size };
      if (a.type === gl.SAMPLER_2D || a.type === gl.SAMPLER_3D) p.u[name].unit = p.tex.push(name) - 1;
    }
    this.progs.set(frag, p);
    return p;
  }
  /* draws a rectangle with a fragment program. vals: numbers, arrays, or textures by uniform name */
  draw(frag, to, vals = {}, { m = FULL, blend = false, clear } = {}) {
    const gl = this.gl, p = this.program(frag);
    this.into(to, clear);
    gl.useProgram(p.id);
    if (blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
    gl.uniformMatrix3fv(p.u.m.at, false, m); gl.uniform1f(p.u.up.at, to ? 1 : -1);
    for (const k in p.u) {
      const u = p.u[k], v = vals[k];
      if (u.unit !== undefined) {
        const t3 = u.type === gl.SAMPLER_3D;
        gl.activeTexture(gl.TEXTURE0 + u.unit); gl.bindTexture(t3 ? gl.TEXTURE_3D : gl.TEXTURE_2D, v ? v.tex || v : t3 ? null : this.clear0); gl.uniform1i(u.at, u.unit);
      } else if (v === undefined) continue;
      else if (u.type === gl.FLOAT) { if (u.size > 1) gl.uniform1fv(u.at, v); else gl.uniform1f(u.at, +v); }
      else if (u.type === gl.INT || u.type === gl.BOOL) gl.uniform1i(u.at, +v);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.at, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.at, v);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.at, v);
      else if (u.type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(u.at, false, v);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  lost() { return this.gl.isContextLost(); }
  destroy() { const x = this.gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
}

/* matrix that puts the unit square where a layer goes: centre, size and turn in canvas pixels, y pointing down */
export function place(W, H, cx, cy, w, h, deg, sx = 1, sy = 1) {
  const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), a = w * sx, b = h * sy, X = 2 / W, Y = 2 / H;
  return new Float32Array([a * c * X, a * s * Y, 0, -b * s * X, b * c * Y, 0, (cx - (a * c - b * s) / 2) * X - 1, (cy - (a * s + b * c) / 2) * Y - 1, 1]);
}
