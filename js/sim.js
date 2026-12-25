// Car physics and cameras. Metres, seconds, kilograms. Nothing here steers, sets off or keeps a lane by itself.
"use strict";
CD.Car = class {
  constructor(W) {
    this.W = W; this.m = 820; this.Iz = 1050; this.a = 1.17; this.b = 1.17; this.tr = 0.76; this.R = 0.315; this.rw = 0.375; this.ax0 = 1; this.tun = 0;
    this.gears = [3.8, 2.25, 1.48, 1.06]; this.final = 4.3; this.lamp = [0, 0, 0]; this.lit = new Float32Array(8).fill(1); this.touchy = 1; this.reset(20, true);
  }
  reset(s, still = true, dir = 1) { // on the right-hand side of the road, facing along it (1) or back (-1)
    const q = this.W.pose(s, 1.95 * dir); this.x = q.px; this.z = q.pz; this.i = q.i; const e = this.W.pose(s + dir, 1.95 * dir); this.yaw = Math.atan2(e.px - q.px, -(e.pz - q.pz));
    this.vx = still ? 0 : 12; this.vy = 0; this.r = 0; this.steer = 0; this.rpm = 850; this.gear = 0; this.shift = 0; this.thr = 0; this.brk = 0; this.spin = 0; this.spinR = 0; this.y = q.py; this.heave = 0; this.hv = 0; this.pit = 0; this.pv = 0; this.rol = 0; this.rv = 0; this.ax = 0; this.ay = 0; this.slip = 0; this.scrape = 0; this.hit = 0; this.lastHit = 0; this.off = 0; this.susp = [0, 0, 0, 0]; this.loc = this.W.locate(this.x, this.z, this.i); this.canBack = still; this.back = false; this.way = dir; this.up = [0, 1, 0]; this.basePitch = 0; this.baseRoll = 0; this.stuck = 0; this.matrices(0);
  }
  model(name) { this.name = name; this.ax0 = this.W.M.axle[name]; }
  get speed() { return Math.hypot(this.vx, this.vy); }

  /** Buttons give full lock or none, so full lock means as much as the tyres can take at this speed: tight at a walk, gentle at speed. */
  lockAt(v) { return CD.clamp(Math.atan((2.34 * 8.0 * this.touchy) / Math.max(v * v, 1)), 0.03, 0.80); }

  step(dt, input) {
    const inp = this.gears2(input), c = CD.clamp; this.hit = 0; this.tun = CD.damp(this.tun, this.loc.tun, 7, dt);
    this.thr = CD.damp(this.thr, inp.gas, 9, dt); this.brk = CD.damp(this.brk, inp.brake, 12, dt);
    this.steer = CD.damp(this.steer, inp.steer * this.lockAt(Math.abs(this.vx)), inp.raw ? 9 : 14, dt);
    const n = Math.max(1, Math.min(10, Math.ceil(dt / 0.006))), h = dt / n; let scr = 0; for (let k = 0; k < n; k++) scr = Math.max(scr, this.sub(h, inp)); this.scrape = CD.damp(this.scrape, scr, 14, dt); this.visual(dt); this.matrices(dt);
  }

  /** The brake only brakes. Once the car stands and the pedal was let go, pressing it again backs up. */
  gears2(inp) {
    if (inp.brake < 0.05 || inp.gas > 0.05) { this.back = false; this.canBack = this.vx < 0.4; } else if (this.canBack) this.back = true;
    return inp;
  }
  /** Which way along the road the car points (1 or -1), and whether it drives on the oncoming side. */
  get facing() { const L = this.loc, f = Math.sin(this.yaw) * L.nz + Math.cos(this.yaw) * L.nx; if (Math.abs(f) > 0.25) this.way = f > 0 ? 1 : -1; return this.way; }
  get along() { const L = this.loc; return (Math.sin(this.yaw) * this.vx + Math.cos(this.yaw) * this.vy) * L.nz + (Math.cos(this.yaw) * this.vx - Math.sin(this.yaw) * this.vy) * L.nx; }

  sub(h, inp) {
    const W = this.W, c = CD.clamp, g = 9.81; let { vx, vy, r } = this; const L = this.loc, ad = Math.abs(L.d), off = CD.smooth(4.3, 4.9, ad); this.off = off;
    // drive line
    const wheel = Math.abs(vx) / this.R, ratio = this.gears[this.gear] * this.final; let rpm = wheel * ratio * 9.549; const slipIn = this.gear === 0 && rpm < 2100 ? 900 + this.thr * 1500 : 0;
    if (this.shift > 0) this.shift -= h; else { const hi = 2900 + 1500 * this.thr, lo = 1350 + 700 * this.thr; if (rpm > hi && this.gear < 3) { this.gear++; this.shift = 0.32; } else if (rpm < lo && this.gear > 0) { this.gear--; this.shift = 0.24; } }
    const target = Math.max(850 + this.thr * (this.shift > 0 ? 400 : 0), slipIn, rpm); this.rpm = CD.damp(this.rpm, target, this.shift > 0 ? 9 : 14, h);
    const q = c((this.rpm - 800) / 4000, 0, 1.1), torque = 172 * (0.78 + 0.62 * q - 0.72 * q * q), rev = this.back, roll = inp.gas < 0.05 && inp.brake < 0.05;
    let F = this.shift > 0.06 ? 0 : (this.thr * torque * ratio) / this.R * 0.9; F -= (1 - this.thr) * 0.9 * (this.rpm - 800) * 0.075 * ratio * Math.sign(vx) * (Math.abs(vx) > 0.5 ? 1 : 0);
    let braking = this.brk * 7300 * Math.sign(vx) * c(Math.abs(vx) * 3, 0, 1); if (rev) { F = -2900 * this.brk * CD.clamp((vx + 5.6) * 1.2, 0, 1); braking = 0; } if (inp.gas > 0.05 && vx < -0.2) braking = -this.thr * 4200;
    const mu = CD.lerp(0.98, 0.66, off), N = (this.m * g) / 2, wt = c((this.ax * this.m * 0.5) / 2.34, -1500, 1500), Nf = N - wt, Nr = N + wt, slope0 = -g * Math.sin(this.basePitch) * this.m, slope = roll && slope0 * vx > 0 ? slope0 * 0.35 : slope0;
    const drag = 0.62 * vx * Math.abs(vx) + 13 * vx + off * 60 * vx + (roll ? (vx < 0 ? 1100 : 520) * CD.clamp(vx * 1.5, -1, 1) : 0), u = Math.max(Math.abs(vx), 2.2), dl = this.steer;
    // side forces from slip angles, with a soft limit
    const af = Math.atan2(vy + r * this.a, u) - dl * Math.sign(vx || 1), ar = Math.atan2(vy - r * this.b, u), hb = inp.hand ? 0.42 : 1, tire = (a, N, k) => -N * mu * k * Math.sin(1.35 * Math.atan(7.2 * a));
    const longR = c((F - braking * 0.42) / (Nr * mu), -1, 1), Ff = tire(af, Nf, 1), Fr = tire(ar, Nr, 1.09 * hb * Math.sqrt(Math.max(0.12, 1 - longR * longR * 0.6))), hand = inp.hand ? 4300 * Math.sign(vx) * c(Math.abs(vx), 0, 1) : 0;
    let lx = F - braking - hand - drag + slope - Ff * Math.sin(dl); const lim = 2 * N * mu; lx = c(lx, -lim, lim); const ax = lx / this.m + vy * r, bankg = -g * Math.sin(this.baseRoll), ay = (Ff * Math.cos(dl) + Fr) / this.m + bankg - vx * r;
    this.slip = Math.max(Math.abs(af), Math.abs(ar) * 1.05) * CD.smooth(3, 8, Math.abs(vx)); this.ax = CD.damp(this.ax, lx / this.m, 10, h); this.ay = CD.damp(this.ay, (Ff + Fr) / this.m, 12, h);
    vx += ax * h; vy += ay * h; r += ((Ff * this.a * Math.cos(dl) - Fr * this.b) / this.Iz) * h; r *= 1 - 0.9 * h;
    // below walking pace the tyre model is stiff; roll along the steered circle instead
    const slow = 1 - CD.smooth(1.0, 3.2, Math.abs(vx)); r = CD.lerp(r, (vx * Math.tan(dl)) / 2.34, slow * Math.min(1, 14 * h)); vy *= 1 - slow * Math.min(1, 10 * h); if (inp.gas < 0.05 && !rev && Math.abs(vx) < 0.35 && Math.abs(this.vx) < 0.6) { vx = vy = r = 0; } // standing still stays standing still, on any slope
    let fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw), rx = -fz, rz = fx; this.x += (fx * vx + rx * vy) * h; this.z += (fz * vx + rz * vy) * h; this.yaw += r * h;
    // rails and the bank: keep all four corners inside the corridor
    let hitF = 0; fx = Math.sin(this.yaw); fz = -Math.cos(this.yaw); rx = -fz; rz = fx; let wx = fx * vx + rx * vy, wz = fz * vx + rz * vy;
    for (const [a, b] of [[1.8, 0.82], [1.8, -0.82], [-1.8, 0.82], [-1.8, -0.82]]) {
      const ox = fx * a + rx * b, oz = fz * a + rz * b, q = W.locate(this.x + ox, this.z + oz, this.loc.i), pen = q.d > 0 ? q.d - (q.out - 0.03) : -(q.d + (q.inn - 0.02)); if (pen <= 0) continue;
      const sg = q.d > 0 ? -1 : 1, nx = q.nx * sg, nz = q.nz * sg; this.x += nx * pen; this.z += nz * pen;
      const cx = wx - r * oz, cz = wz + r * ox, vn = cx * nx + cz * nz; hitF = Math.max(hitF, 0.02); if (vn >= 0) continue;
      const arm = ox * nz - oz * nx, k = 1 / (1 / this.m + (arm * arm) / this.Iz), j = -vn * 1.12 * k, tx = -nz, tz = nx, vt = cx * tx + cz * tz, jt = c(-vt * k * 0.25, -0.16 * j, 0.16 * j);
      wx += (nx * j + tx * jt) / this.m; wz += (nz * j + tz * jt) / this.m; r += ((ox * (nz * j + tz * jt) - oz * (nx * j + tx * jt)) / this.Iz) * 0.75; const imp = -vn; if (imp > 0.9) this.hit = Math.max(this.hit, imp); hitF = Math.max(hitF, c(Math.abs(vt) / 14, 0, 1)); this.contact = { x: this.x + ox, z: this.z + oz, n: [nx, nz], v: [wx, wz] };
    }
    vx = wx * fx + wz * fz; vy = wx * rx + wz * rz; r = c(r, -2.4, 2.4); this.vx = c(vx, -6, 42); this.vy = c(vy, -14, 14); this.r = r; this.loc = W.locate(this.x, this.z, this.loc.i); this.spin += (vx / this.R) * h; this.spinR = inp.hand ? this.spinR : this.spinR + (vx / this.R) * h; return hitF;
  }

  visual(dt) { // four wheel heights set the ground plane; the body rides on it with its own springs
    const W = this.W, f = [Math.sin(this.yaw), -Math.cos(this.yaw)], r = [-f[1], f[0]], P = [];
    const X0 = this.ax0; for (const [a, b] of [[X0, 1], [X0, -1], [-X0, 1], [-X0, -1]]) { const x = this.x + f[0] * a + r[0] * b * this.tr, z = this.z + f[1] * a + r[1] * b * this.tr, q = W.locate(x, z, this.loc.i); let y = W.height(q.i, q.f, q.d); const rough = CD.smooth(4.0, 4.7, Math.abs(q.d)); y += (Math.sin(q.s * 2.1 + b) * Math.sin(q.s * 0.73) * 0.007 + Math.sin(q.s * 5.3 + b * 2) * 0.003 + (Math.abs(q.d) > 3.75 && Math.abs(q.d) < 4.15 ? 0.03 : 0)) * (1 + rough * 4); P.push([x, y, z]); }
    const mid = (a, b) => CD.V.mul(CD.V.add(a, b), 0.5), F = mid(P[0], P[1]), B = mid(P[2], P[3]), Rr = mid(P[0], P[2]), Lr = mid(P[1], P[3]); const fw = CD.V.norm(CD.V.sub(F, B)), rt = CD.V.norm(CD.V.sub(Rr, Lr)); this.up = CD.V.norm(CD.V.cross(rt, fw)); this.fw = fw; this.rt = CD.V.norm(CD.V.cross(fw, this.up)); const y = (F[1] + B[1]) / 2;
    this.basePitch = Math.asin(fw[1]); this.baseRoll = -Math.asin(rt[1]); this.wheelsY = P.map((p) => p[1]); const vyRoad = (y - this.y) / Math.max(dt, 1e-3); this.y = y; const acc = (vyRoad - (this.vRoad || 0)) / Math.max(dt, 1e-3); this.vRoad = CD.damp(this.vRoad || 0, vyRoad, 20, dt);
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) { this.hv += (-CD.clamp(acc, -12, 12) * 0.55 - 95 * this.heave - 7.5 * this.hv) * h; this.heave = CD.clamp(this.heave + this.hv * h, -0.07, 0.07); this.pv += (68 * (this.ax * 0.0078 - this.pit) - 6.2 * this.pv) * h; this.pit += this.pv * h; this.rv += (62 * (-this.ay * 0.0125 - this.rol) - 5.6 * this.rv) * h; this.rol += this.rv * h; }
    if (this.hit > 0.9) { this.hv += this.hit * 0.03; this.rv += this.hit * 0.10 * (this.loc.d > 0 ? -1 : 1); this.pv -= this.hit * 0.03; }
  }

  matrices() {
    const M4 = CD.M4, V = CD.V, W = this.W, fw = this.fw || [Math.sin(this.yaw), 0, -Math.cos(this.yaw)], up = this.up, rt = this.rt || V.cross(fw, up); this.pos = [this.x, this.y, this.z];
    const base = M4.basis(rt, up, V.mul(fw, -1), this.pos), piv = [0, 0.45, 0], tilt = M4.mul(M4.axis([1, 0, 0], this.pit), M4.axis([0, 0, 1], this.rol)); tilt[12] = 0; tilt[13] = this.heave + piv[1] - M4.dir(tilt, piv)[1]; tilt[14] = -M4.dir(tilt, piv)[2]; tilt[12] = -M4.dir(tilt, piv)[0]; this.body = M4.mul(base, tilt); this.base = base;
    const X0 = this.ax0; this.wheels = [[X0, 1], [X0, -1], [-X0, 1], [-X0, -1]].map(([a, s], k) => { const y = this.rw + CD.clamp((this.wheelsY ? this.wheelsY[k] : this.y) - (this.y + fw[1] * a + rt[1] * s * this.tr), -0.06, 0.06); let m = M4.axis([1, 0, 0], (-(a > 0 ? this.spin : this.spinR) * this.R) / this.rw); if (s < 0) m = M4.mul(m, M4.axis([0, 1, 0], Math.PI)); if (a > 0) m = M4.mul(M4.axis([0, 1, 0], CD.clamp(-this.steer * 1.25, -0.75, 0.75)), m); m[12] = s * this.tr; m[13] = y; m[14] = -a; return M4.mul(base, m); });
    const sw = M4.mul(M4.axis([1, 0, 0], -0.42), M4.axis([0, 0, 1], -this.steer * 5)); sw[12] = -0.32; sw[13] = 1.12; sw[14] = -0.22; this.steerM = M4.mul(this.body, sw);
  }

  view() { // everything the renderer needs to know about the car
    const V = CD.V, W = this.W, L = this.loc, b = this.body, sun = W.M.sun, inv = new Float32Array(16); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) inv[j * 4 + i] = b[i * 4 + j]; const t = [b[12], b[13], b[14]]; for (let i = 0; i < 3; i++) inv[12 + i] = -(b[i * 4] * t[0] + b[i * 4 + 1] * t[1] + b[i * 4 + 2] * t[2]); inv[15] = 1;
    for (let zi = 0; zi < 4; zi++) for (let xi = 0; xi < 2; xi++) { const p = CD.M4.pt(b, [xi ? 0.8 : -0.8, 0.8, -2 + (zi * 4) / 3]), k = 0.8 / sun[1], x = p[0] - sun[0] * k, z = p[2] - sun[2] * k, q = W.locate(x, z, L.i); this.lit[zi * 2 + xi] = W.lit(q.s, q.d); }
    const f = [Math.sin(this.yaw), -Math.cos(this.yaw)]; return { pos: this.pos, body: b, wheels: this.wheels, steer: this.steerM, inv, lit: this.lit, lamp: this.lamp, tun: this.tun, pose2: [-f[1], f[0], -f[0], -f[1]] };
  }
};

CD.Camera = class {
  constructor(car) { this.car = car; this.mode = "chase"; this.fov = 0.95; this.look = [0, 0]; this.lookT = 0; this.shake = 0; this.t = 0; this.shot = null; this.snap(); }
  snap() { const c = this.car; this.eye = null; this.dir = c.yaw; this.vd = 0; this.shot = null; }
  aim(dx, dy) { this.look[0] = CD.clamp(this.look[0] + dx, -2.8, 2.8); this.look[1] = CD.clamp(this.look[1] + dy, -0.5, 0.75); this.lookT = 2.2; }
  update(dt, asp = 1.78) { // asp: width by height of the window. p goes smoothly from a wide window (0) to an upright phone (1), and a very wide one looks through a longer lens
    const p = CD.clamp((1.3 - asp) / 0.8, 0, 1), slim = asp > 1.9 ? Math.pow(1.9 / asp, 0.45) : 1, turned = this.asp !== undefined && Math.abs(this.asp / asp - 1) > 0.02; this.asp = asp;
    const V = CD.V, c = this.car, W = c.W, v = c.speed; this.t += dt; this.lookT -= dt; if (this.lookT < 0) { this.look[0] = CD.damp(this.look[0], 0, 2.5, dt); this.look[1] = CD.damp(this.look[1], 0, 2.5, dt); }
    this.shake = Math.max(CD.damp(this.shake, 0, 5, dt), c.hit * 0.05, c.scrape * 0.012); const sh = this.shake * 0.6, jit = [Math.sin(this.t * 61) * sh, Math.sin(this.t * 73 + 1) * sh, Math.sin(this.t * 67 + 2) * sh * 0.5]; const mode = this.mode; let eye, at, up = [0, 1, 0], fov, inside = false;
    if (mode === "cab") {
      inside = true; const b = c.body, look = this.look[0] - c.steer * 0.22, pt = 0.045 + this.look[1] * 0.7; eye = CD.M4.pt(b, [-0.24, 1.50, 0.60]); const d = CD.M4.dir(b, [Math.sin(-look) * -1, -pt, -Math.cos(look)]); at = V.add(eye, d); up = V.norm(V.mix([b[4], b[5], b[6]], [0, 1, 0], 0.35)); fov = CD.lerp(1.05, 1.36, p) * slim; eye = V.mad(eye, jit, 0.35);
    } else if (mode === "cinema") {
      const s = c.loc.s; if (!this.shot || Math.abs(((s - this.shot.s + W.len * 1.5) % W.len) - W.len / 2) > this.shot.span || this.t - this.shot.t > 11) this.shot = this.newShot(s); const S = this.shot; const mid = V.add(c.pos, [0, 0.75, 0]);
      if (S.kind === "side") { const a = c.yaw + S.a, r = S.r; eye = V.add(c.pos, [Math.sin(a) * r, S.h, -Math.cos(a) * r]); at = V.mad(mid, [Math.sin(c.yaw), 0, -Math.cos(c.yaw)], S.lead); }
      else { eye = V.add(S.p, [0, Math.sin(this.t * 0.4) * 0.05, 0]); at = this.eye2 ? V.mix(this.eye2, mid, 1 - Math.exp(-6 * dt)) : mid; this.eye2 = at; }
      fov = S.fov * (1 + 0.35 * p) * slim;
    } else {
      const far = mode === "far", dist = ((far ? 13.5 : 7.4) + v * 0.05) * (1 + 0.3 * p), hgt = (far ? 9.2 : 3.5) * (1 + 0.35 * p), vel = c.vx > 1.5 ? Math.atan2(c.vy, Math.max(c.vx, 4)) * 0.55 : 0; this.dir += CD.clamp(Math.atan2(Math.sin(c.yaw + vel - this.dir), Math.cos(c.yaw + vel - this.dir)), -1.2, 1.2) * (1 - Math.exp(-dt * (3.6 + v * 0.05)));
      const a = this.dir + this.look[0], el = this.look[1] + CD.clamp(c.basePitch, -0.2, 0.2) * -0.6, ch = Math.cos(el); eye = [c.x - Math.sin(a) * dist * ch, c.y + hgt + Math.sin(el) * dist, c.z + Math.cos(a) * dist * ch];
      const q = W.locate(eye[0], eye[2], c.loc.i), wide = q.tun ? 4.6 : far ? 8 : 6.6, dd = CD.clamp(q.d, -wide, wide); if (dd !== q.d) { eye[0] = q.x + q.nx * dd; eye[2] = q.z + q.nz * dd; } let gy = Math.max(W.height(q.i, q.f, CD.clamp(dd, -5.7, 5.7)), Math.abs(dd) > 5.6 && !q.tun ? W.ground(eye[0], eye[2]) : -99); this.ey = this.ey === undefined || !this.eye ? eye[1] : CD.damp(this.ey, eye[1], 9, dt); eye[1] = Math.max(this.ey, gy + 1.3);
      this.low = CD.damp(this.low || 0, q.tun || c.loc.tun || W.pose(c.loc.s + 16 * c.facing, 0).tun ? 1 : 0, 5, dt); if (this.low > 0.01) eye[1] = CD.lerp(eye[1], Math.min(eye[1], W.height(q.i, q.f, dd) + 4.7), this.low);
      const ahead = (far ? 4.5 : 4.2) + v * 0.12; at = [c.x + Math.sin(a) * ahead, c.y + (far ? 0.4 : 1.25) + Math.sin(c.basePitch) * 2.6 - this.look[1] * 1.5, c.z - Math.cos(a) * ahead]; fov = (CD.lerp(0.84, 1.20, p) + CD.clamp(v / 40, 0, 1) * 0.16) * slim; up = V.norm([-Math.cos(a) * c.rol * 0.35, 1, -Math.sin(a) * c.rol * 0.35]); eye = V.add(eye, jit);
    }
    this.eye = eye; this.fov = this.mode === this.pm && !turned ? CD.damp(this.fov, fov, 5, dt) : fov; this.pm = this.mode; return { eye, at, up, fov: this.fov, inside, still: this.mode === "cinema" };
  }
  newShot(s) {
    const W = this.car.W, k = (this.k = (this.k || 0) + 1), r = (a, b) => a + (b - a) * ((Math.sin(k * 127.1 + s) * 43758.5) % 1 + 1) % 1; this.eye2 = null; const ahead = 45 * this.car.facing, base = { s: (s + ahead + W.len) % W.len, t: this.t };
    if (k % 3 === 0) return { ...base, s, span: 1e9, kind: "side", a: k % 2 ? 2.5 : -2.4, r: 7.4, h: 2.6, lead: 0.6, fov: 0.78 };
    const q = W.pose(s + ahead, 0), sea = k % 3 === 1; const d = q.tun ? 4 : sea ? 6.6 : -6.6, x = q.x + q.nx * d, z = q.z + q.nz * d, y = Math.max(q.py, q.tun ? -99 : W.ground(x, z)) + (sea ? 5.2 : 1.7 + r(0, 0.8)); return { ...base, span: 62, kind: "fixed", p: [x, y, z], fov: sea ? 0.62 : 0.66 };
  }
};
