// Crop rectangle maths. No DOM access, so it runs in the browser and in Node (see test/).
// A crop is { x, y, w, h } in fractions of the image, so { 0, 0, 1, 1 } is the whole image.
// `min` is the smallest allowed { w, h }, also in fractions.
// `shape` is a fixed w / h to keep, in the same fractions (see shapeFor). Leave it out for freeform.
(function (root) {
  "use strict";

  const FULL = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const isFull = (crop) => crop.w > 0.9999 && crop.h > 0.9999;

  // Turns an aspect ratio in pixels, such as 16 / 9, into a shape for an image of this size.
  const shapeFor = (aspect, imageWidth, imageHeight) => (aspect * imageHeight) / imageWidth;

  // The narrowest crop of a fixed shape, never wider than the image can hold.
  const minWidth = (min, shape) => Math.min(Math.max(min.w, min.h * shape), 1, shape);

  function move(crop, dx, dy) {
    return { ...crop, x: clamp(crop.x + dx, 0, 1 - crop.w), y: clamp(crop.y + dy, 0, 1 - crop.h) };
  }

  // edges: which sides follow the pointer, as compass letters: "n", "se" and so on.
  function resize(crop, edges, dx, dy, min, shape) {
    if (shape) return resizeShaped(crop, edges, dx, dy, min, shape);
    let left = crop.x, top = crop.y, right = crop.x + crop.w, bottom = crop.y + crop.h;
    const minW = Math.min(min.w, crop.w), minH = Math.min(min.h, crop.h);
    if (edges.includes("w")) left = clamp(left + dx, 0, right - minW);
    if (edges.includes("e")) right = clamp(right + dx, left + minW, 1);
    if (edges.includes("n")) top = clamp(top + dy, 0, bottom - minH);
    if (edges.includes("s")) bottom = clamp(bottom + dy, top + minH, 1);
    return { x: left, y: top, w: right - left, h: bottom - top };
  }

  // Corners keep the opposite corner still. Edges keep the opposite edge still and stay centred on it.
  function resizeShaped(crop, edges, dx, dy, min, shape) {
    const minW = Math.min(minWidth(min, shape), crop.w);
    const dirX = edges.includes("w") ? -1 : 1, dirY = edges.includes("n") ? -1 : 1;
    const anchor = {
      x: dirX < 0 ? crop.x + crop.w : crop.x,
      y: dirY < 0 ? crop.y + crop.h : crop.y,
    };
    const reachX = crop.w + dirX * dx, reachY = crop.h + dirY * dy;
    if (edges.length === 2) return grow(anchor, dirX, dirY, reachX, reachY, minW, shape);

    const sideways = edges === "e" || edges === "w";
    const roomX = dirX < 0 ? anchor.x : 1 - anchor.x, roomY = dirY < 0 ? anchor.y : 1 - anchor.y;
    const room = sideways ? Math.min(roomX, shape) : Math.min(roomY * shape, 1);
    const w = clamp(sideways ? reachX : reachY * shape, minW, Math.max(minW, room)), h = w / shape;
    const x = sideways ? (dirX < 0 ? anchor.x - w : anchor.x) : crop.x + (crop.w - w) / 2;
    const y = sideways ? crop.y + (crop.h - h) / 2 : (dirY < 0 ? anchor.y - h : anchor.y);
    return { x: clamp(x, 0, 1 - w), y: clamp(y, 0, 1 - h), w, h };
  }

  // A shaped crop with one corner on the anchor, just big enough to cover the reach on both axes.
  function grow(anchor, dirX, dirY, reachX, reachY, minW, shape) {
    const roomX = dirX < 0 ? anchor.x : 1 - anchor.x, roomY = dirY < 0 ? anchor.y : 1 - anchor.y;
    const w = clamp(Math.max(reachX, reachY * shape), minW, Math.max(minW, Math.min(roomX, roomY * shape)));
    const h = w / shape;
    return {
      x: clamp(dirX < 0 ? anchor.x - w : anchor.x, 0, 1 - w),
      y: clamp(dirY < 0 ? anchor.y - h : anchor.y, 0, 1 - h),
      w, h,
    };
  }

  // One axis of a new selection: from a to b, at least `min` long, kept inside the image.
  function span(a, b, min) {
    a = clamp(a, 0, 1);
    b = clamp(b, 0, 1);
    const size = clamp(Math.abs(b - a), Math.min(min, 1), 1);
    return [clamp(b < a ? a - size : a, 0, 1 - size), size];
  }

  // A new selection between two points, dragged in any direction.
  function draw(from, to, min, shape) {
    if (shape) {
      const anchor = { x: clamp(from.x, 0, 1), y: clamp(from.y, 0, 1) };
      const dx = to.x - anchor.x, dy = to.y - anchor.y;
      return grow(anchor, dx < 0 ? -1 : 1, dy < 0 ? -1 : 1, Math.abs(dx), Math.abs(dy), minWidth(min, shape), shape);
    }
    const [x, w] = span(from.x, to.x, min.w);
    const [y, h] = span(from.y, to.y, min.h);
    return { x, y, w, h };
  }

  // Gives a crop a fixed shape, keeping its centre and area as far as the image allows.
  function reshape(crop, shape, min) {
    const w = clamp(Math.sqrt(crop.w * crop.h * shape), minWidth(min, shape), Math.min(1, shape));
    const h = w / shape;
    return {
      x: clamp(crop.x + (crop.w - w) / 2, 0, 1 - w),
      y: clamp(crop.y + (crop.h - h) / 2, 0, 1 - h),
      w, h,
    };
  }

  // Keeps a crop on the same part of the picture when the image itself is rotated or flipped.
  // how: "left" or "right" for a quarter turn, "horizontal" or "vertical" for a mirror image.
  function turn({ x, y, w, h }, how) {
    if (how === "left") return { x: y, y: 1 - x - w, w: h, h: w };
    if (how === "right") return { x: 1 - y - h, y: x, w: h, h: w };
    if (how === "horizontal") return { x: 1 - x - w, y, w, h };
    return { x, y: 1 - y - h, w, h };
  }

  const api = { FULL, isFull, shapeFor, move, resize, draw, reshape, turn };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Crop = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
