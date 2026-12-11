/* A field of ASCII grass in the wind, with batches of small red spider
 * lilies. The light follows the real sun over Sydney, and fireflies come out
 * at night. Strand motion, lighting and the glyph pass are adapted from
 * living-ascii (https://github.com/yusen-dev/living-ascii). Where living-ascii
 * reads a photo, this draws its hills and colours from noise, so there is
 * nothing to download.
 *
 * MIT License, Copyright (c) 2026 Yusen
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
(() => {
  const box = document.querySelector(".garden");
  if (!box) return;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "low-power" });
  if (!gl) return; // the CSS background stands in
  box.appendChild(canvas);

  const FPS = 30; // 60 while the cursor is stirring the field
  const REACH = 145; // CSS px
  const GRID = 18; // spacing of the springs that carry the cursor's push, CSS px
  const LOOP = 18; // seconds; longer is calmer
  const SEG = 6;
  const CW = 5, CH = 7; // glyph cell, in buffer pixels
  const BINS = 8;
  const WEIGHTS = [[1.6, 3], [3.6, 6], [3.6, 10], [3.6, 14]];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- shaders ---------------------------------------------------------------

  const COMMON = `#version 300 es
  precision highp float;
  uniform vec2 uRes;
  uniform float uT, uScale;
  uniform float uWind; // extra wind after dark, 0..1
  uniform sampler2D tPush; // how far the cursor has pushed each spot
  uniform vec2 uGrid;      // buffer px covered by that texture
  const float TAU = 6.28318530718;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float pnoise(vec2 p, vec2 per) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(mod(i, per)), hash(mod(i + vec2(1, 0), per)), u.x),
               mix(hash(mod(i + vec2(0, 1), per)), hash(mod(i + vec2(1, 1), per)), u.x), u.y);
  }
  float pfbm(vec2 p, vec2 per) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 3; i++) { s += a * pnoise(p, per); p *= 2.0; per *= 2.0; a *= 0.5; }
    return s / 0.875;
  }
  // hills: long diagonal ridges, rising to the upper right
  float hill(vec2 q) {
    vec2 r = vec2(dot(q, vec2(0.80, -0.60)), dot(q, vec2(0.60, 0.80)));
    return pfbm(r * vec2(2.4, 0.9) + vec2(7.3, 2.1), vec2(1000.0));
  }
  float sunPool(vec2 q) { return smoothstep(0.3, 0.74, pfbm(q * 1.3 + vec2(0.0, 5.1) - vec2(2.0 * uT, 0.0), vec2(2.0, 1000.0))); }
  vec2 isoOf(vec2 uv) { return vec2(uv.x * uRes.x / uRes.y, uv.y); }`;

  const STRAND_VS = `${COMMON}
  in vec2 aStrand;  // side (-1 | 1), segment 0..SEG
  in vec2 aRoot;    // uv
  in vec4 aParam;   // length, width (CSS px), phase, curl
  in vec2 aKind;    // 0 grass, 1 petal, 2 stamen, 3 stem; angle of a flower part
  out vec2 vDir;
  out vec3 vColor;
  const int SEG = ${SEG};

  vec3 grass(float v) {
    vec3 c = mix(vec3(0.05, 0.11, 0.045), vec3(0.17, 0.28, 0.08), smoothstep(0.0, 0.35, v));
    c = mix(c, vec3(0.34, 0.49, 0.13), smoothstep(0.3, 0.62, v));
    c = mix(c, vec3(0.57, 0.72, 0.21), smoothstep(0.6, 0.86, v));
    return mix(c, vec3(0.80, 0.90, 0.40), smoothstep(0.86, 1.0, v));
  }

  void main() {
    vec2 q = isoOf(aRoot);
    float h = hill(q);
    float clump = pnoise(q * 17.0, vec2(1000.0));

    // the school: broad turning waves, sub-groups, a slow lean, and each
    // strand's own small motion
    float sub = pfbm(q * 2.2 - vec2(4.0 * uT, 0.0), vec2(4.0, 1000.0)) * 2.0 - 1.0;
    float gust = smoothstep(0.25, 0.9, (0.5 + 0.5 * sin(TAU * 1.1 * q.x - TAU * 3.0 * uT))
                 * (0.5 + 0.9 * pfbm(q * 4.0 - vec2(8.0 * uT, 0.0), vec2(8.0, 1000.0))));
    float amp = (0.55 + 0.35 * gust) * (1.0 + 0.3 * uWind);
    float own = (0.1 * sin(TAU * 6.0 * uT + aParam.z) + 0.05 * sin(TAU * 9.0 * uT + aParam.z * 1.7))
                * (1.0 + 0.3 * uWind);

    int kind = int(aKind.x + 0.5);
    float base = 1.08 + (pnoise(q * 5.0 + 31.0, vec2(1000.0)) - 0.5) * 1.5 + (fract(aParam.z * 0.731) - 0.5) * 0.35;
    float curl = aParam.w;
    float L = aParam.x * uScale, W = aParam.y * uScale;
    if (kind == 0) L *= 0.65 + 0.7 * clump;

    int seg = int(aStrand.y + 0.5);
    float sHere = aStrand.y / float(SEG);
    vec2 pos = aRoot * uRes;
    float angHere = 0.0;

    // part around the cursor
    vec2 centre = kind == 0 ? pos + vec2(cos(base), sin(base)) * L * 0.5 : pos;
    vec2 push = texture(tPush, centre / uGrid).rg;
    if (kind == 0) pos += push * 22.0 * uScale;

    if (kind > 0) {
      // a flower head rides on the grass around it
      float w = sin(TAU * (1.25 * q.x + 0.3 * q.y) - TAU * 3.0 * uT + 2.0 * sub);
      pos.x -= (0.62 * w + 0.38 * sub) * amp * 9.0 * uScale;
      base = aKind.y;
    }
    for (int i = 0; i <= SEG; i++) {
      float s = i == seg ? sHere : (float(i) + 0.5) / float(SEG);
      float a;
      if (kind == 0) {
        float wave = sin(TAU * (1.25 * q.x + 0.3 * q.y) - TAU * 3.0 * (uT - 0.03 * s) + 2.0 * sub);
        float heading = 0.62 * wave + 0.38 * sub + 0.18 * sin(TAU * uT);
        a = base + curl * s + clamp(heading * amp + own, -1.2, 1.2) * pow(s, 1.1);
      } else {
        a = base + curl * pow(s, 1.4) + own * 0.8 * s;
      }
      if (kind == 0) a += (cos(a) * push.y - sin(a) * push.x) * 1.25 * sqrt(s);
      if (i == seg) { angHere = a; break; }
      pos += vec2(cos(a), sin(a)) * L / float(SEG);
    }
    vec2 dir = vec2(cos(angHere), sin(angHere));
    float taper = kind == 1 ? sin(3.14159 * min(0.92, 0.12 + sHere)) + 0.15 : 1.0 - 0.8 * sHere;
    if (kind == 2 && seg == SEG) taper = 1.6; // anther
    pos += vec2(-dir.y, dir.x) * 0.5 * W * taper * aStrand.x;
    // flower heads slide aside whole; their stems stay planted
    if (kind > 0) pos += push * 58.0 * uScale * (kind == 3 ? 1.0 - sHere : 1.0);
    vDir = dir;

    float sun = sunPool(q);
    float z;
    if (kind == 0) {
      // lit from the upper left: slopes facing the sun are bright
      float slope = hill(q + vec2(-0.05, 0.035)) - h;
      float v = clamp(0.48 + (h - 0.5) * 0.9 - slope * 2.6 + (clump - 0.5) * 0.34
                      + (fract(aParam.z * 3.17) - 0.5) * 0.2 + (sun - 0.5) * 0.26 + gust * 0.08, 0.0, 1.0);
      v *= 1.0 - 0.35 * smoothstep(0.55, 1.0, aRoot.x) * smoothstep(0.35, 0.9, aRoot.y);
      vColor = grass(v) * mix(0.6, 1.14, pow(sHere, 0.7));
      z = 0.9 - 0.8 * (0.65 * clump + 0.35 * fract(aParam.z * 5.77));
    } else if (kind == 3) {
      vColor = mix(vec3(0.20, 0.36, 0.12), vec3(0.52, 0.72, 0.28), 1.0 - sHere);
      z = -0.3;
    } else {
      vec3 deep = vec3(0.62, 0.02, 0.07), mid = vec3(0.96, 0.09, 0.12), pale = vec3(1.0, 0.48, 0.50);
      vColor = kind == 1 ? mix(deep, mid, smoothstep(0.0, 0.8, sHere)) : mix(mid, pale, sHere);
      vColor *= 0.92 + 0.16 * sun;
      z = kind == 1 ? -0.4 - 0.1 * fract(aParam.z * 2.3) : -0.6;
    }
    gl_Position = vec4(pos / uRes * 2.0 - 1.0, z, 1.0);
  }`;

  // colour, plus the strand's heading as a doubled-angle vector
  const STRAND_FS = `${COMMON}
  in vec2 vDir;
  in vec3 vColor;
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outDir;
  void main() {
    outColor = vec4(vColor, 1.0);
    vec2 d = vec2(vDir.x * vDir.x - vDir.y * vDir.y, 2.0 * vDir.x * vDir.y);
    outDir = vec4(0.5 + 0.5 * d, 1.0, 1.0);
  }`;

  const QUAD_VS = `#version 300 es
  void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

  // one texel per glyph cell: mean colour, heading bin and how much they agree
  const REDUCE_FS = `#version 300 es
  precision highp float;
  uniform sampler2D tColor, tDir;
  out vec4 outColor;
  void main() {
    ivec2 base = ivec2(gl_FragCoord.xy) * ivec2(${CW}, ${CH});
    ivec2 edge = textureSize(tColor, 0) - 1;
    vec3 sum = vec3(0.0), mx = vec3(0.0), dir = vec3(0.0);
    for (int y = 0; y < ${CH}; y++) for (int x = 0; x < ${CW}; x++) {
      ivec2 p = min(base + ivec2(x, y), edge);
      vec3 c = texelFetch(tColor, p, 0).rgb;
      sum += c; mx = max(mx, c);
      vec4 d = texelFetch(tDir, p, 0);
      dir += vec3((d.rg * 2.0 - 1.0) * d.b, d.b);
    }
    float coh = dir.z > 1e-4 ? length(dir.xy) / dir.z : 0.0;
    float theta = dir.z > 1e-4 ? mod(0.5 * atan(dir.y, dir.x), 3.14159265) : 0.0;
    float bin = mod(floor(theta / (3.14159265 / ${BINS}.0) + 0.5), ${BINS}.0);
    float conf = floor(clamp(coh * smoothstep(0.15, 0.6, dir.z / ${CW * CH}.0), 0.0, 1.0) * 15.0);
    outColor = vec4(mix(sum / ${CW * CH}.0, mx, 0.3), (bin * 16.0 + conf) / 255.0);
  }`;

  const drawFs = (glyphs, ramp) => `#version 300 es
  precision highp float;
  uniform sampler2D tCells, tAtlas;
  uniform vec2 uRes;
  uniform float uCover[${glyphs}];
  uniform float uNight, uGold; // 0..1, from the sun's height
  uniform float uDawn; // 1 while the sun is climbing
  out vec4 outColor;
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  void main() {
    ivec2 fc = ivec2(gl_FragCoord.xy);
    ivec2 size = ivec2(${CW}, ${CH});
    vec4 texel = texelFetch(tCells, fc / size, 0);
    ivec2 local = fc - (fc / size) * size;
    vec3 c = texel.rgb;
    float l = luma(c);
    float packed = floor(texel.a * 255.0 + 0.5);
    float bin = floor(packed / 16.0), conf = (packed - bin * 16.0) / 15.0;
    float red = smoothstep(0.15, 0.5, c.r - c.g); // flowers
    float v = smoothstep(0.0, 0.8, max(l, red * 0.6));
    int idx;
    if (conf > 0.3 && v > 0.03) {
      float weight = v < 0.12 ? 0.0 : v < 0.35 ? 1.0 : v < 0.65 ? 2.0 : 3.0;
      idx = ${ramp} + int(weight * ${BINS}.0 + bin);
    } else {
      idx = int(clamp(floor(pow(v, 1.3) * ${ramp}.0), 0.0, ${ramp - 1}.0));
    }
    float m = texelFetch(tAtlas, ivec2(idx * ${CW} + local.x, local.y), 0).r;
    float f = uCover[idx];
    // colour solve: strokes a step brighter than the cell, glow behind them
    // set so the cell still averages to the right colour
    float target = l * (0.84 + 0.17 * smoothstep(0.15, 0.7, l)) * (1.0 + 0.4 * red);
    float mx = max(c.r, max(c.g, c.b));
    vec3 hue = c / max(mx, 1e-4);
    float boost = mix(1.75, 1.3, smoothstep(0.2, 0.7, l));
    float gv = min(min(1.0, mx * boost), target / max(f * max(luma(hue), 1e-4), 1e-4));
    vec3 ink = hue * gv;
    ink = mix(ink, vec3(luma(ink)) * vec3(1.04, 1.0, 0.82), 0.3 * smoothstep(0.75, 1.0, gv) * step(c.b, c.g));
    float b = f < 0.999 ? clamp((target - f * luma(ink)) / ((1.0 - f) * max(l, 1e-4)), 0.0, 1.0 / max(mx, 1e-4)) : 0.0;
    vec3 col = m > 0.5 ? ink : c * b;
    col = mix(col, c * (m > 0.5 ? 1.15 : 0.8), red); // keep the red solid
    vec2 vg = (gl_FragCoord.xy / uRes - 0.5) * vec2(1.15, 0.85);
    col *= 1.0 - 0.25 * pow(clamp(dot(vg, vg) * 2.4, 0.0, 1.0), 1.6);
    // sunset glows warm and sunrise is cooler; night is dim, blue moonlight
    col *= mix(vec3(1.0), mix(vec3(1.16, 0.84, 0.62), vec3(1.02, 0.90, 0.88), uDawn), uGold);
    vec3 moon = mix(col, luma(col) * vec3(0.55, 0.78, 1.35), 0.7 - 0.5 * red); // lilies stay red
    col = mix(col, moon * (0.46 + 0.22 * red), uNight);
    outColor = vec4(col, 1.0);
  }`;

  // each firefly is a quad lit cell by cell, so it glows in the same glyphs
  const FLY_VS = `#version 300 es
  precision highp float;
  uniform vec2 uRes;
  uniform float uScale;
  uniform vec3 uFly[64]; // x, y (buffer px), brightness
  flat out vec3 vFly;
  void main() {
    vFly = uFly[gl_InstanceID];
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    gl_Position = vec4((vFly.xy + corner * 24.0 * uScale) / uRes * 2.0 - 1.0, 0.0, 1.0);
  }`;

  const flyFs = (ramp) => `#version 300 es
  precision highp float;
  uniform sampler2D tAtlas;
  uniform float uScale;
  flat in vec3 vFly;
  out vec4 outColor;
  void main() {
    ivec2 size = ivec2(${CW}, ${CH});
    ivec2 fc = ivec2(gl_FragCoord.xy);
    ivec2 local = fc - (fc / size) * size;
    vec2 centre = vec2(fc / size * size) + vec2(size) * 0.5;
    float core = exp(-pow(length(centre - vFly.xy) / (4.3 * uScale), 2.0));
    int idx = int(clamp(core * ${ramp}.0, 0.0, ${ramp - 1}.0));
    float ink = texelFetch(tAtlas, ivec2(idx * ${CW} + local.x, local.y), 0).r;
    float r = length(gl_FragCoord.xy - vFly.xy) / uScale;
    float halo = exp(-r * r / 52.0) * 0.55 + exp(-r / 6.0) * 0.16 * smoothstep(24.0, 12.0, r);
    vec3 glow = vec3(0.93, 1.0, 0.45);
    outColor = vec4(glow * (ink * core * 1.2 + halo) * vFly.z, 1.0);
  }`;

  // ---- glyph atlas -------------------------------------------------------------

  const RAMP = [ // dim to bright, for cells with no clear direction
    "..... ..... ..... ..... ..... ..... .....",
    "..... ..... ..... ..... ..... ..#.. .....",
    "..... ..... ..#.. ..... ..... ..#.. .....",
    "..... ..... ..... .###. ..... ..... .....",
    "..... ..... ..#.. .###. ..#.. ..... .....",
    "..... ..... .###. ..... .###. ..... .....",
    "..... ..... ..##. .#..# .#..# ..##. .....",
    "..... ..#.. #.#.# .###. #.#.# ..#.. .....",
    "..... .#.#. ##### .#.#. ##### .#.#. .....",
    "..##. .#..# .#.## .#.## .#... ..### .....",
  ].map((g) => g.split(" ").reverse()); // bottom row first, as GL reads it

  function strokeGlyph(theta, halfLen, halfThick) {
    const out = [];
    const dx = Math.cos(theta), dy = Math.sin(theta);
    for (let y = 0; y < CH; y++) {
      let row = "";
      for (let x = 0; x < CW; x++) {
        let hit = 0;
        if (x < CW - 1 && y > 0) {
          for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
            const px = x + (sx + 0.5) / 4 - 1.5, py = y + (sy + 0.5) / 4 - 3.5;
            if (Math.abs(-px * dy + py * dx) <= halfThick &&
                Math.abs(px * dx + py * dy) <= halfLen) hit++;
          }
        }
        row += hit >= 5 ? "#" : ".";
      }
      out.push(row);
    }
    return out;
  }

  function fitStroke(theta, halfLen, target) {
    let best = null, bestCost = Infinity;
    for (let hl = 0.8; hl <= 4.6; hl += 0.1) {
      for (let ht = 0.2; ht <= hl * 0.5; ht += 0.05) {
        const g = strokeGlyph(theta, hl, ht);
        const lit = g.join("").split("#").length - 1;
        const cost = Math.abs(lit - target) * 10 + Math.abs(hl - halfLen) + ht * 0.1;
        if (cost < bestCost) { best = g; bestCost = cost; }
      }
    }
    return best;
  }

  const glyphs = [...RAMP];
  for (const [halfLen, lit] of WEIGHTS) {
    for (let b = 0; b < BINS; b++) glyphs.push(fitStroke((b / BINS) * Math.PI, halfLen, lit));
  }
  const covers = glyphs.map((g) => (g.join("").split("#").length - 1) / (CW * CH));

  // ---- GL plumbing ---------------------------------------------------------------

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p));
    const u = {};
    for (const n of ["uRes", "uT", "uWind", "uScale", "tPush", "uGrid", "uNight", "uGold", "uDawn", "uFly", "uCover", "tColor", "tDir", "tCells", "tAtlas"]) {
      u[n] = gl.getUniformLocation(p, n);
    }
    return { p, u };
  }

  function texture(w, h, data) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- the field -------------------------------------------------------------------

  // Per instance: root x, y, length, width, phase, curl, kind, angle.
  function plant(w, h) {
    const rand = mulberry32(640);
    const data = [];
    const count = Math.min(150000, Math.round((w * h) / 10));
    const cols = Math.ceil(Math.sqrt(count * (w / h))), rows = Math.ceil(count / cols);
    for (let i = 0; i < count; i++) {
      data.push(
        -0.06 + (((i % cols) + rand()) / cols) * 1.1,
        -0.1 + ((Math.floor(i / cols) + rand()) / rows) * 1.12,
        30 + 44 * rand(), 2.0 + 1.8 * rand(), rand() * Math.PI * 2, (rand() - 0.5) * 0.6, 0, 0);
    }

    // flowers grow in batches, one per patch of a loose grid
    const patch = w < 660 ? 190 : 300;
    const nx = Math.max(2, Math.round(w / patch)), ny = Math.max(3, Math.round(h / patch));
    for (let gy = 0; gy < ny; gy++) {
      for (let gx = 0; gx < nx; gx++) {
        if (rand() < 0.2) continue;
        const cx = ((gx + 0.2 + 0.6 * rand()) / nx) * w;
        const cy = ((gy + 0.2 + 0.6 * rand()) / ny) * h; // px from the bottom
        const heads = 3 + Math.floor(rand() * 6);
        for (let k = 0; k < heads; k++) {
          const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * (28 + heads * 8);
          head(data, rand, w, h, cx + Math.cos(a) * r * 1.4, cy + Math.sin(a) * r * 0.8,
            0.7 + 0.45 * rand());
        }
      }
    }
    return new Float32Array(data);
  }

  // One small spider lily: curled petals all round, long stamens sweeping up.
  function head(data, rand, w, h, x, y, size) {
    const spin = rand();
    const stem = (34 + 14 * rand()) * size;
    data.push(x / w, y / h, stem, 3.0 * size, rand() * 6.28, (rand() - 0.5) * 0.5, 3, -Math.PI / 2);
    for (let i = 0; i < 7; i++) {
      const a = ((i + spin) / 7) * Math.PI * 2;
      const curl = (Math.cos(a) > 0 ? -1 : 1) * (1.3 + rand() * 1.1); // rolls downward
      data.push(x / w, y / h, (17 + 5 * rand()) * size, 3.6 * size, rand() * 6.28, curl, 1, a);
    }
    for (let i = 0; i < 6; i++) {
      const side = (i - 2.5) / 2.5;
      const a = Math.PI / 2 - side * 1.7;
      data.push(x / w, y / h, (28 + 7 * rand()) * size, 1.5 * size, rand() * 6.28, side * 1.25, 2, a);
    }
  }

  const strand = program(STRAND_VS, STRAND_FS);
  const reduce = program(QUAD_VS, REDUCE_FS);
  const glyph = program(QUAD_VS, drawFs(glyphs.length, RAMP.length));

  const atlasW = CW * glyphs.length;
  const atlasData = new Uint8Array(atlasW * CH * 4);
  glyphs.forEach((g, gi) => {
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      if (g[y][x] === "#") atlasData.fill(255, (y * atlasW + gi * CW + x) * 4, (y * atlasW + gi * CW + x) * 4 + 4);
    }
  });
  const atlas = texture(atlasW, CH, atlasData);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const shape = [];
  for (let i = 0; i <= SEG; i++) shape.push(-1, i, 1, i);
  const shapeBuf = gl.createBuffer(), instanceBuf = gl.createBuffer();
  function attrib(name, size, stride, offset, divisor) {
    const loc = gl.getAttribLocation(strand.p, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    gl.vertexAttribDivisor(loc, divisor);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, shapeBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape), gl.STATIC_DRAW);
  attrib("aStrand", 2, 0, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
  attrib("aRoot", 2, 32, 0, 1);
  attrib("aParam", 4, 32, 8, 1);
  attrib("aKind", 2, 32, 24, 1);
  const quadVao = gl.createVertexArray();

  // ---- day, night and fireflies ----------------------------------------------------

  // Height of the sun over Sydney in degrees, from the clock alone, so it is
  // right for every visitor and through the seasons and daylight saving.
  function sunHeight(ms) {
    const rad = Math.PI / 180;
    const d = ms / 86400000 - 10957.5; // days since noon, 1 Jan 2000 UTC
    const g = (357.529 + 0.98560028 * d) * rad;
    const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
    const tilt = 23.439 * rad;
    const ra = Math.atan2(Math.cos(tilt) * Math.sin(L), Math.cos(L));
    const dec = Math.asin(Math.sin(tilt) * Math.sin(L));
    const hour = (280.46061837 + 360.98564736629 * d + 151.21) * rad - ra;
    const lat = -33.87 * rad;
    return Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hour)) / rad;
  }

  // The switch in the corner picks a look; "live" follows the sun. ?time=night
  // and the like open the page on that look.
  const LOOKS = { day: 40, sunrise: 1, sunset: 1, night: -20 };
  const asked = new URLSearchParams(location.search).get("time");
  let mode = Object.hasOwn(LOOKS, asked) ? asked : "live";
  let light = null, lightAt = 0; // what is on screen, easing towards the choice

  function daylight() {
    const now = performance.now();
    const live = mode === "live";
    const sun = live ? sunHeight(Date.now()) : LOOKS[mode];
    const t = Math.max(0, Math.min(1, (6 - sun) / 14)); // dark once 8 degrees under
    const goal = {
      night: t * t * (3 - 2 * t),
      gold: Math.exp(-Math.pow((sun - 2) / 7, 2)),
      // the glow is only visible near the horizon, so this never flips on screen
      dawn: mode === "sunrise" || (live && sunHeight(Date.now() + 600000) > sun) ? 1 : 0,
    };
    const ease = light && !reduced ? 1 - Math.exp(-Math.min(0.1, (now - lightAt) / 1000) * 2.5) : 1;
    light = light || { ...goal };
    for (const key in goal) light[key] += (goal[key] - light[key]) * ease;
    lightAt = now;
    return light;
  }

  const flyProgram = program(FLY_VS, flyFs(RAMP.length));
  const flyData = new Float32Array(64 * 3);
  let flies = [];

  function releaseFlies() {
    const rand = mulberry32(1788);
    const count = cssW < 660 ? 20 : Math.min(64, Math.round((cssW * cssH) / 28000));
    flies = Array.from({ length: count }, () => ({
      x: rand() * cssW, y: rand() * cssH, // CSS px from the bottom left
      ax: 25 + 55 * rand(), ay: 18 + 40 * rand(),
      fx: 0.12 + 0.22 * rand(), fy: 0.16 + 0.28 * rand(),
      blink: 0.9 + 1.3 * rand(), phase: rand() * Math.PI * 2,
    }));
  }

  function drawFlies(seconds, night) {
    const shown = Math.max(0, Math.min(1, (night - 0.45) / 0.4));
    if (shown === 0) return;
    flies.forEach((f, i) => {
      // two slow loops each, so no path visibly repeats
      const x = f.x + f.ax * Math.sin(seconds * f.fx * 2 + f.phase) + f.ax * 0.4 * Math.sin(seconds * f.fy * 3.7);
      const y = f.y + f.ay * Math.sin(seconds * f.fy * 2 + f.phase * 1.7) + f.ay * 0.4 * Math.cos(seconds * f.fx * 4.3);
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(seconds * f.blink + f.phase * 3), 3);
      flyData.set([x * scale, y * scale, shown * (0.12 + 0.88 * pulse)], i * 3);
    });
    gl.useProgram(flyProgram.p);
    gl.uniform2f(flyProgram.u.uRes, W, H);
    gl.uniform1f(flyProgram.u.uScale, scale);
    gl.uniform3fv(flyProgram.u.uFly, flyData);
    bind(0, atlas);
    gl.uniform1i(flyProgram.u.tAtlas, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, flies.length);
    gl.disable(gl.BLEND);
  }

  // one spring per grid point: where it is, how fast it moves, where it is heading
  const pushTex = gl.createTexture();
  let gridW = 0, gridH = 0, at, speed, goal;
  let W = 0, H = 0, scale = 1, instances = 0, targets = null, cssW = 0, cssH = 0;

  function resize() {
    // phones resize as the address bar slides; don't replant for that
    if (box.clientWidth === cssW && Math.abs(box.clientHeight - cssH) < 120) return;
    cssW = box.clientWidth;
    cssH = box.clientHeight;
    // glyphs stay 5x7 device pixels, capped so large screens stay smooth
    scale = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, 2560 / cssW));
    W = canvas.width = Math.round(cssW * scale);
    H = canvas.height = Math.round(cssH * scale);

    gridW = Math.ceil(cssW / GRID) + 1;
    gridH = Math.ceil(cssH / GRID) + 1;
    at = new Float32Array(gridW * gridH * 2);
    speed = new Float32Array(gridW * gridH * 2);
    goal = new Float32Array(gridW * gridH * 2);
    gl.bindTexture(gl.TEXTURE_2D, pushTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, gridW, gridH, 0, gl.RG, gl.FLOAT, at);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    releaseFlies();
    const data = plant(cssW, cssH);
    instances = data.length / 8;
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);

    if (targets) {
      targets.textures.forEach((t) => gl.deleteTexture(t));
      targets.buffers.forEach((f) => gl.deleteFramebuffer(f));
      gl.deleteRenderbuffer(targets.depth);
    }
    const cols = Math.ceil(W / CW), rows = Math.ceil(H / CH);
    const color = texture(W, H, null), dir = texture(W, H, null), cells = texture(cols, rows, null);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, W, H);
    const field = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, field);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, dir, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    const cellBuf = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, cellBuf);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cells, 0);
    targets = { color, dir, cells, cols, rows, depth, field, cellBuf, textures: [color, dir, cells], buffers: [field, cellBuf] };
  }

  function bind(unit, tex) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  function draw(phase) {
    const { night, gold, dawn } = daylight();
    // 1. the strands
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.field);
    gl.viewport(0, 0, W, H);
    gl.clearBufferfv(gl.COLOR, 0, [0.08, 0.15, 0.05, 1]);
    gl.clearBufferfv(gl.COLOR, 1, [0.5, 0.5, 0, 0]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(strand.p);
    gl.uniform2f(strand.u.uRes, W, H);
    gl.uniform1f(strand.u.uT, phase);
    gl.uniform1f(strand.u.uWind, night);
    gl.uniform1f(strand.u.uScale, scale);
    bind(0, pushTex);
    gl.uniform1i(strand.u.tPush, 0);
    gl.uniform2f(strand.u.uGrid, gridW * GRID * scale, gridH * GRID * scale);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEG + 1) * 2, instances);

    // 2. one value per glyph cell
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(quadVao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.cellBuf);
    gl.viewport(0, 0, targets.cols, targets.rows);
    gl.useProgram(reduce.p);
    bind(0, targets.color);
    bind(1, targets.dir);
    gl.uniform1i(reduce.u.tColor, 0);
    gl.uniform1i(reduce.u.tDir, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 3. glyphs to the screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(glyph.p);
    bind(0, targets.cells);
    bind(1, atlas);
    gl.uniform1i(glyph.u.tCells, 0);
    gl.uniform1i(glyph.u.tAtlas, 1);
    gl.uniform2f(glyph.u.uRes, W, H);
    gl.uniform1fv(glyph.u.uCover, covers);
    gl.uniform1f(glyph.u.uDawn, dawn);
    gl.uniform1f(glyph.u.uNight, night);
    gl.uniform1f(glyph.u.uGold, gold);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 4. fireflies over the top
    drawFlies(performance.now() / 1000, night);
  }

  // ---- cursor and finger -----------------------------------------------------------

  const pointer = { x: 0, y: 0, fromX: 0, fromY: 0, on: false };
  let stirring = false;

  function point(x, y) {
    // arriving somewhere new is not a sweep from where it left
    if (!pointer.on) { pointer.fromX = x; pointer.fromY = y; }
    pointer.x = x; pointer.y = y; pointer.on = true;
  }
  const lift = () => { pointer.on = false; };
  const touched = (e) => point(e.touches[0].clientX, e.touches[0].clientY);
  addEventListener("pointermove", (e) => point(e.clientX, e.clientY), { passive: true });
  addEventListener("pointerdown", (e) => point(e.clientX, e.clientY), { passive: true });
  addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") lift(); });
  addEventListener("touchstart", touched, { passive: true });
  addEventListener("touchmove", touched, { passive: true });
  addEventListener("touchend", lift);
  addEventListener("blur", lift);
  document.documentElement.addEventListener("mouseleave", lift);

  // The island stirs the field too, like a puff of air from its outline: outward
  // as it opens and back in, more gently, as it closes. Each spot is eased into
  // it and the edge of the gust is uneven, so no ring can be seen.
  // CSS px/s, CSS px, spring speed given, seconds each spot is pushed for
  const WAVE = { speed: 520, reach: 300, kick: 11, push: 0.32 };
  let waves = [];

  addEventListener("island", (e) => {
    const island = document.querySelector(".island");
    if (!island || reduced) return;
    const r = island.getBoundingClientRect();
    waves.push({
      // the rectangle inside the island's rounded corners, measured from the bottom
      left: r.left + 36, right: r.right - 36, low: cssH - r.bottom + 36, high: cssH - r.top,
      strength: e.detail.open ? 1 : -0.6,
      age: e.detail.open ? -0.1 : 0, // opening hits once the shape has mostly arrived
    });
    waves = waves.slice(-3);
    stirring = true;
  });

  function ripple(dt) {
    for (const wave of waves) {
      wave.age += dt;
      for (let gy = 0, i = 0; gy < gridH; gy++) {
        for (let gx = 0; gx < gridW; gx++, i += 2) {
          const px = (gx + 0.5) * GRID, py = (gy + 0.5) * GRID;
          const dx = px - Math.max(wave.left, Math.min(wave.right, px));
          const dy = py - Math.max(wave.low, Math.min(wave.high, py));
          const from = Math.hypot(dx, dy);
          const d = Math.max(0, from - 36); // distance outside the island
          if (d >= WAVE.reach || from === 0) continue;
          const uneven = Math.sin(px * 0.031 + py * 0.017) + Math.sin(py * 0.043 - px * 0.012);
          const u = (wave.age - d / WAVE.speed - 0.035 * uneven) / WAVE.push; // 0..1 while pushed
          if (u <= 0 || u >= 1) continue;
          const swell = (2 / WAVE.push) * Math.pow(Math.sin(Math.PI * u), 2); // sums to 1
          const fall = Math.pow(1 - d / WAVE.reach, 1.5) * (1 + 0.2 * uneven);
          const kick = wave.strength * WAVE.kick * fall * swell * dt;
          speed[i] += (dx / from) * kick;
          speed[i + 1] += (dy / from) * kick;
        }
      }
    }
    waves = waves.filter((wave) => wave.age < WAVE.reach / WAVE.speed + WAVE.push + 0.1);
  }

  // Push every spring near the path the cursor took since the last frame, then
  // let them all move. A spot keeps its goal for a moment and eases off it, and
  // the spring never jumps, so quick passes and returns stay fluid.
  function stir(dt) {
    const ax = pointer.fromX, ay = cssH - pointer.fromY;
    const bx = pointer.x, by = cssH - pointer.y;
    pointer.fromX = pointer.x; pointer.fromY = pointer.y;
    const abx = bx - ax, aby = by - ay, ab2 = abx * abx + aby * aby;
    const fade = Math.exp(-dt * 2.6);
    const steps = Math.max(1, Math.ceil(dt / 0.016));
    const h = dt / steps;
    let moving = waves.length; // stay at full rate while a ring is travelling
    ripple(dt);
    for (let gy = 0, i = 0; gy < gridH; gy++) {
      for (let gx = 0; gx < gridW; gx++, i += 2) {
        goal[i] *= fade;
        goal[i + 1] *= fade;
        if (pointer.on) {
          const px = (gx + 0.5) * GRID, py = (gy + 0.5) * GRID;
          const u = ab2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / ab2)) : 0;
          const dx = px - ax - abx * u, dy = py - ay - aby * u;
          const r = Math.hypot(dx, dy) / REACH;
          if (r < 1 && r > 0) {
            const edge = 1 - r * r;
            const force = edge * edge * Math.min(1, r * 5);
            if (force >= Math.hypot(goal[i], goal[i + 1])) {
              goal[i] = (dx / (r * REACH)) * force;
              goal[i + 1] = (dy / (r * REACH)) * force;
            }
          }
        }
        for (let k = i; k < i + 2; k++) {
          for (let n = 0; n < steps; n++) {
            speed[k] += ((goal[k] - at[k]) * 70 - speed[k] * 15) * h;
            at[k] += speed[k] * h;
          }
          moving = Math.max(moving, Math.abs(at[k]), Math.abs(speed[k]));
        }
      }
    }
    stirring = moving > 0.004;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pushTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gridW, gridH, gl.RG, gl.FLOAT, at);
  }

  let last = 0, phase = 0.2;
  function frame(now) {
    requestAnimationFrame(frame);
    if (now - last < 1000 / (stirring || pointer.on ? 60 : FPS) - 2) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    stir(dt);
    last = now;
    // the wind blows a little quicker at night; stepping the phase avoids jumps
    phase = (phase + (dt / LOOP) * (1 + 0.3 * (light ? light.night : 0))) % 1;
    draw(phase);
  }

  let resizeTimer;
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resize(); draw(phase); }, 150);
  });

  // Only the clock shows until it is hovered, tapped or tabbed to; it comes back
  // a moment after you leave. Picking the lit look again returns to live time.
  const clock = document.querySelector(".clock");
  if (clock) {
    const face = clock.querySelector(".clock-face");
    const looks = [...clock.querySelectorAll("[data-time]")];
    let closing = 0;
    const show = (open) => {
      clearTimeout(closing);
      clock.classList.toggle("open", open);
      face.setAttribute("aria-expanded", String(open));
    };
    const closeIn = (ms) => {
      clearTimeout(closing);
      closing = setTimeout(() => show(false), ms);
    };
    const mark = () => looks.forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.time === mode));
    });

    let touch = false;
    clock.addEventListener("pointerdown", (e) => { touch = e.pointerType !== "mouse"; });
    clock.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") show(true); });
    clock.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") closeIn(1200); });
    clock.addEventListener("click", (e) => {
      const button = e.target.closest("button");
      if (!button) return;
      if (button === face) {
        show(true);
        if (e.detail === 0) looks[0].focus(); // opened from the keyboard
        else if (touch) closeIn(4000);
        return;
      }
      mode = button.dataset.time === mode ? "live" : button.dataset.time;
      mark();
      if (touch) closeIn(1500);
      if (reduced) draw(phase);
    });
    clock.addEventListener("focusout", (e) => {
      if (!clock.contains(e.relatedTarget) && !clock.matches(":hover")) closeIn(1200);
    });
    clock.addEventListener("focusin", () => clearTimeout(closing));
    mark();
    clock.hidden = false;
  }

  resize();
  draw(phase);
  if (!reduced) requestAnimationFrame(frame);
  else setInterval(() => draw(phase), 60000); // the light still moves on
})();
