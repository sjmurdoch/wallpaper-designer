import { colorMatrix, isNeutral, recolor, type ColorSettings } from "./color";
import { isCropped, type Crop } from "./crop";
import {
  apply, bounds, compose, determinant, expand, multiply, rotate, scale, skew, translate,
  type Matrix, type Point,
} from "./geometry";
import type { Design } from "./state";
import { findTiling, type Layout } from "./tilings";

/** Safe canvas area on current browsers, including Safari on iOS. */
export const MAX_PIXELS = 4096 * 4096;
/** Mirroring needs a canvas twice this size each way, so it stays within MAX_PIXELS. */
const MAX_SOURCE = 2048;

export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser could not create a drawing canvas.");
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

/** Copy an image to a canvas, scaled down if it is very large. */
export function toSource(image: HTMLImageElement): HTMLCanvasElement {
  // An SVG without a size reports zero.
  const width = image.naturalWidth || 1024;
  const height = image.naturalHeight || 1024;
  const ratio = Math.min(1, MAX_SOURCE / Math.max(width, height));
  const canvas = createCanvas(width * ratio, height * ratio);
  context(canvas).drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** A recoloured copy, or the same canvas if there is nothing to change. */
export function recolored(source: HTMLCanvasElement, colors: ColorSettings): HTMLCanvasElement {
  if (isNeutral(colors)) return source;
  const canvas = createCanvas(source.width, source.height);
  const ctx = context(canvas);
  ctx.drawImage(source, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  recolor(pixels.data, colorMatrix(colors));
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

/** The part of an image inside the crop, in whole pixels. */
export function cropped(source: HTMLCanvasElement, crop: Crop): HTMLCanvasElement {
  if (!isCropped(crop)) return source;
  const left = Math.round(crop.cropLeft * source.width);
  const top = Math.round(crop.cropTop * source.height);
  const right = Math.round((1 - crop.cropRight) * source.width);
  const bottom = Math.round((1 - crop.cropBottom) * source.height);
  const canvas = createCanvas(right - left, bottom - top);
  context(canvas).drawImage(source, -left, -top);
  return canvas;
}

/**
 * The image to repeat, with half-size copies made on demand. Canvas patterns
 * do not filter well when shrunk, so drawing starts from a copy near the final size.
 */
export class Motif {
  readonly width: number;
  readonly height: number;
  private readonly levels: HTMLCanvasElement[];
  private readonly mirrored = new Map<number, HTMLCanvasElement>();

  constructor(image: HTMLCanvasElement) {
    this.width = image.width;
    this.height = image.height;
    this.levels = [image];
  }

  /** Index of the smallest copy that still has enough detail for `scale`. */
  levelFor(scale: number): number {
    const smallest = Math.floor(Math.log2(Math.min(this.width, this.height) / 8));
    return Math.max(0, Math.min(smallest, Math.floor(Math.log2(1 / scale))));
  }

  level(index: number): HTMLCanvasElement {
    while (this.levels.length <= index) {
      const last = this.levels[this.levels.length - 1];
      const half = createCanvas(last.width / 2, last.height / 2);
      context(half).drawImage(last, 0, 0, half.width, half.height);
      this.levels.push(half);
    }
    return this.levels[index];
  }

  mirror(index: number): HTMLCanvasElement {
    let canvas = this.mirrored.get(index);
    if (!canvas) {
      const image = this.level(index);
      canvas = createCanvas(image.width * 2, image.height * 2);
      const ctx = context(canvas);
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        ctx.setTransform(sx, 0, 0, sy, image.width, image.height);
        // Mirrored about the centre, so shift by one image to put (0, 0) upright.
        ctx.drawImage(image, 0, 0);
      }
      this.mirrored.set(index, canvas);
    }
    return canvas;
  }
}

export function layoutFor(design: Design, imageAspect: number): Layout {
  const tiling = findTiling(design.tiling);
  const aspect = tiling.freeAspect ? imageAspect * design.proportion : 1;
  return tiling.build(aspect, design.steps);
}

/** Maps image pixels to the units of the tiling. */
export function placement(
  design: Design,
  layout: Layout,
  image: { width: number; height: number },
): Matrix {
  const box = bounds(layout.domain);
  const ratios = [box.width / image.width, box.height / image.height];
  const fit = design.mode === "fill" ? Math.max(...ratios) : Math.min(...ratios);
  const stretch = Math.sqrt(design.stretch);
  return compose(
    translate(
      box.x + box.width * (0.5 + design.x),
      box.y + box.height * (0.5 + design.y),
    ),
    rotate(design.rotation),
    skew(design.skewX, design.skewY),
    scale(
      fit * design.zoom * stretch * (design.flipX ? -1 : 1),
      ((fit * design.zoom) / stretch) * (design.flipY ? -1 : 1),
    ),
    translate(-image.width / 2, -image.height / 2),
  );
}

/** Largest scale up to `wanted` that keeps the repeat cell within the canvas limit. */
export function safeScale(layout: Layout, wanted: number): number {
  return Math.min(wanted, Math.sqrt(MAX_PIXELS / (layout.width * layout.height)) * 0.999);
}

/** Draw one seamless repeat cell. `unit` is pixels per tiling unit. */
export function renderTile(
  motif: Motif,
  design: Design,
  unit: number,
  outlines = false,
): HTMLCanvasElement {
  const layout = layoutFor(design, motif.height / motif.width);
  const canvas = createCanvas(layout.width * unit, layout.height * unit);
  const ctx = context(canvas);
  // Whole-pixel cells are what make the tile seamless.
  const toPixels = scale(canvas.width / layout.width, canvas.height / layout.height);
  if (!design.transparent) {
    ctx.fillStyle = design.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const place = placement(design, layout, motif);
  const index = motif.levelFor(Math.sqrt(Math.abs(determinant(multiply(toPixels, place)))));
  const image = motif.level(index);
  const shrink = scale(motif.width / image.width, motif.height / image.height);

  const copies = (polygon: readonly Point[], draw: (m: Matrix, points: Point[]) => void) => {
    for (const op of layout.ops) {
      const base = multiply(toPixels, op);
      const corners = polygon.map((p) => apply(base, p));
      const box = bounds(corners);
      const { width, height } = canvas;
      for (let i = Math.floor(-(box.x + box.width) / width); i * width + box.x < width + 1; i++)
        for (let j = Math.floor(-(box.y + box.height) / height); j * height + box.y < height + 1; j++)
          draw(
            multiply(translate(i * width, j * height), base),
            corners.map(([x, y]) => [x + i * width, y + j * height]),
          );
    }
  };

  if (design.mode === "stamp") {
    const frame: Point[] = [
      [0, 0], [motif.width, 0], [motif.width, motif.height], [0, motif.height],
    ];
    copies(frame.map((p) => apply(place, p)), (m) => {
      ctx.setTransform(...compose(m, place, shrink));
      ctx.drawImage(image, 0, 0);
    });
  } else {
    const mirror = design.edge === "mirror";
    const pattern = ctx.createPattern(
      mirror ? motif.mirror(index) : image,
      design.edge === "none" ? "no-repeat" : "repeat",
    );
    if (!pattern) throw new Error("This browser could not draw the image.");
    // The upright copy sits in the lower right quarter of the mirrored image.
    const shift = mirror ? translate(-image.width, -image.height) : scale(1);
    copies(layout.domain, (m, points) => {
      const matrix = compose(m, place, shrink, shift);
      pattern.setTransform(new DOMMatrix([...matrix]));
      ctx.fillStyle = pattern;
      ctx.beginPath();
      // A slight overlap hides hairline gaps between neighbouring copies.
      trace(ctx, expand(points, 0.6));
      ctx.fill();
    });
  }

  if (outlines) {
    ctx.beginPath();
    copies(layout.domain, (_, points) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      trace(ctx, points);
    });
    strokeOutline(ctx, Math.max(1, window.devicePixelRatio));
  }
  return canvas;
}

export function trace(ctx: CanvasRenderingContext2D, points: readonly Point[]): void {
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/** Stroke the current path so it shows on light and dark images. */
export function strokeOutline(ctx: CanvasRenderingContext2D, width: number): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(20, 16, 24, 0.75)";
  ctx.lineWidth = width * 3;
  ctx.stroke();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Repeat a tile across a canvas from its centre, `ratio` canvas pixels per tile pixel. */
export function fillWithTile(
  target: HTMLCanvasElement,
  tile: HTMLCanvasElement,
  ratio = 1,
): void {
  const ctx = context(target);
  ctx.clearRect(0, 0, target.width, target.height);
  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) throw new Error("This browser could not repeat the tile.");
  pattern.setTransform(
    new DOMMatrix([
      ratio, 0, 0, ratio,
      Math.round((target.width - tile.width * ratio) / 2),
      Math.round((target.height - tile.height * ratio) / 2),
    ]),
  );
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, target.width, target.height);
}
