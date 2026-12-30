// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const Ascii = require("../ascii.js");

// Builds pixel data for a cols x rows drawing from a function returning [r, g, b, a].
function pixels(cols, rows, colourAt) {
  const w = cols * Ascii.CELL_W, h = rows * Ascii.CELL_H;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) data.set(colourAt(x / (w - 1), y / (h - 1)), (y * w + x) * 4);
  }
  return data;
}
const grey = (v, a = 255) => [v * 255, v * 255, v * 255, a];
const draw = (cols, rows, mode, colourAt, options) =>
  Ascii.convert(Ascii.prepare(pixels(cols, rows, colourAt), cols, rows, mode), options);
const density = (char) => Ascii.RAMP.indexOf(char);

test("output has the requested number of columns and lines", () => {
  const lines = draw(40, 12, "dark", () => grey(1)).split("\n");
  assert.equal(lines.length, 12);
  assert.ok(lines.every((line) => line.length === 40));
});

test("a gradient gets denser towards the light on a dark background, and the reverse on a light one", () => {
  const dark = draw(60, 5, "dark", (x) => grey(x)).split("\n")[2].padEnd(60);
  const light = draw(60, 5, "light", (x) => grey(x)).split("\n")[2].padEnd(60);
  for (let i = 1; i < 60; i++) {
    assert.ok(density(dark[i]) >= density(dark[i - 1]), dark);
    assert.ok(density(light[i]) <= density(light[i - 1]), light);
  }
  assert.equal(dark[0] + dark[59], " @");
  assert.equal(light[0] + light[59], "@ ");
});

test("higher contrast leaves fewer midtones", () => {
  const midtones = (contrast) =>
    [...draw(60, 5, "dark", (x) => grey(x), { contrast })].filter((c) => !" @\n".includes(c)).length;
  assert.ok(midtones(3) < midtones(1));
  assert.ok(midtones(1) < midtones(0.5));
});

test("solid black and solid white stay blank and full", () => {
  assert.equal(draw(20, 3, "dark", () => grey(0)).trim(), "");
  assert.equal(draw(20, 3, "light", () => grey(1)).trim(), "");
  assert.match(draw(20, 3, "dark", () => grey(1)), /^[@\n]+$/);
  assert.match(draw(20, 3, "light", () => grey(0)), /^[@\n]+$/);
});

test("transparent areas are blank on either background", () => {
  for (const mode of ["dark", "light"]) {
    assert.equal(draw(20, 3, mode, () => grey(0.5, 0)).trim(), "");
  }
});

test("edges use the character with the closest shape", () => {
  const bitmap = (inkAt) => Float32Array.from({ length: Ascii.CELL_W * Ascii.CELL_H }, (_, i) =>
    inkAt(i % Ascii.CELL_W, Math.floor(i / Ascii.CELL_W)) ? 1 : 0);
  const glyphs = Ascii.measureGlyphs(" @|_", [
    bitmap(() => false),
    bitmap(() => true), // densities are relative to the densest character
    bitmap((x) => x === 2 || x === 3),
    bitmap((x, y) => y >= 8),
  ]);
  const cols = 21, middle = 10;
  const text = draw(cols, 5, "dark", (x) => {
    const inCell = x * (cols * Ascii.CELL_W - 1) - middle * Ascii.CELL_W;
    return grey(inCell >= 2 && inCell < 4 ? 1 : 0);
  }, { glyphs });
  for (const line of text.split("\n")) assert.equal(line[middle], "|", text);
});

test("proportions account for characters being taller than they are wide", () => {
  assert.equal(Math.round(100 * Ascii.rowsPerColumn(800, 800)), 45);
});

test("tiny and lopsided sizes work", () => {
  assert.equal(draw(10, 1, "dark", (x) => grey(x)).split("\n").length, 1);
  assert.equal(draw(10, 120, "dark", (x, y) => grey(y)).split("\n").length, 120);
});

test("Markdown output is one fenced block, and no character can close the fence early", () => {
  assert.equal(Ascii.toMarkdown("@@\n##"), "```text\n@@\n##\n```\n");
  for (const cols of [40, 100]) assert.ok(!Ascii.edgeStyle(cols).chars.includes("`"));
});

// ---- Sliders ----

test("brightness moves the midtones but not black or white", () => {
  for (const brightness of [-1, -0.4, 0, 0.4, 1]) {
    const curve = Ascii.toneCurve(brightness, 1);
    assert.equal(curve(0), 0);
    assert.equal(curve(1), 1);
  }
  assert.ok(Ascii.toneCurve(0.5, 1)(0.3) > 0.3);
  assert.ok(Ascii.toneCurve(-0.5, 1)(0.3) < 0.3);
  assert.equal(Ascii.toneCurve(0, 1)(0.3), 0.3);
});

test("brightness adds ink on a dark background and removes it on a light one", () => {
  const ink = (mode, brightness) =>
    [...draw(60, 5, mode, (x) => grey(x), { brightness })].reduce((sum, c) => sum + Math.max(0, density(c)), 0);
  assert.ok(ink("dark", 0.5) > ink("dark", 0));
  assert.ok(ink("light", 0.5) < ink("light", 0));
});

test("detail controls how far an edge stands out, and changing it back restores the result", () => {
  const step = (x) => grey(x < 0.5 ? 0.35 : 0.65);
  const base = Ascii.prepare(pixels(60, 5, (x, y) => (y < 0.2 ? grey(x) : step(x))), 60, 5, "dark");
  const before = Ascii.convert(base, { detail: 1 });
  const soft = Ascii.convert(base, { detail: 0 }).split("\n")[3];
  const strong = Ascii.convert(base, { detail: 3 }).split("\n")[3];
  assert.equal(new Set(soft.slice(0, 28)).size, 1, "no halo without detail");
  assert.ok(new Set(strong.padEnd(60).slice(0, 29)).size > 1, "a halo with strong detail");
  assert.equal(Ascii.convert(base, { detail: 1 }), before);
});

// ---- Braille ----

const dotCount = (text) => [...text].reduce((n, c) => {
  const code = c.charCodeAt(0) - 0x2800;
  return n + (code > 0 ? code.toString(2).split("1").length - 1 : 0);
}, 0);

test("Braille output has the requested size and only Braille characters", () => {
  const text = draw(30, 8, "dark", (x) => grey(x), { style: "braille" });
  assert.equal(text.split("\n").length, 8);
  assert.match(text, /^[\u2800-\u28ff\n]+$/);
  assert.match(draw(10, 2, "dark", () => grey(1), { style: "braille" }), /^\u28ff{10}\n\u28ff{10}$/);
  assert.equal(draw(10, 2, "dark", () => grey(0), { style: "braille" }), "\n");
});

test("Braille blanks are empty characters, or single dots on request", () => {
  // A lit bar in the middle: blanks before it, blanks after it, and blank lines below.
  const bar = (blanks) =>
    draw(20, 6, "dark", (x, y) => grey(x > 0.4 && x < 0.6 && y < 0.5 ? 1 : 0), { style: "braille", detail: 0, blanks });
  const spaces = bar("spaces"), dots = bar("dots");
  assert.match(spaces.split("\n")[0], /^\u2800{8}[^\u2800]/);
  assert.match(dots.split("\n")[0], /^\u2804{8}[^\u2804]/);
  assert.doesNotMatch(dots, /[\u2800 ]/);
  assert.equal(spaces.replaceAll("\u2800", "\u2804"), dots, "nothing else differs");
  assert.equal(bar(undefined), spaces);
  assert.ok(spaces.split("\n")[0].length < 14, "blanks after the picture are dropped");
  assert.equal(spaces.split("\n")[5], "");
});

test("Braille has its own proportions", () => {
  assert.equal(Math.round(100 * Ascii.rowsPerColumn(800, 800, "braille")), 50);
});

test("Braille dots land where the picture is", () => {
  // Only the top left and bottom right quarters of a single character are lit.
  const text = draw(1, 1, "dark", (x, y) => grey((x < 0.5) === (y < 0.5) ? 1 : 0), { style: "braille", detail: 0 });
  assert.equal(text, String.fromCharCode(0x2800 + 0x01 + 0x02 + 0x20 + 0x80));
});

test("the share of Braille dots follows the tone", () => {
  const text = draw(60, 20, "light", (x) => grey(x), { style: "braille", detail: 0 });
  const share = dotCount(text) / (60 * 20 * 8);
  assert.ok(Math.abs(share - 0.5) < 0.03, `share is ${share}`);
});

// ---- Colour ----

test("cells keep their hue, bright on dark and deep on light", () => {
  const image = pixels(4, 2, (x) => (x < 0.5 ? [90, 20, 20, 255] : [200, 210, 255, 255]));
  const cell = (mode, i) => [...Ascii.cellColours(image, 4, 2, mode).slice(i * 4, i * 4 + 4)];
  const [r, g, b, a] = cell("dark", 0);
  assert.ok(r > 230 && g < 80 && b < 80 && a === 255, `${[r, g, b, a]}`);
  const pale = cell("light", 3);
  assert.ok(Ascii.brightness(...pale) < 110 && pale[2] > pale[0], `${pale}`);
});

test("transparent pixels do not tint a cell", () => {
  const image = pixels(1, 1, (x) => (x < 0.5 ? [255, 0, 0, 255] : [0, 255, 0, 0]));
  const [r, g] = Ascii.cellColours(image, 1, 1, "dark");
  assert.ok(r > 200 && g < 20);
});
