// Page behaviour: loading, turning and cropping an image, the controls, the previews, and exporting.
(function () {
  "use strict";

  const COLS = { min: 10, max: 300 };
  const DEFAULT_COLS = 100;
  const ROWS = { min: 1, max: 300 };
  const MAX_SOURCE_SIDE = 2400; // plenty for 300 characters, and keeps large photos quick
  const MAX_PREVIEW_SIDE = 1400; // the image panel is never much larger than this
  const MAX_ART_SCALE = 2;
  const MIN_CROP = 40; // shortest side of a crop, in screen pixels
  const SLOW_RENDER = 60; // milliseconds

  const $ = (id) => document.getElementById(id);
  const el = {
    file: $("file"), chooser: $("chooser"), paste: $("paste"), thumb: $("thumb"),
    fileLabel: $("file-label"), fileName: $("file-name"), error: $("error"),
    fields: $("fields"), brightness: $("brightness"), contrast: $("contrast"), detail: $("detail"),
    reset: $("reset"),
    cols: $("cols"), colsRange: $("cols-range"), rows: $("rows"), rowsRange: $("rows-range"),
    lock: $("lock"), modes: document.querySelectorAll('input[name="mode"]'),
    aspects: document.querySelectorAll('input[name="aspect"]'),
    views: document.querySelectorAll('input[name="view"]'),
    styles: document.querySelectorAll('input[name="style"]'), colour: $("colour"),
    blanks: $("blanks"), blanksHint: $("blanks-hint"), blankChoices: document.querySelectorAll('input[name="blanks"]'),
    copy: $("copy"), copyLabel: $("copy-label"), download: $("download"),
    downloadPng: $("download-png"), colourNote: $("colour-note"), status: $("status"),
    stages: $("stages"), original: $("original"), preview: $("preview"),
    cropper: $("cropper"), cropBox: $("crop-box"), cropHint: $("crop-hint"), cropReset: $("crop-reset"),
    sheet: $("sheet"), frame: $("frame"), art: $("art"), tint: $("tint"), prompt: $("prompt"),
  };

  const state = {
    image: null, // canvas holding the uploaded picture
    name: "",
    crop: Crop.FULL, // the part of the image that gets converted
    drawnCrop: Crop.FULL, // the last crop made by hand, which each crop shape starts from
    aspect: null, // width / height to keep while cropping, or null for freeform
    grayscale: true, // how the image panel shows the image; the conversion is the same either way
    cols: DEFAULT_COLS, rows: 45, lock: true,
    chosenCols: DEFAULT_COLS, // the last width asked for, which a very narrow crop may not allow
    brightness: 0, contrast: 1, detail: 1, // see Ascii.convert
    style: "text", blanks: "spaces", mode: "dark", colour: false,
    text: "",
  };

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // ---- Measuring characters ----

  const monoFamily = getComputedStyle(el.art).fontFamily;

  // Braille usually comes from a different font than letters, with its own width.
  function measureWidth(char) {
    const probe = document.createElement("span");
    probe.className = "art";
    probe.style.cssText = "position:absolute;visibility:hidden";
    probe.textContent = char.repeat(100);
    document.body.append(probe);
    const width = probe.getBoundingClientRect().width / 100;
    probe.remove();
    return width;
  }
  function measureCell(style, char) {
    const width = measureWidth(char);
    // spacing: what a normal space needs on top of its own width to fill a cell.
    return { width, height: width / Ascii.ASPECTS[style], spacing: width - measureWidth(" ") };
  }
  const cellSizes = { text: measureCell("text", "0"), braille: measureCell("braille", "\u28ff") };

  // Where the browser puts the baseline when it centres a line of this height.
  function baselineIn(ctx, height) {
    const box = ctx.measureText("0");
    return (height + box.fontBoundingBoxAscent - box.fontBoundingBoxDescent) / 2;
  }

  // Draws each character large, then averages it down to the size the converter compares.
  const glyphCache = new Map();
  function glyphsFor(chars) {
    if (glyphCache.has(chars)) return glyphCache.get(chars);
    const step = 8, w = Ascii.CELL_W * step, h = Math.round(w / Ascii.CELL_ASPECT);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.font = `100px ${monoFamily}`;
    ctx.font = `${(100 * w) / ctx.measureText("0").width}px ${monoFamily}`;
    ctx.textBaseline = "alphabetic";
    const baseline = baselineIn(ctx, h);
    const bitmaps = Array.from(chars, (char) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillText(char, 0, baseline);
      const { data } = ctx.getImageData(0, 0, w, h);
      const sums = new Float32Array(Ascii.CELL_W * Ascii.CELL_H);
      const counts = new Float32Array(sums.length);
      for (let y = 0; y < h; y++) {
        const row = Math.floor((y * Ascii.CELL_H) / h);
        for (let x = 0; x < w; x++) {
          const cell = row * Ascii.CELL_W + Math.floor(x / step);
          sums[cell] += data[(y * w + x) * 4 + 3] / 255;
          counts[cell]++;
        }
      }
      return sums.map((v, i) => v / counts[i]);
    });
    const glyphs = Ascii.measureGlyphs(chars, bitmaps);
    glyphCache.set(chars, glyphs);
    return glyphs;
  }

  // ---- Converting and previewing ----

  const work = document.createElement("canvas");
  const workCtx = work.getContext("2d", { willReadFrequently: true });

  function prepare(image, crop, cols, rows, mode) {
    work.width = cols * Ascii.CELL_W; // setting the size also clears the canvas
    work.height = rows * Ascii.CELL_H;
    workCtx.imageSmoothingQuality = "high";
    workCtx.drawImage(image,
      crop.x * image.width, crop.y * image.height, crop.w * image.width, crop.h * image.height,
      0, 0, work.width, work.height);
    const { data } = workCtx.getImageData(0, 0, work.width, work.height);
    return Ascii.prepare(data, cols, rows, mode);
  }

  function convert(base, { brightness, contrast, detail, style, blanks }) {
    const glyphs = style === "text" ? glyphsFor(Ascii.edgeStyle(base.cols).chars) : null;
    return Ascii.convert(base, { brightness, contrast, detail, style, blanks, glyphs });
  }

  let shown = { cols: 1, rows: 1, style: "text" };
  function show(text, cols, rows, style) {
    shown = { cols, rows, style };
    // Empty Braille characters are shown as spaces stretched to a full cell, because their own width
    // may not match. Exports keep the real characters.
    el.art.textContent = text.replaceAll("\u2800", " ");
    el.art.style.wordSpacing = `${cellSizes[style].spacing}px`;
    el.art.style.lineHeight = `${cellSizes[style].height}px`;
    fit();
  }

  // Scaling with a transform avoids browsers' minimum font size on wide drawings.
  function fit() {
    const style = getComputedStyle(el.sheet);
    const width = el.sheet.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    let height = el.sheet.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (!el.prompt.hidden) height -= el.prompt.offsetHeight + parseFloat(style.rowGap);
    const cell = cellSizes[shown.style];
    const w = shown.cols * cell.width, h = shown.rows * cell.height;
    const scale = Math.max(0.01, Math.min(width / w, height / h, MAX_ART_SCALE));
    el.art.style.transform = `scale(${scale})`;
    el.frame.style.width = `${w * scale}px`;
    el.frame.style.height = `${h * scale}px`;
  }

  // The canvas over the art that gives each character its colour: one pixel per character.
  // `work` still holds the pixels that the latest base was made from.
  let tintedBase = null;
  function updateTint() {
    if (!state.colour || tintedBase === base) return;
    const { cols, rows, mode } = base;
    const { data } = workCtx.getImageData(0, 0, work.width, work.height);
    el.tint.width = cols;
    el.tint.height = rows;
    el.tint.getContext("2d").putImageData(new ImageData(Ascii.cellColours(data, cols, rows, mode), cols, rows), 0, 0);
    tintedBase = base;
  }

  // The sliders only affect the last steps, so the slow part is kept until something else changes.
  let base = null, fullRenderTime = 0;
  function render() {
    const { image, crop, cols, rows, mode } = state;
    const started = performance.now();
    const reuse = base && base.image === image && base.crop === crop &&
      base.cols === cols && base.rows === rows && base.mode === mode;
    if (!reuse) base = { image, crop, ...prepare(image, crop, cols, rows, mode) };
    state.text = convert(base, state);
    show(state.text, cols, rows, state.style);
    updateTint();
    if (!reuse) fullRenderTime = performance.now() - started;
  }

  let stale = false, previewStale = false, frameRequest = 0, pauseTimer = 0;
  function renderIfStale() {
    cancelAnimationFrame(frameRequest);
    clearTimeout(pauseTimer);
    frameRequest = pauseTimer = 0;
    if (previewStale) paintPreview();
    if (!stale) return;
    stale = false;
    render();
  }

  // During a crop drag, a slow conversion waits for a pause so the crop box keeps up with the pointer.
  function scheduleRender(dragging = false) {
    if (!state.image) return;
    stale = true;
    clearTimeout(pauseTimer);
    if (dragging && fullRenderTime > SLOW_RENDER) pauseTimer = setTimeout(renderIfStale, 120);
    else if (!frameRequest) frameRequest = requestAnimationFrame(renderIfStale);
  }

  // Runs any pending render first, so an export always matches the controls.
  function currentText() {
    renderIfStale();
    return state.text;
  }

  // Before an upload the sheet shows the classic first charcoal exercise: a shaded sphere.
  function showSphere() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 420;
    const ctx = canvas.getContext("2d");
    const shading = ctx.createRadialGradient(140, 130, 0, 210, 210, 200);
    // The black rim gives the automatic levels a true black, so the shaded side isn't lost.
    [[0, "#fff"], [0.4, "#b4b4b4"], [0.8, "#4a4a4a"], [0.96, "#3c3c3c"], [1, "#000"]]
      .forEach((stop) => shading.addColorStop(...stop));
    ctx.fillStyle = shading;
    ctx.arc(210, 210, 200, 0, 2 * Math.PI);
    ctx.fill();
    const cols = 56, rows = Math.round(cols * Ascii.rowsPerColumn(1, 1));
    show(convert(prepare(canvas, Crop.FULL, cols, rows, state.mode), state), cols, rows, state.style);
  }

  // Tells the stylesheet where the slider is, so it can draw the filled part.
  const paintSlider = (range) =>
    range.style.setProperty("--p", (range.value - range.min) / (range.max - range.min || 1));

  // ---- Size controls ----

  const ratio = () =>
    Ascii.rowsPerColumn(state.crop.w * state.image.width, state.crop.h * state.image.height, state.style);

  function sizeLimits() {
    if (!state.lock || !state.image) return { cols: COLS, rows: ROWS };
    const r = ratio();
    const toRows = (cols) => clamp(Math.round(cols * r), ROWS.min, ROWS.max);
    const maxCols = clamp(Math.floor(ROWS.max / r), COLS.min, COLS.max);
    return {
      cols: { min: COLS.min, max: maxCols },
      rows: { min: toRows(COLS.min), max: toRows(maxCols) },
    };
  }

  // Changes one dimension; the other follows while proportions are kept.
  function setSize(which, value, dragging) {
    const limits = sizeLimits();
    state[which] = clamp(Math.round(value), limits[which].min, limits[which].max);
    if (state.lock && state.image) {
      const other = which === "cols" ? "rows" : "cols";
      const wanted = which === "cols" ? state.cols * ratio() : state.rows / ratio();
      state[other] = clamp(Math.round(wanted), limits[other].min, limits[other].max);
    }
    syncSize();
    scheduleRender(dragging);
  }

  function chooseSize(which, value) {
    setSize(which, value);
    state.chosenCols = state.cols;
  }

  // For when the proportions change: goes back to the chosen width if it fits again.
  const refitSize = (dragging) => setSize("cols", state.chosenCols, dragging);

  function syncSize() {
    const limits = sizeLimits();
    for (const which of ["cols", "rows"]) {
      for (const input of [el[which], el[`${which}Range`]]) {
        input.min = limits[which].min;
        input.max = limits[which].max;
        // Leave a number alone while it is being typed.
        if (input.type === "range" || input !== document.activeElement) input.value = state[which];
      }
      paintSlider(el[`${which}Range`]);
    }
    updateReset();
  }

  // The usual width, or the widest that fits, and the height that keeps the proportions.
  function defaultSize() {
    const r = ratio();
    const cols = clamp(Math.floor(ROWS.max / r), COLS.min, DEFAULT_COLS);
    return { cols, rows: clamp(Math.round(cols * r), ROWS.min, ROWS.max) };
  }

  for (const which of ["cols", "rows"]) {
    const number = el[which];
    el[`${which}Range`].addEventListener("input", (e) => chooseSize(which, e.target.valueAsNumber));
    number.addEventListener("input", () => {
      if (number.value !== "" && number.validity.valid) chooseSize(which, number.valueAsNumber);
    });
    number.addEventListener("change", () => {
      if (number.value !== "") chooseSize(which, number.valueAsNumber);
      number.value = state[which];
    });
  }

  el.lock.addEventListener("change", () => {
    state.lock = el.lock.checked;
    refitSize();
  });

  // ---- Cropping ----

  function setCrop(crop, dragging) {
    state.crop = crop;
    for (const key of ["x", "y", "w", "h"]) el.cropper.style.setProperty(`--${key}`, crop[key]);
    const full = Crop.isFull(crop);
    el.cropper.classList.toggle("is-full", full);
    el.cropHint.hidden = !full;
    el.cropReset.hidden = full;
    refitSize(dragging);
  }

  function setCropByHand(crop, dragging) {
    state.drawnCrop = crop;
    setCrop(crop, dragging);
  }

  const cropShape = () =>
    state.aspect && Crop.shapeFor(state.aspect, state.image.width, state.image.height);

  // Starting from the hand-made crop means trying several shapes never shrinks it bit by bit.
  function applyAspect() {
    setCrop(state.aspect ? Crop.reshape(state.drawnCrop, cropShape(), minCrop()) : state.drawnCrop);
  }

  for (const radio of el.aspects) {
    radio.addEventListener("change", () => {
      const [w, h] = radio.value.split(":");
      state.aspect = h ? w / h : null;
      if (state.aspect) applyAspect(); // freeform keeps the current crop and just frees its shape
    });
  }

  function minCrop() {
    const { width, height } = el.cropper.getBoundingClientRect();
    return { w: Math.min(1, MIN_CROP / width), h: Math.min(1, MIN_CROP / height) };
  }

  function pointOnImage(e) {
    const box = el.cropper.getBoundingClientRect();
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  }

  // Edges and corners resize, inside the box moves it, and anywhere else draws a new one.
  let drag = null;
  el.cropper.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || drag) return;
    const { edges } = e.target.dataset;
    const canMove = e.target === el.cropBox && !Crop.isFull(state.crop);
    drag = {
      id: e.pointerId, edges, crop: state.crop, min: minCrop(), from: pointOnImage(e),
      action: edges ? "resize" : canMove ? "move" : "draw",
      startX: e.clientX, startY: e.clientY, moved: false,
    };
    el.cropper.style.cursor = getComputedStyle(e.target).cursor; // holds it for the whole drag
    el.cropper.setPointerCapture(e.pointerId);
  });

  el.cropper.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    // A click that wobbles a little must not replace the crop.
    if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
    drag.moved = true;
    const { action, edges, crop, min, from } = drag;
    const to = pointOnImage(e), dx = to.x - from.x, dy = to.y - from.y;
    setCropByHand(
      action === "resize" ? Crop.resize(crop, edges, dx, dy, min, cropShape())
        : action === "move" ? Crop.move(crop, dx, dy)
          : Crop.draw(from, to, min, cropShape()),
      true);
  });

  // Fires after a release and after a cancelled touch.
  el.cropper.addEventListener("lostpointercapture", () => {
    if (drag && drag.moved) scheduleRender();
    drag = null;
    el.cropper.style.cursor = "";
  });

  el.cropBox.addEventListener("keydown", (e) => {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!direction) return;
    e.preventDefault();
    const [dx, dy] = direction.map((d) => d * 0.01);
    setCropByHand(e.shiftKey
      ? Crop.resize(state.crop, dx ? "e" : "s", dx, dy, minCrop(), cropShape())
      : Crop.move(state.crop, dx, dy));
    const percent = (v) => `${Math.round(v * 100)}%`;
    const { x, y, w, h } = state.crop;
    el.status.textContent =
      `Crop is ${percent(w)} wide and ${percent(h)} high, ${percent(x)} from the left and ${percent(y)} from the top`;
  });

  el.cropReset.addEventListener("click", () => {
    el.aspects[0].checked = true; // the whole image is only possible in freeform
    state.aspect = null;
    setCropByHand(Crop.FULL);
    el.cropBox.focus(); // the button has just disappeared
  });

  // ---- Brightness, contrast, detail, characters, background and colour ----

  const percent = (v) => `${v}%`;
  const signed = (v) => (v > 0 ? `+${v}` : `${v}`.replace("-", "\u2212"));
  const TONES = {
    brightness: { usual: 0, format: signed },
    contrast: { usual: 1, format: percent },
    detail: { usual: 1, format: percent },
  };

  function setTone(name, value) {
    state[name] = value;
    const shownValue = Math.round(value * 100);
    el[name].value = shownValue;
    $(`${name}-value`).textContent = TONES[name].format(shownValue);
    paintSlider(el[name]);
    if (name !== "detail") previewStale = true; // the image panel doesn't show sharpening
    updateReset();
    scheduleRender();
  }

  for (const name of Object.keys(TONES)) {
    el[name].addEventListener("input", () => setTone(name, el[name].valueAsNumber / 100));
  }

  // Marked as disabled rather than disabled, so that keyboard users keep their place after using it.
  function updateReset() {
    const size = defaultSize();
    const changed = state.cols !== size.cols || state.rows !== size.rows ||
      Object.keys(TONES).some((name) => state[name] !== TONES[name].usual);
    el.reset.setAttribute("aria-disabled", !changed);
  }

  el.reset.addEventListener("click", () => {
    if (el.reset.getAttribute("aria-disabled") === "true") return;
    for (const name of Object.keys(TONES)) setTone(name, TONES[name].usual);
    Object.assign(state, defaultSize(), { chosenCols: DEFAULT_COLS });
    syncSize();
    scheduleRender();
    el.status.textContent = "Sliders reset";
  });

  for (const radio of el.styles) {
    radio.addEventListener("change", () => {
      state.style = radio.value;
      el.blanks.hidden = state.style !== "braille";
      refitSize(); // the two styles have different proportions
    });
  }

  for (const radio of el.blankChoices) {
    radio.addEventListener("change", () => {
      state.blanks = radio.value;
      el.blanksHint.hidden = state.blanks !== "spaces";
      scheduleRender();
    });
  }

  for (const radio of el.modes) {
    radio.addEventListener("change", () => {
      state.mode = el.sheet.dataset.mode = radio.value;
      scheduleRender();
    });
  }

  el.colour.addEventListener("change", () => {
    state.colour = el.colour.checked;
    el.sheet.classList.toggle("is-coloured", state.colour);
    el.tint.hidden = el.downloadPng.hidden = el.colourNote.hidden = !state.colour;
    scheduleRender();
  });

  $("controls").addEventListener("submit", (e) => e.preventDefault());

  // ---- Loading an image ----

  async function decode(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const { naturalWidth: w, naturalHeight: h } = img;
      if (!w || !h) throw new Error("The image has no size");
      const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function showThumb(image) {
    const size = el.thumb.width, ctx = el.thumb.getContext("2d");
    const side = Math.min(image.width, image.height);
    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
  }

  // The image panel: a smaller copy of the image, with the same tone curve as the conversion.
  let preview = null;
  function buildPreview(image) {
    const scale = Math.min(1, MAX_PREVIEW_SIDE / Math.max(image.width, image.height));
    el.preview.width = Math.max(1, Math.round(image.width * scale));
    el.preview.height = Math.max(1, Math.round(image.height * scale));
    const ctx = el.preview.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, el.preview.width, el.preview.height);
    const source = ctx.getImageData(0, 0, el.preview.width, el.preview.height);
    preview = { ctx, source, output: ctx.createImageData(source) };
    paintPreview();
  }

  function paintPreview() {
    previewStale = false;
    const { ctx, source: { data }, output } = preview, out = output.data;
    const curve = Ascii.toneCurve(state.brightness, state.contrast);
    const table = Uint8ClampedArray.from({ length: 256 }, (_, v) => curve(v / 255) * 255);
    for (let p = 0; p < data.length; p += 4) {
      if (state.grayscale) {
        out[p] = out[p + 1] = out[p + 2] = table[Math.round(Ascii.brightness(data[p], data[p + 1], data[p + 2]))];
      } else {
        out[p] = table[data[p]];
        out[p + 1] = table[data[p + 1]];
        out[p + 2] = table[data[p + 2]];
      }
      out[p + 3] = data[p + 3];
    }
    ctx.putImageData(output, 0, 0);
    el.preview.setAttribute("aria-label", `Your image${state.grayscale ? " in grayscale" : ""}: ${state.name}`);
  }

  for (const radio of el.views) {
    radio.addEventListener("change", () => {
      state.grayscale = radio.value === "grayscale";
      paintPreview();
    });
  }

  function showImage() {
    const { image } = state;
    showThumb(image);
    buildPreview(image);
    el.cropper.style.setProperty("--ratio", image.width / image.height);
    el.original.hidden = false;
    el.stages.classList.add("has-image");
    el.stages.classList.toggle("is-tall", image.height > image.width);
  }

  // how: "left", "right", "horizontal" or "vertical", as in Crop.turn.
  function turnImage(how) {
    const { image } = state, { width: w, height: h } = image;
    const quarter = how === "left" || how === "right";
    const canvas = document.createElement("canvas");
    canvas.width = quarter ? h : w;
    canvas.height = quarter ? w : h;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(...{
      left: [0, -1, 1, 0, 0, w], right: [0, 1, -1, 0, h, 0],
      horizontal: [-1, 0, 0, 1, w, 0], vertical: [1, 0, 0, -1, 0, h],
    }[how]);
    ctx.drawImage(image, 0, 0);
    state.image = canvas;
    // A fixed crop shape turns with the picture: 16:9 becomes 9:16.
    if (quarter && state.aspect) {
      const turned = document.querySelector('input[name="aspect"]:checked').value.split(":").reverse().join(":");
      for (const radio of el.aspects) radio.checked = radio.value === turned;
      state.aspect = 1 / state.aspect;
    }
    state.drawnCrop = Crop.turn(state.drawnCrop, how);
    showImage();
    setCrop(Crop.turn(state.crop, how));
  }

  for (const button of document.querySelectorAll("[data-turn]")) {
    button.addEventListener("click", () => turnImage(button.dataset.turn));
  }

  let latestLoad = 0;
  async function load(file, name = file.name) {
    const id = ++latestLoad;
    let image;
    try {
      image = await decode(file);
    } catch {
      if (id !== latestLoad) return;
      el.error.textContent = `Couldn't open ${name}. Try a PNG, JPEG, WebP or GIF image.`;
      return;
    }
    if (id !== latestLoad) return; // a newer file was picked while this one was opening
    state.image = image;
    state.name = name;
    el.error.textContent = "";
    el.fileName.textContent = name;
    el.fileLabel.textContent = "Replace";
    el.chooser.classList.add("has-image");
    showImage();
    el.art.setAttribute("aria-label", `ASCII art made from ${name}`);
    el.prompt.hidden = true;
    el.fields.disabled = false;
    state.drawnCrop = Crop.FULL;
    applyAspect();
  }

  el.file.addEventListener("change", () => {
    if (el.file.files[0]) load(el.file.files[0]);
    el.file.value = ""; // lets the same file be picked again
  });

  // Copied pixels, such as a screenshot, always arrive under this name.
  const pastedName = (file) => (file.name === "image.png" ? "Pasted image.png" : file.name);

  window.addEventListener("paste", (e) => {
    const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
    if (!file) return;
    e.preventDefault();
    load(file, pastedName(file));
  });

  el.paste.hidden = !(navigator.clipboard && navigator.clipboard.read);
  el.paste.addEventListener("click", async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (!type) continue;
        load(new File([await item.getType(type)], "image.png", { type }), "Pasted image.png");
        return;
      }
      el.error.textContent = "There's no image on the clipboard. Copy one first.";
    } catch (error) {
      el.error.textContent = error.name === "NotAllowedError"
        ? "The browser blocked access to the clipboard. Try pasting with the keyboard."
        : "There's no image on the clipboard. Copy one first.";
    }
  });

  // Listening on the whole window stops a near miss from navigating away to the image.
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    el.sheet.classList.add("is-dragging");
  });
  window.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) el.sheet.classList.remove("is-dragging");
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    el.sheet.classList.remove("is-dragging");
    if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]);
  });

  // ---- Copy and download ----

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // The clipboard API is missing on plain http, so fall back to copying a selection.
      const area = document.createElement("textarea");
      area.value = text;
      area.style.cssText = "position:fixed;opacity:0";
      document.body.append(area);
      area.select();
      const copied = document.execCommand("copy");
      area.remove();
      el.copy.focus();
      if (!copied) throw new Error("Copy was blocked");
    }
  }

  let copyTimer = 0;
  el.copy.addEventListener("click", async () => {
    let message, copied = false;
    try {
      await copyText(currentText());
      message = "Copied";
      copied = true;
    } catch {
      message = "Couldn't copy. Try the download.";
    }
    el.copyLabel.textContent = el.status.textContent = message;
    el.copy.classList.toggle("is-done", copied);
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      el.copyLabel.textContent = "Copy to clipboard";
      el.copy.classList.remove("is-done");
      el.status.textContent = "";
    }, 2000);
  });

  function save(blob, extension) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${state.name.replace(/\.[^.]+$/, "") || "image"}-ascii.${extension}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  el.download.addEventListener("click", () =>
    save(new Blob([Ascii.toMarkdown(currentText())], { type: "text/markdown" }), "md"));

  // Draws the art as a picture, about 2400 pixels wide, with every character in its own colour.
  function drawPicture() {
    const lines = currentText().split("\n"), { cols, rows, style } = shown;
    const sample = (style === "braille" ? "\u28ff" : "0").repeat(100);
    const wanted = clamp(Math.round(2400 / cols), 8, 24);
    const layer = document.createElement("canvas"), ctx = layer.getContext("2d");
    ctx.font = `100px ${monoFamily}`;
    const font = `${(100 * 100 * wanted) / ctx.measureText(sample).width}px ${monoFamily}`;
    ctx.font = font;
    const cellW = ctx.measureText(sample).width / 100, cellH = cellW / Ascii.ASPECTS[style];
    layer.width = Math.ceil(cols * cellW);
    layer.height = Math.ceil(rows * cellH);
    ctx.font = font; // changing the size resets the canvas
    const baseline = baselineIn(ctx, cellH);
    lines.forEach((line, row) => {
      // Each piece between blanks starts on its own cell, whatever the width of a blank is.
      for (const piece of line.matchAll(/[^ \u2800]+/g)) {
        ctx.fillText(piece[0], piece.index * cellW, row * cellH + baseline);
      }
    });
    ctx.globalCompositeOperation = "source-in"; // keeps the shapes and replaces their colour
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(el.tint, 0, 0, cols * cellW, rows * cellH);

    const margin = 2 * wanted, picture = document.createElement("canvas");
    picture.width = layer.width + 2 * margin;
    picture.height = layer.height + 2 * margin;
    const out = picture.getContext("2d");
    out.fillStyle = state.mode === "dark" ? "#101113" : "#fff";
    out.fillRect(0, 0, picture.width, picture.height);
    out.drawImage(layer, margin, margin);
    return picture;
  }

  el.downloadPng.addEventListener("click", () =>
    drawPicture().toBlob((blob) => save(blob, "png"), "image/png"));

  [el.brightness, el.contrast, el.detail, el.colsRange, el.rowsRange].forEach(paintSlider);
  new ResizeObserver(fit).observe(el.sheet);
  showSphere();
})();
