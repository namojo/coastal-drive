// Thin WebGL2 helpers. Everything hangs off one global, CD, so that the files stay plain scripts.
"use strict";
const CD = (window.CD = {});

CD.GL = class {
  constructor(canvas) {
    const gl = (this.gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" }));
    if (!gl) throw new Error("webgl2");
    this.aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    this.maxSamples = gl.getParameter(gl.MAX_SAMPLES);
  }

  program(name, vs, fs, defines = "") {
    const gl = this.gl, head = "#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DArray;precision highp sampler2DShadow;\n" + defines + "\n";
    const p = gl.createProgram(), parts = [];
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, head + src); gl.compileShader(s); gl.attachShader(p, s); parts.push(s);
    }
    // fixed attribute slots, so one vertex array works with several programs
    ["aP", "aN", "aA", "aU", "aC", "aI", "aJ"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    const P = { p, name, u: {}, parts, unit: {} };
    return P;
  }

  // Asking for the status only after all programs were started lets the driver compile them side by side.
  finish(P) {
    const gl = this.gl;
    if (!gl.getProgramParameter(P.p, gl.LINK_STATUS)) throw new Error(P.name + ": " + P.parts.map((s) => gl.getShaderInfoLog(s)).join("\n") + gl.getProgramInfoLog(P.p));
    gl.useProgram(P.p);
    let unit = 0;
    for (let i = 0, n = gl.getProgramParameter(P.p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const a = gl.getActiveUniform(P.p, i), key = a.name.replace("[0]", "");
      P.u[key] = gl.getUniformLocation(P.p, a.name);
      if (a.type === gl.SAMPLER_2D || a.type === gl.SAMPLER_2D_ARRAY || a.type === gl.SAMPLER_2D_SHADOW) { P.unit[key] = unit; gl.uniform1i(P.u[key], unit++); }
    }
    return P;
  }

  use(P) { this.gl.useProgram(P.p); this.P = P; return P.u; }
  tex(name, t, target) {
    const gl = this.gl, k = this.P.unit[name];
    if (k === undefined) return;
    gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(target || gl.TEXTURE_2D, t);
  }

  texture(img, { srgb = false, repeat = false, mip = true, aniso = 1, clampY = false, format } = {}) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, format || (srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8), gl.RGBA, gl.UNSIGNED_BYTE, img);
    const w = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, clampY ? gl.CLAMP_TO_EDGE : w);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso > 1 && this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
    return t;
  }

  textureArray(imgs, size, srgb, aniso) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(size) + 1, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, size, size, imgs.length);
    imgs.forEach((im, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, im));
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
    return t;
  }

  // attrs: [slot, size, type, normalised, stride, offset, integer?, divisor?] on the buffer given before them
  vao(list, index) {
    const gl = this.gl, v = gl.createVertexArray();
    gl.bindVertexArray(v);
    for (const [buf, ...attrs] of list) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (const [slot, size, type, norm, stride, off, int, div] of attrs) {
        gl.enableVertexAttribArray(slot);
        if (int) gl.vertexAttribIPointer(slot, size, type, stride, off); else gl.vertexAttribPointer(slot, size, type, norm, stride, off);
        if (div) gl.vertexAttribDivisor(slot, div);
      }
    }
    if (index) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bindVertexArray(null);
    return v;
  }
  buffer(data, target, usage) {
    const gl = this.gl, b = gl.createBuffer(); target = target || gl.ARRAY_BUFFER;
    gl.bindVertexArray(null); gl.bindBuffer(target, b); gl.bufferData(target, data, usage || gl.STATIC_DRAW); return b;
  }

  target(w, h, { format, filter, depth, samples = 0 } = {}) {
    const gl = this.gl, T = { w, h, samples, fb: gl.createFramebuffer(), tex: null, rb: [] };
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    if (samples) {
      const c = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, c); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c); T.rb.push(c);
    } else {
      T.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, T.tex); gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.tex, 0);
    }
    if (depth) {
      const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d);
      if (samples) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h); else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); T.rb.push(d);
    }
    return T;
  }
  free(T) { if (!T) return; const gl = this.gl; gl.deleteFramebuffer(T.fb); if (T.tex) gl.deleteTexture(T.tex); T.rb.forEach((r) => gl.deleteRenderbuffer(r)); }
};

// ---- small maths kit: column-major 4x4 matrices, plain arrays for vectors
const M4 = (CD.M4 = {
  persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]); },
  ortho(w, h, n, f) { return new Float32Array([2 / w, 0, 0, 0, 0, 2 / h, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]); },
  mul(a, b, o = new Float32Array(16)) { for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; },
  view(e, t, up) {
    let z = V.norm(V.sub(e, t)), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]);
  },
  basis(x, y, z, p) { return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, p[0], p[1], p[2], 1]); },
  axis(a, t) { const c = Math.cos(t), s = Math.sin(t), k = 1 - c, [x, y, z] = a; return new Float32Array([c + x * x * k, y * x * k + z * s, z * x * k - y * s, 0, x * y * k - z * s, c + y * y * k, z * y * k + x * s, 0, x * z * k + y * s, y * z * k - x * s, c + z * z * k, 0, 0, 0, 0, 1]); },
  pt(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; },
  dir(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]]; },
});
const V = (CD.V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  mad: (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mix: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
});
CD.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
CD.lerp = (a, b, t) => a + (b - a) * t;
CD.smooth = (a, b, x) => { const t = CD.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
CD.damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
