// Loads the data made by the Python and Blender stages, stacks the cubes into meshes and answers questions about the road.
"use strict";
CD.loadAssets = async (onProgress) => {
  const files = ["data/world.json", "data/cubes.json", "tex/sun.webp", "tex/sky.webp", "tex/shore.webp"], total = CD.TOTAL_BYTES || 4290814, out = {}; let got = 0;
  const grab = async (f) => {
    for (let tries = 0; ; tries++) {
      try {
        const r = await fetch(f); if (!r.ok) throw new Error(f + " " + r.status); const parts = [], add = (b) => { parts.push(b); got += b.length; onProgress(Math.min(got / total, 0.99)); };
        if (r.body && r.body.getReader) { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; add(value); } } else add(new Uint8Array(await r.arrayBuffer()));
        const blob = new Blob(parts, { type: f.endsWith("webp") ? "image/webp" : "application/octet-stream" });
        if (f.endsWith("json")) out[f] = JSON.parse(await blob.text()); else out[f.slice(4, -5)] = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
        return;
      } catch (e) { if (tries >= 2) throw e; await new Promise((s) => setTimeout(s, 600 * (tries + 1))); }
    }
  };
  await Promise.all(files.map(grab));
  // the cube data is one gzip stream, cut into base64 lines
  const z = out["data/cubes.json"].map((t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0)));
  out.cubes = await new Response(new Blob(z).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); delete out["data/cubes.json"]; return out;
};

CD.World = class {
  constructor(G, A) {
    this.G = G; const M = (this.M = A["data/world.json"]), bin = A.cubes, T = { f4: Float32Array, i2: Int16Array, u2: Uint16Array, u1: Uint8Array, u4: Uint32Array };
    this.arr = (n) => { const [t, sh, off] = M.arrays[n]; return new T[t](bin, off, sh.reduce((a, b) => a * b, 1)); };
    this.n = M.n; this.ds = M.ds; this.len = M.length; this.road = this.arr("road"); this.K = 12; this.sun = this.arr("rlit");
    this.buildRoad(); this.buildSprites(); this.buildSea();
  }

  // ---------------------------------------------------------------- road queries
  R(i, k) { return this.road[(((i % this.n) + this.n) % this.n) * this.K + k]; }
  /** Closest point of the centre line, searched from the last known index. */
  locate(x, z, hint) {
    let i = hint | 0; const R = this.road, n = this.n, K = this.K; let back = -1;
    for (let g = 0; g < n; g++) {
      const a = (((i % n) + n) % n) * K, b = ((((i + 1) % n) + n) % n) * K, ex = R[b] - R[a], ez = R[b + 2] - R[a + 2], t = ((x - R[a]) * ex + (z - R[a + 2]) * ez) / (ex * ex + ez * ez);
      if (t < 0) { i--; if (back === i + 1 && g > 4) return this.at(i, 1, x, z); back = -1; continue; }
      if (t > 1) { back = i; i++; continue; }
      return this.at(i, t, x, z);
    }
    return this.at(i, 0, x, z);
  }
  at(i, f, x, z) {
    const n = this.n, R = this.road, K = this.K; i = ((i % n) + n) % n; const a = i * K, b = ((i + 1) % n) * K, l = (k) => R[a + k] + (R[b + k] - R[a + k]) * f;
    let nx = l(3), nz = l(4); const q = Math.hypot(nx, nz); nx /= q; nz /= q; const cx = l(0), cz = l(2);
    return { i, f, s: (i + f) * this.ds, d: (x - cx) * nx + (z - cz) * nz, x: cx, y: l(1), z: cz, nx, nz, curv: l(5), bank: l(6), out: l(7), inn: l(8), bridge: R[a + 9], bio: R[a + 10], tun: R[a + 11] };
  }
  pose(s, d) { const q = ((s / this.ds) % this.n + this.n) % this.n, i = Math.floor(q), r = this.at(i, q - i, 0, 0); return { ...r, d, px: r.x + r.nx * d, pz: r.z + r.nz * d, py: this.height(r.i, r.f, d) }; }
  height(i, f, d) { const e = CD.clamp(d, -5.7, 5.7), y = (k) => this.R(k, 1) - this.R(k, 6) * e; return y(i) + (y(i + 1) - y(i)) * f - 0.02 * Math.abs(e); }
  /** Height between the metre points; a square beside the tunnel opening keeps its own value. */
  field(x, z) {
    const S = this.M.world, H = this.H, u = CD.clamp(x + S / 2 - 0.5, 0, S - 1.001), v = CD.clamp(z + S / 2 - 0.5, 0, S - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, o = j * S + i, E = this.edge;
    if (E[o] | E[o + 1] | E[o + S] | E[o + S + 1]) return H[(g > 0.5 ? o + S : o) + (f > 0.5 ? 1 : 0)];
    const a = H[o], b = H[o + S]; return (a + (H[o + 1] - a) * f) * (1 - g) + (b + (H[o + S + 1] - b) * f) * g;
  }
  ground(x, z) { return this.field(x, z) / this.M.hq - this.M.y0; }
  lit(s, d) { const q = (((s / this.ds) % this.n) + this.n) % this.n, i = q | 0, f = q - i, u = CD.clamp((d + 4.5) / 1.5, 0, 5.999), k = u | 0, a = u - k, S = this.sun, o = i * 7 + k, p = ((i + 1) % this.n) * 7 + k; return ((S[o] * (1 - a) + S[o + 1] * a) * (1 - f) + (S[p] * (1 - a) + S[p + 1] * a) * f) / 255; }

  // ---------------------------------------------------------------- the ground: small cubes near by, larger ones far away
  // Squares of 64 x 64 columns in five sizes (25 cm, 50 cm, 1, 2 and 4 m a column). Each one is stacked when the camera comes near and dropped when it is far behind.
  async buildGround(tick) {
    const M = this.M, S = M.world, L = this.arr("heightL"), U = this.arr("heightH"), H = (this.H = new Uint16Array(S * S)), G = this.G, gl = G.gl; this.T = this.arr("type").slice();
    for (let j = 0, o = 0; j < S; j++) for (let i = 0; i < S; i++, o++) { const r = L[o] | (U[o] << 8), e = r & 1 ? -((r + 1) >> 1) : r >> 1; H[o] = e + (i ? H[o - 1] : 0) + (j ? H[o - S] : 0) - (i && j ? H[o - S - 1] : 0); }
    const hol = this.arr("hollow"), roof = (this.roof = new Map()), E = (this.edge = new Uint8Array(S * S)); for (let i = 0; i < hol.length; i += 2) roof.set(hol[i], hol[i + 1]); for (const o of roof.keys()) for (const q of [1, -1, S, -S]) if (!roof.has(o + q)) E[o + q] = E[o] = 1;
    // squares under the road are never seen; far squares must not rise through it
    const skip = (this.skip = new Uint8Array(S * S)), R = this.road, K = this.K; this.low = [new Map(), new Map()];
    for (let i = 0; i < this.n; i++) for (let f = 0; f < 0.9; f += 0.34) { const p = this.at(i, f, 0, 0), X = p.x + S / 2, Z = p.z + S / 2, hid = !R[i * K + 9] && !R[i * K + 11]; for (let e = -7.6; e <= 7.6; e += 0.4) { const x = X + p.nx * e, z = Z + p.nz * e, o = Math.floor(z) * S + Math.floor(x); if (hid && Math.abs(e) < 4.1) skip[o] = 1; else if (!skip[o]) skip[o] = 2; if (!hid || Math.abs(e) > 6)  continue; [2, 4].forEach((c, k) => { const q = Math.floor(z / c) * 1024 + Math.floor(x / c), y = (this.height(i, f, e) - 0.25 + M.y0) * M.hq, m = this.low[k]; if (!m.has(q) || m.get(q) > y) m.set(q, y); }); } }
    const cap = 16383, qi = new Uint16Array((cap + 1) * 6); for (let q = 0; q <= cap; q++) qi.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6); this.quads = G.buffer(qi, gl.ELEMENT_ARRAY_BUFFER);
    this.work = { buf: new ArrayBuffer((cap + 1) * 64), h: new Int32Array(66 * 66), t: new Uint8Array(66 * 66), key: new Int32Array(4096), ao: new Uint8Array(4096), done: new Uint8Array(4096) }; this.work.s = new Int16Array(this.work.buf); this.work.u = new Uint16Array(this.work.buf); this.work.b = new Uint8Array(this.work.buf);
    this.nodes = new Map(); this.tick = 0; for (let j = 0; j < 7; j++) { for (let i = 0; i < 7; i++) this.node(4, i, j, true); if (tick) await tick(j / 7); }
  }
  /** One square: level (0 = 25 cm columns), column and row. With `make` it is stacked now if it is not there. */
  node(l, i, j, make) { const k = l * 1048576 + j * 1024 + i; let n = this.nodes.get(k); if (!n && make) { n = this.stackGround(l, i, j); this.nodes.set(k, n); } if (n) n.used = this.tick; return n; }
  /** Chooses the squares to draw for this camera and lists the ones that still have to be stacked. */
  pick(cam, fine, seen) {
    const out = [], want = [], half = this.M.world / 2; this.tick++;
    const visit = (l, i, j, n) => {
      const s = 16 << l, x = i * s - half, z = j * s - half, d = Math.hypot(Math.max(x - cam[0], cam[0] - x - s, 0), Math.max(z - cam[2], cam[2] - z - s, 0), n.n ? Math.max(cam[1] - n.hi, 0) : 0);
      if (l && n.any && 0.25 * (1 << l) > d * fine) { let ok = true; const kids = []; for (let q = 0; q < 4; q++) { const a = i * 2 + (q & 1), b = j * 2 + (q >> 1), m = this.node(l - 1, a, b); if (!m) { ok = false; want.push([d + (seen(x + s / 2, n.c[1], z + s / 2, n.r) ? 0 : 60), l - 1, a, b]); } kids.push([a, b, m]); } if (ok) { for (const [a, b, m] of kids) visit(l - 1, a, b, m); return; } }
      if (n.n && seen(n.c[0], n.c[1], n.c[2], n.r)) out.push([d, n]);
    };
    for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) visit(4, i, j, this.node(4, i, j, true)); this.want = want.sort((a, b) => a[0] - b[0]); return out.sort((a, b) => a[0] - b[0]);
  }
  /** Stacks waiting squares for about `ms`; drops the ones not used for a while. */
  grow(ms) {
    const t = performance.now(), W = this.want || []; let n = 0; while ((W.length || this.half) && (n === 0 || performance.now() - t < ms)) { // heights in one turn, faces in the next, so that no single frame gets long
      n++; if (this.half) { const [k, a] = this.half; this.half = null; const v = this.faces(...a); v.used = this.tick; this.nodes.set(k, v); continue; } const [, l, i, j] = W.shift(), k = l * 1048576 + j * 1024 + i; if (!this.nodes.has(k)) this.half = [k, this.heights(l, i, j)]; }
    if (this.nodes.size > 520) { const gl = this.G.gl; for (const [k, v] of this.nodes) if (k < 4 * 1048576 && this.tick - v.used > 240) { if (v.vao) { gl.deleteVertexArray(v.vao); gl.deleteBuffer(v.buf); } this.nodes.delete(k); if (this.nodes.size < 440) break; } } return n;
  }
  /** Everything a camera needs, at once: for the start and for jumps. */
  settle(cam, fine) { for (let k = 0; k < 8; k++) { this.pick(cam, fine, () => true); if (!this.want.length) return; this.grow(1e9); } }

  stackGround(l, ci, cj) { this.half = null; return this.faces(...this.heights(l, ci, cj)); }
  heights(l, ci, cj) {
    const M = this.M, S = M.world, HS = S / 2, c = 0.25 * (1 << l), C = 64, X0 = ci * C * c, Z0 = cj * C * c, { h: A, t: Y } = this.work, T = this.T, H = this.H, sk = this.skip, D = 66, y0 = M.y0 * 8, st = 1 << l, div = M.hq / 8, sea = y0 - 4, low = l > 2 ? this.low[l - 3] : null; let any = false;
    const hash = (x, z) => { let q = (Math.imul(x, 374761393) + Math.imul(z, 668265263)) | 0; q = Math.imul(q ^ (q >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 8) & 255; };
    // heights in eighths of a metre, cut down to the step of this size, with a border of one column
    for (let j = -1; j <= C; j++) for (let i = -1; i <= C; i++) {
      const o = (j + 1) * D + i + 1, x = X0 + (i + 0.5) * c, z = Z0 + (j + 0.5) * c, gx = Math.min(S - 1, Math.max(0, x | 0)), gz = Math.min(S - 1, Math.max(0, z | 0)), g = gz * S + gx; let t = T[g], y;
      if (t === 12) y = H[g]; else { y = this.field(x - HS, z - HS); if (l < 2) { const a = hash(X0 / c + i, Z0 / c + j), e = hash(Z0 / c + j + 991, X0 / c + i), q = T[Math.min(S - 1, Math.max(0, (z + (e - 128) / 230) | 0)) * S + Math.min(S - 1, Math.max(0, (x + (a - 128) / 230) | 0))]; if (q !== 12) t = q; if (!sk[g] && (t === 3 || t === 7 || t === 20)) y += ((hash((x * 1.4) | 0, (z * 1.4) | 0) & 7) - 3.5) * 0.55 * div + ((a & 3) - 1.5) * 0.4 * div; } }
      if (low) { const q = low.get((((z / c) | 0) * 1024) + ((x / c) | 0)); if (q !== undefined && q < y) y = q; }
      y = Math.floor(y / div / st + 0.001) * st; A[o] = y; Y[o] = t; if (i >= 0 && j >= 0 && i < C && j < C && y > sea) any = true;
    }
    return [l, ci, cj, any];
  }
  faces(l, ci, cj, any) {
    const M = this.M, S = M.world, HS = S / 2, c = 0.25 * (1 << l), C = 64, X0 = ci * C * c, Z0 = cj * C * c, { buf, h: A, t: Y, key, ao, done, s, u, b } = this.work, sk = this.skip, D = 66, st = 1 << l, sea = M.y0 * 8 - 4, roof = this.roof; let nq = 0, lo = 1e9, hi = -1e9;
    const mid = [X0 + 32 * c - HS, 0, Z0 + 32 * c - HS]; if (!any) return { n: 0, any: false, c: mid, r: 1e4, hi: 0 };
    const sx = Math.round((X0 - HS) * 4), sz = Math.round((Z0 - HS) * 4), f = 1 << l;
    const quad = (x0, ya, z0_, x1, yb, z1, x2, yc, z2, x3, yd, z3, bot, top, type, dir, a) => { if (nq >= 16383) return; const o = nq * 32; s[o] = sx + x0 * f; s[o + 1] = ya; s[o + 2] = sz + z0_ * f; s[o + 8] = sx + x1 * f; s[o + 9] = yb; s[o + 10] = sz + z1 * f; s[o + 16] = sx + x2 * f; s[o + 17] = yc; s[o + 18] = sz + z2 * f; s[o + 24] = sx + x3 * f; s[o + 25] = yd; s[o + 26] = sz + z3 * f; for (let k = 0; k < 4; k++) { const w = o + k * 8, e = w * 2; u[w + 3] = bot; u[w + 4] = top; b[e + 10] = type; b[e + 11] = dir; b[e + 12] = (a >> (k * 2)) & 3; b[e + 13] = l; } nq++; if (top > hi) hi = top; if (bot < lo) lo = bot; };
    // tops: joined where height, kind and corner shade are the same
    for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
      const o = j * C + i, a = (j + 1) * D + i + 1, h = A[a], x = X0 + (i + 0.5) * c, z = Z0 + (j + 0.5) * c; if (h < sea - 8 || sk[(z | 0) * S + (x | 0)] === 1) { done[o] = 1; continue; } done[o] = 0; key[o] = h * 256 + Y[a]; let v = 255;
      if (l < 3) { const q = h + 2.5 * Math.max(1, st), n = A[a - D] > q ? 1 : 0, w = A[a - 1] > q ? 1 : 0, e = A[a + 1] > q ? 1 : 0, m = A[a + D] > q ? 1 : 0, g = (p, r, k) => (p && r ? 0 : 3 - p - r - (A[a + k] > q ? 1 : 0)); if (n | w | e | m || A[a - D - 1] > q || A[a - D + 1] > q || A[a + D - 1] > q || A[a + D + 1] > q) v = g(w, n, -D - 1) | (g(w, m, D - 1) << 2) | (g(e, m, D + 1) << 4) | (g(e, n, 1 - D) << 6); } ao[o] = v;
    }
    for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
      const o = j * C + i; if (done[o]) continue; const k = key[o], v = ao[o], h = k >> 8, t = k & 255, ax = ((v & 3) === ((v >> 6) & 3)) && (((v >> 2) & 3) === ((v >> 4) & 3)), az = ((v & 3) === ((v >> 2) & 3)) && (((v >> 6) & 3) === ((v >> 4) & 3)); let w = 1, d = 1;
      if (ax) while (i + w < C && !done[o + w] && key[o + w] === k && ao[o + w] === v) w++; if (az) grow: while (j + d < C) { for (let p = 0; p < w; p++) { const q = o + d * C + p; if (done[q] || key[q] !== k || ao[q] !== v) break grow; } d++; }
      for (let q = 0; q < d; q++) done.fill(1, o + q * C, o + q * C + w);
      if ((v & 3) + ((v >> 4) & 3) >= ((v >> 2) & 3) + ((v >> 6) & 3)) quad(i, h, j, i, h, j + d, i + w, h, j + d, i + w, h, j, h, h, t, 2, v); else quad(i, h, j + d, i + w, h, j + d, i + w, h, j, i, h, j, h, h, t, 2, (v >> 2) | ((v & 3) << 6));
    }
    // sides, joined along the edge. At the rim of the square they reach a little deeper, so that no gap shows beside a square of another size
    for (let dir = 0; dir < 6; dir++) { if (dir === 2 || dir === 3) continue; const dx = dir === 0 ? 1 : dir === 1 ? -1 : 0, dz = dir === 4 ? 1 : dir === 5 ? -1 : 0;
      for (let a = 0; a < C; a++) { let run = 0, kh = 0, kl = 0, kt = 0; const rim = a === (dx + dz > 0 ? C - 1 : 0), end = (q) => { if (!run) return; const p = q - run; run = 0;
          if (dx > 0) quad(a + 1, kl, q, a + 1, kl, p, a + 1, kh, p, a + 1, kh, q, kl, kh, kt, 0, 255); else if (dx) quad(a, kl, p, a, kl, q, a, kh, q, a, kh, p, kl, kh, kt, 1, 255); else if (dz > 0) quad(p, kl, a + 1, q, kl, a + 1, q, kh, a + 1, p, kh, a + 1, kl, kh, kt, 4, 255); else quad(q, kl, a, p, kl, a, p, kh, a, q, kh, a, kl, kh, kt, 5, 255); };
        for (let q = 0; q < C; q++) { const i = dx ? a : q, j = dx ? q : a, o = (j + 1) * D + i + 1, h = A[o]; let y = A[o + dx + dz * D]; if (rim) y = Math.min(y, h) - 4 * st; if (h <= y || h < sea) { end(q); continue; } if (y < sea - 4) y = sea - 4; const x = X0 + (i + 0.5) * c, z = Z0 + (j + 0.5) * c, g = (z | 0) * S + (x | 0); if (sk[g] === 1) { end(q); continue; }
          if (roof.size && roof.has(g)) { const r = roof.get(g); if (y < r && !roof.has(((z + dz * c) | 0) * S + ((x + dx * c) | 0))) y = Math.min(r, h); if (rim) y = Math.max(y, Math.min(r, h)); } if (h <= y) { end(q); continue; }
          if (run && (h !== kh || y !== kl || Y[o] !== kt)) end(q); kh = h; kl = y; kt = Y[o]; run++; } end(C); } }
    if (!nq) return { n: 0, any: true, c: mid, r: 1e4, hi: 0 }; const gl = this.G.gl, B = this.G.buffer(new Uint8Array(buf, 0, nq * 64)), vao = this.G.vao([[B, [0, 3, gl.SHORT, false, 16, 0], [2, 2, gl.UNSIGNED_SHORT, false, 16, 6, true], [5, 4, gl.UNSIGNED_BYTE, false, 16, 10, true]]], this.quads), y1 = lo / 8 - M.y0, y2 = hi / 8 - M.y0; mid[1] = (y1 + y2) / 2; return { vao, buf: B, n: nq * 6, any: true, c: mid, hi: y2, r: Math.hypot(32 * c * 1.4143, (y2 - y1) / 2) };
  }

  buildRoad() { // a smooth slab in sections of 32 pieces, with its two sides
    const G = this.G, gl = G.gl, N = this.n, C = 32, lat = [-5.7, -5.7, -3.9, -1.95, 0, 1.95, 3.9, 5.7, 5.7], m = lat.length, V = [], idx = []; this.chunks = []; const M = this.M;
    const st = Object.values(M.starts), mixAt = (i) => { let q = 0; for (let k = 0; k < 8; k++) { let e = ((i - st[k] + N * 1.5) % N) - N / 2; if (Math.abs(e) <= 14) q = [(k + 7) % 8, k, (e + 14) / 28]; } return q || [this.R(i, 10), this.R(i, 10), 0]; };
    for (let c = 0; c < N / C; c++) {
      const base = V.length / 11, box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], i0 = idx.length;
      for (let k = 0; k <= C; k++) { const i = (c * C + k) % N, b = mixAt(i); for (let j = 0; j < m; j++) { const d = lat[j], x = this.R(i, 0) + this.R(i, 3) * d, z = this.R(i, 2) + this.R(i, 4) * d, y = this.height(i, 0, d) - (j === 0 || j === m - 1 ? 4 : 0); V.push(x, y, z, (c * C + k) * this.ds, d, b[0], b[1], b[2], j === 0 || j === m - 1 ? 0 : 1, this.R(i, 11), Math.abs(this.R(i, 5))); [x, y, z].forEach((v, q) => { box[q] = Math.min(box[q], v); box[q + 3] = Math.max(box[q + 3], v); }); } }
      for (let k = 0; k < C; k++) for (let j = 0; j < m - 1; j++) { const a = base + k * m + j, b = a + m; idx.push(a, a + 1, b + 1, a, b + 1, b); }
      this.chunks.push({ o: i0 * 4, n: idx.length - i0, c: [0, 1, 2].map((q) => (box[q] + box[q + 3]) / 2), r: Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2 });
    }
    const f = gl.FLOAT; this.roadVAO = G.vao([[G.buffer(new Float32Array(V)), [0, 3, f, false, 44, 0], [1, 4, f, false, 44, 12], [4, 4, f, false, 44, 28]]], G.buffer(new Uint32Array(idx), gl.ELEMENT_ARRAY_BUFFER));
  }

  // ---------------------------------------------------------------- models: solid blocks of small cubes, joined into faces here, with coarser copies for the distance
  /** Two cubes become one; the colour that shows most wins. */
  halve(g, w, h, d) {
    const W = (w + 1) >> 1, Hh = (h + 1) >> 1, Dd = (d + 1) >> 1, o = new Uint8Array(W * Hh * Dd), v = new Uint8Array(8); let k = 0;
    for (let x = 0; x < W; x++) for (let y = 0; y < Hh; y++) for (let z = 0; z < Dd; z++, k++) {
      let n = 0; for (let q = 0; q < 8; q++) { const a = x * 2 + (q >> 2), b = y * 2 + ((q >> 1) & 1), c = z * 2 + (q & 1); if (a < w && b < h && c < d) { const e = g[(a * h + b) * d + c]; if (e) v[n++] = e; } } if (n < 3) continue;
      let best = 255, m = 0; for (let q = 0; q < n; q++) { if (v[q] === 255) continue; let e = 0; for (let r = 0; r < n; r++) if (v[r] === v[q]) e++; if (e > m) { m = e; best = v[q]; } } o[k] = best;
    } return [o, W, Hh, Dd];
  }
  /** Visible faces of a block of cubes: 12 bytes a corner (place, direction, corner shade, colour). */
  stack(g, w, h, d, bottom) {
    const px = (h + 2) * (d + 2), py = d + 2, P = new Uint8Array((w + 2) * px), pal = this.pal; for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) P.set(g.subarray((x * h + y) * d, (x * h + y + 1) * d), (x + 1) * px + (y + 1) * py + 1);
    // the cubes on the surface, found once; then for each direction: which show, and how far each face can be joined along its two sides
    const n = P.length, near = [px, -px, py, -py, 1, -1], S = this.surf && this.surf.length >= n ? this.surf : (this.surf = new Int32Array(n)); let m = 0; const key = this.keys && this.keys.length >= n ? this.keys : (this.keys = new Int32Array(n));
    for (let o = px; o < n - px; o++) { const c = P[o]; if (!c) continue; if (c === 255) { if (P[o + 1] && P[o - 1] && P[o + py] && P[o - py] && P[o + px] && P[o - px]) continue; let e = 74; for (const q of near) if (P[o + q] && P[o + q] !== 255) { e = P[o + q]; break; } P[o] = e; } S[m++] = o; }
    const st = [px, py, 1], base = [0, 0, 0], C = this.pal; let cap = 4096, buf = new ArrayBuffer(cap * 48), s = new Int16Array(buf), b = new Uint8Array(buf), nq = 0;
    for (let dir = 0; dir < 6; dir++) {
      const ax = dir >> 1, sg = dir & 1 ? -1 : 1, ua = (ax + 1) % 3, va = (ax + 2) % 3, su = st[ua], sv = st[va], so = st[ax] * sg;
      for (let i = 0; i < m; i++) { const o = S[i]; if (P[o + so]) continue; if (dir === 3 && !bottom && o % px < 2 * py) continue; const a = o + so, l = P[a - su] ? 1 : 0, r = P[a + su] ? 1 : 0, t = P[a - sv] ? 1 : 0, e = P[a + sv] ? 1 : 0; key[o] = P[o] | (((l && t ? 0 : 3 - l - t - (P[a - su - sv] ? 1 : 0)) | ((r && t ? 0 : 3 - r - t - (P[a + su - sv] ? 1 : 0)) << 2) | ((r && e ? 0 : 3 - r - e - (P[a + su + sv] ? 1 : 0)) << 4) | ((l && e ? 0 : 3 - l - e - (P[a - su + sv] ? 1 : 0)) << 6)) << 8); }
      for (let i = 0; i < m; i++) {
        let o = S[i]; const c = key[o]; if (!c) continue; const v = c >> 8, a0 = v & 3, a1 = (v >> 2) & 3, a2 = (v >> 4) & 3, a3 = v >> 6, ju = a0 === a1 && a3 === a2, jv = a0 === a3 && a1 === a2; let U = 1, V = 1;
        if (ju) { while (key[o - su] === c) o -= su; while (key[o + U * su] === c) U++; } if (jv) grow: for (;;) { const q = o + V * sv; for (let e = 0; e < U; e++) if (key[q + e * su] !== c) break grow; V++; } for (let e = 0; e < V; e++) for (let q = 0; q < U; q++) key[o + e * sv + q * su] = 0;
        if (nq >= cap) { cap *= 2; const B = new ArrayBuffer(cap * 48); new Uint8Array(B).set(b); buf = B; s = new Int16Array(buf); b = new Uint8Array(buf); }
        base[0] = ((o / px) | 0) - 1; base[1] = (((o % px) / py) | 0) - 1; base[2] = (o % py) - 1; const z = a0 + a2 >= a1 + a3 ? 0 : 1, p = (c & 255) * 4;
        for (let e = 0; e < 4; e++) { const r = sg > 0 ? (e + z) & 3 : (z + 4 - e) & 3, w6 = (nq * 4 + e) * 6, w12 = w6 * 2; s[w6 + ax] = base[ax] + (sg > 0 ? 1 : 0); s[w6 + ua] = base[ua] + (r === 1 || r === 2 ? U : 0); s[w6 + va] = base[va] + (r > 1 ? V : 0); b[w12 + 6] = dir; b[w12 + 7] = (v >> (r * 2)) & 3; b[w12 + 8] = C[p]; b[w12 + 9] = C[p + 1]; b[w12 + 10] = C[p + 2]; b[w12 + 11] = C[p + 3] ? 255 : 0; } nq++;
      }
    } return new Uint8Array(buf, 0, nq * 48);
  }
  /** All sizes of one model, finest first. */
  sizes([w, h, d, off, vs, ox, oy, oz], levels, bottom) {
    const gl = this.G.gl, out = []; let g = this.cubes.subarray(off, off + w * h * d); for (let l = 0; l < levels; l++) { if (l) { if (Math.max(w, h, d) < 8 || out[l - 1].q < 60) break; [g, w, h, d] = this.halve(g, w, h, d); } const v = this.stack(g, w, h, d, bottom), k = 1 << l, q = v.length / 48; if (!q) break; this.maxQ = Math.max(this.maxQ || 0, q); out.push({ v: this.G.buffer(v), q, n: q * 6, vs: vs * k, org: [ox / k, oy / k, oz / k] }); } return out;
  }
  async buildModels(tick) {
    const G = this.G, gl = G.gl, M = this.M, I = this.arr("inI"), J = this.arr("inJ"), cell = this.arr("inCell"), names = Object.keys(M.groups), raw = {}; this.cubes = this.arr("cubes"); this.pal = this.arr("palette"); this.maxQ = 0; let k = 0;
    for (const n of names) { raw[n] = this.sizes(M.groups[n].m, 5, /^(arch|balloon|cloud|palm|sails|fRope|fWhite|fLog|fSnow|lamp|chev|parasol|stall)/.test(n)); if (tick) await tick(++k / names.length); }
    const gull = this.sizes(M.gull, 2, true)[1], car = {}, tr = {}, pr = {}; for (const n in M.car) car[n] = this.sizes(M.car[n], 1, true)[0]; const wheels = this.sizes(M.car.wheel, 3, true); for (const n in M.traffic) { tr[n] = this.sizes(M.traffic[n], 4, true); if (tick) await tick(1); } for (const n in M.props) pr[n] = this.sizes(M.props[n], 4, true); const idx = new Uint32Array(this.maxQ * 6); for (let q = 0; q < this.maxQ; q++) { const a = q * 4, o = q * 6; idx[o] = a; idx[o + 1] = a + 1; idx[o + 2] = a + 2; idx[o + 3] = a; idx[o + 4] = a + 2; idx[o + 5] = a + 3; } const E = G.buffer(idx, gl.ELEMENT_ARRAY_BUFFER);
    const attrs = (m) => [m.v, [0, 3, gl.SHORT, false, 12, 0], [2, 2, gl.UNSIGNED_BYTE, false, 12, 6, true], [4, 4, gl.UNSIGNED_BYTE, true, 12, 8]], many = (m, dyn) => G.vao([attrs(m), [dyn, [5, 4, gl.SHORT, false, 12, 0, false, 1], [6, 4, gl.UNSIGNED_BYTE, false, 12, 8, true, 1]]], E), empty = () => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, 12, gl.DYNAMIC_DRAW); return b; }; this.models = [];
    for (const name of names) {
      const g = M.groups[name], src = new Uint8Array(g.n * 12), s = new Int16Array(src.buffer), cells = [], wide = /^(isle|cloud)/.test(name), un = wide ? 8 : 32; for (let i = 0; i < g.n; i++) { const o = g.a + i; for (let k = 0; k < 4; k++) { s[i * 6 + k] = I[o * 4 + k]; src[i * 12 + 8 + k] = J[o * 4 + k]; } }
      for (let c = g.c[0]; c < g.c[1]; c++) { const a = cell[c * 2 + 1] - g.a, b = (c + 1 < g.c[1] ? cell[c * 2 + 3] : g.a + g.n) - g.a; let hi = -1e9, lo = 1e9; for (let i = a; i < b; i++) { const q = I[(g.a + i) * 4 + 1] / 32; hi = Math.max(hi, q); lo = Math.min(lo, q); } cells.push({ x: ((cell[c * 2] % 64) - 31.5) * 64, z: (Math.floor(cell[c * 2] / 64) - 31.5) * 64, y: (hi + lo) / 2 + g.r / 2, r: 46 + g.r + (hi - lo) / 2, a, b }); }
      this.models.push({ name, ...g, src, s, un, cells, wide, vs: raw[name][0].vs, lods: raw[name].map((m) => { const dyn = empty(); return { ...m, dyn, cnt: m.n, n: 0, tmp: new Uint8Array(src.length), vao: many(m, dyn) }; }) });
    }
    { const dyn = empty(); this.gull = { ...gull, dyn, data: new Uint8Array(24 * 12), vao: many(gull, dyn) }; } this.car = {}; for (const n in car) this.car[n] = { ...car[n], vao: G.vao([attrs(car[n])], E) }; const solid = (l) => l.map((m) => ({ ...m, vao: G.vao([attrs(m)], E) })); this.traffic = {}; for (const n in tr) this.traffic[n] = solid(tr[n]); this.wheels = solid(wheels); this.props = {}; for (const n in pr) this.props[n] = pr[n].map((m) => { const dyn = empty(); return { ...m, dyn, data: new Uint8Array(64 * 12), n: 0, cnt: m.n, vao: many(m, dyn) }; });
    { const b = gl.createBuffer(), data = new Float32Array(6 * 64 * 7); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); this.decal = { b, data, n: 0, vao: G.vao([[b, [0, 3, gl.FLOAT, false, 28, 0], [1, 4, gl.FLOAT, false, 28, 12]]]) }; }
    this.cubes = this.surf = this.keys = null;
  }

  buildSprites() {
    const G = this.G, gl = G.gl, I = this.arr("spI"), J = this.arr("spJ"), cell = this.arr("spCell"), n = I.length / 3, src = new Uint8Array(n * 12), s = new Int16Array(src.buffer), cells = []; for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) s[i * 6 + k] = I[i * 3 + k]; for (let k = 0; k < 4; k++) src[i * 12 + 8 + k] = J[i * 4 + k]; }
    for (let c = 0; c < cell.length / 2; c++) { const a = cell[c * 2 + 1], b = c * 2 + 3 < cell.length ? cell[c * 2 + 3] : n; let y = 0; for (let i = a; i < b; i++) y += I[i * 3 + 1]; cells.push({ x: ((cell[c * 2] % 128) - 63.5) * 32, z: (Math.floor(cell[c * 2] / 128) - 63.5) * 32, y: y / (b - a) / 32 + 0.5, r: 26, a: a * 12, b: b * 12 }); }
    const c = 0.7, P = []; for (const [dx, dz] of [[c, c], [c, -c]]) P.push(-dx, 0, -dz, 0, 1, dx, 0, dz, 1, 1, dx, 1, dz, 1, 0, -dx, 1, -dz, 0, 0); const dyn = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, dyn); gl.bufferData(gl.ARRAY_BUFFER, 12, gl.DYNAMIC_DRAW);
    this.sprites = { src, cells, dyn, n: 0, tmp: new Uint8Array(src.length), vao: G.vao([[G.buffer(new Float32Array(P)), [0, 3, gl.FLOAT, false, 20, 0], [3, 2, gl.FLOAT, false, 20, 12]], [dyn, [5, 4, gl.SHORT, false, 12, 0, false, 1], [6, 4, gl.UNSIGNED_BYTE, false, 12, 8, true, 1]]], G.buffer(new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]), gl.ELEMENT_ARRAY_BUFFER)) };
  }
  buildSea() { const G = this.G, gl = G.gl, v = [], idx = [], n = 24; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const f = (k) => { const t = k / n * 2 - 1; return Math.sign(t) * Math.pow(Math.abs(t), 3) * 9000; }; v.push(f(i), 0, f(j)); } for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; idx.push(a, a + n + 1, a + n + 2, a, a + n + 2, a + 1); } this.sea = { vao: G.vao([[G.buffer(new Float32Array(v)), [0, 3, gl.FLOAT, false, 12, 0]]], G.buffer(new Uint16Array(idx), gl.ELEMENT_ARRAY_BUFFER)), n: idx.length }; }
};
