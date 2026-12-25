// All GLSL. The scene is written as sqrt(c / (1 + c)): it keeps highlights in a 10-bit target and makes MSAA edges clean.
"use strict";
CD.shaders = (() => {
  const common = `
uniform vec3 uCam, uSun, uSunCol, uAmb, uSkyT, uSkyH; uniform float uTime, uFog;
const vec3 DIR[6] = vec3[6](vec3(1., 0., 0.), vec3(-1., 0., 0.), vec3(0., 1., 0.), vec3(0., -1., 0.), vec3(0., 0., 1.), vec3(0., 0., -1.));
vec4 enc(vec3 c){ c = max(c, 0.); return vec4(sqrt(c / (1. + c)), 1.); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
// the sky is a stack of flat bands with a dotted edge between them
vec3 sky(vec3 d, float dots){ float y = clamp(d.y, 0., 1.), t = pow(y, .55) * 24.; vec2 g = floor(vec2(atan(d.x, -d.z) * 520., y * 560.)); t = floor(t + (mod(g.x + g.y, 2.) - .5) * .5 * dots) / 24.; vec3 c = mix(uSkyH, uSkyT, smoothstep(.10, 1., t)); return c + uSunCol * vec3(.075, .055, .03) * floor(pow(max(dot(normalize(vec3(d.x, .12, d.z)), normalize(vec3(uSun.x, .12, uSun.z))), 0.), 7.) * 5. + .5) * .2 * (1. - t); }
vec3 haze(vec3 c, vec3 p){ vec3 v = p - uCam; float d = length(v); float f = 1. - exp(-pow(d * uFog, 1.35)); return mix(c, sky(vec3(v.x / d, .06, v.z / d), 0.), min(f, .93)); }
vec3 lin(vec3 c){ return c * c * (c * .305 + .682) + c * .0125; }`;

  const carShade = `
uniform sampler2DShadow uShadow; uniform mat4 uShadowM; uniform vec4 uCarPose; uniform vec3 uCarPos;
float carShadow(vec3 p){
  vec3 q = (uShadowM * vec4(p, 1.)).xyz * .5 + .5; if (any(lessThan(q, vec3(.01))) || any(greaterThan(q, vec3(.99)))) return 1.;
  float s = 0., t = 1. / 1024.; q.z -= .003; for (int i = 0; i < 4; i++) s += texture(uShadow, q + vec3(float(i & 1) * 1.6 - .8, float(i >> 1) * 1.6 - .8, 0.) * t); return s * .25;
}
float carAO(vec3 p){ vec2 d = p.xz - uCarPos.xz; vec2 l = abs(vec2(d.x * uCarPose.x + d.y * uCarPose.y, d.x * uCarPose.z + d.y * uCarPose.w)) - vec2(.62, 1.45); if (abs(p.y - uCarPos.y) > 1.5) return 1.; return mix(.42, 1., smoothstep(0., .75, length(max(l, 0.)))); }`;

  // water made of square dots that change step by step
  const water = `
vec3 waterCol(vec2 p, float dist, float shore, float still){
  float cell = dist < 22. ? .125 : dist < 50. ? .25 : dist < 110. ? .5 : dist < 240. ? 1. : dist < 600. ? 2.5 : 7.; vec2 q = floor(p / cell) * cell + cell * .5; float t = floor(uTime * 5.) / 5.;
  float n = vn(q * .085 + vec2(t * .16, -t * .10)) * .55 + vn(q * .24 + vec2(-t * .22, t * .19)) * .30 + (h21(q) - .5) * .12, k = floor(clamp(n, 0., .999) * 9.) / 9.;
  vec3 deep = vec3(.014, .19, .46), mid = vec3(.03, .42, .70), sh = vec3(.16, .80, .80); float s = smoothstep(26., 1., shore + (n - .4) * 9.); s = floor(s * 9.) / 9.;
  vec3 c = mix(mix(deep, mid, .25 + k * .8), sh, s * .92); c = mix(c, vec3(.10, .55, .80) * (.8 + k * .6), still);
  float ring = mod(shore + (n - .5) * 5. - t * 1.4, 9.); float foam = step(shore, 1.3 + (n - .4) * 3.) + step(ring, .8) * step(shore, 17.) * step(.36, n); c = mix(c, vec3(.92, .98, 1.), clamp(foam, 0., 1.) * .88 * (1. - still));
  vec2 sp = floor(p / (cell * 1.)) ; float tw = h21(sp + floor(t * 1.4 + h21(sp) * 7.)); vec2 toSun = normalize(uSun.xz); float path = pow(max(dot(normalize(p - uCam.xz), toSun), 0.), 10.); c += vec3(1., .95, .8) * step(.991 - path * .10, tw) * (.35 + path * 1.1) * smoothstep(1500., 200., dist);
  return c;
}`;

  const groundVS = `
in vec3 aP; in uvec2 aA; in uvec4 aI; uniform mat4 uVP; out vec3 vP; flat out ivec4 vK; flat out vec2 vH; out float vAO;
void main(){ vP = vec3(aP.x * .25, aP.y * .125 - 8., aP.z * .25); vK = ivec4(aI); vH = vec2(aA) * .125 - 8.; vAO = float(aI.z) / 3.; gl_Position = uVP * vec4(vP, 1.); }`;
  const groundFS = common + carShade + water + `
in vec3 vP; flat in ivec4 vK; flat in vec2 vH; in float vAO; out vec4 o; uniform highp sampler2DArray uTiles; uniform sampler2D uLSun, uLSky; uniform ivec3 uTab[21]; uniform float uWorld;
void main(){
  int ty = vK.x, dir = vK.y; vec3 N = DIR[dir]; float dist = distance(vP, uCam); vec2 lu = vP.xz / uWorld + .5; vec3 col; float vis, ao = 1.; vec3 ind;
  if (dir == 2){
    vis = texture(uLSun, lu).r; ind = texture(uLSky, lu).rgb; ao = mix(.62, 1., vAO);
    if (ty == 12){ o = enc(haze(waterCol(vP.xz, dist, 30., 1.) * (uSunCol * vis * .55 + uAmb * .7), vP)); return; }
    col = texture(uTiles, vec3(vP.xz * .5, float(uTab[ty].x))).rgb;
  } else {
    float top = vH.y - vP.y, up = vP.y - vH.x, h = vH.y - vH.x; vec2 out_ = (vP.xz + N.xz * .55) / uWorld + .5, in_ = (vP.xz - N.xz * .55) / uWorld + .5; float t = smoothstep(0., 1., up / h);
    vis = mix(texture(uLSun, out_).r, texture(uLSun, in_).r, t); ind = mix(texture(uLSky, out_).rgb, texture(uLSky, in_).rgb, t); ao = mix(.80, 1., smoothstep(0., 1.4, up + .5 * step(h, .6)));
    float u = dir < 2 ? vP.z : vP.x; int L = vK.w > 1 && h < float(1 << vK.w) * .8 ? uTab[ty].x : top < 2. ? uTab[ty].y : uTab[ty].z; col = texture(uTiles, vec3(u * .5, top * .5, float(L))).rgb;
    col *= mix(vec3(1.), vec3(.60, .78, .90), smoothstep(1.2, .2, vP.y));
  }
  // every small cube has its own shade
  float size = .125 * float(1 << vK.w); vec3 q = (vP - N * .01) / size; vec3 fw = fwidth(q); float px = max(fw.x, max(fw.y, fw.z)), nearK = 1. - smoothstep(.5, 1.6, px), j = h31(floor(q) + 7.) + .5 * h31(floor(q * .25) + 3.) - .25; col *= 1. + (j - .5) * .13 * nearK;
  vec3 f = abs(fract(q) - .5) * (1. - abs(N)); float e = max(f.x, max(f.y, f.z)); col *= 1. - .10 * smoothstep(.40, .5, e) * (1. - smoothstep(.10, .34, px));
  ind *= ind * 1.6; float cs = 1.; if (distance(vP, uCarPos) < 8.){ cs = carShadow(vP); ao *= carAO(vP); }
  vec3 L = uSunCol * vis * cs * max(dot(N, uSun), 0.) + uAmb * ind * ao * (dir == 2 ? 1. : .74 + .10 * N.x);
  o = enc(haze(col * L, vP));
}`;

  const roadVS = `
in vec3 aP; in vec4 aN; in vec4 aC; uniform mat4 uVP; out vec3 vP; out vec2 vSD; flat out vec2 vB; out vec3 vM; out float vC;
void main(){ vP = aP; vSD = aN.xy; vB = aN.zw; vM = aC.xyz; vC = aC.w; gl_Position = uVP * vec4(aP, 1.); }`;
  const roadFS = common + carShade + `
in vec3 vP; in vec2 vSD; flat in vec2 vB; in vec3 vM; in float vC; out vec4 o; uniform highp sampler2DArray uTiles; uniform sampler2D uLSun, uLSky; uniform float uWorld;
// asphalt, its light dots, shoulder, painted line: one row for each landscape
const vec3 ASPH[8] = vec3[8](vec3(.24,.23,.27), vec3(.155,.165,.215), vec3(.155,.165,.215), vec3(.50,.345,.235), vec3(.36,.32,.30), vec3(.20,.165,.18), vec3(.30,.36,.47), vec3(.34,.155,.115));
const vec3 LINE[8] = vec3[8](vec3(1.,.95,.82), vec3(1.,.74,.12), vec3(1.,.74,.12), vec3(1.,.92,.86), vec3(.98,.95,.88), vec3(1.,.72,.18), vec3(1.,.55,.10), vec3(1.,.86,.62));
const float SHO[8] = float[8](5., 8., 8., 0., 0., 11., 13., 18.);
void main(){
  float s = vSD.x, d = vSD.y, a = abs(d), dist = distance(vP, uCam); vec2 fw = max(fwidth(vec2(d, s)), vec2(1e-4)), cell = .03125 * exp2(max(vec2(0.), ceil(log2(fw * 1.3 / .03125)))); vec2 g = floor(vec2(d, s) / cell), gc = (g + .5) * cell; float ga = abs(gc.x), keep = 1. - smoothstep(.06, .5, max(fw.x, fw.y));
  int b = int((h21(floor(vec2(d, s) / .125) + 3.) < vM.x ? vB.y : vB.x) + .5); float r = h21(g), r2 = h21(floor(vec2(d, s) / .125)), lo = vn(gc * .35) * .6 + vn(gc * 1.7) * .4;
  vec3 c = ASPH[b] * (1. + (.17 * (floor(r * 4.) - 1.5) * .62 + .10 * (step(.93, r2) - .07)) * mix(.45, 1., keep) + .20 * (lo - .5)); 
  if (b == 3 || b == 4){ vec2 br = vec2(gc.y / .25 + step(1., mod(floor(gc.x / .1875), 2.)) * .5, gc.x / .1875), bi = floor(br), bf = fract(br); float id = h21(bi), jk = 1. - smoothstep(.02, .10, max(fw.x, fw.y)); c = ASPH[b] * (.84 + .30 * mix(.5, id, mix(.35, 1., keep)) + .07 * (r - .5) * keep) * mix(1., .70, step(.86, bf.x) * jk) * mix(1., .72, step(.82, bf.y) * jk); }
  float dash = step(fract(gc.y / 6.), .5), line = step(ga, .085) * dash + step(abs(ga - 3.5), .085) * (b == 3 || b == 4 ? 0. : 1.); float worn = step(.12, r2 * .6 + r * .4); c = mix(c, LINE[b], min(line, 1.) * worn * .94);
  // kerb stones in two colours, then a strip of the ground beside
  if (ga > 3.75){ float ks = step(.5, fract(gc.y / 1.)); vec3 k1 = b == 6 ? vec3(.80, .10, .10) : b == 0 ? vec3(.10, .45, .72) : b == 3 ? vec3(.92, .42, .62) : b == 5 ? vec3(.52, .26, .12) : b == 7 ? vec3(.62, .22, .12) : b == 4 ? vec3(.62, .56, .50) : vec3(.80, .10, .10); c = mix(vec3(.88, .87, .84), k1, ks) * (.92 + .12 * r); }
  if (ga > 4.12){ c = texture(uTiles, vec3(vP.xz * .5, SHO[b])).rgb * (.94 + .12 * r2); }
  if (b == 6){ float sn = smoothstep(1.5, 4.2, ga) * .55 + .10 - .25 * step(abs(abs(ga - 1.95) - .75), .3); c = mix(c, vec3(.86, .92, 1.), step(r2 * .55 + r * .45, sn)); }
  if (b == 0) c = mix(c, vec3(.92, .74, .48), step(r2 * .5 + r * .5, .30 * smoothstep(2., 4., ga)) * .9);
  if (b == 5){ vec2 lg = floor(vec2(d, s) / .125); float l = h21(lg + 9.); vec2 lf = abs(fract(vec2(d, s) / .125) - .5); c = l > .955 - .05 * smoothstep(1.5, 4., ga) && lf.x + lf.y * (.6 + h21(lg)) < .5 ? mix(vec3(.90, .28, .08), vec3(1., .62, .10), h21(lg + 2.)) : c; }
  if (b == 3){ vec2 lg = floor(vec2(d, s) / .125); float l = h21(lg + 5.); vec2 lf = abs(fract(vec2(d, s) / .125) - .5); c = l > .955 - .04 * smoothstep(1.5, 4., ga) && lf.x + lf.y < .42 ? mix(vec3(1., .60, .77), vec3(1., .82, .90), h21(lg)) : c; }
  if (vM.y < .98) c = mix(vec3(.42, .36, .32), c, step(.995, vM.y));
  vec2 lu = vP.xz / uWorld + .5; float vis = texture(uLSun, lu).r * (1. - vM.z); vec3 ind = texture(uLSky, lu).rgb; ind *= ind * 1.6; float cs = 1., ao = 1.; if (distance(vP, uCarPos) < 8.){ cs = carShadow(vP); ao = carAO(vP); }
  vec3 L = uSunCol * vis * cs * uSun.y + uAmb * ind * ao; float tl = fract(s / 4.) - .5; L = mix(L, vec3(.62, .46, .26) * ao * (.62 + .5 * exp(-tl * tl * 14.)), vM.z);
  o = enc(haze(c * L, vP));
}`;

  // Instanced cube models. aP = corner in quarter cubes, aA = direction and corner shade, aC = colour and glow.
  const modelVS = `
in vec3 aP; in uvec2 aA; in vec4 aC; in vec4 aI; in uvec4 aJ; uniform mat4 uVP; uniform vec3 uCam, uOrg; uniform float uTime, uVs, uFar, uAnim, uWide, uCloud; out vec3 vP, vC, vQ; flat out vec3 vN; out float vAO; flat out vec3 vL;
void main(){
  float s = float(aJ.x) / 100., r = (aI.w + 32768.) / 65535. * 6.2831853, ph = float(aJ.y) / 255. * 6.2831853, c = cos(r), q = sin(r); vec3 w = aI.xyz / (uWide > .5 ? 8. : 32.), p = (aP - uOrg) * uVs, n = DIR[aA.x]; vQ = aP - n * .02;
  if (uAnim > 2.5){ float a = uTime * .7 + ph, ca = cos(a), sa = sin(a); p.xy = mat2(ca, sa, -sa, ca) * p.xy; n.xy = mat2(ca, sa, -sa, ca) * n.xy; }
  else if (uAnim > 1.5){ float t = fract(uTime * .22 + ph); p.y += max(0., sin(min(t * 9., 3.14159))) * .35; }
  else if (uAnim > .5){ w.y += sin(uTime * .9 + ph) * (w.y > 6. ? 1.2 : .16); float a = sin(uTime * .7 + ph) * .05; p.x += p.y * a; }
  if (uCloud > .5){ w.x = mod(w.x + uTime * 3. + 1900., 3800.) - 1900.; }
  float d = distance(w, uCam); p *= s * (uWide > .5 ? 1. : smoothstep(uFar, uFar * .86, d));
  vP = vec3(c * p.x + q * p.z, p.y, -q * p.x + c * p.z) + w; vN = vec3(c * n.x + q * n.z, n.y, -q * n.x + c * n.z); vC = aC.rgb; vAO = float(aA.y) / 3.; vL = vec3(float(aJ.z) / 255., aC.a, h21(aI.xz)); gl_Position = uVP * vec4(vP, 1.);
}`;
  const modelFS = common + `
in vec3 vP, vC, vQ; flat in vec3 vN; in float vAO; flat in vec3 vL; out vec4 o; uniform float uCloud, uTun;
void main(){
  vec3 N = normalize(vN); float dist = distance(vP, uCam); vec3 col = lin(vC), id = floor(vQ); vec3 fw = fwidth(vQ); float px = max(fw.x, max(fw.y, fw.z)), k = 1. - smoothstep(.12, .42, px); col *= 1. + (h31(id + floor(vL.z * 50.)) - .5) * .13 * (uCloud > .5 ? 0. : 1.) * (1. - smoothstep(.6, 2., px)); col *= mix(vec3(.96, 1., .95), vec3(1.05, 1., 1.04), vL.z);
  vec3 f = abs(fract(vQ) - .5); vec3 an = abs(N); float e = an.y > .5 ? max(f.x, f.z) : max(f.y, max(f.x * step(f.x, .4999), f.z * step(f.z, .4999))); col *= 1. - .10 * smoothstep(.42, .5, e) * k * (1. - uCloud);
  float ndl = max(dot(N, uSun), 0.); vec3 L = uSunCol * vL.x * ndl + uAmb * mix(.52, 1., vAO) * (.80 + .20 * N.y + .06 * N.x); if (uCloud > .5) L = uSunCol * (.42 + .45 * ndl) + uAmb * (.62 + .24 * N.y); if (uTun > .5) L = vec3(.60, .44, .25) * (.75 + .25 * N.y) * mix(.6, 1., vAO);
  vec3 c = col * L; if (vL.y > .001) c = col * 1.55 + vec3(.25, .16, .04); o = enc(uCloud > .5 ? mix(c, haze(c, vP), .55) : haze(c, vP));
}`;

  const spriteVS = `
in vec3 aP; in vec2 aU; in vec4 aI; in uvec4 aJ; uniform mat4 uVP; uniform vec3 uCam; uniform float uTime, uFar; out vec3 vP; out vec2 vU; flat out vec2 vL; flat out float vK;
void main(){ float s = float(aJ.x) / 100., r = float(aJ.w) / 255.; vec3 w = aI.xyz / 32., p = aP * s; float d = distance(w, uCam); p *= smoothstep(uFar, uFar * .8, d); p.x *= r > .5 ? 1. : -1.; float t = floor(uTime * 6.) / 6.; p.xz += vec2(sin(t * 1.6 + w.x * .22 + w.z * .13), cos(t * 1.3 + w.z * .2)) * .10 * aP.y * s; vP = w + p; vU = aU; vL = vec2(float(aJ.z) / 255., r); vK = float(aJ.y); gl_Position = uVP * vec4(vP, 1.); }`;
  const spriteFS = common + `
in vec3 vP; in vec2 vU; flat in vec2 vL; flat in float vK; out vec4 o; uniform highp sampler2DArray uTiles;
void main(){ vec4 t = texture(uTiles, vec3(vU.x, vU.y, vK)); vec2 dx = dFdx(vU), dy = dFdy(vU); float lod = .5 * log2(max(dot(dx, dx), dot(dy, dy)) * 4096.); if (t.a < clamp(.5 - .10 * lod, .16, .5)) discard; vec3 L = uSunCol * vL.x * .80 + uAmb * mix(.95, .62, vU.y); o = enc(haze(t.rgb * L * (.93 + .14 * vL.y), vP)); }`;

  const seaVS = `in vec3 aP; uniform mat4 uVP; uniform vec3 uCam; out vec3 vP; void main(){ vP = vec3(aP.x + floor(uCam.x), -.35, aP.z + floor(uCam.z)); gl_Position = uVP * vec4(vP, 1.); }`;
  const seaFS = common + water + `
in vec3 vP; out vec4 o; uniform sampler2D uShore; uniform float uWorld;
void main(){ float dist = distance(vP, uCam); vec2 u = vP.xz / uWorld + .5; float s = 63.; if (all(greaterThan(u, vec2(0.))) && all(lessThan(u, vec2(1.)))) s = texture(uShore, u).r * 63.75; if (s < .02 && dist < 260.) discard; o = enc(haze(waterCol(vP.xz, dist, s, 0.) * (uSunCol * .62 + uAmb * .62), vP)); }`;

  const skyVS = `uniform mat4 uInv; out vec3 vD; void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); vec4 q = uInv * vec4(p, 1., 1.); vD = q.xyz; gl_Position = vec4(p, 1., 1.); }`;
  const skyFS = common + `
in vec3 vD; out vec4 o;
void main(){ vec3 d = normalize(vD), c = sky(d, 1.); vec3 x = normalize(cross(vec3(0., 1., 0.), uSun)), y = cross(uSun, x); vec2 q = vec2(dot(d, x), dot(d, y)) / max(dot(d, uSun), .01); if (dot(d, uSun) > 0.){ vec2 a = abs(q); float m = max(a.x, a.y); float r = length((floor(a / .0036) + .5) * .0036); c = mix(c, vec3(1., .93, .66) * 1.25, .26 * step(r, .112) + .16 * step(r, .16)); c = r < .066 ? vec3(3.2, 2.7, 1.6) : c; } o = enc(c); }`;

  const carVS = `
in vec3 aP; in uvec2 aA; in vec4 aC; uniform mat4 uVP, uM; uniform vec3 uOrg; uniform float uVs; out vec3 vP, vC, vQ, vL; flat out vec3 vN; out float vAO; flat out float vG; uniform mat4 uCarInv;
void main(){ vec3 n = DIR[aA.x]; vec4 p = uM * vec4((aP - uOrg) * uVs, 1.); vP = p.xyz; vQ = aP - n * .02; vN = mat3(uM) * n; vC = aC.rgb; vG = aC.a; vAO = float(aA.y) / 3.; vL = (uCarInv * p).xyz; gl_Position = uVP * p; }`;
  const carFS = common + carShade + `
in vec3 vP, vC, vQ, vL; flat in vec3 vN; in float vAO; flat in float vG; out vec4 o; uniform float uLit[8]; uniform vec3 uLamp; uniform float uInside, uTun;
void main(){
  vec3 N = normalize(vN), V = normalize(uCam - vP); vec3 col = lin(vC); vec3 fw = fwidth(vQ); float px = max(fw.x, max(fw.y, fw.z)), k = 1. - smoothstep(.12, .42, px); col *= 1. + (h31(floor(vQ) + 3.) - .5) * .07 * (1. - smoothstep(.6, 2., px)); vec3 f = abs(fract(vQ) - .5), an = abs(N); float e = max(f.y * (1. - step(.5, an.y)), max(f.x * step(f.x, .4999), f.z * step(f.z, .4999))); col *= 1. - .12 * smoothstep(.40, .5, e) * k;
  float z = clamp((vL.z + 2.) / 4. * 3., 0., 2.999), xk = clamp(vL.x / 1.6 + .5, 0., 1.); int zi = int(z); float zf = z - float(zi); float sv = mix(mix(uLit[zi * 2], uLit[zi * 2 + 1], xk), mix(uLit[zi * 2 + 2], uLit[zi * 2 + 3], xk), zf), vis = sv * carShadow(vP + N * .05);
  float ndl = max(dot(N, uSun), 0.); vec3 L = uSunCol * vis * ndl + uAmb * mix(.45, 1., vAO) * (.84 + .20 * N.y) * mix(.62, 1., sv) + uSunCol * .07; if (uTun > .01) L = mix(L, vec3(.66, .50, .30) * (.8 + .25 * N.y) * mix(.55, 1., vAO), uTun);
  vec3 c = col * L; bool glass = vC.b > .85 && vC.r < .75 && vC.g > .7; vec3 R = reflect(-V, N); float fr = pow(1. - max(dot(N, V), 0.), 4.); vec3 h = normalize(V + uSun); c += uSunCol * vis * pow(max(dot(N, h), 0.), 60.) * .35 * (1. - uTun); c = mix(c, sky(vec3(R.x, abs(R.y), R.z), 0.), (glass ? .22 + .5 * fr : .05 + .22 * fr) * (1. - uTun) * (1. - uInside));
  if (vG > .001){ bool red = vC.g < .5; c = col * (red ? .75 + 2.2 * uLamp.y : 1.0 + 1.7 * uLamp.x); } o = enc(haze(c, vP));
}`;
  const depthVS = `in vec3 aP; uniform mat4 uVP; uniform vec3 uOrg; uniform float uVs; void main(){ gl_Position = uVP * vec4((aP - uOrg) * uVs, 1.); }`, depthFS = `void main(){}`;

  // flat marks laid on the road: the shade under the other cars, and the square to stop in. aN = place in metres, kind, strength
  const decalVS = `in vec3 aP; in vec4 aN; uniform mat4 uVP; out vec3 vP; out vec2 vU; flat out vec2 vK; void main(){ vP = aP; vU = aN.xy; vK = aN.zw; gl_Position = uVP * vec4(aP, 1.); }`;
  const decalFS = common + `
in vec3 vP; in vec2 vU; flat in vec2 vK; out vec4 o; uniform vec2 uBox; uniform float uFill;
void main(){
  vec2 c = (floor(vU / .0625) + .5) * .0625;
  if (vK.x < 0.){ vec2 q = abs(c) - vec2(-vK.x - .5, .52); float d = length(max(q, 0.)); o = vec4(enc(vec3(.012, .016, .05)).rgb, vK.y * smoothstep(.62, 0., d)); return; }
  float e = min(uBox.x - abs(c.x), uBox.y - abs(c.y)), t = uTime; if (e < 0.) discard; float edge = step(e, .34), dash = step(.36, fract((c.x + c.y) * .5 - t * .6)), chk = mod(floor(c.x / .5) + floor(c.y / .5), 2.);
  float fill = step(abs(c.x) / uBox.x, uFill); vec3 col = mix(vec3(1., .60, .06), vec3(1., .86, .30), chk); col = mix(col, vec3(.35, 1., .55), fill); float a = mix(.30 + .18 * chk + .08 * sin(t * 4.) + .35 * fill, .95 * dash + .25 * (1. - dash), edge); o = vec4(enc(haze(col * 1.1, vP)).rgb, a * vK.y);
}`;

  // little square bits: dust, petals, leaves, snow
  const dotVS = `in vec4 aP; in vec4 aC; uniform mat4 uVP; uniform float uPx; out vec4 vC; void main(){ vC = aC; gl_Position = uVP * vec4(aP.xyz, 1.); gl_PointSize = clamp(aP.w * uPx / gl_Position.w, 1., 120.); }`;
  const dotFS = common + `in vec4 vC; out vec4 o; void main(){ o = vec4(enc(vC.rgb).rgb, vC.a); }`;

  const quadVS = `out vec2 vU; void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); vU = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
  const downFS = `in vec2 vU; out vec4 o; uniform sampler2D uT; uniform vec2 uPx; uniform float uFirst;
vec3 g(vec2 d){ vec3 s = texture(uT, vU + d * uPx).rgb; if (uFirst > .5){ s *= s; s = s / max(1. - s, vec3(.016)); float l = max(s.r, max(s.g, s.b)); s *= smoothstep(1.15, 2.6, l); s = min(s, vec3(12.)); } return s; }
void main(){ vec3 c = g(vec2(0.)) * .5 + (g(vec2(-1., -1.)) + g(vec2(1., -1.)) + g(vec2(-1., 1.)) + g(vec2(1., 1.))) * .125; o = vec4(c, 1.); }`;
  const upFS = `in vec2 vU; out vec4 o; uniform sampler2D uT; uniform vec2 uPx; void main(){ vec3 c = vec3(0.); for (int i = 0; i < 9; i++){ vec2 d = vec2(float(i % 3) - 1., float(i / 3) - 1.); c += texture(uT, vU + d * uPx).rgb * (2. - abs(d.x)) * (2. - abs(d.y)); } o = vec4(c / 16., 1.); }`;
  const postFS = `in vec2 vU; out vec4 o; uniform sampler2D uT, uB; uniform float uBloom, uBlur, uFade, uTime;
vec3 dec(vec3 s){ s *= s; return s / max(1. - s, vec3(.004)); }
void main(){
  vec2 q = vU - .5; vec3 c = dec(texture(uT, vU).rgb);
  if (uBlur > .002){ float r = dot(q * vec2(1., .8), q); for (int i = 1; i < 5; i++) c += dec(texture(uT, vU - q * float(i) * .009 * uBlur * smoothstep(.03, .32, r)).rgb); c /= 5.; }
  c += texture(uB, vU).rgb * uBloom; float l = dot(c, vec3(.2126, .7152, .0722)); c = max(mix(vec3(l), c, 1.20), 0.); vec3 k = max(c - .62, 0.) / .38; c = min(c, .62) + .38 * tanh(k * .72);
  c = pow(c, vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .22); c *= mix(1., .88, smoothstep(.16, .62, dot(q, q) * 1.3)); float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uTime) * 43758.5453); o = vec4(c * uFade + (n - .5) / 220., 1.);
}`;
  const mv = `const vec3 DIR[6] = vec3[6](vec3(1., 0., 0.), vec3(-1., 0., 0.), vec3(0., 1., 0.), vec3(0., -1., 0.), vec3(0., 0., 1.), vec3(0., 0., -1.));\nfloat h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }\n`;
  return { ground: [groundVS, groundFS], road: [roadVS, roadFS], model: [mv + modelVS, modelFS], sprite: [spriteVS, spriteFS], sea: [seaVS, seaFS], sky: [skyVS, skyFS], car: [mv + carVS, carFS], depth: [depthVS, depthFS], dot: [dotVS, dotFS], decal: [decalVS, decalFS], down: [quadVS, downFS], up: [quadVS, upFS], post: [quadVS, postFS] };
})();
