/* Decorative ASCII spider lilies (Lycoris radiata), in purple.
 *
 * Each plant is modelled in 3D: a bare scape, two papery bracts, and an umbel
 * of five flowers facing outwards. Every flower has six narrow, crinkled tepals
 * that roll right back, and six stamens plus a longer style that reach forward
 * and sweep upwards.
 *
 * The strokes are rendered the living-ascii way: each small cell records how
 * much of it is covered and which way the strands under it run, then draws a
 * 5x7 stroke glyph turned to match (8 angles x 4 weights).
 *
 * Stroke glyphs and dot ramp adapted from living-ascii
 * (https://github.com/yusen-dev/living-ascii).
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
  const host = document.getElementById("flowers");
  if (!host || !host.parentElement) return;
  const box = host.parentElement;

  const FPS = 60;
  const SPEED = 0.45; // global time scale; lower is calmer
  const TAU = Math.PI * 2;
  const CW = 5, CH = 7; // cell size, CSS px
  const UNIT = 6.6; // px; scales the stem's bow and sway
  const TONES = ["s", "d", "m", "p", "bs", "bd", "bm", "bp"];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%";
  const ctx = canvas.getContext("2d");
  box.appendChild(canvas);

  // ---- glyphs --------------------------------------------------------------

  const RAMP = [ // dim to bright, for cells where strands cross
    [".....", ".....", ".....", ".....", ".....", "..#..", "....."],
    [".....", ".....", "..#..", ".....", ".....", "..#..", "....."],
    [".....", ".....", "..#..", ".###.", "..#..", ".....", "....."],
    [".....", "..#..", "#.#.#", ".###.", "#.#.#", "..#..", "....."],
    [".....", ".#.#.", "#####", ".#.#.", "#####", ".#.#.", "....."],
  ];
  const ANTHER = [".....", ".....", ".##..", "####.", ".##..", ".....", "....."];
  const BINS = 8;
  const WEIGHTS = [[1.6, 3], [3.6, 6], [3.6, 10], [3.6, 14]]; // [half length, lit px]

  function strokeGlyph(theta, halfLen, halfThick) {
    const out = [];
    const dx = Math.cos(theta), dy = Math.sin(theta);
    for (let y = 0; y < 7; y++) {
      let row = "";
      for (let x = 0; x < 5; x++) {
        let hit = 0;
        if (x < 4 && y > 0) {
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
    return out.reverse(); // built with y up; stored top row first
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

  const GLYPHS = [...RAMP, ANTHER];
  const ANTHER_AT = RAMP.length, STROKES_AT = GLYPHS.length;
  for (const [halfLen, lit] of WEIGHTS) {
    for (let b = 0; b < BINS; b++) GLYPHS.push(fitStroke((b / BINS) * Math.PI, halfLen, lit));
  }

  // Colour and opacity per tone come from the stylesheet (.garden .s, .m, ...),
  // so light/dark theming stays in CSS. One glyph strip is baked per tone.
  let sheets = [], paint = [];
  function readPalette() {
    sheets = []; paint = [];
    for (const name of TONES) {
      const probe = document.createElement("i");
      probe.className = name;
      probe.style.display = "none";
      box.appendChild(probe);
      const cs = getComputedStyle(probe);
      const color = cs.color, alpha = parseFloat(cs.opacity);
      probe.remove();
      const sheet = document.createElement("canvas");
      sheet.width = 5 * GLYPHS.length;
      sheet.height = 7;
      const g = sheet.getContext("2d");
      g.fillStyle = color;
      GLYPHS.forEach((glyph, i) => glyph.forEach((row, y) => {
        for (let x = 0; x < 5; x++) if (row[x] === "#") g.fillRect(i * 5 + x, y, 1, 1);
      }));
      sheets.push(sheet);
      paint.push({ color, alpha });
    }
  }

  // ---- cell buffer ---------------------------------------------------------

  let cols = 0, rows = 0, W = 0, H = 0, t = 0, last = 0;
  let cover, dirC, dirS, tone, anther;

  function measure() {
    W = box.clientWidth;
    H = box.clientHeight;
    cols = Math.ceil(W / CW);
    rows = Math.ceil(H / CH);
    cover = new Float32Array(cols * rows);
    dirC = new Float32Array(cols * rows);
    dirS = new Float32Array(cols * rows);
    tone = new Uint8Array(cols * rows);
    anther = new Uint8Array(cols * rows);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    readPalette();
  }

  // Lay one sample of a strand over whatever is already in the cell. The
  // direction is stored doubled, so opposite headings agree.
  function deposit(x, y, area, c2, s2, tn) {
    const cx = Math.floor(x / CW), cy = Math.floor(y / CH);
    if (cx < 0 || cx >= cols || cy < 0 || cy >= rows) return;
    const i = cy * cols + cx;
    const a = area / (CW * CH);
    const keep = Math.max(0, 1 - a);
    if (a > cover[i] * 0.12) { tone[i] = tn; anther[i] = 0; }
    cover[i] = cover[i] * keep + a;
    dirC[i] = dirC[i] * keep + c2 * a;
    dirS[i] = dirS[i] * keep + s2 * a;
  }

  // Rasterise a polyline of screen points; width(u) is in px.
  function ribbon(pts, width, tn) {
    const n = pts.length - 1;
    for (let k = 0; k < n; k++) {
      const [x0, y0] = pts[k], [x1, y1] = pts[k + 1];
      const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
      if (len < 1e-3) continue;
      const ux = dx / len, uy = dy / len;
      const c2 = ux * ux - uy * uy, s2 = -2 * ux * uy;
      const w = width((k + 0.5) / n);
      const along = Math.ceil(len / 1.2), across = Math.max(1, Math.ceil(w / 1.2));
      const area = (len / along) * (w / across);
      for (let i = 0; i < along; i++) {
        for (let j = 0; j < across; j++) {
          const f = (i + 0.5) / along, o = ((j + 0.5) / across - 0.5) * w;
          deposit(x0 + dx * f - uy * o, y0 + dy * f + ux * o, area, c2, s2, tn);
        }
      }
    }
  }

  function dot(x, y, tn) {
    const cx = Math.floor(x / CW), cy = Math.floor(y / CH);
    if (cx < 0 || cx >= cols || cy < 0 || cy >= rows) return;
    const i = cy * cols + cx;
    cover[i] = 1; tone[i] = tn; anther[i] = 1;
  }

  // ---- the plant, in 3D (x right, y up, z towards the viewer) --------------

  const add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
  ];

  // Walk a curve from `start`, heading dir(u), for `length`.
  function curve(start, length, dir, n) {
    const pts = [start];
    let p = start;
    for (let k = 1; k <= n; k++) {
      p = add(p, unit(dir((k - 0.5) / n)), length / n);
      pts.push(p);
    }
    return pts;
  }

  // [azimuth (0 faces the viewer), elevation, pedicel length]. None points
  // straight out of the screen, so each bloom keeps its own silhouette.
  const FLOWERS = [
    [-1.65, 0.12, 1.35], [-0.7, -0.22, 1.1], [0.75, 0.32, 1.35],
    [1.7, -0.05, 1.35], [3.45, 0.5, 1.15],
  ];

  // Collect the strokes of one umbel, in units of tepal length around (0,0,0).
  function buildUmbel(time, tones) {
    const parts = [];
    const stroke = (pts, width, tn) => {
      const depth = pts.reduce((sum, p) => sum + p[2] + 0.3 * p[1], 0) / pts.length;
      parts.push({ pts, width, tn, depth });
    };

    FLOWERS.forEach(([az, el, reach], k) => {
      const A = unit([Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)]);
      const S = unit(cross(A, [0, 1, 0]));
      const U = cross(S, A);
      const back = Math.cos(az) < -0.2;
      const body = back ? tones.deep : tones.mid;
      const edge = back ? tones.mid : tones.pale;

      // short pedicel with the swollen green ovary under the flower
      const ped = curve([0, 0, 0], reach, (u) => add(A, [0, 1, 0], 0.9 * (1 - u)), 8);
      const throat = ped[ped.length - 1];
      stroke(ped, (u) => (u > 0.75 ? 0.09 : 0.035), tones.stem);

      // six tepals: out, then rolled back on themselves, with crinkled margins
      for (let i = 0; i < 6; i++) {
        const phi = (i / 6) * TAU + 0.52 + k * 0.4;
        const P = add([0, 0, 0].map((_, j) => U[j] * Math.cos(phi)), S, Math.sin(phi));
        const Q = cross(A, P);
        const breathe = 0.05 * Math.sin(time * 0.7 + i + k * 2);
        const rib = curve(throat, 0.95, (u) => {
          const bend = 0.55 + (3.0 + breathe) * Math.pow(u, 1.25);
          return add(A.map((v) => v * Math.cos(bend)), P, Math.sin(bend));
        }, 16);
        const n = rib.length - 1;
        const half = (u) => 0.058 * Math.sin(Math.PI * Math.min(1, 0.08 + u * 0.9));
        stroke(rib, (u) => 0.025 + half(u) * 1.3, body);
        for (const side of [-1, 1]) {
          const margin = rib.map((p, s) => {
            const u = s / n;
            const ripple = 0.026 * Math.sin(u * 22 + i * 1.9 + side);
            return add(add(p, Q, side * (half(u) + ripple * u)), P, ripple);
          });
          stroke(margin, () => 0.012, edge);
        }
      }

      // six stamens and the style: forward and slightly down, then sweeping up
      for (let i = 0; i < 7; i++) {
        const style = i === 6;
        const spread = style ? 0 : (i - 2.5) * 0.24;
        const droop = style ? 0.55 : 0.4 + 0.13 * ((i * 3) % 4);
        const len = style ? 2.35 : 1.8 + 0.09 * ((i * 5) % 6);
        const ph = k * 1.7 + i * 0.9;
        const pts = curve(throat, len, (u) => {
          // tips lag the base, so each gust travels up the filament
          const lag = Math.sin(time * 1.1 + ph - 2 * u) * 0.09 * u;
          let d = add(A, S, spread * (1 - 0.5 * u) + lag);
          d = add(d, U, -droop * (1 - u));
          return add(d, [0, 1, 0], 1.7 * (1 - Math.max(0, A[1])) * u * u + lag * 0.5);
        }, 22);
        stroke(pts, () => 0.017, back ? tones.deep : tones.mid);
        parts.push({ tip: pts[pts.length - 1], tn: edge, depth: parts[parts.length - 1].depth + 0.01 });
      }
    });

    // two thin bracts hanging from the top of the scape
    for (const side of [-1, 1]) {
      stroke(curve([0, 0, 0], 0.55, (u) => [side * (1 - u), 0.5 - 2 * u, 0.2], 8),
        (u) => 0.07 * (1 - u), tones.stem);
    }
    return parts.sort((a, b) => a.depth - b.depth);
  }

  // Project and draw an umbel with tepal length R px, its centre at (hx, hy),
  // leaned by `lean` radians. The view looks slightly down on the flower head.
  function umbel(hx, hy, R, lean, time, tones) {
    const ce = Math.cos(0.22), se = Math.sin(0.22);
    const cl = Math.cos(lean), sl = Math.sin(lean);
    const project = ([x, y, z]) => {
      const up = y * ce - z * se;
      return [hx + (x * cl + up * sl) * R, hy - (up * cl - x * sl) * R];
    };
    for (const part of buildUmbel(time, tones)) {
      if (part.tip) dot(...project(part.tip), part.tn);
      else ribbon(part.pts.map(project), (u) => Math.max(1.5, part.width(u) * R), part.tn);
    }
  }

  // Bare scape from the ground at baseX up to (headX, headY), bowing sideways
  // on the way and swaying gently near the top.
  function stem(baseX, headX, headY, bow, sway, freq, phase, time, tn, thick) {
    const pts = [];
    for (let k = 0; k <= 48; k++) {
      const u = k / 48;
      const x = baseX + (headX - baseX) * u + bow * Math.sin(u * Math.PI) +
        sway * u * u * (Math.sin(time * freq + phase + u * 1.3) +
          0.5 * Math.sin(time * freq * 0.43 + phase * 1.7 + u));
      pts.push([x, H + 4 - u * (H + 4 - headY)]);
    }
    ribbon(pts, (u) => thick * (1.15 - 0.3 * u), tn);
    return pts[pts.length - 1];
  }

  // Indices into TONES.
  const FRONT = { stem: 0, deep: 1, mid: 2, pale: 3 };
  const BACK = { stem: 4, deep: 5, mid: 6, pale: 7 };

  function draw(time) {
    cover.fill(0); dirC.fill(0); dirS.fill(0); anther.fill(0);
    const narrow = W < 660; // phones: fixed bend, small sway on top

    // Back plant (wide screens only): upper left, smaller and faint.
    if (!narrow) {
      const R = Math.max(30, Math.min(W * 0.055, H * 0.12));
      const [hx, hy] = stem(W * 0.04, W * 0.2, Math.max(H * 0.6, R * 3),
        -2 * UNIT, 4 * UNIT, 0.8, 0.6, time, BACK.stem, R * 0.09);
      umbel(hx, hy, R, (hx - W * 0.2) * 0.0018, time + 3, BACK);
    }

    // Front plant: big, its outer stamens almost touching the right edge.
    {
      const R = Math.max(42, Math.min(W * (narrow ? 0.14 : 0.11), H * 0.2));
      const headX = Math.max(W * 0.5, W - R * 3.5 - 8);
      const [hx, hy] = stem(Math.min(W - 36, headX + W * (narrow ? 0.24 : 0.1)), headX,
        Math.max(H * 0.68, R * 3), (narrow ? 2.5 : 3) * UNIT, (narrow ? -1.5 : -6) * UNIT,
        0.65, 2.4, time, FRONT.stem, R * 0.11);
      umbel(hx, hy, R, (hx - headX) * 0.0018, time, FRONT);
    }

    flush();
  }

  function flush() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < cover.length; i++) {
      const a = cover[i];
      if (a < 0.05) continue;
      const x = (i % cols) * CW, y = Math.floor(i / cols) * CH;
      const tn = tone[i];
      const { color, alpha } = paint[tn];
      let glyph;
      if (anther[i]) {
        glyph = ANTHER_AT;
      } else {
        // faint fill behind the strokes so broad parts read as solid
        if (a > 0.6) {
          ctx.globalAlpha = alpha * 0.12 * Math.min(1, a);
          ctx.fillStyle = color;
          ctx.fillRect(x, y, CW, CH);
        }
        if (Math.hypot(dirC[i], dirS[i]) / a > 0.3) {
          const theta = (0.5 * Math.atan2(dirS[i], dirC[i]) + Math.PI) % Math.PI;
          const bin = Math.round(theta / (Math.PI / BINS)) % BINS;
          const weight = a < 0.1 ? 0 : a < 0.22 ? 1 : a < 0.65 ? 2 : 3;
          glyph = STROKES_AT + weight * BINS + bin;
        } else {
          glyph = Math.min(RAMP.length - 1, Math.floor(a * RAMP.length));
        }
      }
      ctx.globalAlpha = alpha;
      ctx.drawImage(sheets[tn], glyph * 5, 0, 5, 7, x, y, CW, CH);
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (now - last < 1000 / FPS - 2) return;
    last = now;
    t = (now / 1000) * SPEED;
    draw(t);
  }

  let resizeTimer;
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { measure(); draw(t); }, 120);
  });

  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { readPalette(); draw(t); });
  measure();
  draw(0);
  if (!reduced) requestAnimationFrame(frame);
})();
