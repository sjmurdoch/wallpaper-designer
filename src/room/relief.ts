import type { Texture } from "three";
import { context, createCanvas } from "../render";
import { BODY, FOOT, shareAt, TOP } from "./urn";
import { apollo, muse, MUSES } from "./muses";
import { blurred, fromPixels, noise } from "./surfaces";
import { seeded } from "./textures";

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

const BLUE = [106, 131, 166];
const WHITE = [226, 222, 212];

const RAISED = "#fff";
const GROOVE = "#808080";

/** Draw at each of `count` places around the pot, and again across the join. */
export function around(width: number, count: number, draw: (x: number, i: number) => void): void {
  for (let i = -1; i <= count; i++) draw(((i + 0.5) * width) / count, (i + count) % count);
}

export function band(ctx: Ctx, width: number, y: number, thick: number): void {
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
export function acanthus(ctx: Ctx, x: number, y: number, w: number, h: number): void {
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
export function fired(
  width: number, height: number, white: (ctx: Ctx) => void, blue: (ctx: Ctx) => void,
): Relief {
  const drawn = heights(width, height, white);
  const moulded = blurred(heights(width, height, blue), width, height, 2);
  const [fine, broad] = [blurred(drawn, width, height, 1), blurred(drawn, width, height, 5)];
  // Swells the middle of broad shapes, as if modelled in the round.
  const round = blurred(drawn, width, height, 14);
  const pits = noise(width, height, [width >> 3, height >> 3], 1, 72);
  const clay = noise(width, height, 64, 3, 71);
  return {
    // Thin parts of the white let a little of the colour through.
    map: fromPixels(width, height, (i, out) => {
      const cover = Math.min(1, fine[i] * 1.6) * (0.78 + 0.22 * broad[i]);
      const shade = 0.96 + 0.08 * clay[i];
      for (let c = 0; c < 3; c++) out[c] = (BLUE[c] + (WHITE[c] - BLUE[c]) * cover) * shade;
    }),
    height: fromPixels(width, height, (i, out) => {
      out.fill(255 * Math.min(1, 0.015 * clay[i] + 0.018 * pits[i] + 0.3 * fine[i] + 0.3 * broad[i] + 0.3 * round[i] + 0.4 * moulded[i] * (1 - Math.min(1, fine[i] * 2))));
    }, false),
  };
}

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

/** A long leaf or flute from y0 to y1, rounded where it ends, inside a raised outline. */
function tongue(ctx: Ctx, x: number, y0: number, y1: number, w: number): void {
  const trace = (half: number, inset: number) => {
    const turn = y1 > y0 ? 1 : -1;
    const end = y1 - turn * inset;
    ctx.beginPath();
    ctx.moveTo(x - half * 0.8, y0);
    ctx.lineTo(x - half, end - turn * half * 1.4);
    ctx.quadraticCurveTo(x - half, end, x, end);
    ctx.quadraticCurveTo(x + half, end, x + half, end - turn * half * 1.4);
    ctx.lineTo(x + half * 0.8, y0);
    ctx.fill();
  };
  ctx.fillStyle = "#c8c8c8";
  trace(w / 2, 0);
  ctx.fillStyle = "#303030";
  trace(w * 0.37, w * 0.13);
  ctx.fillStyle = "#e8e8e8";
  trace(w * 0.26, w * 0.24);
}

/** A leaf that keeps its width up to a pointed tip. Leaves next to it touch at the base. */
function pointed(ctx: Ctx, x: number, y0: number, y1: number, w: number): void {
  const at = (t: number) => y0 + (y1 - y0) * t;
  ctx.fillStyle = RAISED;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.46, y0);
  ctx.bezierCurveTo(x - w * 0.5, at(0.4), x - w * 0.54, at(0.72), x, y1);
  ctx.bezierCurveTo(x + w * 0.54, at(0.72), x + w * 0.5, at(0.4), x + w * 0.46, y0);
  ctx.fill();
  ctx.strokeStyle = GROOVE;
  ctx.lineWidth = Math.max(2, w * 0.018);
  ctx.beginPath();
  ctx.moveTo(x, y0);
  ctx.lineTo(x, at(0.92));
  for (const s of [-1, 1]) {
    ctx.moveTo(x + s * w * 0.42, y0);
    ctx.quadraticCurveTo(x + s * w * 0.3, at(0.5), x + s * w * 0.12, at(0.8));
  }
  ctx.stroke();
}

/** Laurel branches hanging from the top edge, thickest above each tree. */
function foliage(ctx: Ctx, width: number, top: number, unit: number, trees: number[]): void {
  const random = seeded(77);
  const leaf = (x: number, y: number, a: number, long: number) => {
    for (const dx of [-width, 0, width]) {
      ctx.save();
      ctx.translate(x + dx, y);
      ctx.rotate(a);
      ctx.fillStyle = "#5a5a5a";
      ctx.beginPath();
      ctx.ellipse(long / 2, 0, long / 2 + unit, long * 0.24 + unit, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#f0f0f0";
      ctx.beginPath();
      ctx.ellipse(long / 2, 0, long / 2, long * 0.22, 0, 0, 7);
      ctx.fill();
      ctx.strokeStyle = "#606060";
      ctx.lineWidth = unit * 0.7;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(long * 0.9, 0);
      ctx.stroke();
      ctx.restore();
    }
  };
  const branch = (points: number[][], thick: number) => {
    for (const dx of [-width, 0, width]) {
      ctx.strokeStyle = "#d0d0d0";
      ctx.lineWidth = thick;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(points[0][0] + dx, points[0][1]);
      ctx.bezierCurveTo(points[1][0] + dx, points[1][1], points[2][0] + dx, points[2][1], points[3][0] + dx, points[3][1]);
      ctx.stroke();
    }
  };
  const bough = (x: number, y: number, reach: number, drop: number, count: number) => {
    const end = [x + reach, y + drop];
    branch([[x, y], [x + reach * 0.3, y - drop * 0.3], [x + reach * 0.7, y + drop * 0.2], end], unit * 2.2);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.6) / count;
      const lean = reach > 0 ? 0 : Math.PI;
      const side = i % 2 ? 1 : -1;
      leaf(x + reach * t, y + drop * (t * t * 0.9), lean + side * (0.6 + random() * 0.5), unit * (15 + random() * 6));
    }
  };
  for (const x of trees) {
    const foot = top + unit * 238;
    for (const dx of [-3, 3])
      branch([[x + dx * unit * 1.5, foot], [x - unit * 6 + dx * unit, foot - unit * 90], [x + unit * 8, foot - unit * 150], [x + dx * unit * 4, top + unit * 25]], unit * 6);
    for (const [reach, start, drop] of [[70, 62, -30], [-62, 80, -40], [48, 105, -8], [-40, 120, 4], [92, 30, -8], [-92, 28, -6]])
      bough(x, top + unit * start, unit * reach, unit * drop, 8);
    for (let i = 0; i < 26; i++)
      leaf(x + (random() - 0.5) * unit * 110, top + unit * (6 + random() * 50), random() * 7, unit * (14 + random() * 6));
  }
  for (let x = 0; x < width; x += unit * 62) bough(x, top + unit * 4, unit * (random() < 0.5 ? 58 : -58), unit * (8 + random() * 18), 8);
}

/** The attributes of the arts, between pairs of leaves. */
function trophies(ctx: Ctx, width: number, y: number, size: number): void {
  const count = 12;
  const line = (thick: number, points: number[][], level = "#e0e0e0") => {
    ctx.strokeStyle = level;
    ctx.lineWidth = thick * size;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    for (const [px, py] of points) ctx.lineTo(px * size, py * size);
    ctx.stroke();
  };
  const disc = (x: number, cy: number, rx: number, ry: number, turn: number, level: string) => {
    ctx.fillStyle = level;
    ctx.beginPath();
    ctx.ellipse(x * size, cy * size, rx * size, ry * size, turn, 0, 7);
    ctx.fill();
  };
  around(width, count, (x, i) => {
    ctx.save();
    ctx.translate(x - width / count / 2, y);
    if (i % 4 === 0) {
      for (const s of [-1, 1]) line(0.09, [[s * 0.1, 0.4], [s * 0.34, 0.25], [s * 0.34, -0.02], [s * 0.2, -0.2], [s * 0.3, -0.42]]);
      for (const s of [-0.08, 0, 0.08]) line(0.035, [[s, 0.36], [s, -0.36]]);
      line(0.07, [[-0.26, -0.3], [0.26, -0.3]]);
      line(0.12, [[-0.16, 0.42], [0.16, 0.42]]);
    } else if (i % 4 === 1) {
      // A violin crossed with a trumpet.
      line(0.07, [[-0.6, -0.32], [0.35, 0.22]]);
      ctx.fillStyle = "#e8e8e8";
      ctx.beginPath();
      for (const [px, py] of [[0.32, 0.12], [0.66, 0.2], [0.5, 0.46], [0.28, 0.28]]) ctx.lineTo(px * size, py * size);
      ctx.fill();
      disc(-0.32, 0.2, 0.27, 0.2, -0.5, "#d8d8d8");
      disc(-0.06, 0.04, 0.2, 0.15, -0.5, "#f0f0f0");
      line(0.07, [[0.0, 0.02], [0.52, -0.32]]);
      disc(-0.2, 0.12, 0.05, 0.04, 0, "#404040");
    } else if (i % 4 === 2) {
      // A tambourine and pipes.
      disc(0.14, 0.02, 0.36, 0.36, 0, "#e8e8e8");
      disc(0.14, 0.02, 0.26, 0.26, 0, "#707070");
      for (const k of [0, 1, 2, 3, 4]) line(0.07, [[-0.52 + k * 0.1, -0.3], [-0.5 + k * 0.1, 0.36 - k * 0.09]]);
    } else {
      // A mask over crossed flutes.
      line(0.07, [[-0.55, 0.36], [0.55, -0.36]]);
      line(0.07, [[-0.55, -0.36], [0.55, 0.36]]);
      disc(0, 0, 0.24, 0.34, 0, "#f0f0f0");
      for (const s of [-1, 1]) disc(s * 0.09, -0.06, 0.05, 0.04, 0, "#404040");
      disc(0, 0.15, 0.09, 0.06, 0, "#404040");
    }
    ctx.restore();
    // Two acanthus leaves, tip to tip.
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(x, y + s * size * 0.5);
      ctx.scale(1, s);
      acanthus(ctx, 0, 0, size * 0.5, size * 0.52);
      ctx.restore();
    }
  });
}

/** The vase's plinth, one side: seven honeysuckle ornaments in pointed frames. */
export const plinthRelief = (): Relief => {
  const [w, h] = [1024, 256];
  return fired(w, h, (ctx) => {
    ctx.strokeStyle = ctx.fillStyle = RAISED;
    ctx.lineCap = "round";
    for (let i = 0; i < 7; i++) {
      ctx.save();
      ctx.translate(76 + i * 145.3, 0);
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.bezierCurveTo(74, 90, 74, 190, 30, 234);
      ctx.bezierCurveTo(8, 246, -2, 214, 14, 204);
      ctx.moveTo(0, 14);
      ctx.bezierCurveTo(-74, 90, -74, 190, -30, 234);
      ctx.bezierCurveTo(-8, 246, 2, 214, -14, 204);
      ctx.stroke();
      ctx.lineWidth = 6;
      for (const [x, y] of [[0, 52], [20, 76], [-20, 76], [34, 104], [-34, 104], [41, 136], [-41, 136]]) {
        ctx.beginPath();
        ctx.moveTo(0, 186);
        ctx.quadraticCurveTo(x * 0.3, y + 34, x, y);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 7.5, 0, 7);
        ctx.fill();
      }
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * 16, 212, 13, 0, 7);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, 184);
        ctx.quadraticCurveTo(s * 20, 168, s * 36, 180);
        ctx.stroke();
      }
      ctx.restore();
    }
  }, () => {});
};

export const footRelief = (): Relief => {
  const [w, h] = [1024, 512];
  const y = (height: number) => h * (1 - shareAt(FOOT, height));
  return fired(w, h, () => {}, (ctx) => {
    around(w, 28, (x) => {
      tongue(ctx, x, y(160), y(105), 33);
      tongue(ctx, x, y(176), y(198), 27);
      lobe(ctx, x, (y(203) + y(213)) / 2, 34, y(203) - y(213));
    });
    around(w, 20, (x) => lobe(ctx, x, (y(214) + y(221)) / 2, 36, y(214) - y(221)));
    band(ctx, w, y(99), 7);
  });
};

/** Apollo and the nine Muses under trees, over a band of instruments and a cup of leaves. */
export const bodyRelief = (): Relief => {
  const [w, h] = [3072, 1280];
  const y = (height: number) => h * (1 - shareAt(BODY, height));
  const unit = w / (2 * Math.PI * 178);
  const across = (degrees: number) => (((degrees + 360) % 360) / 360) * w;
  return fired(w, h, (ctx) => {
    around(w, 10, (x) => pointed(ctx, x, h, y(312), w / 10));
    // Uneven ground for them to stand on.
    ctx.fillStyle = RAISED;
    ctx.beginPath();
    ctx.moveTo(0, y(388));
    for (let x = 0; x <= w; x += 8) {
      const a = (x / w) * 2 * Math.PI;
      ctx.lineTo(x, y(395) + unit * (1.2 * Math.sin(a * 23) + Math.sin(a * 41 + 1)));
    }
    ctx.lineTo(w, y(388));
    ctx.fill();
    const stand = (degrees: number, tall: number, draw: (ctx: Ctx) => void) => {
      for (const turn of [-w, 0, w]) {
        ctx.save();
        ctx.translate(across(degrees) + turn, y(393));
        ctx.scale(tall * unit, -(y(393) - y(393 + tall)));
        draw(ctx);
        ctx.restore();
      }
    };
    for (const [degrees, figure] of MUSES) stand(degrees, 169, (c) => muse(c, figure));
    stand(-4, 190, apollo);
  }, (ctx) => {
    foliage(ctx, w, y(632), unit, [62, 164, 281].map(across));
    trophies(ctx, w, (y(337) + y(380)) / 2, y(337) - y(380));
    for (const [height, thick] of [[330, 14], [384, 13], [634, 10]]) band(ctx, w, y(height), thick);
  });
};

/** From the ribboned rim up over the lobed shoulder and leafy neck to the lid. */
export const topRelief = (): Relief => {
  const [w, h] = [2048, 1024];
  const y = (height: number) => h * (1 - shareAt(TOP, height));
  return fired(w, h, (ctx) => {
    // Ribbons, crossed around the rim.
    ctx.strokeStyle = RAISED;
    ctx.lineWidth = 8;
    around(w, 15, (x) => {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x - 17, y(645.5) + s * 11);
        ctx.quadraticCurveTo(x, y(645.5) + s * 3, x + 17, y(645.5) - s * 11);
        ctx.stroke();
      }
    });
    // Short leaves over the edge of the lid.
    around(w, 40, (x) => pointed(ctx, x, y(839), y(819), w / 40));
    band(ctx, w, (y(840) + y(832)) / 2, y(832) - y(840));
    // Longer leaves, plain and acanthus in turn, down from its crown.
    around(w, 16, (x, i) => {
      if (i % 2) return pointed(ctx, x, y(888), y(860), w / 17);
      ctx.save();
      ctx.translate(x, y(888));
      ctx.scale(1, -1);
      acanthus(ctx, 0, 0, w / 14, y(858) - y(888));
      ctx.restore();
    });
    ctx.fillRect(0, 0, w, y(886));
  }, (ctx) => {
    around(w, 30, (x) => {
      const [low, high] = [y(660), y(718)];
      ctx.strokeStyle = "#a8a8a8";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x - 24, high);
      ctx.lineTo(x - 31, low - 34);
      ctx.quadraticCurveTo(x - 28, low, x, low);
      ctx.quadraticCurveTo(x + 28, low, x + 31, low - 34);
      ctx.lineTo(x + 24, high);
      ctx.stroke();
      lobe(ctx, x, (low + high) / 2 - 4, 52, low - high - 14);
    });
    around(w, 26, (x) => {
      tongue(ctx, x, y(768), y(732), 70);
      tongue(ctx, x, y(778), y(804), 70);
    });
    for (const height of [641, 649.5]) band(ctx, w, y(height), 6);
    band(ctx, w, y(725), 12);
    band(ctx, w, y(844), 8);
  });
};
