// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const Crop = require("../crop.js");

const min = { w: 0.1, h: 0.1 };
const box = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
function close(actual, expected) {
  for (const key of ["x", "y", "w", "h"]) {
    assert.ok(Math.abs(actual[key] - expected[key]) < 1e-9, `${key}: ${actual[key]} is not ${expected[key]}`);
  }
}

test("moving keeps the size and stops at the image's edges", () => {
  close(Crop.move(box, 0.1, -0.1), { x: 0.3, y: 0.1, w: 0.4, h: 0.4 });
  close(Crop.move(box, 5, -5), { x: 0.6, y: 0, w: 0.4, h: 0.4 });
});

test("resizing only moves the sides being dragged", () => {
  close(Crop.resize(box, "e", 0.1, 0.9, min), { x: 0.2, y: 0.2, w: 0.5, h: 0.4 });
  close(Crop.resize(box, "nw", 0.1, 0.1, min), { x: 0.3, y: 0.3, w: 0.3, h: 0.3 });
});

test("resizing stops at the image's edges and at the minimum size", () => {
  close(Crop.resize(box, "se", 5, 5, min), { x: 0.2, y: 0.2, w: 0.8, h: 0.8 });
  close(Crop.resize(box, "w", 5, 0, min), { x: 0.5, y: 0.2, w: 0.1, h: 0.4 });
  // A crop already below the minimum (the window got smaller) must not jump.
  close(Crop.resize(box, "e", 0, 0, { w: 0.9, h: 0.9 }), box);
});

test("drawing works in every direction and stays inside the image", () => {
  const expected = { x: 0.2, y: 0.3, w: 0.4, h: 0.5 };
  close(Crop.draw({ x: 0.2, y: 0.3 }, { x: 0.6, y: 0.8 }, min), expected);
  close(Crop.draw({ x: 0.6, y: 0.8 }, { x: 0.2, y: 0.3 }, min), expected);
  close(Crop.draw({ x: 0.5, y: 0.5 }, { x: 9, y: -9 }, min), { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  close(Crop.draw({ x: 0.98, y: 0.02 }, { x: 0.99, y: 0.01 }, min), { x: 0.9, y: 0, w: 0.1, h: 0.1 });
});

test("only the whole image counts as full", () => {
  assert.ok(Crop.isFull(Crop.FULL));
  assert.ok(!Crop.isFull({ x: 0, y: 0, w: 1, h: 0.9 }));
  assert.ok(Crop.isFull(Crop.resize({ x: 0, y: 0, w: 0.3, h: 0.3 }, "se", 5, 5, min)));
});

// ---- Fixed shapes ----

const shape = Crop.shapeFor(16 / 9, 1600, 1000); // about 1.11 in fractions of this image
function valid(crop, wantedShape = shape) {
  assert.ok(Math.abs(crop.w / crop.h - wantedShape) < 1e-9, `shape is ${crop.w / crop.h}`);
  assert.ok(crop.x >= -1e-9 && crop.y >= -1e-9, "starts inside the image");
  assert.ok(crop.x + crop.w <= 1 + 1e-9 && crop.y + crop.h <= 1 + 1e-9, "ends inside the image");
}

test("a shape is the pixel ratio corrected for the image's own proportions", () => {
  assert.ok(Math.abs((shape * 1600) / 1000 - 16 / 9) < 1e-9);
  assert.equal(Crop.shapeFor(1, 500, 500), 1);
});

test("giving the whole image a shape uses the largest centred crop", () => {
  close(Crop.reshape(Crop.FULL, 2, min), { x: 0, y: 0.25, w: 1, h: 0.5 });
  close(Crop.reshape(Crop.FULL, 0.5, min), { x: 0.25, y: 0, w: 0.5, h: 1 });
});

test("giving a smaller crop a shape keeps its centre and area", () => {
  const crop = Crop.reshape(box, 4, min);
  close(crop, { x: 0, y: 0.3, w: 0.8, h: 0.2 });
  assert.ok(Math.abs(crop.w * crop.h - box.w * box.h) < 1e-9);
});

test("shaped corners keep the opposite corner still", () => {
  const start = { x: 0.3, y: 0.3, w: 0.2, h: 0.2 };
  close(Crop.resize(start, "se", 0.1, 0, min, 1), { x: 0.3, y: 0.3, w: 0.3, h: 0.3 });
  close(Crop.resize(start, "nw", -0.1, 0, min, 1), { x: 0.2, y: 0.2, w: 0.3, h: 0.3 });
});

test("shaped edges keep the opposite edge still and grow evenly to the sides", () => {
  const start = { x: 0.3, y: 0.3, w: 0.2, h: 0.2 };
  close(Crop.resize(start, "e", 0.1, 0, min, 1), { x: 0.3, y: 0.25, w: 0.3, h: 0.3 });
  close(Crop.resize(start, "n", 0, -0.1, min, 1), { x: 0.25, y: 0.2, w: 0.3, h: 0.3 });
});

test("no drag can break the shape or leave the image", () => {
  // A fixed sequence of pseudo-random drags, so a failure can be repeated.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const edges = ["n", "e", "s", "w", "nw", "ne", "se", "sw"];
  for (const s of [0.05, 0.4, 1, shape, 3, 20]) {
    let crop = Crop.reshape(Crop.FULL, s, min);
    for (let i = 0; i < 2000; i++) {
      const dx = random() * 3 - 1.5, dy = random() * 3 - 1.5;
      if (i % 5 === 0) crop = Crop.draw({ x: random(), y: random() }, { x: random() + dx, y: random() + dy }, min, s);
      else if (i % 5 === 1) crop = Crop.move(crop, dx, dy);
      else crop = Crop.resize(crop, edges[Math.floor(random() * 8)], dx, dy, min, s);
      valid(crop, s);
    }
  }
});

test("a crop follows the image when it is rotated or flipped", () => {
  const start = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
  close(Crop.turn(start, "right"), { x: 0.4, y: 0.1, w: 0.4, h: 0.3 });
  close(Crop.turn(start, "horizontal"), { x: 0.6, y: 0.2, w: 0.3, h: 0.4 });
  close(Crop.turn(start, "vertical"), { x: 0.1, y: 0.4, w: 0.3, h: 0.4 });
  close(Crop.turn(Crop.turn(start, "right"), "left"), start);
  close(["right", "right", "right", "right"].reduce(Crop.turn, start), start);
  close(["right", "right"].reduce(Crop.turn, start), ["horizontal", "vertical"].reduce(Crop.turn, start));
});
