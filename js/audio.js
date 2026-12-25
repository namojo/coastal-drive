// All sound is made here with WebAudio: loops are synthesised once at start, then steered by the car every frame.
"use strict";
// The loops are made as plain sample arrays at 32 kHz, in small steps, while the title is on screen,
// so that the first tap does not have to wait for them.
CD.SR = 32000;
CD.makeLoops = async (pause = () => new Promise((r) => setTimeout(r, 12))) => {
  const rate = CD.SR, rng = (() => { let s = 1234567; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })(), L = { bands: [] };
  const seamless = (d, fade) => { const n = d.length; for (let i = 0; i < fade; i++) { const t = i / fade; d[i] = d[i] * Math.sqrt(t) + d[n - fade + i] * Math.sqrt(1 - t); } return d.slice(0, n - fade); };
  // Engine: an air-cooled flat four. Each band is a loop of whole engine cycles; body resonances stay put while the pulses move.
  for (const rpm of [950, 1900, 3100, 4500]) {
    const cycles = Math.max(6, Math.round(rpm / 160)), n = Math.floor(((cycles * 120) / rpm) * rate), d = new Float32Array(n), amp = [1, 0.78, 0.93, 0.70], res = [[78, 9, 0.9], [148, 15, 0.55], [262, 20, 0.50], [505, 34, 0.34], [980, 60, 0.16]], add = (i, v) => { d[((i % n) + n) % n] += v; }, per = n / (cycles * 4), m = Math.min(n, Math.floor(rate * 0.085));
    const pulse = new Float32Array(m); for (const [f, q, g] of res) for (let i = 0; i < m; i++) { const t = i / rate; pulse[i] += Math.sin(2 * Math.PI * f * t * (1 + 0.10 * Math.exp(-t * 60))) * Math.exp(-t * q * 2.6) * g; }
    for (let k = 0; k < cycles * 4; k++) {
      const a = amp[k % 4] * (0.90 + 0.2 * rng()), t0 = Math.floor((k + (k % 2 ? 0.035 : 0) + (rng() - 0.5) * 0.03) * per); let lp = 0;
      for (let i = 0; i < m; i++) { lp += ((rng() * 2 - 1) - lp) * 0.42; add(t0 + i, (pulse[i] + lp * Math.exp((-i / rate) * 110) * 0.85) * a * Math.min(1, i / 10) * 0.36); }
      for (const o of [0.31, 0.66]) { const t1 = Math.floor((k + o + (rng() - 0.5) * 0.05) * per); for (let i = 0; i < rate * 0.004; i++) add(t1 + i, (rng() * 2 - 1) * Math.exp(-i / (rate * 0.0007)) * 0.05); } // tappets
    }
    // cooling fan: a whir locked to the crank, plus moving air
    let lp = 0, lp2 = 0, pk = 0; for (let i = 0; i < n; i++) { const p = (i / n) * 4 * Math.PI * cycles; lp += ((rng() * 2 - 1) - lp) * 0.35; lp2 += (lp - lp2) * 0.07; d[i] += (Math.sin(p * 9) * 0.020 + Math.sin(p * 18 + 1) * 0.012) * (rpm / 3000) + (lp - lp2) * 0.10 * Math.min(1.3, rpm / 3000); pk = Math.max(pk, Math.abs(d[i])); }
    for (let i = 0; i < n; i++) d[i] *= 0.7 / pk; L.bands.push({ rpm, d }); await pause();
  }
  L.white = Float32Array.from({ length: Math.floor(3.1 * rate) }, () => rng() * 2 - 1); await pause();
  const pk = new Float32Array(Math.floor(6.5 * rate)); let a = 0, b = 0, e = 0; for (let i = 0; i < pk.length; i++) { const w = rng() * 2 - 1; a = 0.996 * a + 0.035 * w; b = 0.978 * b + 0.036 * w; e = 0.93 * e + 0.055 * w; pk[i] = (a + b + e + w * 0.05) * 1.5; } L.pink = seamless(pk, Math.floor(rate * 0.4)); await pause(); return L;
};
CD.Sound = class {
  constructor(ctx, L) {
    const c = (this.c = ctx), G = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.2; comp.connect(c.destination); this.master = G(0, comp);
    this.out = c.createBiquadFilter(); this.out.type = "lowpass"; this.out.frequency.value = 18000; this.out.connect(this.master); // what comes from outside, muffled inside the cabin
    const rng = (() => { let s = 1234567; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })(); this.rng = rng;
    const buf = (d) => { const b = c.createBuffer(1, d.length, CD.SR); if (b.copyToChannel) b.copyToChannel(d, 0); else b.getChannelData(0).set(d); return b; }, loop = (b, to) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(to); s.start(0, Math.random() * b.duration * 0.5); return s; };

    // ---- engine
    this.engGain = G(0, this.out); this.engLow = c.createBiquadFilter(); this.engLow.type = "lowpass"; this.engLow.Q.value = 0.4; this.engLow.connect(this.engGain);
    const shaper = c.createWaveShaper(), cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; cv[i] = Math.tanh(x * 1.7) / 0.93; } shaper.curve = cv; shaper.connect(this.engLow); this.engDrive = G(0.8, shaper);
    this.bands = L.bands.map(({ rpm, d }) => { const g = G(0, this.engDrive), src = loop(buf(d), g); return { rpm, g, src }; });

    // ---- air, road and sea share two noise loops
    const white = buf(L.white), pink = buf(L.pink);
    const chan = (src, type, f, q, to = this.out) => { const b = c.createBiquadFilter(), g = G(0, to); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(g); loop(src, b); return { f: b.frequency, g: g.gain, node: g }; };
    this.wind = chan(pink, "bandpass", 500, 0.5); this.whistle = chan(white, "bandpass", 1500, 6); this.roll = chan(pink, "lowpass", 260, 0.6); this.gravel = chan(white, "bandpass", 1700, 0.7); this.squeal = chan(white, "bandpass", 880, 22); this.squeal2 = chan(white, "bandpass", 1330, 26); this.metal = chan(white, "bandpass", 2600, 5); this.metal2 = chan(white, "bandpass", 760, 9);
    this.seaPan = c.createStereoPanner ? c.createStereoPanner() : G(1); this.seaPan.connect(this.out); this.surf = chan(pink, "lowpass", 620, 0.3, this.seaPan); this.wash = chan(white, "bandpass", 2300, 0.4, this.seaPan); this.cicada = chan(white, "bandpass", 4700, 9);
    const trem = c.createOscillator(), tg = G(0.5); trem.type = "sawtooth"; trem.frequency.value = 31; this.cicadaAM = G(0.5, this.out); this.cicada.node.disconnect(); this.cicada.node.connect(this.cicadaAM); trem.connect(tg); tg.connect(this.cicadaAM.gain); trem.start();
    // a short outdoor echo for the gulls and the horn
    this.verb = c.createConvolver(); { const n = Math.floor(1.6 * c.sampleRate), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (rng() * 2 - 1) * Math.pow(1 - i / n, 3); this.verb.buffer = b; } // must be at the context's own rate
    const vg = G(0.10, this.out); this.verb.connect(vg);
    this.nextGull = 2; this.t = 0; this.tune = new CD.Tune(c, comp);
  }
  set(p, v, k = 0.06) { p.setTargetAtTime(v, this.c.currentTime, k); }
  volume(v) { this.set(this.master.gain, v, 0.12); }

  update(dt, s) { // s: rpm, throttle, speed (m/s), slip, off-road, scrape, hit, cab, sea pan, height, forest, playing
    const c = this.c, clamp = CD.clamp; this.t += dt; const T = this.t;
    let w = this.bands.map((b, i) => { const lo = i ? this.bands[i - 1].rpm : 0, hi = i < 3 ? this.bands[i + 1].rpm : 1e5; const r = s.rpm; return r <= b.rpm ? (i ? clamp((r - lo) / (b.rpm - lo), 0, 1) : 1) : clamp((hi - r) / (hi - b.rpm), 0, 1); });
    this.bands.forEach((b, i) => { this.set(b.g.gain, Math.sqrt(w[i]), 0.03); this.set(b.src.playbackRate, clamp(s.rpm / b.rpm, 0.4, 2.2), 0.02); });
    this.set(this.engDrive.gain, 0.55 + 0.6 * s.thr, 0.05); this.set(this.engLow.frequency, 420 + 2600 * s.thr * (0.4 + s.rpm / 5000) + s.rpm * 0.28, 0.06); this.set(this.engGain.gain, (0.34 + 0.34 * s.thr) * (s.cab ? 1.1 : 0.8) * (1 + 0.45 * s.tun), 0.06); this.tune.zone = s.zone; this.tune.run();
    const v = s.speed, q = clamp(v / 32, 0, 1.2); this.set(this.wind.g, q * q * 0.34 * (s.cab ? 0.6 : 1) + 0.035 + 0.02 * Math.sin(T * 0.6)); this.set(this.wind.f, 260 + q * 900 + 120 * Math.sin(T * 0.9)); this.set(this.whistle.g, Math.max(0, q - 0.45) * 0.028); this.set(this.whistle.f, 1200 + 500 * q + 90 * Math.sin(T * 1.7));
    this.set(this.roll.g, clamp(v / 14, 0, 1) * 0.13 * (1 - 0.4 * s.off)); this.set(this.roll.f, 120 + v * 13); this.set(this.gravel.g, s.off * clamp(v / 9, 0, 1) * 0.20); this.set(this.gravel.f, 1100 + v * 45);
    const sq = clamp((s.slip - 0.13) * 5, 0, 1) * (1 - s.off); this.set(this.squeal.g, sq * 0.95, 0.04); this.set(this.squeal2.g, sq * sq * 0.6, 0.04); this.set(this.squeal.f, 820 + 160 * sq + 25 * Math.sin(T * 33)); this.set(this.squeal2.f, 1260 + 200 * sq + 30 * Math.sin(T * 27));
    this.set(this.metal.g, s.scrape * 0.36, 0.02); this.set(this.metal2.g, s.scrape * 0.5, 0.02); this.set(this.metal.f, 2300 + 500 * Math.sin(T * 41)); if (s.hit > 1.0) this.thud(clamp(s.hit / 9, 0.12, 1));
    // surf comes in slow swells, louder when the road drops towards the water
    const near = clamp(1.25 - s.height / 95, 0.3, 1) * s.coast * (1 - 0.8 * s.tun), sw = 0.55 + 0.45 * Math.sin(T * 0.62) * Math.sin(T * 0.23 + 1); this.set(this.surf.g, near * (0.10 + 0.17 * sw), 0.3); this.set(this.wash.g, near * 0.016 * sw * sw, 0.3); if (this.seaPan.pan) this.set(this.seaPan.pan, clamp(s.pan * 0.75, -0.8, 0.8), 0.15);
    this.set(this.cicada.g, s.forest * 0.05 * (0.6 + 0.4 * Math.sin(T * 0.37)), 0.4); this.set(this.out.frequency, s.cab ? 2400 : 18000, 0.1);
    if ((this.nextGull -= dt) < 0) { this.nextGull = 4 + this.rng() * 8; if (s.coast > 0.5 && s.tun < 0.5) this.gull(clamp(s.pan + this.rng() * 0.8 - 0.4, -1, 1), 0.02 + this.rng() * 0.03); else if (s.forest > 0.3 && s.tun < 0.5) this.bird(this.rng() * 1.6 - 0.8, 0.02 + this.rng() * 0.02); }
  }
  bird(pan, vol) { // two or three quick chirps
    const c = this.c, p = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); if (p.pan) p.pan.value = pan; p.connect(this.out); p.connect(this.verb); const f0 = 2300 + this.rng() * 900, n = 2 + Math.floor(this.rng() * 3); let o; for (let i = 0; i < n; i++) { const t = c.currentTime + 0.05 + i * 0.13, g = c.createGain(); o = c.createOscillator(); o.frequency.setValueAtTime(f0 * 1.25, t); o.frequency.exponentialRampToValueAtTime(f0 * (i % 2 ? 0.9 : 1.1), t + 0.08); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.linearRampToValueAtTime(0, t + 0.09); o.connect(g); g.connect(p); o.start(t); o.stop(t + 0.1); } o.onended = () => setTimeout(() => { try { p.disconnect(); } catch (e) {} }, 1500);
  }
  gull(pan, vol) {
    const c = this.c, t0 = c.currentTime + 0.05, p = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); if (p.pan) p.pan.value = pan; p.connect(this.out); p.connect(this.verb); const n = 2 + Math.floor(this.rng() * 4), base = 1050 + this.rng() * 300; let last;
    for (let i = 0; i < n; i++) { const t = t0 + i * (0.30 + this.rng() * 0.06), o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(), d = 0.20 + this.rng() * 0.09; o.type = "sawtooth"; f.type = "bandpass"; f.frequency.value = base * 2; f.Q.value = 1.4; o.frequency.setValueAtTime(base * 0.8, t); o.frequency.linearRampToValueAtTime(base * 1.35, t + d * 0.25); o.frequency.exponentialRampToValueAtTime(base * 0.72, t + d); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * (1 - i * 0.12), t + 0.03); g.gain.linearRampToValueAtTime(0, t + d); o.connect(f); f.connect(g); g.connect(p); o.start(t); o.stop(t + d + 0.02); last = o; }
    last.onended = () => { setTimeout(() => { try { p.disconnect(); } catch (e) {} }, 2000); };
  }
  thud(k) {
    const c = this.c, t = c.currentTime; if (this.lastThud && t - this.lastThud < 0.12) return; this.lastThud = t; const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.16); g.gain.setValueAtTime(k * 0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.24); o.connect(g); g.connect(this.out); o.start(t); o.stop(t + 0.26);
    for (const [f, d, a] of [[610, 0.22, 0.10], [1490, 0.14, 0.06], [2730, 0.09, 0.04]]) { const m = c.createOscillator(), q = c.createGain(); m.type = "triangle"; m.frequency.value = f; q.gain.setValueAtTime(a * k, t); q.gain.exponentialRampToValueAtTime(0.0005, t + d); m.connect(q); q.connect(this.out); m.start(t); m.stop(t + d + 0.02); }
  }
  /** Short game sounds: square and triangle notes like the music, and noise for knocks. */
  fx(n, o = {}) {
    const c = this.c, t = c.currentTime + 0.01, to = (pan) => { const p = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); if (p.pan) p.pan.value = pan || 0; const g = c.createGain(); g.gain.value = n === "crash" ? 2 : n === "horn" ? 2.2 : 3; p.connect(g); g.connect(this.out); setTimeout(() => { try { g.disconnect(); } catch (e) {} }, 2500); return p; }, out = to(o.pan), note = (f, d, l, v, type = "square", f2) => { const q = c.createOscillator(), g = c.createGain(); q.type = type; q.frequency.setValueAtTime(f, t + d); if (f2) q.frequency.exponentialRampToValueAtTime(f2, t + d + l); g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(v, t + d + 0.006); g.gain.setValueAtTime(v, t + d + l * 0.6); g.gain.linearRampToValueAtTime(0, t + d + l); q.connect(g); g.connect(out); q.start(t + d); q.stop(t + d + l + 0.02); };
    const noise = (d, l, v, f, type = "bandpass", f2) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.tune.noise; s.loop = true; b.type = type; b.frequency.setValueAtTime(f, t + d); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + d + l); b.Q.value = 0.8; g.gain.setValueAtTime(v, t + d); g.gain.exponentialRampToValueAtTime(0.001, t + d + l); s.connect(b); b.connect(g); g.connect(out); s.start(t + d); s.stop(t + d + l + 0.02); };
    if (n === "star") { this.up = t - (this.lastStar || -9) < 1.6 ? Math.min(9, (this.up || 0) + 1) : 0; this.lastStar = t; const f = 784 * Math.pow(2, [0, 2, 4, 7, 9, 12, 14, 16, 19, 21][this.up] / 12); note(f, 0, 0.06, 0.07); note(f * 1.5, 0.06, 0.11, 0.07); }
    if (n === "close") { note(660, 0, 0.07, 0.07); note(880, 0.07, 0.07, 0.07); note(1320, 0.14, 0.13, 0.07); } if (n === "pass") noise(0, 0.45, 0.16, 1500, "bandpass", 420); if (n === "tick") note(988, 0, 0.09, 0.09);
    if (n === "done") [523, 659, 784, 1047, 1319].forEach((f, i) => note(f, i * 0.085, i > 3 ? 0.34 : 0.1, 0.09)); if (n === "win") [523, 523, 523, 698, 880, 784, 880, 1047].forEach((f, i) => note(f, [0, 0.13, 0.26, 0.39, 0.65, 0.91, 1.04, 1.17][i], i > 6 ? 0.6 : 0.12, 0.09)); if (n === "lose") [523, 494, 440, 349].forEach((f, i) => note(f, i * 0.2, i > 2 ? 0.6 : 0.18, 0.08, "triangle"));
    if (n === "crash") { const k = CD.clamp(o.v / 9, 0.25, 1); noise(0, 0.12 + 0.2 * k, 0.55 * k, 900, "lowpass", 160); noise(0.02, 0.1, 0.2 * k, 3200, "highpass"); note(150, 0, 0.14, 0.18 * k, "square", 55); for (let i = 0; i < 4; i++) note(700 + this.rng() * 1500, 0.06 + i * 0.05, 0.03, 0.035 * k); }
    if (n === "horn") { const [a, b] = { bus: [220, 277], van: [587, 740], hay: [262, 330], taxi: [440, 554], open: [523, 659], mini: [494, 622] }[o.kind] || [440, 554], v = 0.075 * (o.vol || 1); for (const d of [0, 0.19]) { note(a, d, d ? 0.42 : 0.13, v, "sawtooth"); note(b, d, d ? 0.42 : 0.13, v, "square"); } }
  }
  horn(on) {
    const c = this.c, t = c.currentTime; if (on && !this.h) { const g = c.createGain(), f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1100; f.Q.value = 0.8; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.015); const o = [392, 494].map((x) => { const q = c.createOscillator(); q.type = "sawtooth"; q.frequency.value = x; q.connect(f); q.start(); return q; }); f.connect(g); g.connect(this.out); g.connect(this.verb); this.h = { g, o }; }
    else if (!on && this.h) { const h = this.h; this.h = null; h.g.gain.setTargetAtTime(0, t, 0.025); h.o.forEach((q) => q.stop(t + 0.2)); }
  }
};

// The music: an original little tune for two square waves, a triangle bass and a noise drum, like an old game console. The key and the pace follow the landscape.
CD.Tune = class {
  constructor(c, to) {
    this.c = c; this.g = c.createGain(); this.g.gain.value = 0; const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 6500; this.g.connect(f); f.connect(to); this.zone = 0; this.step = 0; this.next = 0; this.key = 0;
    const n = Math.floor(c.sampleRate * 0.2), b = (this.noise = c.createBuffer(1, n, c.sampleRate)), d = b.getChannelData(0); let v = 0, s = 9301; for (let i = 0; i < n; i++) { if (i % 3 === 0) { s = (s * 16807) % 2147483647; v = s / 1073741823.5 - 1; } d[i] = v; }
    const P = (t) => t.trim().split(/\s+/);
    this.lead = P(`E5 - G5 - C6 - B5 G5  D5 - G5 - B5 - A5 G5  C6 - A5 E5 A5 - C6 B5  A5 - - F5 A5 - G5 -  E5 - G5 - C6 - D6 E6  D6 - B5 G5 B5 - D6 -  C6 - A5 F5 A5 - C6 -  B5 - A5 - G5 - - .
      A5 - C6 - E6 - C6 A5  F5 - A5 - C6 - A5 F5  G5 - E5 - G5 - C6 -  B5 - G5 - D5 - G5 -  A5 - C6 A5 F5 - A5 -  B5 - D6 B5 G5 - B5 -  C6 - - G5 E5 - G5 -  C6 - - - . . . .`);
    this.chord = P("C G Am F C G F G Am F C G F G C C"); const N = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }; this.midi = (t) => 12 * (+t[1] + 1) + N[t[0]]; this.tri = { C: [48, 52, 55], G: [43, 47, 50], Am: [45, 48, 52], F: [41, 45, 48] };
  }
  volume(v) { this.g.gain.setTargetAtTime(v * 1.2, this.c.currentTime, 0.1); this.vol = v; }
  note(type, m, t, len, vol) { const c = this.c, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = 440 * Math.pow(2, (m - 69) / 12); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.setTargetAtTime(vol * 0.55, t + 0.03, 0.08); g.gain.setTargetAtTime(0, t + len * 0.86, 0.018); o.connect(g); g.connect(this.g); o.start(t); o.stop(t + len + 0.12); }
  hit(t, vol, len, high) { const c = this.c, s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter(); s.buffer = this.noise; f.type = high ? "highpass" : "lowpass"; f.frequency.value = high ? 5200 : 2400; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len); s.connect(f); f.connect(g); g.connect(this.g); s.start(t); s.stop(t + len + 0.02); }
  run() { // called every frame: writes the notes of the next moment ahead of time
    const now = this.c.currentTime; if (!this.vol) { this.next = 0; return; } if (this.next < now) this.next = now + 0.06; const Z = this.zone, pace = [0.262, 0.262, 0.262, 0.25, 0.25, 0.285, 0.30, 0.27][Z];
    while (this.next < now + 0.22) {
      const i = this.step, t = this.next, q = i % 8, bar = i >> 3; if (q === 0) this.key = [0, 0, 0, 5, 2, -3, 7, -5][Z]; const k = this.key, L = this.lead[i], ch = this.tri[this.chord[bar]], soft = Z === 6;
      if (L !== "-" && L !== ".") { let n = 1; while (this.lead[(i + n) % 128] === "-") n++; this.note(soft ? "triangle" : "square", this.midi(L) + k - (k > 4 ? 12 : 0) + (soft ? 12 : 0), t, n * pace, soft ? 0.20 : 0.072); }
      this.note("square", ch[[0, 1, 2, 1][q % 4]] + 12 + k - (k > 4 ? 12 : 0), t, pace * 0.8, 0.026); if (q % 2 === 0) this.note("triangle", ch[q === 4 ? 2 : 0] - 12 + (k > 4 ? k - 12 : k) + (q === 6 ? 12 : 0), t, pace * 1.6, 0.20);
      if (q === 0 || q === 5) { const o = this.c.createOscillator(), g = this.c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.1); g.gain.setValueAtTime(0.26, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.13); o.connect(g); g.connect(this.g); o.start(t); o.stop(t + 0.15); } if ((q === 2 || q === 6) && !soft) this.hit(t, 0.10, 0.11, false); this.hit(t, q % 2 ? 0.022 : 0.035, 0.035, true); this.step = (i + 1) % 128; this.next += pace;
    }
  }
};
