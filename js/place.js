// Where everything on the driving screen goes, worked out from the size of the window alone. Nothing here touches the page, so a test can check every size.
"use strict";
/**
 * w, h: the window in CSS pixels. touch: thumbs or keys. safe: [top, right, bottom, left] kept free for a notch, rounded corners or a gesture bar.
 * Gives { s, wide, short, narrow, safe, box: { id: [left, top, width, height] }, clear: [left, top, right, bottom] }: the edges hold the boxes, the clear part stays empty.
 */
CD.place = (w, h, touch, safe = [0, 0, 0, 0]) => {
  const wide = w > h * 1.12, small = Math.min(w, h), s = touch ? (small < 340 ? 0.9 : small < 600 ? 1 : Math.min(1.35, 1 + (small - 600) / 700)) : CD.clamp(1 + (Math.min(w / 1280, h / 720) - 1) * 0.55, 0.88, 1.6), q = (v) => Math.round(v * s);
  const side = touch ? (wide ? 18 : 10) : q(16), L = Math.max(side, safe[3] + 6), R = w - Math.max(side, safe[1] + 6), T = Math.max(touch ? 10 : q(14), safe[0] + 6), B = h - Math.max(touch ? 12 : q(14), safe[2] + 4), box = {};
  // top left: the map with the next stop beside it. top right: the two buttons
  const M = touch ? q(w < 380 ? 62 : 68) : q(w < 560 ? 70 : 108), tx = L + M + q(8), tw = touch ? q(128) : q(w < 560 ? 140 : 160), r1 = touch ? q(34) : q(42), r2 = touch ? q(24) : q(30), bh = q(44), bm = q(54), ba = q(70), gap = q(8);
  box.map = [L, T, M, M]; box.job = [tx, T + 2, tw, r1]; box.score = [tx, T + 2 + r1 + q(5), tw, r2]; box.bMenu = [R - bm, T + 2, bm, bh]; box.bAuto = [R - bm - gap - ba, T + 2, ba, bh];
  if (box.bAuto[0] < tx + tw + 8) { box.bAuto[1] = T + 2 + bh + gap; box.bAuto[0] = R - ba; } // a very narrow window: one below the other
  const band = Math.max(T + M, box.score[1] + r2, box.bAuto[1] + bh);
  // one line of news: between the two groups when it fits there, else right under them
  const a = tx + tw + q(12), b = box.bAuto[0] - q(12), sh = q(30), need = q(236); let sy = T + 2 + Math.round((bh - sh) / 2), sx, sw; if (b - a >= need) { sw = Math.min(b - a, q(420)); sx = CD.clamp(Math.round(w / 2 - sw / 2), a, b - sw); } else { sy = band + q(8); sw = Math.min(R - L, q(420)); sx = Math.round((L + R - sw) / 2); }
  box.say = [sx, sy, sw, sh]; const bw = q(150), bk = q(36); box.bBack = [Math.round(sx + sw / 2 - bw / 2), sy === band + q(8) ? sy : T + 6, bw, bk];
  // the bottom edge: thumbs at both sides, the speed where it covers nothing
  const v = [q(76), q(48)]; let low = B;
  if (touch) {
    const row = wide || h < 540, key = wide ? (h < 400 ? 74 : 84) : w < 380 ? 72 : 82, kh = row ? (h < 400 ? 72 : 80) : 88, kw = q(Math.min(key, (w - 2 * side - 40) / 4 / s)), H = q(kh), g = q(8);
    box.pLeft = [L + 2, B - H, kw, H]; box.pRight = [L + 2 + kw + g, B - H, kw, H]; box.pGas = [R - kw - 2, B - H, kw, H]; box.pBrake = row ? [R - 2 * kw - g - 2, B - H, kw, H] : [R - kw - 2, B - H - g - q(56), kw, q(56)]; low = box.pBrake[1];
    box.steer = [0, B - H - q(22), box.pRight[0] + kw + q(12), h - (B - H - q(22))]; const x0 = box.pRight[0] + kw, x1 = box.pBrake[0] < box.pGas[0] ? box.pBrake[0] : box.pGas[0];
    if (x1 - x0 >= v[0] + 12) box.speed = [wide ? x0 + q(10) : Math.round((x0 + x1 - v[0]) / 2), B - v[1], ...v]; else { box.speed = [L + 2, box.pLeft[1] - v[1] - q(6), ...v]; low = Math.min(low, box.speed[1]); }
  } else { box.speed = [R - q(110), B - q(66), q(110), q(66)]; }
  return { w, h, s, wide, short: h < 480 && w > 520, low: h < 600, narrow: w < 480, safe: [T, w - R, h - B, L], box, clear: [Math.round(w * 0.2), Math.max(band, sy === band + q(8) ? sy + bk : 0), Math.round(w * 0.8), Math.round(Math.min(h * 0.72, touch && !wide ? low : h))] };
};
