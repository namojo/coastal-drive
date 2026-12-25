// Input and the instruments on screen.
"use strict";
CD.Input = class {
  constructor(on) {
    this.k = {}; this.tSteer = 0; this.tGas = 0; this.tBrake = 0; this.s = 0; const T = window, $ = (i) => document.getElementById(i); this.on = on;
    const map = { ArrowLeft: "l", KeyA: "l", ArrowRight: "r", KeyD: "r", ArrowUp: "g", KeyW: "g", ArrowDown: "b", KeyS: "b", Space: "h" }, act = { KeyC: "cam", KeyP: "auto", KeyR: "reset", KeyM: "sound", KeyF: "full", KeyL: "lamp", Escape: "menu", Enter: "enter" };
    T.addEventListener("keydown", (e) => { if (e.target && /SELECT|INPUT/.test(e.target.tagName)) return; if (map[e.code]) { this.k[map[e.code]] = 1; if (!(e.target && e.target.tagName === "BUTTON" && e.code === "Space")) e.preventDefault(); this.touched(false); } if (e.repeat) return; if (e.code === "KeyH") on("horn1"); if (act[e.code]) on(act[e.code], e); });
    T.addEventListener("keyup", (e) => { if (map[e.code]) this.k[map[e.code]] = 0; if (e.code === "KeyH") on("horn0"); }); T.addEventListener("blur", () => { this.k = {}; this.tGas = this.tBrake = 0; this.side(0); on("horn0"); });
    // pedals: each keeps its own pointer, so both thumbs work at once
    for (const [id, key] of [["pGas", "tGas"], ["pBrake", "tBrake"]]) { const el = $(id), set = (v) => (e) => { this[key] = v; el.classList.toggle("on", !!v); if (e) { e.preventDefault(); if (v && el.setPointerCapture) try { el.setPointerCapture(e.pointerId); } catch (x) {} } if (v) this.touched(true); }; el.addEventListener("pointerdown", set(1)); for (const n of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(n, set(0)); el.addEventListener("contextmenu", (e) => e.preventDefault()); }
    // left and right: one pad around both arrows, so a thumb can slide from one to the other without lifting
    this.btn = [$("pLeft"), $("pRight")]; const pad = $("steer"), mid = () => { const a = this.btn[0].getBoundingClientRect(), b = this.btn[1].getBoundingClientRect(); return (a.right + b.left) / 2; }; let id = null;
    pad.addEventListener("pointerdown", (e) => { id = e.pointerId; if (pad.setPointerCapture) try { pad.setPointerCapture(id); } catch (x) {} this.touched(true); this.side(e.clientX < mid() ? -1 : 1); if (e.cancelable) e.preventDefault(); });
    pad.addEventListener("pointermove", (e) => { if (e.pointerId === id) this.side(e.clientX < mid() ? -1 : 1); }); const off = (e) => { if (e.pointerId === id) { id = null; this.side(0); } }; for (const n of ["pointerup", "pointercancel", "lostpointercapture"]) pad.addEventListener(n, off); pad.addEventListener("contextmenu", (e) => e.preventDefault());
    // dragging the picture looks around
    this.view = $("view"); this.ptr = {}; this.view.addEventListener("pointerdown", (e) => { if (this.view.setPointerCapture) try { this.view.setPointerCapture(e.pointerId); } catch (x) {} this.ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; if (e.pointerType !== "mouse") this.touched(true); if (e.cancelable) e.preventDefault(); });
    this.view.addEventListener("pointermove", (e) => { const p = this.ptr[e.pointerId]; if (!p) return; on("look", [(e.clientX - p.x) * 0.006, (e.clientY - p.y) * 0.004]); p.x = e.clientX; p.y = e.clientY; }); for (const n of ["pointerup", "pointercancel"]) this.view.addEventListener(n, (e) => delete this.ptr[e.pointerId]); this.view.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  side(v) { if (v === this.tSteer) return; this.tSteer = v; this.btn[0].classList.toggle("on", v < 0); this.btn[1].classList.toggle("on", v > 0); }
  touched(v) { if (this.isTouch !== v) { this.isTouch = v; document.body.classList.toggle("touch", v); this.on("layout"); } }
  read(dt) {
    const k = this.k, t = CD.clamp((k.r ? 1 : 0) - (k.l ? 1 : 0) + this.tSteer, -1, 1); this.s = CD.clamp(t ? this.s + (t - this.s) * (1 - Math.exp(-(t * this.s < 0 ? 10 : 5.2) * dt)) : CD.damp(this.s, 0, 12, dt), -1, 1);
    return { steer: this.s, gas: Math.max(k.g || 0, this.tGas), brake: Math.max(k.b || 0, this.tBrake), hand: k.h || 0, any: t || k.g || k.b || this.tGas || this.tBrake };
  }
};

// map colours of the eight landscapes
CD.ZONE = ["#ffe08a", "#aab0c8", "#e8dccb", "#ff9ec4", "#8edb5c", "#ff8a3c", "#ffffff", "#e0663c"];
CD.Hud = class {
  constructor(W, seen = {}) { this.W = W; this.seen = seen; const $ = (this.$ = (i) => document.getElementById(i)); this.map = $("map"); this.kmh = $("kmh"); this.sayEl = $("say"); this.queue = []; this.idle = 0; this.fit(true); this.chart(); }

  /** Puts everything where CD.place() says, as soon as the window has another size. */
  fit(force) {
    const E = document.documentElement, w = window.innerWidth || E.clientWidth, h = window.innerHeight || E.clientHeight, touch = this.touchNow(), key = [w, h, touch, window.devicePixelRatio].join(); if (!w || !h || (key === this.key && !force)) return false; this.key = key;
    const c = getComputedStyle(this.$("safe")), n = (k) => parseFloat(c[k]) || 0, P = (this.P = CD.place(w, h, touch, [n("paddingTop"), n("paddingRight"), n("paddingBottom"), n("paddingLeft")])), B = document.body, px = (v) => v + "px";
    E.style.setProperty("--w", px(w)); E.style.setProperty("--h", px(h)); E.style.fontSize = px(Math.round(150 * P.s) / 10); B.classList.toggle("short", P.short); B.classList.toggle("narrow", P.narrow); B.classList.toggle("low", P.low);
    for (const id in P.box) { const e = this.$(id).style, b = P.box[id], o = id === "pLeft" || id === "pRight" ? P.box.steer : [0, 0]; e.left = px(b[0] - o[0]); e.top = px(b[1] - o[1]); e.width = px(b[2]); e.height = px(b[3]); }
    const [T, R, D, L] = P.safe; this.$("title").style.padding = [T, R + 4, D + (P.short ? 2 : 16), L + 4].map(px).join(" "); for (const id of ["menu", "over"]) this.$(id).style.padding = [T, R, D, L].map(px).join(" "); return true;
  }
  chart() { // a 132-dot map, drawn dot by dot and scaled up by the page
    const W = this.W, S = (this.S = 132), M = W.M.world; this.map.width = this.map.height = S; const b = (this.base = document.createElement("canvas")); b.width = b.height = S; const x = b.getContext("2d"), P = (this.mp = (i) => [Math.round((W.R(i, 0) / M + 0.5) * S), Math.round((W.R(i, 2) / M + 0.5) * S)]);
    if (W.H) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const q = Math.floor((j + 0.5) / S * M) * M + Math.floor((i + 0.5) / S * M); if (W.H[q] >= W.M.y0 * W.M.hq) { x.fillStyle = "#23304fb0"; x.fillRect(i, j, 1, 1); } }
    for (const [w, c] of [[6, "#23304f"], [4, null]]) for (let i = 0; i < W.n; i += 2) { const [a, d] = P(i); x.fillStyle = c || CD.ZONE[W.R(i, 10)]; x.fillRect(a - w / 2, d - w / 2, w, w); } this.last = "";
  }
  touchNow() { return document.body.classList.contains("touch"); }

  /** What the brake pedal does right now is written on it. The gas pedal blinks while the car waits for its first push. */
  pedal(car, ask) { const back = (car.canBack || car.back) && car.vx < 0.5, t = back ? "후진" : "브레이크"; if (t !== this.pt) { this.pt = t; const e = this.$("pBrake"); e.textContent = t; e.classList.toggle("back", back); } if (ask !== this.ask) { this.ask = ask; this.$("pGas").classList.toggle("ask", ask); } }

  /** The next letter box, the clock and the score, small and beside the map. */
  job(G, car, fresh) {
    const $ = this.$, set = (i, t) => { const e = $(i); if (e.textContent !== t) e.textContent = t; }, on = G.mode === "round"; if (fresh) { $("job").hidden = !on; $("score").hidden = !on; this.arrow = this.hp = this.pts = null; this.queue = []; this.hush(); this.hintKey = null; this.hinted = {}; $("score").className = ""; }
    this.hint(G.hint(car, this.touchNow(), document.body.classList.contains("auto"))); if (!on || !G.to) return;
    const a = G.ahead === undefined ? G.to.len : G.ahead, m = Math.abs(a), here = G.inside, dir = here ? "here" : a < -4 ? "back" : "on"; if (dir !== this.arrow) { this.arrow = dir; $("jArrow").className = dir; } set("jDist", here ? "여기" : `${m < 100 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10}m`);
    const t = Math.max(0, Math.ceil(G.time)); set("jTime", `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`); $("job").classList.toggle("low", t <= 10); set("sDone", G.wrong ? "2배" : `${Math.min(G.done + 1, G.total)}/${G.total}`); if (G.hearts !== this.hp) { this.hp = G.hearts; $("sHearts").querySelectorAll("i").forEach((e, i) => e.classList.toggle("on", i < G.hearts)); }
    if (G.score !== this.pts) { set("sNum", `${G.score}점`); if (this.pts !== null && G.score > this.pts) this.flash("sNum", "up", 260); this.pts = G.score; }
  }
  flash(id, c, ms) { const e = this.$(id); e.classList.add(c); clearTimeout(this[id + c]); this[id + c] = setTimeout(() => e.classList.remove(c), ms); }
  wrong(v) { this.$("score").classList.toggle("wrong", !!v); }
  hurt() { this.flash("score", "hurt", 900); }

  /** One line of news at a time, short, along the top edge, gone after a moment. */
  say(text, ms = 1600, now = false) { if (now) this.queue = []; this.queue.push([text, ms]); if (now || !this.tt) this.next(); }
  next() { clearTimeout(this.tt); this.tt = 0; const e = this.sayEl, q = this.queue.shift(); if (!q) return e.classList.remove("on"); e.firstElementChild.textContent = q[0]; e.classList.add("on"); this.tt = setTimeout(() => { e.classList.remove("on"); this.tt = setTimeout(() => this.next(), 300); }, q[1]); }
  hush() { clearTimeout(this.tt); this.tt = 0; this.sayEl.classList.remove("on"); }
  /** A hint waits until no other news is up, stays a moment, and is not repeated once it has been learnt. */
  hint(h) {
    const [key, text] = h || [null, ""]; if (key !== this.hintKey) { this.hintKey = key; this.hintDue = !!key; } if (!this.hintDue || this.tt) return; const now = performance.now(), many = { gas: 6, steer: 2, go: 1, near: 2, in: 2, past: 99, behind: 99, stuck: 99 }[key], n = +(this.seen.get ? this.seen.get("hint." + key, 0) : 0);
    this.hintDue = false; if (n >= many || now - (this.hinted[key] || -1e9) < 15000) return; this.hinted[key] = now; if (many < 99 && this.seen.set) this.seen.set("hint." + key, n + 1); this.say(text, 2600);
  }

  draw(car, G) {
    const v = Math.round(car.speed * 3.6), [a, b] = this.mp(car.loc.i), hd = car.facing, bl = Math.floor(performance.now() / 350) % 2, to = G && G.mode === "round" && G.to ? this.mp(Math.round(G.to.s / this.W.ds)) : null, key = a + "," + b + hd + (to ? bl + "," + to : ""); if (v !== this.v) { this.v = v; this.kmh.textContent = v; }
    if (key !== this.last) { this.last = key; const m = this.map.getContext("2d"); m.clearRect(0, 0, this.S, this.S); m.drawImage(this.base, 0, 0); m.fillStyle = "#23304f"; for (const [c, r] of [["#23304f", 8], ["#fff8e8", 6.5], ["#e8443c", 4.6]]) { m.fillStyle = c; for (let y = -8; y < 8; y++) { const w = Math.floor(Math.sqrt(Math.max(0, r * r - (y + 0.5) * (y + 0.5)))); if (w) m.fillRect(a - w, b + y, w * 2, 1); } }
      if (to) { m.fillStyle = "#23304f"; m.fillRect(to[0] - 5, to[1] - 5, 10, 10); m.fillStyle = bl ? "#ff5a3c" : "#ffd640"; m.fillRect(to[0] - 4, to[1] - 4, 8, 8); } }
  }
};
