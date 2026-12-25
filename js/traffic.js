// The other cars: they keep their lane, slow down for bends and for whoever is ahead, hoot and swerve when someone comes at them, and get knocked about when hit.
"use strict";
CD.KINDS = { // width and length of the box in metres, weight, cruising speed, wheel positions
  mini: { L: 3.3, w: 1.7, m: 760, v: 13, wb: 2.0 }, taxi: { L: 3.3, w: 1.7, m: 760, v: 14.5, wb: 2.0 }, van: { L: 3.9, w: 1.78, m: 1100, v: 11.5, wb: 2.375 }, bus: { L: 6.0, w: 1.9, m: 2600, v: 10, wb: 3.75 }, hay: { L: 4.2, w: 1.78, m: 1200, v: 9, wb: 2.5 }, open: { L: 3.4, w: 1.7, m: 720, v: 16, wb: 2.125 },
};
/** Two boxes on the road, each {x, z, yaw, hl, hw}: how deep they overlap, which way to part them, and where they touch. */
CD.overlap = (A, B) => {
  const ax = (q) => { const s = Math.sin(q.yaw), c = Math.cos(q.yaw); return [[s, -c, q.hl], [c, s, q.hw]]; }, a = ax(A), b = ax(B), dx = B.x - A.x, dz = B.z - A.z; let best = null;
  for (const [x, z] of [a[0], a[1], b[0], b[1]]) { const r = (q) => q[0][2] * Math.abs(q[0][0] * x + q[0][1] * z) + q[1][2] * Math.abs(q[1][0] * x + q[1][1] * z), d = dx * x + dz * z, pen = r(a) + r(b) - Math.abs(d); if (pen <= 0) return null; if (!best || pen < best.pen) best = { pen, n: d > 0 ? [x, z] : [-x, -z] }; }
  let px = 0, pz = 0, n = 0; const corners = (P, q, O, o) => { for (const i of [-1, 1]) for (const j of [-1, 1]) { const x = P.x + q[0][0] * P.hl * i + q[1][0] * P.hw * j, z = P.z + q[0][1] * P.hl * i + q[1][1] * P.hw * j, ex = x - O.x, ez = z - O.z; if (Math.abs(ex * o[0][0] + ez * o[0][1]) <= O.hl + 0.02 && Math.abs(ex * o[1][0] + ez * o[1][1]) <= O.hw + 0.02) { px += x; pz += z; n++; } } }; corners(A, a, B, b); corners(B, b, A, a);
  best.p = n ? [px / n, pz / n] : [(A.x + B.x) / 2, (A.z + B.z) / 2]; return best;
};
CD.Traffic = class {
  constructor(W, count = 6) { this.W = W; this.list = []; this.count = count; this.seed = 7; this.events = []; this.t = 0; this.turn = 0; }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  wrap(d) { const L = this.W.len; return ((d % L) + L * 1.5) % L - L / 2; }
  clear(s, r) { this.list = s === undefined ? [] : this.list.filter((c) => Math.abs(this.wrap(c.s - s)) > r); }
  /** Knocked cars can pile up round the player until nobody gets through. When the player has not got away for a while, they pop off one by one. */
  jam(dt, P) {
    if (this.spot === undefined || Math.abs(this.wrap(P.s - this.spot)) > 9) { this.spot = P.s; this.jamT = 0; } const by = this.list.filter((c) => c.state !== "lane" && Math.abs(this.wrap(c.s - P.s)) < 12); if (!by.length) { this.jamT = Math.max(0, this.jamT - dt); return; }
    this.jamT += dt; if (this.jamT < (by.length > 1 ? 6 : 10)) return; this.jamT -= 0.7; const near = by.reduce((a, c) => (Math.abs(this.wrap(c.s - P.s)) < Math.abs(this.wrap(a.s - P.s)) ? c : a)); this.list.splice(this.list.indexOf(near), 1); this.events.push({ t: "gone", c: near });
  }

  spawn(ps, face, first) { // out of sight, ahead or behind; most of them ahead of the player
    const names = Object.keys(CD.KINDS), W = this.W; for (let tries = 0; tries < 8; tries++) {
      const near = this.list.filter((c) => c.dir === -face).length, dir = near * 2 <= this.list.length ? -face : face, ahead = dir === -face ? true : this.rnd() < 0.75, s = ps + face * (first ? (ahead ? 70 + this.rnd() * 210 : -60 - this.rnd() * 160) : (ahead ? 235 + this.rnd() * 65 : -190 - this.rnd() * 60)), S = ((s % W.len) + W.len) % W.len;
      if (this.list.some((c) => c.dir === dir && Math.abs(this.wrap(c.s - S)) < 34)) continue;
      let kind = names[(this.turn = (this.turn + 1 + Math.floor(this.rnd() * 4)) % names.length)]; if (this.list.some((c) => c.kind === kind)) kind = names[(names.indexOf(kind) + 1) % names.length];
      const K = CD.KINDS[kind], c = { ...K, kind, s: S, d: dir * 1.95, dir, hl: K.L / 2, hw: K.w / 2, v: K.v * 0.8, want: K.v * (0.88 + 0.24 * this.rnd()), state: "lane", nerve: 1.1 + 0.85 * this.rnd(), off: 0, x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, r: 0, i: 0, spin: 0, steer: 0, lit: new Float32Array(8).fill(1), lamp: [0, 0, 0], horn: 0, wait: 0, rest: 0, hop: 0, hv: 0, near: 9, roll: 0, brk: 0, flash: 0, id: ++this.turnId || (this.turnId = 1) };
      this.place(c); this.list.push(c); return c;
    } return null;
  }
  place(c) { const p = this.W.pose(c.s, c.d); c.x = p.px; c.z = p.pz; c.i = p.i; c.y = p.py; c.curv = p.curv; c.tun = p.tun; c.yaw = Math.atan2(p.nz * c.dir, p.nx * c.dir) + (c.lean || 0); }

  step(dt, car, tier) {
    const W = this.W, c01 = CD.clamp, P = car.loc, face = car.facing, pa = car.along; this.t += dt; this.events.length = 0;
    for (let i = this.list.length - 1; i >= 0; i--) { const g = this.wrap(this.list[i].s - P.s) * face; if (g > 340 || g < -260 || (this.list[i].lost > 14 && (g < -14 || g > 90))) this.list.splice(i, 1); }
    if (this.list.length > this.count) { let k = 0; this.list.forEach((c, i) => { if (Math.abs(this.wrap(c.s - P.s)) > Math.abs(this.wrap(this.list[k].s - P.s))) k = i; }); if (Math.abs(this.wrap(this.list[k].s - P.s)) > 150) this.list.splice(k, 1); }
    if (this.list.length < this.count && (this.next = (this.next || 0) - dt) < 0) { this.next = 0.5; this.spawn(P.s, face, false); }
    this.jam(dt, P); const me = { s: P.s, d: P.d, along: pa, hl: 1.8, hw: 0.86, player: true, x: car.x, z: car.z };
    for (const c of this.list) {
      c.horn = Math.max(0, c.horn - dt); c.flash = Math.max(0, c.flash - dt); const gp = this.wrap(P.s - c.s) * c.dir; // how far ahead of this car the player is
      if (c.state === "lane") {
        let want = Math.min(c.want, Math.sqrt(4.4 / Math.max(0.004, Math.abs(W.pose(c.s + c.dir * (6 + c.v), 0).curv)))), aim = 0, stop = false; const lane = c.dir * 1.95;
        for (const o of [me, ...this.list]) {
          if (o === c) continue; const g = this.wrap(o.s - c.s) * c.dir, gap = g - c.hl - o.hl, side = o.d - c.d, ov = (o.player ? pa : o.state === "lane" ? o.v * o.dir : 0) * c.dir; if (g < 0 || gap > 75) continue; const mate = !o.player && o.state === "lane" && o.dir === c.dir, inWay = mate ? !(c.pass && c.pass.o === o) : Math.abs(o.d - (lane + c.off)) < c.hw + o.hw + 0.25;
          if (ov < -2.5) { // someone comes towards this car on its own side
            if (!inWay && Math.abs(o.d - lane) > c.hw + o.hw + 0.15) continue; const t = gap / Math.max(4, c.v - ov); if (t > 3.4) continue; aim = c.dir * c.nerve * (o.d * c.dir > 3.1 ? -1 : 1); want = Math.min(want, t < 1.5 ? 1.5 : 5); if (o.player && c.horn <= 0 && !c.said) { c.said = 4; c.horn = 0.9; c.flash = 1.4; this.events.push({ t: "horn", c }); }
          } else if (inWay) { const lim = gap < 2 ? Math.max(0, ov - 1.5) : Math.sqrt(2 * 3.0 * Math.max(0, gap - 2.6)) + Math.max(0, ov); want = Math.min(want, lim); if (gap < 9 && Math.abs(ov) < 1 && c.v < 1.2) { stop = true; c.wait += dt; if (o.player && c.wait > 1.8 && !c.said) { c.said = 14; c.horn = 0.5; this.events.push({ t: "horn", c }); } if (c.wait > 4.5 && this.free(c, me)) c.pass = o.player || o.state !== "lane" ? { o, until: this.t + 9 } : null; } }
        }
        if (!stop) c.wait = Math.max(0, c.wait - dt * 0.5); if (c.said) c.said = Math.max(0, c.said - dt);
        if (c.pass) { const o = c.pass.o, g = this.wrap((o.player ? P.s : o.s) - c.s) * c.dir, od = o.player ? P.d : o.d; if (this.t > c.pass.until || g < -(c.hl + o.hl + 1.5)) c.pass = null; else { aim = (od * c.dir > 0.2 ? -c.dir * 1.6 : c.dir * 3.0) - lane; want = 4.5; if (Math.abs(od - c.d) < c.hw + o.hw + 0.12 && g - c.hl - o.hl < 0.8 && g > 0) want = 0; } }
        const acc = c01((want - c.v) * (want < c.v ? 5 : 1.6), -8, 1.9); c.v = Math.max(0, c.v + acc * dt); c.brk = acc < -0.8 || c.v < 0.3 ? 1 : 0; const d0 = c.d; c.off = c.off + c01(aim - c.off, -2.4 * dt, 2.4 * dt) * Math.min(1, c.v / 2.5 + (c.pass ? 0.25 : 0)); c.d = c01(lane + c.off, -4.3, 4.3); const rate = (c.d - d0) / Math.max(dt, 1e-4); c.lean = CD.damp(c.lean || 0, c01((rate * c.dir) / Math.max(c.v, 3), -0.35, 0.35), 9, dt); c.s = (c.s + c.v * c.dir * dt + W.len) % W.len; this.place(c); c.spin += (c.v / 0.36) * dt; c.steer = c.lean * 0.6; const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw); c.vx = fx * c.v; c.vz = fz * c.v; c.r = 0;
        // passing close by without touching
        if (gp < 6 && gp > -7) c.near = Math.min(c.near, Math.abs(P.d - c.d) - c.hw - 0.86); else if (gp <= -7 || gp > 20) { if (gp <= -7 && gp > -16 && c.near < 1.0 && c.near > -0.4 && !c.done) { this.events.push({ t: "close", c, gap: c.near, oncoming: pa * c.dir < -3 }); } if (gp <= -7) c.done = true; if (gp > 20) c.done = false; c.near = 9; }
      } else this.loose(c, dt);
      this.hit(c, car, dt); // against the player
      if (c.hop > 0 || c.hv) { c.hv -= 14 * dt; c.hop += c.hv * dt; if (c.hop < 0) { c.hop = 0; c.hv = c.hv < -1.2 ? -c.hv * 0.35 : 0; } }
      c.roll = CD.damp(c.roll, 0, 3, dt);
    }
    for (let i = 0; i < this.list.length; i++) for (let j = i + 1; j < this.list.length; j++) { const a = this.list[i], b = this.list[j]; if (a.state === "lane" && b.state === "lane") continue; if (Math.abs(a.x - b.x) + Math.abs(a.z - b.z) > 12) continue; const o = CD.overlap(a, b); if (!o) continue; this.bounce(a, b, o, a.m, b.m); }
  }
  /** Is the other half of the road free for going round something? */
  free(c, me) { for (const o of this.list) { if (o === c) continue; const g = this.wrap(o.s - c.s) * c.dir; if (o.d * c.dir < 0 && g > -8 && g < 70 && o.dir === -c.dir) return false; } const g = this.wrap(me.s - c.s) * c.dir; return !(g > 0 && g < 70 && me.along * c.dir < -2); }

  loose(c, dt) { // after a knock: slide, come to rest, then drive back into the lane
    const W = this.W; c.lost = (c.lost || 0) + dt; if (c.state === "free") {
      const f = Math.exp(-1.1 * dt), v = Math.hypot(c.vx, c.vz), fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw); let a = c.vx * fx + c.vz * fz, b = c.vx * -fz + c.vz * fx; b -= CD.clamp(b, -7.5 * dt, 7.5 * dt); a -= CD.clamp(a, -4.2 * dt, 4.2 * dt); c.vx = (fx * a - fz * b) * f; c.vz = (fz * a + fx * b) * f; c.r *= Math.exp(-2.2 * dt); c.x += c.vx * dt; c.z += c.vz * dt; c.yaw += c.r * dt; c.spin += (a / 0.36) * dt; c.brk = 1; c.flash = 0.4;
      let q = W.locate(c.x, c.z, c.i); const reach = Math.abs(Math.sin(c.yaw) * q.nx - Math.cos(c.yaw) * q.nz) * c.hl + Math.abs(Math.cos(c.yaw) * q.nx + Math.sin(c.yaw) * q.nz) * c.hw, lim = 5.35 - reach; if (Math.abs(q.d) > lim) { const e = q.d - Math.sign(q.d) * lim, vn = c.vx * q.nx + c.vz * q.nz; c.x -= q.nx * e; c.z -= q.nz * e; if (vn * q.d > 0) { c.vx -= q.nx * vn * 1.3; c.vz -= q.nz * vn * 1.3; c.r *= 0.6; } q = W.locate(c.x, c.z, q.i); }
      c.i = q.i; c.s = q.s; c.d = q.d; c.y = W.height(q.i, q.f, q.d); c.v = 0; c.tun = q.tun; c.rest = v < 0.4 ? c.rest + dt : 0; if (c.rest > 1.4) { c.state = "back"; c.k = 0; c.ky = 0; c.from = { d: c.d, yaw: c.yaw }; }
    } else { // back: turn towards the lane while rolling slowly along it
      const P = this.player, g = P ? this.wrap(P.loc.s - c.s) * c.dir : 99, side = P ? Math.abs(P.loc.d - c.d) < c.hw + 1.05 : false, by = P && Math.abs(P.loc.d - c.dir * 1.95) < c.hw + 1.1 && Math.abs(g) < c.hl + 2.6, blocked = side && g > 0 && g < c.hl + 3.2; // next to the player: roll past first, then pull in
      if (!by || c.k < 0.25) c.k = Math.min(1, c.k + dt / 2.6); const e = c.k * c.k * (3 - 2 * c.k); c.v = blocked ? 0 : 0.8 + 2.4 * e; c.s = (c.s + c.v * c.dir * dt + W.len) % W.len; c.d = c.from.d + (c.dir * 1.95 - c.from.d) * (by ? Math.min(e, 0.15) : e); const p = W.pose(c.s, c.d), to = Math.atan2(p.nz * c.dir, p.nx * c.dir), dy = Math.atan2(Math.sin(to - c.from.yaw), Math.cos(to - c.from.yaw)); c.ky = Math.min(1, (c.ky || 0) + dt / 2.4); const ey = c.ky * c.ky * (3 - 2 * c.ky); c.x = p.px; c.z = p.pz; c.y = p.py; c.i = p.i; c.tun = p.tun; c.yaw = c.from.yaw + dy * ey; c.vx = Math.sin(c.yaw) * c.v; c.vz = -Math.cos(c.yaw) * c.v; c.r = 0; c.spin += (c.v / 0.36) * dt; c.brk = 0; c.flash = 0.4; if ((c.k >= 1 && c.ky >= 1) || (c.ky >= 1 && c.lost > 6)) { const o = c.d - c.dir * 1.95; c.state = "lane"; c.lost = 0; c.off = o; c.lean = 0; c.wait = 0; c.pass = null; c.done = true; c.near = 9; }
    }
  }
  bounce(a, b, o, ma, mb) { // an even push along the line of contact, with some rub; a and b carry x z vx vz r hl hw
    const [nx, nz] = o.n, pa = [o.p[0] - a.x, o.p[1] - a.z], pb = [o.p[0] - b.x, o.p[1] - b.z], sh = mb / (ma + mb), I = (q, m) => (m * (q.hl * q.hl + q.hw * q.hw) * 4) / 12, Ia = I(a, ma), Ib = I(b, mb), k = 0.75; a.x -= nx * o.pen * sh; a.z -= nz * o.pen * sh; b.x += nx * o.pen * (1 - sh); b.z += nz * o.pen * (1 - sh);
    const va = [a.vx - a.r * pa[1], a.vz + a.r * pa[0]], vb = [b.vx - b.r * pb[1], b.vz + b.r * pb[0]], rx = va[0] - vb[0], rz = va[1] - vb[1], vn = rx * nx + rz * nz; if (vn <= 0) return 0;
    const ca = pa[0] * nz - pa[1] * nx, cb = pb[0] * nz - pb[1] * nx, j = (vn * 1.28) / (1 / ma + 1 / mb + (ca * ca) / Ia + (cb * cb) / Ib), tx = -nz, tz = nx, vt = rx * tx + rz * tz, jt = CD.clamp(vt * 180, -0.28 * j, 0.28 * j), jx = nx * j + tx * jt, jz = nz * j + tz * jt;
    a.vx -= jx / ma; a.vz -= jz / ma; a.r -= ((pa[0] * jz - pa[1] * jx) / Ia) * k; b.vx += jx / mb; b.vz += jz / mb; b.r += ((pb[0] * jz - pb[1] * jx) / Ib) * k; for (const q of [a, b]) { q.r = CD.clamp(q.r, -3.2, 3.2); if (q.state) { if (q.state !== "free") q.rest = 0; q.state = "free"; q.hv = Math.min(3, vn * 0.16); q.hop = q.hop || 0.001; q.roll = CD.clamp(vn * 0.02, 0, 0.16) * (q === a ? -1 : 1); } } return vn;
  }
  hit(c, car, dt) {
    this.player = car; if (Math.abs(c.x - car.x) + Math.abs(c.z - car.z) > 9) return; const A = { x: car.x, z: car.z, yaw: car.yaw, hl: 1.8, hw: 0.84 }, o = CD.overlap(A, c); if (!o) return;
    const s = Math.sin(car.yaw), k = Math.cos(car.yaw); A.vx = s * car.vx + k * car.vy; A.vz = -k * car.vx + s * car.vy; A.r = car.r; const vn = this.bounce(A, c, o, car.m, c.m); car.x = A.x; car.z = A.z; car.vx = CD.clamp(s * A.vx - k * A.vz, -9, 42); car.vy = CD.clamp(k * A.vx + s * A.vz, -9, 9); car.r = CD.clamp(A.r, -2.4, 2.4); car.loc = this.W.locate(car.x, car.z, car.loc.i);
    if (vn > 0.8) { car.hit = Math.max(car.hit, vn); this.events.push({ t: "crash", c, v: vn, p: [o.p[0], car.y + 0.6, o.p[1]], n: o.n }); }
  }
  /** What the renderer needs: body and wheel matrices, light, lamps. */
  view(cam, far) {
    const M4 = CD.M4, V = CD.V, W = this.W, out = []; for (const c of this.list) {
      const d = Math.hypot(c.x - cam[0], c.z - cam[2]); if (d > far) continue; const f = [Math.sin(c.yaw), -Math.cos(c.yaw)], r = [-f[1], f[0]], h = (a, b) => { const x = c.x + f[0] * a + r[0] * b, z = c.z + f[1] * a + r[1] * b, q = W.locate(x, z, c.i); return W.height(q.i, q.f, q.d); }, wb = c.wb / 2, F = h(wb, 0), B = h(-wb, 0), R = h(0, 0.76), L = h(0, -0.76), fw = V.norm([f[0] * c.wb, F - B, f[1] * c.wb]), rt = V.norm([r[0] * 1.52, R - L, r[1] * 1.52]), up = V.norm(V.cross(rt, fw)), y = (F + B) / 2 + c.hop, rr = V.norm(V.cross(fw, up)), base = M4.basis(rr, up, V.mul(fw, -1), [c.x, y, c.z]), body = c.roll ? M4.mul(base, M4.axis([0, 0, 1], c.roll)) : base;
      const wheels = [[wb, 1], [wb, -1], [-wb, 1], [-wb, -1]].map(([a, s]) => { let m = M4.axis([1, 0, 0], -c.spin); if (s < 0) m = M4.mul(m, M4.axis([0, 1, 0], Math.PI)); if (a > 0) m = M4.mul(M4.axis([0, 1, 0], -c.steer), m); m[12] = s * 0.76; m[13] = 0.375; m[14] = -a; return M4.mul(base, m); });
      const inv = new Float32Array(16); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) inv[j * 4 + i] = body[i * 4 + j]; for (let i = 0; i < 3; i++) inv[12 + i] = -(body[i * 4] * c.x + body[i * 4 + 1] * y + body[i * 4 + 2] * c.z); inv[15] = 1; const sun = W.M.sun, k = 0.8 / sun[1], q = W.locate(c.x - sun[0] * k, c.z - sun[2] * k, c.i), l = W.lit(q.s, q.d); c.lit.fill(l);
      const blink = c.flash > 0 && (this.t * 5) % 1 < 0.5; out.push({ kind: c.kind, d, pos: [c.x, y, c.z], body, base, wheels, inv, lit: c.lit, lamp: [Math.max(c.tun, blink ? 1.6 : 0), c.brk ? 1 : 0, 0], tun: c.tun, l, hl: c.hl, hw: c.hw, hop: c.hop });
    } return out.sort((a, b) => a.d - b.d);
  }
};
