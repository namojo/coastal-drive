// One round of the delivery game: five letter boxes against the clock, stars on the road, points for daring, hearts for the parcel.
"use strict";
CD.Game = class {
  constructor(W, names, on) { this.W = W; this.names = names; this.on = on; this.mode = null; this.stage = "off"; this.score = 0; this.best = 0; this.round = 0; this.seed = 11; this.taken = new Set(); this.cache = {}; }
  wrap(d) { const L = this.W.len; return ((d % L) + L * 1.5) % L - L / 2; }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  /** mode "round": five deliveries. mode "free": just the road, the stars and the other cars. */
  start(mode, s, dir) {
    this.mode = mode; this.stage = mode === "round" ? "ready" : "free"; this.round++; this.seed = 1 + ((this.round * 7919 + Math.floor(Math.random() * 1e6)) % 2147483000); this.seed0 = this.seed % 997; this.taken.clear(); this.cache = {}; this.score = 0; this.done = 0; this.stars = 0; this.close = 0; this.crash = 0; this.wrongM = 0; this.kept = 0; this.best0 = this.best; this.time = 0; this.used = 0; this.cool = 0; this.hold = 0; this.moved = 0; this.steered = 0; this.stuck = 0; this.helped = false; this.wrong = false; this.wr = 0; this.warned = 99; this.late = 0; this.to = null; this.plan = [[1, 330], [1, 520], [-1, 380], [1, 560], [-1, 400]]; this.total = this.plan.length;
    if (mode === "round") { this.next(s, dir); this.time += 25; }
  }
  /** Seconds a beginner spends on the road from s over len metres in direction n: slower wherever the road bends, a little slower uphill. */
  road(s, n, len) {
    const W = this.W, h = 6; let t = 0, y = W.pose(s, 0).py; for (let q = 0; q < len; q += h) { let k = 0; for (const e of [-6, 0, 8, 16]) k = Math.max(k, Math.abs(W.pose(s + n * (q + e), 0).curv)); const y1 = W.pose(s + n * (q + h), 0).py, v = Math.min(10.5, Math.sqrt(2.6 / Math.max(k, 0.002))) * (1 - CD.clamp((y1 - y) / h, 0, 0.12)); y = y1; t += Math.min(h, len - q) / v; }
    return t;
  }
  next(s, dir) {
    const W = this.W, [way, d0] = this.plan[this.done], dist = d0 * (0.88 + 0.24 * this.rnd()), n = way * dir; let q = s + n * dist; for (let k = 0; k < 60; k++) { let ok = true; for (const e of [-26, -12, 0, 12, 26]) { const p = W.pose(q + e, 0); if (p.tun || p.bridge) ok = false; } if (ok) break; q += n * 12; }
    const S = ((q % W.len) + W.len) % W.len, p = W.pose(S, 0), side = n; // the box stands on the right for someone who arrives the short way
    this.to = { s: S, side, zone: p.bio, name: this.names[p.bio], len: Math.abs(this.wrap(S - s)) }; this.hearts = 3; this.hold = 0; this.passed = false; this.inside = false; this.ahead = way * this.to.len; this.time += this.road(s, n, this.to.len) * 1.2 + 18 + (way < 0 ? 26 : 0); /* stopping and reading, and turning the car round when the box lies behind, with a try or two that goes wrong */ this.on("target", this.to);
  }

  // ---- stars: patterns of five, worked out from the place alone
  chunk(k) {
    const W = this.W, N = Math.floor(W.len / 62), i = ((k % N) + N) % N; if (this.cache[i]) return this.cache[i]; const h = (q) => { const x = Math.sin((i + 1) * 91.7 + q * 47.3 + this.round * 13.1 + (this.seed0 || 0)) * 43758.5453; return x - Math.floor(x); }, L = W.len / N, r = h(1), out = [];
    if (r < 0.80) for (let j = 0; j < 5; j++) { const s = (i + 0.2 + j * 0.105) * L, d = r < 0.30 ? 1.95 : r < 0.60 ? -1.95 : Math.cos((j / 4) * Math.PI) * 1.95 * (h(2) > 0.5 ? 1 : -1), p = W.pose(s, d); out.push({ id: i * 8 + j, s, d, x: p.px, y: p.py + 0.35, z: p.pz, ph: h(j + 3) }); }
    return (this.cache[i] = out);
  }
  near(s, a, b, f) { const L = this.W.len / Math.floor(this.W.len / 62); for (let k = Math.floor((s + a) / L); k <= Math.floor((s + b) / L); k++) for (const q of this.chunk(k)) if (!this.taken.has(q.id)) f(q); }

  add(points, why) { const n = points * (this.wrong ? 2 : 1); if (this.mode === "round") this.score += n; this.on("points", { n, why, wrong: this.wrong }); return n; }
  hurt(v) { if (this.cool > 0) return; this.cool = 1.4; this.crash++; if (this.mode === "round" && this.hearts > 0) { this.hearts--; this.on("hurt", this.hearts); } }

  /** Called every frame while driving. */
  update(dt, car, inp, events, auto = false) {
    const W = this.W, L = car.loc, v = car.speed, face = car.facing, al = car.along; if (this.stage === "off" || this.stage === "over") return; this.cool = Math.max(0, this.cool - dt); this.moved += v * dt; if (Math.abs(inp.steer) > 0.3 && v > 2) this.steered += dt;
    if (auto && this.mode === "round") { // the automatic driver may take a turn, but it neither scores nor uses up the clock
      this.helped = true; this.ahead = this.wrap(this.to.s - L.s) * face; this.inside = false; this.hold = 0; this.stuck = 0; this.wr = 0; if (this.wrong) { this.wrong = false; this.on("wrong", false); } return;
    } if (auto) this.stuck = 0;
    // on the oncoming side of the road
    const wr = Math.abs(al) > 5 && L.d * Math.sign(al) < -0.55; this.wr = CD.clamp(this.wr + (wr ? dt : -dt * 2), 0, 0.5); const w0 = this.wrong; if (this.wr >= 0.4) this.wrong = true; else if (this.wr <= 0.05) this.wrong = false; if (this.wrong !== w0) this.on("wrong", this.wrong); if (this.wrong) { this.wrongM += Math.abs(al) * dt; if (this.wrongM >= 100) { this.wrongM -= 100; this.add(20, "역주행 100m"); } }
    this.near(L.s, -6, 6, (q) => { const ds = this.wrap(q.s - L.s); if (Math.abs(ds) < 1.9 + v * dt && Math.abs(q.d - L.d) < 1.45) { this.taken.add(q.id); this.stars++; this.add(10, "star"); } });
    for (const e of events) { if (e.t === "crash" && e.v > 2.2) this.hurt(e.v); if (e.t === "close" && this.cool <= 0 && v > 6) { this.close++; this.add(e.oncoming ? 40 : 20, e.oncoming ? "아슬아슬!" : "추월!"); } }
    if (car.hit > 5 && !events.some((e) => e.t === "crash")) this.hurt(car.hit);
    this.stuck = inp.gas > 0.5 && v < 0.6 ? this.stuck + dt : Math.max(0, this.stuck - dt * (v > 2 ? 4 : 0.3));
    if (this.mode === "free") return;
    if (this.stage === "ready") { if (v > 0.5) { this.stage = "run"; this.on("run"); } } // the clock waits for the first push on the pedal
    if (this.stage !== "run") return; this.time -= dt; this.used += dt; const sec = Math.ceil(this.time); if (sec <= 10 && sec < this.warned && sec > 0) this.on("tick", sec); this.warned = sec > 10 ? 99 : sec;
    const T = this.to, g = this.wrap(T.s - L.s), ahead = g * face; if (Math.abs(g) < 7.2 && Math.abs(L.d) < 5.2) { if (v < 0.9) this.hold += dt; else this.hold = Math.max(0, this.hold - dt * 2); this.inside = true; if (v > 4) this.passed = true; } else { this.hold = 0; this.inside = false; } this.ahead = ahead;
    if (this.hold > 0.4) {
      this.done++; this.kept += this.hearts; const n = 100 + this.hearts * 20; const w = this.wrong; this.wrong = false; this.add(n, "delivered"); this.wrong = w; this.on("delivered", { n, left: this.total - this.done, hearts: this.hearts });
      if (this.done >= this.total) return this.finish(true); this.next(T.s, face); return;
    }
    if (this.time <= 0) { this.late = this.inside && v < 9 ? (this.late || 0) + dt : 9; this.time = 0; if (this.late > 5) this.finish(false); } else this.late = 0; // whoever is already on the square may finish stopping
  }
  finish(all) { this.stage = "over"; this.left = all ? Math.floor(this.time) : 0; this.score += this.left * 5; const s = this.score; this.medal = !all ? 0 : s >= 2700 ? 3 : s >= 2300 ? 2 : 1; this.record = !this.helped && s > this.best && s > 0; if (this.record) this.best = s; this.on("over", { all }); }

  /** What to do now, as [name, one short line]. Keys for a keyboard, buttons for touch. */
  hint(car, touch, auto = false) {
    if (auto || this.stage === "off" || this.stage === "over") return null; const a = this.ahead; if (this.stuck > 1.1) return ["stuck", touch ? "브레이크를 눌러 뒤로 가세요" : "아래 방향키로 뒤로 가세요"];
    if (this.moved < 12) return ["gas", touch ? "액셀을 누르면 달려요" : "위 방향키를 누르면 달려요"]; if (this.steered < 0.25 && this.moved < 160) return ["steer", touch ? "화살표로 방향을 꺾어요" : "왼쪽·오른쪽 방향키로 꺾어요"]; if (this.mode === "free") return null;
    if (this.inside) return ["in", "노란 칸 안에 멈추세요"]; if (a < -4) return a > -45 && this.passed ? ["past", "지나쳤어요. 뒤로 가세요"] : ["behind", "뒤쪽이에요. 천천히 유턴하세요"]; if (a < 110) return ["near", "곧 도착해요. 속도를 줄이세요"]; return this.done === 0 ? ["go", "별을 모으며 우체통까지 가세요"] : null;
  }

  /** Models and marks on the road for the renderer. */
  props(cam, time, car) {
    const W = this.W, out = { star: [], mark: [], box: [] }, s = car.loc.s; if (this.stage === "off") return out;
    this.near(s, -170, 170, (q) => { if (out.star.length < 60 && Math.abs(q.x - cam[0]) + Math.abs(q.z - cam[2]) < 230) out.star.push([q.x, q.y + 0.08 * Math.sin(time * 3 + q.ph * 6), q.z, time * 2.4 + q.ph * 6.28, 0.85]); });
    if (this.to && this.stage !== "over") { const T = this.to, p = W.pose(T.s, 0), a = Math.atan2(cam[0] - p.px, cam[2] - p.pz), far = Math.hypot(cam[0] - p.px, cam[2] - p.pz); out.mark.push([p.px, p.py + 4.4 + 0.35 * Math.abs(Math.sin(time * 2.6)) + CD.clamp((far - 60) / 60, 0, 3), p.pz, a, CD.clamp(0.75 + far / 160, 0.75, 2.5)]); const b = W.pose(T.s, T.side * 5.75); out.box.push([b.px, b.py + 0.02, b.pz, Math.atan2(-b.nx * T.side, -b.nz * T.side), 1]); }
    return out;
  }
};
