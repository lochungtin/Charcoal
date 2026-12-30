// Image -> ASCII conversion. No DOM access, so it runs in the browser and in Node (see test/).
//
// The text style is a port of scripts/ascii2.py: flat areas use a plain density ramp, and cells that
// contain a strong edge use the character whose shape matches best. The Braille style draws with dots.
//
//   const base = Ascii.prepare(rgba, cols, rows, "dark");   // slow part, independent of the sliders
//   const text = Ascii.convert(base, { brightness: 0, contrast: 1, detail: 1, style: "text", glyphs });
(function (root) {
  "use strict";

  // A character cell is 9 wide by 20 tall, which matches GitHub code blocks.
  const CELL_ASPECT = 9 / 20;
  // Width / height of a cell in each style. Braille characters are wider than letters in most fonts.
  const ASPECTS = { text: CELL_ASPECT, braille: 1 / 2 };
  // Each cell is sampled as CELL_W x CELL_H pixels, then compared as SUB_W x SUB_H blocks.
  const CELL_W = 6, CELL_H = 10;
  const SUB_W = 3, SUB_H = 5, SUBS = SUB_W * SUB_H;

  const RAMP = " .:-=+*#%@";
  const BRAILLE = 0x2800; // the empty character; each dot adds a bit
  const FILLER_DOT = 0x04;
  // Neither set has a backtick, so the result can never close a Markdown code fence.
  const PUNCTUATION = " .,:;'\"-_~=+*^/\\|()[]<>#%@";
  const FULL = " .,:;'\"-_~=+*^/\\|()[]{}<>!iltfrjxnvczoahkbdpqwmLTYJCUXZO0Q#%&8B$@MW";

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  // Letters read as noise in small pictures, so those only get punctuation, and fewer edges.
  function edgeStyle(cols) {
    return cols < 70 ? { chars: PUNCTUATION, threshold: 0.16 } : { chars: FULL, threshold: 0.11 };
  }

  // Perceived brightness of a colour, on the same scale as its channels.
  const brightness = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

  // Lines per column that keep an image's proportions.
  function rowsPerColumn(imageWidth, imageHeight, style = "text") {
    return (imageHeight / imageWidth) * ASPECTS[style];
  }

  // ---- Blur: three box passes approximate a Gaussian, at a cost independent of sigma ----

  function boxRadii(sigma) {
    const ideal = Math.sqrt(4 * sigma * sigma + 1);
    let lower = Math.floor(ideal);
    if (lower % 2 === 0) lower--;
    const m = Math.round((12 * sigma * sigma - 3 * lower * lower - 12 * lower - 9) / (-4 * lower - 4));
    return [0, 1, 2].map((i) => ((i < m ? lower : lower + 2) - 1) / 2);
  }

  function boxRows(src, dst, w, h, r) {
    const n = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[o + clamp(i, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        dst[o + x] = sum / n;
        sum += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
      }
    }
  }

  function boxColumns(src, dst, w, h, r) {
    const n = 2 * r + 1;
    const sums = new Float64Array(w);
    for (let i = -r; i <= r; i++) {
      const o = clamp(i, 0, h - 1) * w;
      for (let x = 0; x < w; x++) sums[x] += src[o + x];
    }
    for (let y = 0; y < h; y++) {
      const o = y * w;
      const add = Math.min(h - 1, y + r + 1) * w;
      const drop = Math.max(0, y - r) * w;
      for (let x = 0; x < w; x++) {
        dst[o + x] = sums[x] / n;
        sums[x] += src[add + x] - src[drop + x];
      }
    }
  }

  function blur(plane, w, h, sigmaX, sigmaY) {
    let a = Float32Array.from(plane), b = new Float32Array(plane.length);
    for (const r of boxRadii(sigmaX)) { boxRows(a, b, w, h, r); [a, b] = [b, a]; }
    for (const r of boxRadii(sigmaY)) { boxColumns(a, b, w, h, r); [a, b] = [b, a]; }
    return a;
  }

  // ---- Image -> sharpened grey ----

  // Black and white points that ignore the outermost 1% of pixels. A nearly flat image is not
  // stretched to full range: that would turn sensor noise into a picture, and solid black into grey.
  function levels(grey, alpha) {
    const bins = new Uint32Array(1024);
    let count = 0;
    for (let i = 0; i < grey.length; i++) {
      if (alpha[i] < 0.5) continue;
      bins[Math.round(clamp(grey[i], 0, 1) * 1023)]++;
      count++;
    }
    if (!count) return { lo: 0, hi: 1 };
    const at = (share) => {
      let seen = 0;
      for (let i = 0; i < 1024; i++) if ((seen += bins[i]) > share * count) return i / 1023;
      return 1;
    };
    let lo = at(0.01), hi = at(0.99);
    const missing = 0.25 - (hi - lo);
    if (missing > 0) {
      const room = lo + 1 - hi;
      const below = missing * (lo / room);
      lo -= below;
      hi += missing - below;
    }
    return { lo, hi };
  }

  // rgba: canvas pixel data, cols * CELL_W wide and rows * CELL_H tall.
  // mode: "dark" when the text will be light on a dark background, "light" for the reverse.
  function prepare(rgba, cols, rows, mode) {
    const w = cols * CELL_W, h = rows * CELL_H, n = w * h;
    if (rgba.length !== n * 4) throw new Error(`Expected ${w} x ${h} pixels`);
    const alpha = new Float32Array(n), grey = new Float32Array(n);
    const blank = mode === "dark" ? 0 : 1; // transparent pixels should come out as spaces
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const a = rgba[p + 3] / 255;
      const lum = brightness(rgba[p], rgba[p + 1], rgba[p + 2]) / 255;
      alpha[i] = a;
      grey[i] = lum * a + blank * (1 - a);
    }
    // What to add to lift fine detail and local contrast. Radii: 2/3 and 10/3 of a cell's width.
    const sigma = (cells) => [cells * CELL_W, cells * CELL_ASPECT * CELL_H];
    const fine = blur(grey, w, h, ...sigma(2 / 3));
    const broad = blur(grey, w, h, ...sigma(10 / 3));
    const lift = fine; // reuses the array
    for (let i = 0; i < n; i++) lift[i] = 0.9 * (grey[i] - fine[i]) + 0.35 * (grey[i] - broad[i]);
    return { grey, lift, alpha, cols, rows, mode };
  }

  // Adds the detail and finds the levels. The result is kept on `base`, as the other sliders reuse it.
  function sharpen(base, detail) {
    if (base.detail === detail) return base;
    const { grey, lift, alpha } = base, sharp = base.sharp || new Float32Array(grey.length);
    for (let i = 0; i < grey.length; i++) sharp[i] = grey[i] + detail * lift[i];
    return Object.assign(base, { detail, sharp, ...levels(sharp, alpha) });
  }

  // The brightness and contrast sliders as one curve from 0..1 to 0..1.
  // brightness: -1 to 1. Bends the midtones; black and white stay where they are.
  // contrast: 1 changes nothing, 0 is flat grey, higher pushes tones to black and white.
  function toneCurve(brightness, contrast) {
    const gamma = 4 ** -brightness;
    return (v) => {
      v = clamp(v, 0, 1);
      if (gamma !== 1) v **= gamma;
      return clamp((v - 0.5) * contrast + 0.5, 0, 1);
    };
  }

  // ---- Cells -> characters ----

  // Weights that blur a cell slightly (reflecting at its border) and average it into blocks.
  function blockWeights(size, blocks, sigma) {
    const per = size / blocks, out = [];
    for (let b = 0; b < blocks; b++) {
      const row = new Float32Array(size);
      for (let k = 0; k < per; k++) {
        const centre = b * per + k, kernel = new Float32Array(size);
        let total = 0;
        for (let d = -4; d <= 4; d++) {
          let p = centre + d;
          if (p < 0) p = -p - 1;
          if (p >= size) p = 2 * size - 1 - p;
          const v = Math.exp(-(d * d) / (2 * sigma * sigma));
          kernel[p] += v;
          total += v;
        }
        for (let p = 0; p < size; p++) row[p] += kernel[p] / total / per;
      }
      out.push(row);
    }
    return out;
  }
  const WX = blockWeights(CELL_W, SUB_W, CELL_W / 6);
  const WY = blockWeights(CELL_H, SUB_H, (CELL_W / 6) * CELL_ASPECT * (CELL_H / CELL_W));

  // Writes the cell's shape (block tones minus their mean) into `shape` and returns the mean.
  const strip = new Float32Array(CELL_W);
  function measure(plane, offset, stride, shape) {
    let mean = 0;
    for (let sy = 0; sy < SUB_H; sy++) {
      for (let x = 0; x < CELL_W; x++) {
        let v = 0;
        for (let y = 0; y < CELL_H; y++) v += WY[sy][y] * plane[offset + y * stride + x];
        strip[x] = v;
      }
      for (let sx = 0; sx < SUB_W; sx++) {
        let v = 0;
        for (let x = 0; x < CELL_W; x++) v += WX[sx][x] * strip[x];
        shape[sy * SUB_W + sx] = v;
        mean += v / SUBS;
      }
    }
    for (let i = 0; i < SUBS; i++) shape[i] -= mean;
    return mean;
  }

  // bitmaps: one CELL_W x CELL_H array of ink coverage (0 to 1) per character in `chars`.
  function measureGlyphs(chars, bitmaps) {
    const glyphs = Array.from(chars, (char, i) => {
      const shape = new Float32Array(SUBS);
      return { char, shape, mean: measure(bitmaps[i], 0, CELL_W, shape) };
    });
    // Even the densest character covers only part of its cell, so scale it up to count as full.
    const densest = Math.max(...glyphs.map((g) => g.mean)) || 1;
    for (const g of glyphs) {
      g.mean /= densest;
      for (let i = 0; i < SUBS; i++) g.shape[i] /= 2 * densest;
    }
    return glyphs;
  }

  function closestGlyph(glyphs, mean, shape) {
    let best = glyphs[0], bestScore = Infinity;
    for (const g of glyphs) {
      let score = 6 * (mean - g.mean) ** 2;
      for (let i = 0; i < SUBS && score < bestScore; i++) score += (shape[i] - g.shape[i]) ** 2;
      if (score < bestScore) { bestScore = score; best = g; }
    }
    return best.char;
  }

  // detail: how strongly edges are sharpened. 1 is normal, 0 is none.
  // style: "text" or "braille".
  // blanks: what "braille" puts in empty cells inside a line, "spaces" or "dots". See toBraille.
  // glyphs: from measureGlyphs(edgeStyle(cols).chars, ...). Without them "text" only uses the ramp.
  function convert(base, options = {}) {
    const { brightness = 0, contrast = 1, detail = 1, style = "text", blanks = "spaces", glyphs = null } = options;
    const { sharp, alpha, cols, rows, mode, lo, hi } = sharpen(base, detail);
    const curve = toneCurve(brightness, contrast);
    const ink = new Float32Array(sharp.length);
    for (let i = 0; i < sharp.length; i++) {
      const tone = curve((sharp[i] - lo) / (hi - lo));
      ink[i] = (mode === "dark" ? tone ** 1.15 : 1 - tone) * alpha[i];
    }
    return style === "braille" ? toBraille(ink, cols, rows, blanks) : toText(ink, cols, rows, glyphs);
  }

  function toText(ink, cols, rows, glyphs) {
    const { threshold } = edgeStyle(cols);
    const stride = cols * CELL_W, shape = new Float32Array(SUBS), lines = [];
    for (let row = 0; row < rows; row++) {
      let line = "";
      for (let col = 0; col < cols; col++) {
        const mean = measure(ink, row * CELL_H * stride + col * CELL_W, stride, shape);
        let power = 0;
        for (let i = 0; i < SUBS; i++) power += shape[i] * shape[i];
        const isEdge = glyphs && Math.sqrt(power / SUBS) > threshold;
        line += isEdge
          ? closestGlyph(glyphs, mean, shape)
          : RAMP[Math.round(clamp(mean, 0, 1) * (RAMP.length - 1))];
      }
      lines.push(line.trimEnd());
    }
    return lines.join("\n");
  }

  // Bits for the 2 x 4 dots of a Braille character, by row and column.
  const DOT_BITS = [[0x01, 0x08], [0x02, 0x10], [0x04, 0x20], [0x40, 0x80]];

  function toBraille(ink, cols, rows, blanks) {
    const w = cols * 2, h = rows * 4, stride = cols * CELL_W;
    const dotW = CELL_W / 2, dotH = CELL_H / 4; // dotH is 2.5, so some pixels count half for two dots
    const dots = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const top = y * dotH, bottom = top + dotH;
      for (let py = Math.floor(top); py < bottom; py++) {
        const weight = (Math.min(py + 1, bottom) - Math.max(py, top)) / (dotW * dotH);
        for (let px = 0; px < stride; px++) {
          dots[y * w + Math.floor(px / dotW)] += ink[py * stride + px] * weight;
        }
      }
    }
    // Floyd-Steinberg dithering: each dot passes its rounding error on, so dot density shows the tone.
    // Going back and forth stops the errors from forming diagonal streaks.
    const codes = new Uint8Array(cols * rows);
    for (let y = 0; y < h; y++) {
      const step = y % 2 ? -1 : 1;
      for (let x = step > 0 ? 0 : w - 1; x >= 0 && x < w; x += step) {
        const i = y * w + x, on = dots[i] >= 0.5, error = dots[i] - on;
        if (on) codes[(y >> 2) * cols + (x >> 1)] |= DOT_BITS[y & 3][x & 1];
        const ahead = x + step >= 0 && x + step < w, behind = x - step >= 0 && x - step < w;
        if (ahead) dots[i + step] += (error * 7) / 16;
        if (y + 1 < h) {
          if (behind) dots[i + w - step] += (error * 3) / 16;
          dots[i + w] += (error * 5) / 16;
          if (ahead) dots[i + w + step] += error / 16;
        }
      }
    }
    // "spaces" uses the empty Braille character. It is narrower than the others in Windows' default
    // font, which shifts the rest of the line there; a normal space is narrower still. "dots" puts a
    // single dot in each blank instead, which lines up in every font. Blanks that end a line are dropped.
    const blank = blanks === "dots" ? FILLER_DOT : 0;
    const lines = [];
    for (let row = 0; row < rows; row++) {
      const cells = codes.subarray(row * cols, (row + 1) * cols);
      const end = cells.findLastIndex((code) => code) + 1;
      let line = "";
      for (let col = 0; col < end; col++) line += String.fromCharCode(BRAILLE + (cells[col] || blank));
      lines.push(line);
    }
    return lines.join("\n");
  }

  // One colour per cell, as cols x rows of RGBA, from the same pixels as prepare().
  // The characters already show how light each cell is, so the colours mostly add hue: they are kept
  // bright on a dark background and deep on a light one, where they would otherwise be hard to see.
  function cellColours(rgba, cols, rows, mode) {
    const out = new Uint8ClampedArray(cols * rows * 4), stride = cols * CELL_W;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        let r = 0, g = 0, b = 0, total = 0;
        for (let y = 0; y < CELL_H; y++) {
          let p = ((row * CELL_H + y) * stride + col * CELL_W) * 4;
          for (let x = 0; x < CELL_W; x++, p += 4) {
            const a = rgba[p + 3];
            r += rgba[p] * a; g += rgba[p + 1] * a; b += rgba[p + 2] * a;
            total += a;
          }
        }
        // The small offset turns near-black into grey instead of amplifying noise into a colour.
        [r, g, b] = [r, g, b].map((sum) => (total ? sum / total : 0) + 8);
        const scale = mode === "dark"
          ? Math.max(1, 235 / Math.max(r, g, b))
          : Math.min(1, 105 / brightness(r, g, b));
        out.set([r * scale, g * scale, b * scale, 255], (row * cols + col) * 4);
      }
    }
    return out;
  }

  // A fenced code block keeps the spacing and a monospaced font wherever Markdown is rendered.
  const toMarkdown = (text) => "```text\n" + text + "\n```\n";

  const api = {
    CELL_ASPECT, ASPECTS, CELL_W, CELL_H, RAMP,
    edgeStyle, brightness, rowsPerColumn, toneCurve, prepare, measureGlyphs, convert, cellColours, toMarkdown,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Ascii = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
