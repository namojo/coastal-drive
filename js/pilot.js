// The automatic driver. It only drives while the player has switched it on: keeps to the right-hand lane whichever way the car points, follows slower cars at a distance (it does not overtake), waits for or goes round a car that stands in the way.
"use strict";
CD.Pilot = class {
  constructor(W, car, traffic) { this.W = W; this.car = car; this.T = traffic; this.on = false; this.reset(); }
  reset() { this.still = 0; this.back = 0; this.wait = 0; this.pass = null; this.d = null; }
  set(v) { this.on = v; this.reset(); }
  read(dt) {
    const W = this.W, c = this.car, L = c.loc, f = c.facing, v = c.vx, T = this.T, c01 = CD.clamp, home = 1.92 * f, gapTo = (o) => T.wrap(o.s - L.s) * f; let lane = home, want = 15.5;
    // bends ahead
    let k = 0; for (let d = 4; d < 14 + v * 2.4; d += 5) k = Math.max(k, Math.abs(W.pose(L.s + f * d, 0).curv)); want = Math.min(want, Math.sqrt(4.0 / Math.max(k, 0.004)));
    // the way past a car that stands in the lane
    if (this.pass) { const g = gapTo(this.pass.o); this.pass.t += dt; if (!T.list.includes(this.pass.o) || g < -(this.pass.o.hl + 4.5) || this.pass.t > 16) this.pass = null; else { lane = this.pass.d; want = Math.min(want, Math.abs(L.d - lane) > 0.5 && g > 0 ? 2.6 : 5); } }
    let held = false; for (const o of T.list) {
      const g = gapTo(o), gap = g - o.hl - 1.85; if (g < -1 || gap > 90 || (this.pass && this.pass.o === o)) continue; const ov = o.state === "lane" ? o.v * o.dir * f : (o.vx * W.pose(o.s, 0).nz - o.vz * W.pose(o.s, 0).nx) * f, side = Math.min(Math.abs(o.d - lane), Math.abs(o.d - L.d)), a = o.yaw - Math.atan2(L.nz, L.nx), broad = o.state === "lane" ? o.hw : Math.abs(Math.sin(a)) * o.hl + Math.abs(Math.cos(a)) * o.hw, dead = Math.abs(ov) < 0.6 && o.v < 0.6, room = broad + 0.86 + 0.3;
      if (ov < -1.5) { if (Math.abs(o.d - lane) < room + 0.25 && gap / Math.max(3, v - ov) < 4) { lane = c01(o.d + (o.d * f > 2.6 ? -1 : 1) * f * (room + 0.35), -3.9, 3.9); want = Math.min(want, 4.5); } continue; } // someone on our side: move to the edge and slow down
      if (side > room) continue; want = Math.min(want, gap < 2.5 ? Math.max(0, ov - 1) : Math.sqrt(2 * 2.6 * Math.max(0, gap - (dead ? 8.5 : 3.6))) + Math.max(0, ov)); if (gap < 15 && dead) { held = o; held.broad = broad; }
    }
    if (held && v < 1.5) { this.wait += dt; const clear = !T.list.some((o) => o !== held && Math.abs(o.d - (held.d * f > 0 ? -home : home)) < 2 && gapTo(o) > -9 && gapTo(o) < 85); if (this.wait > 2 && clear) { const w = held.broad + 1.25, near = held.d + f * w, over = held.d - f * w; this.pass = { o: held, d: Math.abs(near) < 4.25 ? near : c01(over, -4.25, 4.25), t: 0 }; this.wait = 0; } } else if (!held) this.wait = 0;
    // never move sideways into a car that is alongside
    for (const o of T.list) { const g = gapTo(o), r = o.hl + 1.85 + 1.3; if (Math.abs(g) > r || Math.abs(o.d - L.d) < 1.75 || (o.d - L.d) * (lane - L.d) <= 0 || Math.abs(o.d - lane) > 2) continue; lane = o.d + Math.sign(L.d - o.d) * Math.max(2.3, Math.min(3.9, Math.abs(L.d - o.d))); want = g > -2 ? Math.min(want, Math.max(0, o.v * (o.dir === f ? 1 : 0) - 3.5)) : Math.max(want, Math.min(15, o.v + 3)); }
    // steer for a point ahead, change sides smoothly
    this.d = this.d === null ? L.d : this.d + c01(lane - this.d, -2.6 * dt, 2.6 * dt); const e = Math.sin(c.yaw) * L.nz + Math.cos(c.yaw) * L.nx, look = 4.5 + Math.max(v, 0) * 0.62, p = W.pose(L.s + f * look, this.d), dx = p.px - c.x, dz = p.pz - c.z, lat = dx * Math.cos(c.yaw) + dz * Math.sin(c.yaw), D = Math.hypot(dx, dz); let steer = c01(Math.atan((2 * 2.34 * lat) / (D * D)) / c.lockAt(Math.abs(v)), -1, 1); if (e * f < 0.75) want = Math.min(want, 3.2);
    // nose against the rail: back off with the wheels the other way
    this.still = v < 0.25 && want > 1.5 ? this.still + dt : 0; if (this.back > 0 || this.still > 1.4) { if (this.back <= 0) { this.back = 1.7; this.still = 0; } this.back -= dt; const behind = T.list.some((o) => gapTo(o) < 0 && gapTo(o) > -(o.hl + 5) && Math.abs(o.d - L.d) < 2); return { steer: -steer, gas: 0, brake: this.back > 1.5 || behind ? 0 : 0.8, hand: 0, raw: true }; }
    const q = want - v; return { steer, gas: want < 0.3 ? 0 : c01(q * 0.5 + 0.2, 0, 0.85), brake: want < 0.3 ? (v > 0.05 ? 0.7 : 0) : c01(-q * 0.4 - 0.2, 0, 1), hand: 0, raw: true };
  }
};
