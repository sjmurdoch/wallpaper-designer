import type { Texture } from "three";
import { context, createCanvas } from "../render";
import { blurred, fromPixels, noise } from "./surfaces";

/*
 * Jasperware: unglazed coloured stoneware with white figures applied in low
 * relief, as Wedgwood made it. The ornament is drawn in greys for height. White
 * is kept for figures, beads and a few leaves. Mouldings, flutes and patterned
 * bands are raised in the blue clay itself, as on the V&A's vase 2416&A-1901.
 */

export interface Relief {
  map: Texture;
  height: Texture;
}

type Ctx = CanvasRenderingContext2D;

const BLUE = [104, 137, 182];
const WHITE = [243, 240, 230];

const RAISED = "#fff";
const GROOVE = "#808080";

/** Draw at each of `count` places around the pot, and again across the join. */
function around(width: number, count: number, draw: (x: number, i: number) => void): void {
  for (let i = -1; i <= count; i++) draw(((i + 0.5) * width) / count, (i + count) % count);
}

function band(ctx: Ctx, width: number, y: number, thick: number): void {
  ctx.fillStyle = RAISED;
  ctx.fillRect(0, y - thick / 2, width, thick);
}

function beads(ctx: Ctx, width: number, y: number, count: number, r: number): void {
  ctx.fillStyle = RAISED;
  around(width, count, (x) => {
    ctx.beginPath();
    ctx.ellipse(x, y, r, r, 0, 0, 7);
    ctx.fill();
  });
}

/** An acanthus leaf standing on y, with lobed edges and grooved veins. */
function acanthus(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = RAISED;
  ctx.beginPath();
  const edge = (t: number) =>
    (w / 2) * Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.78)) ** 0.7 * (0.8 + 0.2 * Math.abs(Math.sin(t * 15)));
  for (let i = 0; i <= 40; i++) ctx.lineTo(-edge(i / 40), (-h * i) / 40);
  for (let i = 40; i >= 0; i--) ctx.lineTo(edge(i / 40), (-h * i) / 40);
  ctx.fill();
  ctx.strokeStyle = GROOVE;
  ctx.lineWidth = Math.max(2, w * 0.035);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -h * 0.9);
  for (const t of [0.12, 0.3, 0.48, 0.66])
    for (const s of [-1, 1]) {
      ctx.moveTo(0, -h * t);
      ctx.quadraticCurveTo(s * w * 0.2, -h * (t + 0.05), s * w * 0.34, -h * (t + 0.17));
    }
  ctx.stroke();
  ctx.restore();
}

function greekKey(ctx: Ctx, width: number, y: number, size: number): void {
  const count = Math.round(width / (size * 1.25));
  ctx.strokeStyle = RAISED;
  ctx.lineWidth = size * 0.13;
  ctx.lineJoin = "miter";
  around(width, count, (x) => {
    const [step, h] = [width / count, size];
    const at = (px: number, py: number) => [x - step / 2 + px * step, y - h / 2 + py * h] as const;
    ctx.beginPath();
    for (const [px, py] of [[0, 1], [0, 0], [0.8, 0], [0.8, 0.72], [0.35, 0.72], [0.35, 0.38], [0.55, 0.38]])
      ctx.lineTo(...at(px, py));
    ctx.moveTo(...at(0, 1));
    ctx.lineTo(...at(1, 1));
    ctx.stroke();
  });
}

/** A festoon of leaves and fruit between two ribbon bows. */
function swag(ctx: Ctx, x0: number, x1: number, y: number, drop: number): void {
  const count = 26;
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const sag = 4 * t * (1 - t);
    const [x, cy] = [x0 + (x1 - x0) * t, y + drop * sag];
    const r = drop * (0.07 + 0.11 * sag);
    ctx.fillStyle = i % 3 ? "#d8d8d8" : RAISED;
    for (const [dx, dy, a] of [[0, -0.6, 0.5], [0.3, 0.5, -0.5], [-0.3, 0, 1.2]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * r, cy + dy * r, r, r * 0.55, a + i, 0, 7);
      ctx.fill();
    }
  }
}

function bow(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.strokeStyle = RAISED;
  ctx.lineWidth = r * 0.32;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const s of [-1, 1]) {
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + s * r * 1.6, y - r * 1.5, x + s * r * 1.9, y + r * 0.6, x, y);
    ctx.bezierCurveTo(x + s * r * 0.3, y + r, x + s * r * 1.1, y + r * 1.4, x + s * r * 0.7, y + r * 2.6);
  }
  ctx.stroke();
}

/** A dancing figure in long classical drapery, h tall, standing on y. */
function dancer(ctx: Ctx, x: number, y: number, h: number, pose: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pose % 2 ? -h : h, h);
  ctx.lineCap = ctx.lineJoin = "round";
  const limb = (width: number, points: number[]) => {
    ctx.strokeStyle = RAISED;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    ctx.quadraticCurveTo(points[2], points[3], points[4], points[5]);
    ctx.stroke();
  };
  // A scarf blown out behind.
  ctx.strokeStyle = "#a8a8a8";
  ctx.lineWidth = 0.045;
  ctx.beginPath();
  ctx.moveTo(-0.3, -0.62);
  ctx.bezierCurveTo(-0.34, -1.02, 0.16, -1.12, 0.29, -0.9);
  ctx.stroke();
  // Feet, then the skirt swinging to one side.
  limb(0.045, [-0.1, -0.08, -0.11, -0.03, -0.05, -0.015]);
  limb(0.045, [0.13, -0.1, 0.15, -0.05, 0.21, -0.04]);
  ctx.fillStyle = "#e4e4e4";
  ctx.beginPath();
  ctx.moveTo(-0.075, -0.56);
  ctx.bezierCurveTo(-0.13, -0.42, -0.14, -0.25, -0.25, -0.07);
  ctx.quadraticCurveTo(-0.14, -0.1, -0.06, -0.055);
  ctx.quadraticCurveTo(0.06, -0.1, 0.19, -0.075);
  ctx.bezierCurveTo(0.17, -0.27, 0.13, -0.42, 0.08, -0.56);
  ctx.fill();
  // Bodice and its overfold.
  ctx.fillStyle = RAISED;
  ctx.beginPath();
  ctx.moveTo(-0.085, -0.8);
  ctx.quadraticCurveTo(0, -0.83, 0.085, -0.8);
  ctx.quadraticCurveTo(0.07, -0.68, 0.075, -0.6);
  ctx.quadraticCurveTo(0.12, -0.52, 0.11, -0.47);
  ctx.quadraticCurveTo(0, -0.51, -0.12, -0.46);
  ctx.quadraticCurveTo(-0.1, -0.56, -0.07, -0.6);
  ctx.fill();
  ctx.strokeStyle = GROOVE;
  ctx.lineWidth = 0.014;
  ctx.beginPath();
  for (const [top, foot] of [[-0.06, -0.18], [-0.025, -0.1], [0.015, -0.01], [0.045, 0.07], [0.07, 0.14]]) {
    ctx.moveTo(top, -0.46);
    ctx.quadraticCurveTo(top - 0.02, -0.26, foot, -0.1);
  }
  ctx.moveTo(-0.07, -0.61);
  ctx.quadraticCurveTo(0, -0.63, 0.07, -0.61);
  ctx.stroke();
  // Arms: one raised, one held out.
  limb(0.042, [0.075, -0.78, 0.2, -0.78, 0.29, -0.92]);
  limb(0.042, [-0.075, -0.78, -0.2, -0.74, -0.31, -0.62]);
  // Neck, head in profile, and hair in a knot.
  limb(0.045, [0, -0.8, 0.005, -0.85, 0.012, -0.87]);
  ctx.fillStyle = RAISED;
  ctx.beginPath();
  ctx.ellipse(0.02, -0.925, 0.05, 0.062, 0.2, 0, 7);
  ctx.ellipse(-0.045, -0.94, 0.032, 0.028, 0, 0, 7);
  ctx.fill();
  ctx.restore();
}

/** A rounded lobe, one of a row that runs around a pot. */
function lobe(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  for (let i = 0; i < 8; i++) {
    const inset = 1 - i / 8;
    const level = Math.round(255 * Math.sqrt(1 - inset * inset * 0.95));
    ctx.fillStyle = `rgb(${level}, ${level}, ${level})`;
    ctx.beginPath();
    ctx.ellipse(x, y, (w / 2) * inset, (h / 2) * (0.6 + 0.4 * inset), 0, 0, 7);
    ctx.fill();
  }
}

/** Heights from 0 to 1, from a drawing in greys. */
function heights(width: number, height: number, draw: (ctx: Ctx) => void): Float32Array {
  const canvas = createCanvas(width, height);
  const ctx = context(canvas);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  draw(ctx);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  return Float32Array.from({ length: width * height }, (_, i) => pixels[i * 4] / 255);
}

/** Turn drawings of the white and the blue ornament into coloured clay and a soft relief. */
function fired(
  width: number, height: number, white: (ctx: Ctx) => void, blue: (ctx: Ctx) => void,
): Relief {
  const drawn = heights(width, height, white);
  const moulded = blurred(heights(width, height, blue), width, height, 2);
  const [fine, broad] = [blurred(drawn, width, height, 1), blurred(drawn, width, height, 5)];
  const clay = noise(width, height, 64, 3, 71);
  return {
    // Thin parts of the white let a little of the colour through.
    map: fromPixels(width, height, (i, out) => {
      const cover = Math.min(1, fine[i] * 1.6) * (0.78 + 0.22 * broad[i]);
      const shade = 0.96 + 0.08 * clay[i];
      for (let c = 0; c < 3; c++) out[c] = (BLUE[c] + (WHITE[c] - BLUE[c]) * cover) * shade;
    }),
    height: fromPixels(width, height, (i, out) => {
      out.fill(255 * Math.min(1, 0.05 * clay[i] + 0.4 * fine[i] + 0.5 * broad[i] + 0.55 * moulded[i]));
    }, false),
  };
}

/** For a vase, from foot to lip: separate leaves, the Dancing Hours, a lobed shoulder and a fluted neck. */
export const jasperVase = (): Relief => {
  const w = 2048;
  const y = (share: number) => 1024 * (1 - share);
  return fired(w, 1024, (ctx) => {
    around(w, 12, (x) => acanthus(ctx, x, y(0.085), 62, 128));
    band(ctx, w, y(0.335), 6);
    around(w, 6, (x, i) => dancer(ctx, x, y(0.35), 222, i));
    beads(ctx, w, y(0.61), 56, 7);
    beads(ctx, w, y(0.8), 30, 9);
  }, (ctx) => {
    for (const [share, thick] of [[0.02, 34], [0.07, 8], [0.24, 7], [0.315, 7], [0.585, 9], [0.635, 9], [0.775, 7], [0.825, 7], [0.975, 40]])
      band(ctx, w, y(share), thick);
    greekKey(ctx, w, y(0.2775), 48);
    around(w, 26, (x) => lobe(ctx, x, y(0.705), 70, 118));
    around(w, 24, (x) => lobe(ctx, x, y(0.89), 60, 100));
  });
};

/** For a plant pot: festoons caught up by ribbons, on plain blue between moulded borders. */
export const jasperPot = (): Relief => {
  const w = 2048;
  return fired(w, 512, (ctx) => {
    around(w, 6, (x) => {
      swag(ctx, x - 140, x + 140, 200, 105);
      bow(ctx, x + w / 12, 186, 25);
    });
    beads(ctx, w, 128, 64, 7);
  }, (ctx) => {
    band(ctx, w, 24, 48);
    greekKey(ctx, w, 84, 44);
    for (const y of [112, 144, 386]) band(ctx, w, y, 7);
    around(w, 30, (x) => lobe(ctx, x, 440, 64, 92));
    band(ctx, w, 502, 20);
  });
};

export const clayBlue = `rgb(${BLUE.join(", ")})`;
