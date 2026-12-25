// Frame renderer: culling, level of detail, the passes, the mood of each landscape and the quality ladder.
"use strict";
// cube and land: how large a small cube may look (its size over its distance) before a finer copy takes over
CD.TIERS = {
  low: { name: "낮음", dpr: 1.25, msaa: 0, veg: 0.6, blur: 0, far: 0.62, cube: 0.0090, land: 0.020 },
  mid: { name: "보통", dpr: 1.6, msaa: 2, veg: 0.85, blur: 0, far: 0.85, cube: 0.0045, land: 0.013 },
  high: { name: "높음", dpr: 2, msaa: 4, veg: 1, blur: 1, far: 1, cube: 0.0040, land: 0.009 },
};
// sky top, horizon, sun, soft light, haze distance: beach, cliff, bridge, flower, village, autumn, snow, canyon
CD.MOOD = [
  { t: [0.05, 0.38, 0.86], h: [0.52, 0.86, 0.98], s: [1.28, 1.12, 0.84], a: [0.40, 0.52, 0.66], f: 1150 },
  { t: [0.04, 0.30, 0.80], h: [0.50, 0.80, 0.98], s: [1.26, 1.10, 0.84], a: [0.38, 0.49, 0.66], f: 1250 },
  { t: [0.05, 0.32, 0.82], h: [0.58, 0.84, 0.98], s: [1.26, 1.10, 0.84], a: [0.40, 0.50, 0.66], f: 1200 },
  { t: [0.14, 0.42, 0.90], h: [1.00, 0.76, 0.84], s: [1.32, 1.12, 0.88], a: [0.50, 0.50, 0.62], f: 900 },
  { t: [0.10, 0.44, 0.90], h: [0.72, 0.92, 0.92], s: [1.32, 1.16, 0.84], a: [0.44, 0.52, 0.60], f: 950 },
  { t: [0.20, 0.42, 0.78], h: [1.00, 0.72, 0.42], s: [1.46, 1.04, 0.60], a: [0.50, 0.44, 0.48], f: 620 },
  { t: [0.20, 0.46, 0.80], h: [0.84, 0.92, 1.00], s: [1.06, 1.02, 0.98], a: [0.46, 0.55, 0.72], f: 520 },
  { t: [0.12, 0.34, 0.76], h: [1.00, 0.64, 0.42], s: [1.46, 1.04, 0.66], a: [0.50, 0.42, 0.46], f: 760 },
];
CD.Renderer = class {
  constructor(canvas, G, A, W) {
    const gl = (this.gl = G.gl); this.G = G; this.W = W; this.canvas = canvas; const S = CD.shaders; this.P = {};
    for (const k in S) this.P[k] = G.program(k, S[k][0], S[k][1]);
    const hf = gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"); this.bloomFmt = hf ? gl.RGBA16F : gl.RGBA8;
    this.T = { sun: this.lightMap(A.sun), sky: G.texture(A.sky), shore: G.texture(A.shore, { mip: false }), tiles: this.tiles() };
    this.shadow = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.shadow); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, 1024, 1024);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.shadowFB = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFB); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadow, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); this.none = gl.createVertexArray();
    this.dots = { data: new Float32Array(CD.DOTS * 8), buf: gl.createBuffer(), n: 0 }; gl.bindBuffer(gl.ARRAY_BUFFER, this.dots.buf); gl.bufferData(gl.ARRAY_BUFFER, this.dots.data.byteLength, gl.DYNAMIC_DRAW); this.dots.vao = G.vao([[this.dots.buf, [0, 4, gl.FLOAT, false, 32, 0], [4, 4, gl.FLOAT, false, 32, 16]]]);
    this.gulls = 0; this.scale = 1; this.detail = 1; this.tier = CD.TIERS.high; this.stats = {}; this.mood = null; this.carName = "bug";
  }
  lightMap(im) { // one channel is enough; phones with a small texture limit get half the size
    const gl = this.gl, max = gl.getParameter(gl.MAX_TEXTURE_SIZE); let src = im; if (im.width > max) { const c = document.createElement("canvas"); c.width = c.height = max; c.getContext("2d").drawImage(im, 0, 0, max, max); src = c; }
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, src); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.generateMipmap(gl.TEXTURE_2D); return t;
  }
  tiles() { // 64 x 64 dot tiles, crisp near by and averaged far away
    const gl = this.gl, n = this.W.M.layers, d = this.W.arr("tiles"), t = gl.createTexture(), T = gl.TEXTURE_2D_ARRAY; gl.bindTexture(T, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texStorage3D(T, 7, gl.SRGB8_ALPHA8, 64, 64, n); gl.texSubImage3D(T, 0, 0, 0, 0, 64, 64, n, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.generateMipmap(T); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (this.G.aniso) gl.texParameterf(T, this.G.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4); return t;
  }
  ready() { for (const k in this.P) this.G.finish(this.P[k]); const u = this.G.use(this.P.ground), f = []; this.W.M.table.forEach((r) => f.push(...r)); this.gl.uniform3iv(u.uTab, new Int32Array(f)); }

  setTier(t) { this.tier = CD.TIERS[t] || CD.TIERS.high; this.tierName = t; this.resize(true); }
  resize(force) {
    const c = this.canvas, t = this.tier, dpr = Math.min(window.devicePixelRatio || 1, t.dpr), w = Math.max(2, Math.round((c.clientWidth || window.innerWidth) * dpr)), h = Math.max(2, Math.round((c.clientHeight || window.innerHeight) * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; force = true; } if (!force) return;
    const G = this.G, gl = this.gl, sw = Math.max(2, Math.round(w * this.scale)), sh = Math.max(2, Math.round(h * this.scale)), fmt = gl.RGB10_A2; for (const k of ["ms", "scene"]) { G.free(this[k]); this[k] = null; } (this.bl || []).forEach((b) => G.free(b));
    const s = Math.min(t.msaa, G.maxSamples); if (s) this.ms = G.target(sw, sh, { format: fmt, depth: true, samples: s });
    this.scene = G.target(sw, sh, { format: fmt, filter: gl.LINEAR, depth: !s }); this.bl = []; for (let i = 0, a = sw >> 2, b = sh >> 2; i < 4 && a > 4 && b > 4; i++, a >>= 1, b >>= 1) this.bl.push(G.target(a, b, { format: this.bloomFmt, filter: gl.LINEAR }));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.dirty = true;
  }

  common(u) { const gl = this.gl, M = this.W.M, m = this.mood; gl.uniform3fv(u.uCam, this.cam); u.uSun && gl.uniform3fv(u.uSun, M.sun); u.uSunCol && gl.uniform3fv(u.uSunCol, m.s); u.uAmb && gl.uniform3fv(u.uAmb, m.a); u.uSkyT && gl.uniform3fv(u.uSkyT, m.t); u.uSkyH && gl.uniform3fv(u.uSkyH, m.h); u.uTime && gl.uniform1f(u.uTime, this.time); u.uFog && gl.uniform1f(u.uFog, 1 / m.f); u.uVP && gl.uniformMatrix4fv(u.uVP, false, this.VP); u.uWorld && gl.uniform1f(u.uWorld, M.world); }
  seen(x, y, z, r) { const P = this.planes; for (let i = 0; i < 5; i++) { const p = P[i]; if (p[0] * x + p[1] * y + p[2] * z + p[3] < -r) return false; } return true; }

  gather() { // copy what can be seen, square by square, into one instance buffer per model
    const gl = this.gl, t = this.tier, cam = this.cam, still = this.still, fine = t.cube * this.detail, up = (l) => { if (l.n) { gl.bindBuffer(gl.ARRAY_BUFFER, l.dyn); gl.bufferData(gl.ARRAY_BUFFER, l.tmp.subarray(0, l.n * 12), gl.DYNAMIC_DRAW); } };
    for (const T of this.W.models) {
      const far = T.wide ? 1e5 : Math.min(T.far * t.far, this.mood.f * 1.7); T.farNow = far; for (const l of T.lods) l.n = 0;
      const tree = /^(palm|tree|apple|cherry|maple|pine|snowpine)/.test(T.name), n = T.lods.length, m = T.far >= 1500 ? fine * 0.28 : fine, lv = (d) => { let l = 0; while (l < n - 1 && T.lods[l + 1].vs < d * m) l++; return l; };
      for (const c of T.cells) { // a whole square at once when all of it needs the same size, else one by one
        const d = Math.hypot(c.x - cam[0], c.z - cam[2]); if (d > far + c.r || (!T.wide && !this.seen(c.x, c.y, c.z, c.r))) continue; const p = T.wide ? 0 : lv(Math.max(0, d - 46)), q = T.wide ? 0 : lv(d + 46);
        if (p === q) { const l = T.lods[p]; l.tmp.set(T.src.subarray(c.a * 12, c.b * 12), l.n * 12); l.n += c.b - c.a; continue; }
        for (let i = c.a; i < c.b; i++) { const x = T.s[i * 6] / 32, y = T.s[i * 6 + 1] / 32, z = T.s[i * 6 + 2] / 32, e = Math.hypot(x - cam[0], y - cam[1], z - cam[2]); if (e > far || (tree && e < T.r * 0.62) || (still && T.r > 2.5 && e < T.r * 1.1 && !T.cloud) || !this.seen(x, y, z, T.r * 1.3)) continue; const l = T.lods[lv(e)]; l.tmp.set(T.src.subarray(i * 12, i * 12 + 12), l.n * 12); l.n++; }
      }
      T.lods.forEach(up);
    }
    const S = this.W.sprites, far = 95 * t.veg; S.n = 0; S.far = far; for (const c of S.cells) { const d = Math.hypot(c.x - cam[0], c.z - cam[2]); if (d > far + 22 || !this.seen(c.x, c.y, c.z, c.r)) continue; S.tmp.set(S.src.subarray(c.a, c.b), S.n * 12); S.n += (c.b - c.a) / 12; } up(S);
  }

  marks(cars, pad) { // shade under each car, and the square to stop in, as strips that follow the road
    const W = this.W, D = W.decal, V = CD.V, sun = W.M.sun; let n = 0; const put = (p, a, b, k, q) => { D.data.set([p[0], p[1], p[2], a, b, k, q], n++ * 7); }, quad = (P, U, k, q) => { for (const i of [0, 1, 2, 0, 2, 3]) put(P[i], U[i][0], U[i][1], k, q); };
    for (const c of cars) { if (n > 300 || c.d > 160 || !this.seen(c.pos[0], c.pos[1], c.pos[2], c.hl + 2)) continue; const b = c.base, X = [b[0], b[1], b[2]], Z = [b[8], b[9], b[10]], h = 0.55, off = [-sun[0] / sun[1] * h * c.l, 0.05 - c.hop, -sun[2] / sun[1] * h * c.l], a = c.hl + 0.75, w = c.hw + 0.75; quad([[-w, -a], [w, -a], [w, a], [-w, a]].map(([x, z]) => V.add(V.add(V.mad(V.mul(X, x), Z, z), c.pos), off)), [[-a, -w], [-a, w], [a, w], [a, -w]], -c.hl, 0.42 + 0.30 * c.l); }
    if (pad && this.seen(pad.x, pad.y, pad.z, 9)) { const N = 8; let last = null; for (let i = 0; i <= N; i++) { const s = -6.2 + (12.4 * i) / N, row = [-4.05, 0, 4.05].map((d) => { const p = W.pose(pad.s + s, d); return [[p.px, p.py + 0.045, p.pz], [s, d]]; }); if (last) for (const j of [0, 1]) { const q = [last[j], last[j + 1], row[j + 1], row[j]]; quad(q.map((e) => e[0]), q.map((e) => e[1]), 1, 1); } last = row; } } D.n = n;
  }

  frame(S) {
    const gl = this.gl, G = this.G, W = this.W, T = this.T, M4 = CD.M4, V = CD.V, M = W.M; this.cam = S.cam.eye; this.time = S.time; this.mood = S.mood; const w = this.scene.w, h = this.scene.h, asp = w / h, inside = S.cam.inside ? 1 : 0, t0 = this.tier; let tris = 0, draws = 0;
    const fov = S.cam.fov, near = inside ? 0.07 : 0.3, view = M4.view(S.cam.eye, S.cam.at, S.cam.up || [0, 1, 0]), VP = (this.VP = M4.mul(M4.persp(fov, asp, near, 9000), view));
    this.planes = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1]].map(([r, s]) => { const p = [VP[3] + s * VP[r], VP[7] + s * VP[4 + r], VP[11] + s * VP[8 + r], VP[15] + s * VP[12 + r]], l = Math.hypot(p[0], p[1], p[2]); return p.map((x) => x / l); });
    const fw = V.norm(V.sub(S.cam.at, S.cam.eye)); this.still = !!S.cam.still; if (!this.gc || V.len(V.sub(this.gc.e, S.cam.eye)) > 3 || V.dot(this.gc.f, fw) < 0.9993 || this.gc.v !== fov || this.dirty) { this.gather(); this.gc = { e: S.cam.eye.slice(), f: fw, v: fov }; this.dirty = false; }

    // 1. the car's shadow map
    const car = S.car, body = W.car[this.carName], cab = W.car["cab_" + this.carName], sv = M4.view(V.mad(car.pos, M.sun, 12), car.pos, [0, 1, 0]), SM = M4.mul(M4.ortho(7, 7, 1, 24), sv), el = (m) => { gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, m.vs ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0); tris += m.n / 3; draws++; }, cube = (m) => { gl.uniform1f(u.uVs, m.vs); gl.uniform3fv(u.uOrg, m.org); };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFB); gl.viewport(0, 0, 1024, 1024); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
    let u = G.use(this.P.depth); for (const [m, k] of [[car.body, body], ...car.wheels.map((q) => [q, W.car.wheel])]) { gl.uniformMatrix4fv(u.uVP, false, M4.mul(SM, m)); cube(k); el(k); } gl.disable(gl.POLYGON_OFFSET_FILL);

    // 2. the scene, near things first
    gl.bindFramebuffer(gl.FRAMEBUFFER, (this.ms || this.scene).fb); gl.viewport(0, 0, w, h); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    const shade = (u) => { G.tex("uShadow", this.shadow); gl.uniformMatrix4fv(u.uShadowM, false, SM); u.uCarPose && gl.uniform4fv(u.uCarPose, car.pose2); u.uCarPos && gl.uniform3fv(u.uCarPos, car.pos); };
    u = G.use(this.P.car); this.common(u); shade(u); gl.uniform1fv(u.uLit, car.lit); gl.uniform3fv(u.uLamp, car.lamp); gl.uniform1f(u.uInside, inside); gl.uniform1f(u.uTun, car.tun); gl.uniformMatrix4fv(u.uCarInv, false, car.inv);
    const part = (p, m) => { gl.uniformMatrix4fv(u.uM, false, m); cube(p); el(p); }; part(inside ? cab : body, car.body); if (!inside) for (const m of car.wheels) part(W.car.wheel, m); else part(W.car.steer, car.steer);
    // the other cars, each in the size that suits its distance
    const TV = S.traffic || []; for (const c of TV) { if (!this.seen(c.pos[0], c.pos[1] + 1, c.pos[2], c.hl + 1)) continue; const fine = t0.cube * this.detail * 1.15, lv = (l) => { let k = 0; while (k < l.length - 1 && l[k + 1].vs < c.d * fine) k++; return l[k]; }; gl.uniform1fv(u.uLit, c.lit); gl.uniform3fv(u.uLamp, c.lamp); gl.uniform1f(u.uInside, 0); gl.uniform1f(u.uTun, c.tun); gl.uniformMatrix4fv(u.uCarInv, false, c.inv); part(lv(W.traffic[c.kind]), c.body); if (c.d < 130) { const wl = lv(W.wheels); for (const m of c.wheels) part(wl, m); } }
    const sorted = (list, far) => { const o = []; for (const c of list) if (this.seen(c.c[0], c.c[1], c.c[2], c.r)) { const d = V.len(V.sub(c.c, this.cam)); if (d - c.r < far) o.push([d, c]); } return o.sort((a, b) => a[0] - b[0]); };
    const maps = () => { G.tex("uTiles", T.tiles, gl.TEXTURE_2D_ARRAY); G.tex("uLSun", T.sun); G.tex("uLSky", T.sky); };
    u = G.use(this.P.road); this.common(u); maps(); shade(u); gl.bindVertexArray(W.roadVAO); gl.disable(gl.CULL_FACE); for (const [, c] of sorted(W.chunks, 1e5)) { gl.drawElements(gl.TRIANGLES, c.n, gl.UNSIGNED_INT, c.o); tris += c.n / 3; draws++; } gl.enable(gl.CULL_FACE);
    u = G.use(this.P.ground); this.common(u); maps(); shade(u); const lf = t0.land * this.detail * Math.min(1.6, Math.max(0.5, S.cam.fov / 0.9)); if (!this.was || V.len(V.sub(this.was, this.cam)) > 25) W.settle(this.cam, lf); this.was = this.cam.slice(); const land = W.pick(this.cam, lf, (x, y, z, r) => this.seen(x, y, z, r)); for (const [d, c] of land) if (d < S.mood.f * 2.4) el(c); W.grow(S.grow === undefined ? 1.2 : S.grow);
    // everything made of model cubes
    u = G.use(this.P.model); this.common(u); const inst = (vao, cnt, n, type = gl.UNSIGNED_INT) => { gl.bindVertexArray(vao); gl.drawElementsInstanced(gl.TRIANGLES, cnt, type, 0, n); tris += (cnt / 3) * n; draws++; };
    for (const t of W.models) { let first = true; for (let k = 0; k < t.lods.length; k++) { const l = t.lods[k]; if (!l.n) continue; if (first) { gl.uniform1f(u.uFar, t.farNow); gl.uniform1f(u.uAnim, t.anim); gl.uniform1f(u.uWide, t.wide ? 1 : 0); gl.uniform1f(u.uCloud, t.cloud); gl.uniform1f(u.uTun, t.name === "tube" ? 1 : 0); first = false; } cube(l); inst(l.vao, l.cnt, l.n); } }
    if (this.gulls) { const g = W.gull; gl.uniform1f(u.uFar, 1e4); gl.uniform1f(u.uAnim, 0); gl.uniform1f(u.uWide, 0); gl.uniform1f(u.uCloud, 0); gl.uniform1f(u.uTun, 0); cube(g); gl.bindBuffer(gl.ARRAY_BUFFER, g.dyn); gl.bufferData(gl.ARRAY_BUFFER, g.data, gl.DYNAMIC_DRAW); inst(g.vao, g.n, this.gulls); }
    for (const n in S.props || {}) { // stars, the parcel marker and the letter box
      const L = W.props[n], fine = t0.cube * this.detail * 1.2; for (const l of L) l.n = 0; for (const [x, y, z, a, k] of S.props[n]) { if (!this.seen(x, y, z, 4 * k)) continue; const d = Math.hypot(x - this.cam[0], y - this.cam[1], z - this.cam[2]) / k; let q = 0; while (q < L.length - 1 && L[q + 1].vs < d * fine * (n === "star" ? 0.8 : 0.6)) q++; const l = L[q], i = l.n++, s = new Int16Array(l.data.buffer, i * 12, 4); if (l.n > 64) { l.n = 64; continue; } s[0] = CD.clamp(x, -1000, 1000) * 32; s[1] = y * 32; s[2] = CD.clamp(z, -1000, 1000) * 32; s[3] = ((((a / 6.2831853) % 1) + 1) % 1) * 65535 - 32768; l.data.set([CD.clamp(k * 100, 0, 255), 0, 235, 0], i * 12 + 8); }
      gl.uniform1f(u.uFar, 1e4); gl.uniform1f(u.uAnim, 0); gl.uniform1f(u.uWide, 0); gl.uniform1f(u.uCloud, 0); gl.uniform1f(u.uTun, 0); for (const l of L) if (l.n) { cube(l); gl.bindBuffer(gl.ARRAY_BUFFER, l.dyn); gl.bufferData(gl.ARRAY_BUFFER, l.data.subarray(0, l.n * 12), gl.DYNAMIC_DRAW); inst(l.vao, l.cnt, l.n); }
    }
    const Q = W.sprites; if (Q.n) { u = G.use(this.P.sprite); this.common(u); G.tex("uTiles", T.tiles, gl.TEXTURE_2D_ARRAY); gl.uniform1f(u.uFar, Q.far); gl.disable(gl.CULL_FACE); inst(Q.vao, 12, Q.n, gl.UNSIGNED_SHORT); gl.enable(gl.CULL_FACE); }
    u = G.use(this.P.sea); this.common(u); G.tex("uShore", T.shore); el(W.sea);
    // sky behind everything
    u = G.use(this.P.sky); this.common(u); const tan = Math.tan(fov / 2), rx = [view[0], view[4], view[8]], ry = [view[1], view[5], view[9]], rz = [view[2], view[6], view[10]];
    gl.uniformMatrix4fv(u.uInv, false, new Float32Array([rx[0] * tan * asp, rx[1] * tan * asp, rx[2] * tan * asp, 0, ry[0] * tan, ry[1] * tan, ry[2] * tan, 0, 0, 0, 0, 0, -rz[0], -rz[1], -rz[2], 1])); gl.depthMask(false); gl.bindVertexArray(this.none); gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.marks(TV, S.pad); if (W.decal.n) { const D = W.decal; gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -2); gl.disable(gl.CULL_FACE); u = G.use(this.P.decal); this.common(u); gl.uniform2f(u.uBox, 6.2, 4.05); gl.uniform1f(u.uFill, S.pad ? S.pad.fill : 0); gl.bindBuffer(gl.ARRAY_BUFFER, D.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, D.data.subarray(0, D.n * 7)); gl.bindVertexArray(D.vao); gl.drawArrays(gl.TRIANGLES, 0, D.n); draws++; gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.BLEND); }
    if (this.dots.n) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE); u = G.use(this.P.dot); this.common(u); gl.uniform1f(u.uPx, h / tan / 2); gl.bindBuffer(gl.ARRAY_BUFFER, this.dots.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dots.data.subarray(0, this.dots.n * 8)); gl.bindVertexArray(this.dots.vao); gl.drawArrays(gl.POINTS, 0, this.dots.n); gl.disable(gl.BLEND); }
    gl.depthMask(true); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);

    // 3. resolve, bloom, tone
    if (this.ms) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.ms.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene.fb); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]); }
    gl.bindVertexArray(this.none); u = G.use(this.P.down); let src = this.scene;
    this.bl.forEach((b, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.viewport(0, 0, b.w, b.h); G.tex("uT", src.tex); gl.uniform2f(u.uPx, 1 / src.w, 1 / src.h); gl.uniform1f(u.uFirst, i ? 0 : 1); gl.drawArrays(gl.TRIANGLES, 0, 3); src = b; });
    u = G.use(this.P.up); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = this.bl.length - 1; i > 0; i--) { const a = this.bl[i], b = this.bl[i - 1]; gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.viewport(0, 0, b.w, b.h); G.tex("uT", a.tex); gl.uniform2f(u.uPx, 1 / a.w, 1 / a.h); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height); u = G.use(this.P.post); G.tex("uT", this.scene.tex); G.tex("uB", this.bl[0].tex); gl.uniform1f(u.uBloom, 0.10); gl.uniform1f(u.uTime, this.time % 10); gl.uniform1f(u.uBlur, this.tier.blur * S.blur); gl.uniform1f(u.uFade, S.fade); gl.drawArrays(gl.TRIANGLES, 0, 3); this.stats = { tris: Math.round(tris), draws };
  }
};
CD.DOTS = 1100;
/** Colours of the light at a place on the road, blended over about 60 m between landscapes. */
CD.moodAt = (W, s) => { const n = W.n, st = Object.values(W.M.starts), i = s / W.ds; let a = W.R(Math.floor(i), 10), b = a, t = 0; for (let k = 0; k < 8; k++) { const e = ((i - st[k] + n * 1.5) % n) - n / 2; if (Math.abs(e) < 24) { a = (k + 7) % 8; b = k; t = CD.smooth(-24, 24, e); } } const A = CD.MOOD[a], B = CD.MOOD[b], o = {}; for (const k of "thsa") o[k] = A[k].map((v, q) => v + (B[k][q] - v) * t); o.f = A.f + (B.f - A.f) * t; o.b = t > 0.5 ? b : a; return o; };
