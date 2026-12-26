import "@fontsource-variable/hanken-grotesk";
import "./style.css";
import { NO_CROP, SIDES, dragCrop, grab, isCropped, pickCrop, trim, type Crop, type Side } from "./crop";
import { apply, bounds, invert, type Point } from "./geometry";
import {
  Motif, context, createCanvas, cropped, fillWithTile, layoutFor, placement,
  recolored, renderTile, safeScale, strokeOutline, toSource, trace,
} from "./render";
import { RoomController } from "./room/controller";
import { Pace } from "./room/pace";
import { METRES_PER_PIXEL, textureUnit, toCentimetres } from "./room/scale";
import type { Paper } from "./room/wallpaper";
import sampleUrl from "./sample.svg?url";
import { bindSaved, type Saved } from "./saved";
import { specification } from "./specification";
import {
  DEFAULTS, History, LIMITS, clamp, randomize, sanitize, type Design, type NumericKey,
} from "./state";
import { TILINGS, findTiling } from "./tilings";

const STORAGE_KEY = "wallpaper-designer";
const SAMPLE_NAME = "Sample image";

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
/** The image as opened, before any reduction in size. */
let original = { name: "", width: 0, height: 0 };
/** Name of the image that a loaded specification is waiting for. */
let awaited: string | null = null;
let colored: HTMLCanvasElement | null = null;
let colorKey = "";
let motif: Motif | null = null;
let cropKey = "";
let cropping = false;
let viewing: "pattern" | "room" = "pattern";

// ---------------------------------------------------------------- Saved settings

function loadDesign(): Design {
  try {
    // The crop suited an image that is no longer here.
    return { ...sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")), ...NO_CROP };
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
const copySize = (v: number) =>
  viewing === "room" ? `${Math.round(toCentimetres(v))} cm` : `${Math.round(v)} px`;

const SLIDERS: Record<string, Slider[]> = {
  "crop-controls": [
    { key: "cropLeft", label: "Trim left", step: 0.01, format: percent },
    { key: "cropRight", label: "Trim right", step: 0.01, format: percent },
    { key: "cropTop", label: "Trim top", step: 0.01, format: percent },
    { key: "cropBottom", label: "Trim bottom", step: 0.01, format: percent },
  ],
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
    change(
      SIDES.includes(key as Side)
        ? trim(design, key as Side, value)
        : { [key]: clamp(value, LIMITS[key]) },
      false,
    );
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
    key: "size", label: "Size", log: true, format: copySize,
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
    $("crop").textContent = cropping ? "Finish cropping" : "Crop image";
    $("crop").setAttribute("aria-pressed", String(cropping));
    $("crop-controls").hidden = !cropping;
    $("clear-crop").hidden = !isCropped(design);
    $("source-hint").textContent = cropping
      ? "Drag an edge or corner to crop, or drag inside to move the crop."
      : design.mode === "fill"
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
  const colors = [design.hue, design.saturation, design.brightness, design.contrast].join();
  if (!colored || colors !== colorKey) {
    colored = recolored(source, design);
    colorKey = colors;
    motif = null;
  }
  const crop = Object.values(pickCrop(design)).join();
  if (!motif || crop !== cropKey) {
    motif = new Motif(cropped(colored, design));
    cropKey = crop;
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
  if (viewing === "room" && roomKey !== paperKey()) {
    roomKey = paperKey();
    room.designChanged();
  }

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
  if (cropping && colored) {
    drawCropEditor(colored, width, dpr);
    return;
  }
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

/** Where the whole image sits in the crop editor, in CSS pixels. */
let editor = { x: 0, y: 0, width: 1, height: 1 };

function drawCropEditor(image: HTMLCanvasElement, width: number, dpr: number): void {
  const margin = 12;
  const fit = Math.min((width - 2 * margin) / image.width, 260 / image.height);
  editor = {
    x: (width - image.width * fit) / 2, y: margin,
    width: image.width * fit, height: image.height * fit,
  };
  const height = Math.round(editor.height + 2 * margin);
  sourceView.style.height = `${height}px`;
  sourceView.width = Math.round(width * dpr);
  sourceView.height = Math.round(height * dpr);
  const ctx = context(sourceView);
  ctx.scale(dpr, dpr);
  ctx.fillStyle = design.background;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, editor.x, editor.y, editor.width, editor.height);

  const left = editor.x + design.cropLeft * editor.width;
  const right = editor.x + (1 - design.cropRight) * editor.width;
  const top = editor.y + design.cropTop * editor.height;
  const bottom = editor.y + (1 - design.cropBottom) * editor.height;
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.rect(left, top, right - left, bottom - top);
  ctx.fillStyle = "rgba(10, 24, 28, 0.62)";
  ctx.fill("evenodd");
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  strokeOutline(ctx, 1.5 * dpr);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "rgba(20, 16, 24, 0.75)";
  ctx.lineWidth = 1;
  const middle = [(left + right) / 2, (top + bottom) / 2];
  for (const x of [left, middle[0], right])
    for (const y of [top, middle[1], bottom]) {
      if (x === middle[0] && y === middle[1]) continue;
      ctx.beginPath();
      ctx.rect(x - 5, y - 5, 10, 10);
      ctx.fill();
      ctx.stroke();
    }
}

function grabAt(event: PointerEvent): Side[] | null {
  const box = sourceView.getBoundingClientRect();
  const reach = event.pointerType === "touch" ? 24 : 12;
  return grab(
    design,
    (event.clientX - box.left - editor.x) / editor.width,
    (event.clientY - box.top - editor.y) / editor.height,
    reach / editor.width,
    reach / editor.height,
  );
}

function cropCursor(sides: Side[] | null): string {
  if (!sides) return "default";
  if (sides.length === 0) return "move";
  if (sides.length === 1) return /Left|Right/.test(sides[0]) ? "ew-resize" : "ns-resize";
  const falling = sides.includes("cropLeft") === sides.includes("cropTop");
  return falling ? "nwse-resize" : "nesw-resize";
}

function bindCrop(): void {
  let start: { x: number; y: number; crop: Crop; sides: Side[] } | null = null;
  sourceView.addEventListener("pointerdown", (event) => {
    if (!cropping || event.button !== 0 || !event.isPrimary) return;
    const sides = grabAt(event);
    if (!sides) return;
    sourceView.setPointerCapture(event.pointerId);
    start = { x: event.clientX, y: event.clientY, crop: pickCrop(design), sides };
  });
  sourceView.addEventListener("pointermove", (event) => {
    if (!cropping || !event.isPrimary) return;
    if (!start) {
      sourceView.style.cursor = cropCursor(grabAt(event));
      return;
    }
    const dx = (event.clientX - start.x) / editor.width;
    const dy = (event.clientY - start.y) / editor.height;
    change(dragCrop(start.crop, start.sides, dx, dy), false);
  });
  const end = () => {
    if (start) commit();
    start = null;
  };
  sourceView.addEventListener("pointerup", end);
  sourceView.addEventListener("pointercancel", end);
  $("crop").addEventListener("click", () => {
    cropping = !cropping;
    sourceView.style.cursor = "";
    refresh();
  });
  $("clear-crop").addEventListener("click", () => change({ ...NO_CROP }));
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
  enabled = () => true,
): void {
  let last: Point | null = null;
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || !enabled()) return;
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

function onZoom(canvas: HTMLCanvasElement, enabled = () => true): void {
  let timer = 0;
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!enabled()) return;
      event.preventDefault();
      const zoom = design.zoom * 2 ** (-clamp(event.deltaY, [-60, 60]) / 300);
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
  }, () => !cropping);
  onZoom(preview);
  onZoom(sourceView, () => !cropping);
}

// ---------------------------------------------------------------- Room

const pace = new Pace();
let imageCount = 0;
/** Identifies what is on the walls, so that resizing the window is not a new design. */
const paperKey = () => `${imageCount} ${JSON.stringify(design)}`;
const room = new RoomController({
  canvas: $<HTMLCanvasElement>("room"),
  photoCanvas: $<HTMLCanvasElement>("photo"),
  pace,
  paper: roomPaper,
  paperKey,
  onChange: syncRoom,
});
let roomKey = "";

function roomPaper(): Paper | null {
  const image = currentMotif();
  if (!image) return null;
  const metres = unitFor(image) * METRES_PER_PIXEL;
  const layout = layoutFor(design, image.height / image.width);
  // Paper is never see-through, so a clear background becomes plain stock.
  const printed = design.transparent
    ? { ...design, transparent: false, background: "#f1e9d8" }
    : design;
  return {
    tile: renderTile(image, printed, textureUnit(layout, metres)),
    width: layout.width * metres,
    height: layout.height * metres,
  };
}

function syncRoom(): void {
  const open = viewing === "room";
  const ready = open && room.state === "ready";
  preview.hidden = open;
  $("room").hidden = !open;
  $("room").dataset.state = room.state;
  $("room-loading").hidden = !open || room.state === "ready";
  $("room-loading").textContent =
    room.state === "failed"
      ? "The room needs WebGL, which this browser does not have turned on."
      : "Preparing the room…";
  $("room-bar").hidden = !ready;
  $("outlines-field").hidden = open;
  $<HTMLInputElement>("live").checked = pace.live;
  $("update-room").hidden = pace.live;
  $<HTMLButtonElement>("update-room").disabled = !room.stale;
  $("photo").classList.toggle("shown", ready && room.photoShown);
  $("render-photo").textContent = room.photoBusy ? "Stop rendering" : "Render photo";
  const { photo } = room;
  const tracing = photo !== null && typeof photo === "object" && photo.stage === "tracing";
  $("photo-progress").hidden = !tracing;
  if (tracing) $<HTMLProgressElement>("photo-progress").value = photo.share;
  const note = roomNote();
  // Only touch the note when it changes, so that screen readers hear it once.
  if ($("room-note").textContent !== note) $("room-note").textContent = note;
}

function roomNote(): string {
  if (!pace.live && room.stale) return "The design has changed since this was drawn.";
  if (room.photo === "unavailable")
    return "Rendering a photo needs WebGPU, which this browser or device does not offer.";
  if (room.photo === "lost")
    return "The graphics hardware stopped responding, so the photo was abandoned. You can try again.";
  if (room.photo)
    return {
      preparing: "Preparing the photo…",
      tracing: "Tracing the light. The picture gets clearer as it goes. It pauses while this tab is hidden.",
      cleaning: "Cleaning up the last of the grain…",
      done: "Photo finished. It stays until you change the design or the view.",
    }[room.photo.stage];
  return !pace.live && room.slowed ? "Live updates were slow, so they are now off." : "";
}

/** Save the furnished room for Blender, opening it first if need be. */
async function exportForBlender(): Promise<void> {
  const button = $<HTMLButtonElement>("export-blender");
  const say = (text: string) => ($("blender-note").textContent = text);
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  button.disabled = true;
  say("Preparing the room for Blender…");
  try {
    if (viewing !== "room") document.querySelector<HTMLInputElement>("input[name=view][value=room]")?.click();
    // This also lets the message appear before the page is busy.
    do await pause(50);
    while (room.state === "loading");
    saveBlob(await room.exportForBlender(), "room", "glb");
    say("Saved. In Blender, clear the starting objects, then choose File > Import > glTF 2.0.");
  } catch (error) {
    console.warn("The room could not be exported", error);
    say(room.state === "failed" ? "The room needs WebGL, which this browser does not have turned on." : "The room could not be exported.");
  }
  button.disabled = false;
}

function bindRoom(): void {
  for (const input of document.querySelectorAll<HTMLInputElement>("input[name=view]"))
    input.addEventListener("change", () => {
      viewing = input.value === "room" ? "room" : "pattern";
      syncRoom();
      refresh();
      if (viewing === "room") {
        roomKey = paperKey();
        void room.open();
      } else room.close();
    });
  $("live").addEventListener("change", () => {
    pace.choose($<HTMLInputElement>("live").checked);
    if (pace.live) room.update();
    syncRoom();
  });
  $("render-photo").addEventListener("click", () => {
    if (room.photoBusy) room.stopPhoto();
    else void room.takePhoto();
  });
  $("update-room").addEventListener("click", () => room.update());
  $("reset-look").addEventListener("click", () => room.resetLook());
  $("save-room").addEventListener("click", () => {
    const suffix = room.photoShown ? "room-photo" : "room";
    room.save((blob) => saveBlob(blob, suffix));
  });
  $("export-blender").addEventListener("click", () => void exportForBlender());
}

// ---------------------------------------------------------------- Images in

function showMessage(text: string): void {
  $("message").textContent = text;
}

interface LoadedImage {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

async function loadImage(url: string): Promise<LoadedImage> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = toSource(image);
  // An SVG without a size reports zero.
  return {
    canvas, width: image.naturalWidth || canvas.width, height: image.naturalHeight || canvas.height,
  };
}

function useSource({ canvas, width, height }: LoadedImage, name: string): void {
  source = canvas;
  original = { name, width, height };
  colored = null;
  imageCount++;
  thumbnailKey = "";
  refresh();
}

async function openFile(file: File): Promise<void> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    fileName = file.name.replace(/\.[^.]*$/, "") || "wallpaper";
    showMessage("");
    const expected = file.name === awaited;
    awaited = null;
    if (expected) {
      noteSpecification("The image and its specification are both loaded.");
    } else {
      noteSpecification("");
      // Start the new image whole, centred and unrotated, but keep the tiling and colours.
      const { zoom, rotation, x, y, stretch, skewX, skewY, flipX, flipY } = DEFAULTS;
      change({ zoom, rotation, x, y, stretch, skewX, skewY, flipX, flipY, ...NO_CROP });
    }
    useSource(image, file.name);
  } catch {
    showMessage(`Could not open ${file.name}. Try a PNG, JPEG, WebP, GIF or SVG image.`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function noteSpecification(text: string): void {
  $("specification-note").textContent = text;
}

/** Asks for the image that a design was made for, if another is open. */
function awaitImage(name: string | undefined): string {
  awaited = name && name !== original.name ? name : null;
  if (awaited === null) return "";
  if (awaited === SAMPLE_NAME) return "It was made for the sample image, not the one that is open.";
  return `Now upload its image, ${awaited}, to see the same design.`;
}

function openSaved({ name, image, design: next }: Saved): void {
  change(next);
  $("saved-note").textContent = `${name} opened. ${awaitImage(image)}`.trim();
}

/** Use the settings in a file with whichever image is open. */
async function openSpecification(file: File): Promise<void> {
  const reader = await import("./specification-reader");
  try {
    const { design: next, look, image, problems } = reader.readSpecification(await file.text());
    room.setLook(look);
    change(next);
    const parts = ["Specification loaded."];
    const wanted = awaitImage(image.name);
    if (wanted) parts.push(wanted);
    if (problems.length) parts.push(`Ignored or adjusted: ${problems.join(", ")}.`);
    noteSpecification(parts.join(" "));
  } catch (error) {
    if (!(error instanceof reader.SpecificationError)) throw error;
    noteSpecification(`Could not load ${file.name}. ${error.message}`);
  }
  $("specification-note").scrollIntoView({ block: "nearest" });
}

const openAny = (file: File): Promise<void> =>
  /\.toml$/i.test(file.name) ? openSpecification(file) : openFile(file);

function bindInputs(): void {
  const settings = $<HTMLInputElement>("specification-file");
  $("load-specification").addEventListener("click", () => settings.click());
  settings.addEventListener("change", () => {
    const file = settings.files?.[0];
    if (file) void openSpecification(file);
    settings.value = "";
  });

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
    if (file) void openAny(file);
  });
  window.addEventListener("paste", (event) => {
    const file = event.clipboardData?.files[0];
    if (file) void openAny(file);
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

function download(canvas: HTMLCanvasElement, suffix: string): void {
  canvas.toBlob((blob) => saveBlob(blob, suffix), "image/png");
}

function saveBlob(blob: Blob | null, suffix: string, extension = "png"): void {
  if (!blob) {
    showMessage("The browser could not save an image this large. Try a smaller size.");
    return;
  }
  showMessage("");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${fileName}-${design.tiling}-${suffix}.${extension}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function bindExports(): void {
  tileWidth.addEventListener("change", refresh);
  $("save-tile").addEventListener("click", () => {
    const image = currentMotif();
    if (!image) return;
    const tile = renderTile(image, design, tileUnit(image));
    download(tile, `tile-${tile.width}x${tile.height}`);
  });
  $("save-wallpaper").addEventListener("click", () => {
    const image = currentMotif();
    if (!image) return;
    const [width, height] = $<HTMLSelectElement>("wallpaper-size").value.split("x").map(Number);
    const canvas = createCanvas(width, height);
    const wanted = unitFor(image);
    const unit = safeScale(layoutFor(design, image.height / image.width), wanted);
    fillWithTile(canvas, renderTile(image, design, unit), wanted / unit);
    download(canvas, `${width}x${height}`);
  });
  $("save-specification").addEventListener("click", () => {
    if (!source) return;
    const text = specification({
      design,
      image: original,
      look: room.look,
      revision: revisionText(),
    });
    saveBlob(new Blob([text], { type: "application/toml" }), "specification", "toml");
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

function revisionText(): string {
  const { hash, dirty } = __REVISION__;
  return `${hash.slice(0, 7)}${dirty ? " (modified)" : ""}`;
}

function showRevision(): void {
  const { hash, url } = __REVISION__;
  const text = revisionText();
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
bindCrop();
bindInputs();
bindExports();
bindToolbar();
bindRoom();
bindSaved($("saved"), {
  current: () => ({ design, image: original.name }),
  load: openSaved,
  forget: () => localStorage.removeItem(STORAGE_KEY),
});
showRevision();
refresh();
new ResizeObserver(refresh).observe(preview);
new ResizeObserver(() => room.redraw()).observe($("room"));
loadImage(sampleUrl).then(
  // Keep an image the person opened while the sample was loading.
  (image) => source ?? useSource(image, SAMPLE_NAME),
  () => showMessage("The sample image did not load. Upload an image to begin."),
);
