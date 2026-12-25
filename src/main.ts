import "@fontsource-variable/hanken-grotesk";
import "./style.css";
import { apply, bounds, invert, type Point } from "./geometry";
import {
  Motif, context, createCanvas, fillWithTile, layoutFor, placement,
  renderTile, safeScale, strokeOutline, toSource, trace,
} from "./render";
import sampleUrl from "./sample.svg?url";
import {
  DEFAULTS, History, LIMITS, clamp, randomize, sanitize, type Design, type NumericKey,
} from "./state";
import { TILINGS, findTiling } from "./tilings";

const STORAGE_KEY = "wallpaper-designer";

function $<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const preview = $<HTMLCanvasElement>("preview");
const sourceView = $<HTMLCanvasElement>("source");
const outlines = $<HTMLInputElement>("outlines");

let design = loadDesign();
const history = new History<Design>(design);
let source: HTMLCanvasElement | null = null;
let fileName = "wallpaper";
let motif: Motif | null = null;
let motifKey = "";

// ---------------------------------------------------------------- Saved settings

function loadDesign(): Design {
  try {
    return sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return { ...DEFAULTS };
  }
}

function saveDesign(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(design));
  } catch {
    // Storage can be blocked or full. The app works without it.
  }
}

// ---------------------------------------------------------------- Controls

interface Slider {
  key: NumericKey;
  label: string;
  /** Move in equal ratios, so halving and doubling are the same distance. */
  log?: boolean;
  step?: number;
  format: (value: number) => string;
}

const percent = (v: number) => `${Math.round(v * 100)}%`;
const degrees = (v: number) => `${Math.round(v)}°`;
const pixels = (v: number) => `${Math.round(v)} px`;

const SLIDERS: Record<string, Slider[]> = {
  "cell-controls": [{ key: "proportion", label: "Cell height", log: true, format: percent }],
  "transform-controls": [
    { key: "zoom", label: "Zoom", log: true, format: percent },
    { key: "rotation", label: "Rotate", step: 1, format: degrees },
    { key: "x", label: "Move across", step: 0.01, format: percent },
    { key: "y", label: "Move down", step: 0.01, format: percent },
    { key: "stretch", label: "Stretch", log: true, format: percent },
    { key: "skewX", label: "Slant across", step: 1, format: degrees },
    { key: "skewY", label: "Slant down", step: 1, format: degrees },
  ],
  "color-controls": [
    { key: "hue", label: "Hue", step: 1, format: degrees },
    { key: "saturation", label: "Saturation", step: 0.01, format: percent },
    { key: "brightness", label: "Brightness", step: 0.01, format: percent },
    { key: "contrast", label: "Contrast", step: 0.01, format: percent },
  ],
};

const syncs: (() => void)[] = [];

function change(patch: Partial<Design>, commit = true): void {
  design = { ...design, ...patch };
  if (commit) {
    history.commit(design);
    saveDesign();
  }
  refresh();
}

function commit(): void {
  change({});
}

function bindSlider(input: HTMLInputElement, output: HTMLOutputElement, slider: Slider): void {
  const { key, log, format } = slider;
  const [low, high] = LIMITS[key];
  input.min = String(log ? Math.log2(low) : low);
  input.max = String(log ? Math.log2(high) : high);
  input.step = String(log ? 0.01 : (slider.step ?? 1));
  input.addEventListener("input", () => {
    const value = log ? 2 ** Number(input.value) : Number(input.value);
    change({ [key]: clamp(value, LIMITS[key]) }, false);
  });
  input.addEventListener("change", commit);
  input.title = "Double-click to reset";
  input.addEventListener("dblclick", () => change({ [key]: DEFAULTS[key] }));
  syncs.push(() => {
    // Leave the slider alone while it is the one being moved.
    const value = log ? Math.log2(design[key]) : design[key];
    if (Math.abs(Number(input.value) - value) > Number(input.step) / 2) input.value = String(value);
    output.value = format(design[key]);
    input.setAttribute("aria-valuetext", output.value);
  });
}

function buildControls(): void {
  for (const [id, sliders] of Object.entries(SLIDERS))
    for (const slider of sliders) {
      const row = document.createElement("div");
      row.className = "slider";
      const label = document.createElement("label");
      label.htmlFor = slider.key;
      label.textContent = slider.label;
      const input = document.createElement("input");
      input.type = "range";
      input.id = slider.key;
      const output = document.createElement("output");
      output.htmlFor.add(slider.key);
      row.append(label, input, output);
      $(id).append(row);
      bindSlider(input, output, slider);
    }
  const size = $<HTMLInputElement>("size");
  bindSlider(size, size.nextElementSibling as HTMLOutputElement, {
    key: "size", label: "Size", log: true, format: pixels,
  });

  for (const key of ["flipX", "flipY", "transparent"] as const) {
    const input = $<HTMLInputElement>(key);
    input.addEventListener("change", () => change({ [key]: input.checked }));
    syncs.push(() => (input.checked = design[key]));
  }
  for (const key of ["mode", "edge", "steps"] as const) {
    const select = $<HTMLSelectElement>(key);
    select.addEventListener("change", () =>
      change({ [key]: key === "steps" ? Number(select.value) : select.value }));
    syncs.push(() => (select.value = String(design[key])));
  }
  const background = $<HTMLInputElement>("background");
  background.addEventListener("input", () => change({ background: background.value }, false));
  background.addEventListener("change", commit);
  syncs.push(() => (background.value = design.background));

  buildGallery();

  syncs.push(() => {
    const tiling = findTiling(design.tiling);
    $("tiling-description").textContent = `${tiling.description} Symmetry group ${tiling.symbol}.`;
    $("steps-field").hidden = !tiling.hasOffset;
    $("cell-controls").hidden = !tiling.freeAspect;
    $("edge-field").hidden = design.mode === "stamp";
    $("source-hint").textContent =
      design.mode === "fill"
        ? "Drag to choose which part repeats. Scroll to zoom."
        : "The whole image is stamped in every cell. Drag to move it.";
    $<HTMLButtonElement>("undo").disabled = !history.canUndo;
    $<HTMLButtonElement>("redo").disabled = !history.canRedo;
  });
}

const thumbnails = new Map<string, HTMLCanvasElement>();

function buildGallery(): void {
  const families = [...new Set(TILINGS.map((t) => t.family))];
  for (const family of families) {
    const heading = document.createElement("h3");
    heading.textContent = family;
    const group = document.createElement("div");
    group.className = "tiles";
    for (const tiling of TILINGS.filter((t) => t.family === family)) {
      const label = document.createElement("label");
      label.className = "tile";
      label.title = tiling.description;
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "tiling";
      input.value = tiling.id;
      input.addEventListener("change", () => change({ tiling: tiling.id }));
      syncs.push(() => (input.checked = design.tiling === tiling.id));
      const canvas = createCanvas(152, 152);
      const name = document.createElement("span");
      name.textContent = tiling.name;
      label.append(input, canvas, name);
      group.append(label);
      thumbnails.set(tiling.id, canvas);
    }
    $("tilings").append(heading, group);
  }
}

// ---------------------------------------------------------------- Drawing

let frame = 0;
let thumbnailTimer = 0;
let thumbnailKey = "";

function refresh(): void {
  for (const sync of syncs) sync();
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
}

function currentMotif(): Motif | null {
  if (!source) return null;
  const key = [design.hue, design.saturation, design.brightness, design.contrast].join();
  if (!motif || key !== motifKey) {
    motif = new Motif(source, design);
    motifKey = key;
  }
  return motif;
}

function draw(): void {
  const image = currentMotif();
  if (!image) return;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(preview.clientWidth * dpr);
  const height = Math.round(preview.clientHeight * dpr);
  if (width && height) {
    if (preview.width !== width) preview.width = width;
    if (preview.height !== height) preview.height = height;
    const wanted = unitFor(image) * dpr;
    const unit = safeScale(layoutFor(design, image.height / image.width), wanted);
    fillWithTile(preview, renderTile(image, design, unit, outlines.checked), wanted / unit);
  }
  drawSource(image, dpr);
  noteTileSize(image);

  // Size and tiling choice do not alter the thumbnails.
  const { size: _size, tiling: _tiling, ...rest } = design;
  const key = JSON.stringify(rest);
  if (key !== thumbnailKey) {
    window.clearTimeout(thumbnailTimer);
    thumbnailTimer = window.setTimeout(() => {
      thumbnailKey = key;
      drawThumbnails(image);
    }, 120);
  }
}

/** Preview pixels per tiling unit, so that one copy is `design.size` wide. */
function unitFor(image: Motif): number {
  return design.size / bounds(layoutFor(design, image.height / image.width).domain).width;
}

function drawThumbnails(image: Motif): void {
  for (const [tiling, canvas] of thumbnails) {
    const variant = { ...design, tiling };
    const layout = layoutFor(variant, image.height / image.width);
    const area = (layout.width * layout.height) / layout.ops.length;
    fillWithTile(canvas, renderTile(image, variant, 58 / Math.sqrt(area)));
  }
}

function drawSource(image: Motif, dpr: number): void {
  const width = sourceView.clientWidth;
  if (!width) return;
  const fit = Math.min(width / image.width, 240 / image.height) * 0.94;
  const height = Math.round(image.height * fit / 0.94);
  sourceView.style.height = `${height}px`;
  sourceView.width = Math.round(width * dpr);
  sourceView.height = Math.round(height * dpr);
  const ctx = context(sourceView);
  const s = fit * dpr;
  const x = (sourceView.width - image.width * s) / 2;
  const y = (sourceView.height - image.height * s) / 2;
  ctx.fillStyle = design.background;
  ctx.fillRect(0, 0, sourceView.width, sourceView.height);
  ctx.drawImage(image.level(image.levelFor(s)), x, y, image.width * s, image.height * s);
  if (design.mode === "stamp") return;

  const layout = layoutFor(design, image.height / image.width);
  const toImage = invert(placement(design, layout, image));
  const outline = layout.domain.map((p): Point => {
    const [px, py] = apply(toImage, p);
    return [x + px * s, y + py * s];
  });
  ctx.beginPath();
  ctx.rect(0, 0, sourceView.width, sourceView.height);
  trace(ctx, outline);
  ctx.fillStyle = "rgba(10, 24, 28, 0.55)";
  ctx.fill("evenodd");
  ctx.beginPath();
  trace(ctx, outline);
  strokeOutline(ctx, 2 * dpr);
}

// ---------------------------------------------------------------- Moving the image

/** Move the image by an offset in tiling units. */
function nudge(dx: number, dy: number, image: Motif): void {
  const box = bounds(layoutFor(design, image.height / image.width).domain);
  change(
    {
      x: clamp(design.x + dx / box.width, LIMITS.x),
      y: clamp(design.y + dy / box.height, LIMITS.y),
    },
    false,
  );
}

function onDrag(
  canvas: HTMLCanvasElement,
  move: (dx: number, dy: number, image: Motif) => void,
): void {
  let last: Point | null = null;
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    canvas.setPointerCapture(event.pointerId);
    last = [event.clientX, event.clientY];
  });
  canvas.addEventListener("pointermove", (event) => {
    const image = currentMotif();
    if (!last || !event.isPrimary || !image) return;
    move(event.clientX - last[0], event.clientY - last[1], image);
    last = [event.clientX, event.clientY];
  });
  const end = () => {
    if (last) commit();
    last = null;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
}

function onZoom(canvas: HTMLCanvasElement, direction: number): void {
  let timer = 0;
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const zoom = design.zoom * 2 ** ((direction * clamp(event.deltaY, [-60, 60])) / 300);
      change({ zoom: clamp(zoom, LIMITS.zoom) }, false);
      window.clearTimeout(timer);
      timer = window.setTimeout(commit, 250);
    },
    { passive: false },
  );
}

function bindCanvases(): void {
  onDrag(preview, (dx, dy, image) => {
    const unit = unitFor(image);
    nudge(dx / unit, dy / unit, image);
  });
  onDrag(sourceView, (dx, dy, image) => {
    const layout = layoutFor(design, image.height / image.width);
    const m = placement(design, layout, image);
    const fit = Math.min(sourceView.clientWidth / image.width, 240 / image.height) * 0.94;
    const [ix, iy] = [dx / fit, dy / fit];
    // In fill mode the outline follows the pointer, so the image goes the other way.
    const sign = design.mode === "fill" ? -1 : 1;
    nudge(sign * (m[0] * ix + m[2] * iy), sign * (m[1] * ix + m[3] * iy), image);
  });
  onZoom(preview, -1);
  onZoom(sourceView, -1);
}

// ---------------------------------------------------------------- Images in

function showMessage(text: string): void {
  $("message").textContent = text;
}

async function loadImage(url: string): Promise<HTMLCanvasElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return toSource(image);
}

function useSource(canvas: HTMLCanvasElement): void {
  source = canvas;
  motif = null;
  thumbnailKey = "";
  refresh();
}

async function openFile(file: File): Promise<void> {
  const url = URL.createObjectURL(file);
  try {
    const canvas = await loadImage(url);
    fileName = file.name.replace(/\.[^.]*$/, "") || "wallpaper";
    showMessage("");
    // Start the new image centred and unrotated, but keep the tiling and colours.
    const { zoom, rotation, x, y, stretch, skewX, skewY, flipX, flipY } = DEFAULTS;
    change({ zoom, rotation, x, y, stretch, skewX, skewY, flipX, flipY });
    useSource(canvas);
  } catch {
    showMessage(`Could not open ${file.name}. Try a PNG, JPEG, WebP, GIF or SVG image.`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function bindInputs(): void {
  const input = $<HTMLInputElement>("file");
  $("upload").addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (file) void openFile(file);
    input.value = "";
  });

  const drop = $("drop");
  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
  window.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    drop.hidden = false;
  });
  window.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) drop.hidden = true;
  });
  window.addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    drop.hidden = true;
    const file = event.dataTransfer?.files[0];
    if (file) void openFile(file);
  });
  window.addEventListener("paste", (event) => {
    const file = event.clipboardData?.files[0];
    if (file) void openFile(file);
  });
}

// ---------------------------------------------------------------- Images out

const tileWidth = $<HTMLSelectElement>("tile-width");

function tileUnit(image: Motif): number {
  const layout = layoutFor(design, image.height / image.width);
  return safeScale(layout, Number(tileWidth.value) / layout.width);
}

function noteTileSize(image: Motif): void {
  const layout = layoutFor(design, image.height / image.width);
  const unit = tileUnit(image);
  const width = Math.round(layout.width * unit);
  const height = Math.round(layout.height * unit);
  const reduced = width < Number(tileWidth.value) ? " This is the largest size browsers allow." : "";
  $("tile-note").textContent = `Saves ${width} × ${height} px, one full repeat.${reduced}`;
}

async function download(canvas: HTMLCanvasElement, suffix: string): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) {
    showMessage("The browser could not save an image this large. Try a smaller size.");
    return;
  }
  showMessage("");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${fileName}-${design.tiling}-${suffix}.png`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function bindExports(): void {
  tileWidth.addEventListener("change", refresh);
  $("save-tile").addEventListener("click", () => {
    const image = currentMotif();
    if (!image) return;
    const tile = renderTile(image, design, tileUnit(image));
    void download(tile, `tile-${tile.width}x${tile.height}`);
  });
  $("save-wallpaper").addEventListener("click", () => {
    const image = currentMotif();
    if (!image) return;
    const [width, height] = $<HTMLSelectElement>("wallpaper-size").value.split("x").map(Number);
    const canvas = createCanvas(width, height);
    const wanted = unitFor(image);
    const unit = safeScale(layoutFor(design, image.height / image.width), wanted);
    fillWithTile(canvas, renderTile(image, design, unit), wanted / unit);
    void download(canvas, `${width}x${height}`);
  });
}

// ---------------------------------------------------------------- Toolbar and footer

function restore(next: Design): void {
  design = next;
  saveDesign();
  refresh();
}

function bindToolbar(): void {
  $("undo").addEventListener("click", () => restore(history.undo()));
  $("redo").addEventListener("click", () => restore(history.redo()));
  $("random").addEventListener("click", () => change(randomize(design)));
  $("reset").addEventListener("click", () => change({ ...DEFAULTS }));
  outlines.addEventListener("change", refresh);
  window.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    restore(key === "y" || event.shiftKey ? history.redo() : history.undo());
  });
}

function showRevision(): void {
  const { hash, dirty, url } = __REVISION__;
  const text = `${hash.slice(0, 7)}${dirty ? " (modified)" : ""}`;
  const target = $("revision");
  target.append("Revision ");
  if (url) {
    const link = document.createElement("a");
    link.href = url;
    link.textContent = text;
    link.title = hash;
    target.append(link);
  } else {
    const code = document.createElement("span");
    code.textContent = text;
    code.title = hash;
    target.append(code);
  }
}

buildControls();
bindCanvases();
bindInputs();
bindExports();
bindToolbar();
showRevision();
refresh();
new ResizeObserver(refresh).observe(preview);
loadImage(sampleUrl).then(
  // Keep an image the person opened while the sample was loading.
  (canvas) => source ?? useSource(canvas),
  () => showMessage("The sample image did not load. Upload an image to begin."),
);
