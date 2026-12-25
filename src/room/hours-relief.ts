import { HOURS_BODY, HOURS_FOOT, HOURS_TOP } from "./hours";
import { dancer, HOURS } from "./muses";
import { acanthus, around, band, fired, type Relief } from "./relief";
import { shareAt } from "./urn";

type Ctx = CanvasRenderingContext2D;

const WHITE = "#fff";

function curve(ctx: Ctx, width: number, points: readonly (readonly [number, number])[]): void {
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = width;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let i = 1; i < points.length; i += 2) ctx.quadraticCurveTo(...points[i], ...points[i + 1]);
  ctx.stroke();
}

function dot(ctx: Ctx, x: number, y: number, rx: number, ry = rx, turn = 0): void {
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, turn, 0, 7);
  ctx.fill();
}

/** A honeysuckle of open loops, hanging down from (0, 0) in a unit square. */
function openPalmette(ctx: Ctx): void {
  for (const s of [-1, 1]) {
    curve(ctx, 0.05, [[0, -0.02], [s * 0.1, 0.34], [s * 0.5, 0.47]]);
    curve(ctx, 0.03, [[s * 0.03, 0.04], [s * 0.06, 0.3], [s * 0.1, 0.42]]);
    for (const t of [0.2, 0.4, 0.6, 0.8]) dot(ctx, s * (0.07 + 0.42 * t * t), 0.12 + 0.36 * t, 0.024);
    curve(ctx, 0.042, [[0, 0.46], [s * 0.3, 0.3], [s * 0.3, 0.52], [s * 0.26, 0.68], [0, 0.5]]);
    curve(ctx, 0.042, [[0, 0.5], [s * 0.26, 0.72], [s * 0.15, 0.82], [s * 0.05, 0.86], [0, 0.56]]);
  }
  curve(ctx, 0.05, [[0, 0.04], [0, 0.3], [0, 0.95]]);
  dot(ctx, 0, 0.44, 0.07, 0.05);
  dot(ctx, 0, 0.92, 0.035, 0.07);
}

/** One side of the plinth: five honeysuckles in pointed frames, with lilies between. */
export const hoursPlinthRelief = (): Relief =>
  fired(1024, 256, (ctx) => {
    for (let i = 0; i <= 5; i++) {
      const x = 22 + i * 196;
      curve(ctx, 13, [[x, 232], [x, 120], [x, 90]]);
      for (const s of [-1, 1]) curve(ctx, 13, [[x, 130], [x + s * 6, 60], [x + s * 30, 22]]);
      curve(ctx, 11, [[x, 100], [x, 60], [x, 24]]);
      if (i === 5) break;
      ctx.save();
      ctx.translate(x + 98, 0);
      for (const s of [-1, 1]) {
        curve(ctx, 12, [[0, 14], [s * 84, 90], [s * 66, 180], [s * 56, 232], [s * 26, 238], [s * 4, 236], [s * 12, 210]]);
        curve(ctx, 9, [[s * 58, 206], [s * 74, 236], [s * 92, 222]]);
        dot(ctx, s * 16, 208, 14);
      }
      for (const [px, py] of [[0, 56], [22, 78], [-22, 78], [38, 106], [-38, 106], [45, 140], [-45, 140]] as const) {
        curve(ctx, 7, [[0, 190], [px * 0.3, py + 36], [px, py]]);
        dot(ctx, px, py, 8.5);
      }
      ctx.restore();
    }
  }, () => {});

export const hoursFootRelief = (): Relief => {
  const [w, h] = [1536, 384];
  const y = (height: number) => h * (1 - shareAt(HOURS_FOOT, height));
  return fired(w, h, (ctx) => {
    const tall = y(110) - y(129);
    around(w, 40, (x, i) => {
      ctx.save();
      ctx.translate(x, y(129));
      ctx.scale(1, -1);
      acanthus(ctx, 0, 0, w / 38, tall * (i % 2 ? 0.8 : 1));
      ctx.restore();
    });
  }, () => {});
};

/** The Hours, hand in hand around the vase, above a calyx of leaves and corn. */
export const hoursBodyRelief = (): Relief => {
  const [w, h] = [2560, 1024];
  const y = (height: number) => h * (1 - shareAt(HOURS_BODY, height));
  const unit = w / (2 * Math.PI * 170);
  return fired(w, h, (ctx) => {
    const [low, high] = [y(253), y(311)];
    const at = (t: number) => low + (high - low) * t;
    around(w, 11, (x) => {
      dot(ctx, x, at(0.48), w * 0.0165, (low - high) * 0.47);
      ctx.strokeStyle = "#808080";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x, at(0.04));
      ctx.lineTo(x, at(0.9));
      for (const t of [0.2, 0.36, 0.52, 0.68])
        for (const s of [-1, 1]) {
          ctx.moveTo(x, at(t));
          ctx.lineTo(x + s * w * 0.011, at(t + 0.11));
        }
      ctx.stroke();
      const corn = x + w / 22;
      curve(ctx, 9, [[corn, at(0)], [corn, at(0.4)], [corn, at(0.7)]]);
      for (const [t, s] of [[0.98, 0], [0.86, -1], [0.86, 1], [0.7, -1], [0.7, 1]])
        dot(ctx, corn + s * 17, at(t), 9, (low - high) * 0.075, s * 0.5);
    });
    const spacing = w / HOURS.length;
    HOURS.forEach((figure, i) => {
      for (const turn of [-w, 0, w]) {
        ctx.save();
        ctx.translate((i + 0.5) * spacing + turn, y(330));
        // Two thirds of the height between figures lets their hands meet.
        ctx.scale(214 * unit, -(y(330) - y(544)));
        dancer(ctx, figure, spacing / (2 * 214 * unit));
        ctx.restore();
      }
    });
  }, (ctx) => band(ctx, w, y(325), 12));
};

/** Oak leaves and palmettes on the shoulder, and open tongues around the lip. */
export const hoursTopRelief = (): Relief => {
  const [w, h] = [2048, 1024];
  const y = (height: number) => h * (1 - shareAt(HOURS_TOP, height));
  return fired(w, h, (ctx) => {
    around(w, 16, (x, i) => {
      ctx.save();
      ctx.translate(x, y(730));
      if (i % 2) {
        ctx.scale(1, -1);
        acanthus(ctx, 0, 0, w / 17, y(668) - y(730));
      } else {
        ctx.scale(w / 9.2, y(640) - y(730));
        openPalmette(ctx);
      }
      ctx.restore();
    });
    const [top, foot] = [y(827), y(813)];
    around(w, 30, (x) => {
      const half = w / 72;
      curve(ctx, 9, [[x - half, top], [x - half, foot], [x, foot], [x + half, foot], [x + half, top]]);
      for (const [dx, dy] of [[0, -0.16], [0, 0.16], [-0.3, 0], [0.3, 0]])
        dot(ctx, x + dx * half, (top + foot) / 2 - 4 + dy * (foot - top), 6);
    });
  }, () => {});
};
