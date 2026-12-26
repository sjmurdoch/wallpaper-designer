import { SHEET } from "./tiles";
import {
  CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture,
} from "three";
import { context, createCanvas } from "../render";
import { seeded } from "./textures";

/*
 * Detail that only photos show. Repeating textures cover PATCH metres, and
 * their edges meet.
 */
export const PATCH = 0.5;

/** Build a texture one pixel at a time. `write` fills in red, green and blue. */
export function fromPixels(
  width: number, height: number, write: (index: number, out: number[]) => void, color = true,
): Texture {
  const canvas = createCanvas(width, height);
  const ctx = context(canvas);
  const image = ctx.createImageData(width, height);
  const out = [0, 0, 0];
  for (let i = 0; i < width * height; i++) {
    write(i, out);
    image.data.set(out, i * 4);
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return finished(canvas, color);
}

function finished(canvas: HTMLCanvasElement, color: boolean): Texture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

/** Cloudy noise from 0 to 1 that repeats. `cells` may differ each way, for streaks. */
export function noise(
  width: number, height: number, cells: number | [number, number], octaves: number, seed: number,
): Float32Array {
  const random = seeded(seed);
  const total = new Float32Array(width * height);
  const [across, down] = typeof cells === "number" ? [cells, cells] : cells;
  let weight = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const [nx, ny] = [across << octave, down << octave];
    const amount = 0.5 ** octave;
    weight += amount;
    const grid = Float32Array.from({ length: nx * ny }, random);
    const ease = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < height; y++) {
      const gy = (y * ny) / height;
      const y0 = Math.floor(gy);
      const ty = ease(gy - y0);
      const [row, next] = [y0 * nx, ((y0 + 1) % ny) * nx];
      for (let x = 0; x < width; x++) {
        const gx = (x * nx) / width;
        const x0 = Math.floor(gx);
        const x1 = (x0 + 1) % nx;
        const tx = ease(gx - x0);
        const top = grid[row + x0] * (1 - tx) + grid[row + x1] * tx;
        const bottom = grid[next + x0] * (1 - tx) + grid[next + x1] * tx;
        total[y * width + x] += amount * (top * (1 - ty) + bottom * ty);
      }
    }
  }
  return total.map((v) => v / weight);
}

/** Two passes of a box blur, wrapping sideways. */
export function blurred(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  let from = source;
  const span = 2 * radius + 1;
  for (let pass = 0; pass < 2; pass++) {
    const across = new Float32Array(from.length);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += from[row + ((k + width) % width)];
      for (let x = 0; x < width; x++) {
        across[row + x] = sum / span;
        sum += from[row + ((x + radius + 1) % width)] - from[row + ((x - radius + width) % width)];
      }
    }
    const down = new Float32Array(from.length);
    const clampY = (y: number) => Math.min(height - 1, Math.max(0, y)) * width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += across[clampY(k) + x];
      for (let y = 0; y < height; y++) {
        down[y * width + x] = sum / span;
        sum += across[clampY(y + radius + 1) + x] - across[clampY(y - radius) + x];
      }
    }
    from = down;
  }
  return from;
}

const SIZE = 512;

/** Heights for a repeating surface. */
export const bumps = (cells: number | [number, number], octaves: number, seed: number): Texture => {
  const values = noise(SIZE, SIZE, cells, octaves, seed);
  return fromPixels(SIZE, SIZE, (i, out) => out.fill(values[i] * 255), false);
};

/** Roughness varying between two values, as polish, wear and tarnish leave it. */
export const wear = (smooth: number, rough: number, cells: number | [number, number], seed: number): Texture => {
  const values = noise(SIZE, SIZE, cells, 4, seed);
  return fromPixels(SIZE, SIZE, (i, out) => {
    const spread = Math.min(1, Math.max(0, (values[i] - 0.3) * 2.5));
    out.fill((smooth + (rough - smooth) * spread) * 255);
  }, false);
};

/** A colour mottled towards another. */
export function mottled(
  base: string, other: string, amount: number, cells: number | [number, number], seed: number,
): Texture {
  const values = noise(SIZE, SIZE, cells, 4, seed);
  const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [a, b] = [parts(base), parts(other)];
  return fromPixels(SIZE, SIZE, (i, out) => {
    const t = Math.min(1, Math.max(0, (values[i] - 0.35) * 3)) * amount;
    for (let c = 0; c < 3; c++) out[c] = a[c] + (b[c] - a[c]) * t;
  });
}

/**
 * Heights from 0 to 1 of wood squared with an adze: shallow scoops that meet
 * in ridges, torn fibres, and cracks along the grain, which runs down. Repeats.
 */
export function hewnHeights(size: number, seed: number): Float32Array {
  const random = seeded(seed);
  const [nx, ny] = [10, 6];
  const scoops = Array.from({ length: nx * ny }, () => [random(), random(), random() * 0.25]);
  const fibres = noise(size, size, [96, 3], 3, seed + 1);
  const wander = noise(size, size, [3, 4], 2, seed + 2);
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const [gx, gy] = [(x * nx) / size, (y * ny) / size];
      const [cx, cy] = [Math.floor(gx), Math.floor(gy)];
      let scoop = 1;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [sx, sy, depth] = scoops[((cy + dy + ny) % ny) * nx + ((cx + dx + nx) % nx)];
          const distance = (cx + dx + sx - gx) ** 2 + (cy + dy + sy - gy) ** 2;
          scoop = Math.min(scoop, distance * 0.7 + depth);
        }
      heights[i] = 0.35 + 0.35 * scoop + 0.3 * fibres[i];
    }
  // Cracks open and close along their length, and wander with the grain.
  for (let crack = 0; crack < 16; crack++) {
    const [left, top] = [random() * size, random() * size];
    const long = (0.15 + random() * 0.4) * size;
    const wide = (0.0012 + random() * 0.0022) * size;
    for (let step = 0; step < long; step++) {
      const y = Math.floor(top + step) % size;
      const middle = left + (wander[y * size + (Math.floor(left) % size)] - 0.5) * 0.06 * size;
      const half = wide * Math.sin((Math.PI * step) / long);
      for (let x = Math.ceil(middle - half); x <= middle + half; x++) {
        const i = y * size + ((x + size) % size);
        heights[i] = Math.min(heights[i], 0.3 * Math.abs((x - middle) / half));
      }
    }
  }
  return heights;
}

/** A rough-hewn oak beam, dark with age and dry on the surface. */
export function hewn(seed: number): { map: Texture; height: Texture } {
  const size = 1024;
  const heights = hewnHeights(size, seed);
  const streaks = noise(size, size, [128, 5], 3, seed + 3);
  const clouds = noise(size, size, 4, 3, seed + 4);
  const [dark, light] = [[34, 24, 17], [118, 91, 66]];
  const map = fromPixels(size, size, (i, out) => {
    const tone = 1.1 * (streaks[i] - 0.5) + 0.25 * (clouds[i] - 0.5) + 1.1 * (heights[i] - 0.5);
    const t = Math.min(1, Math.max(0, 0.38 + tone));
    for (let c = 0; c < 3; c++) out[c] = dark[c] + (light[c] - dark[c]) * t;
  });
  const height = fromPixels(size, size, (i, out) => out.fill(heights[i] * 255), false);
  return { map, height };
}

/** Quarter-sawn oak, with open pores and the pale rays that the Arts and Crafts makers prized. */
export function oak(base: string, dark: string, light: string, seed: number): { map: Texture; height: Texture } {
  const size = 1024;
  const random = seeded(seed);
  const map = createCanvas(size, size);
  const height = createCanvas(size, size);
  const [ctx, up] = [context(map), context(height)];
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  up.fillStyle = "#c0c0c0";
  up.fillRect(0, 0, size, size);
  /** Draw near each edge twice, so that the pattern repeats. */
  const wrapped = (x: number, y: number, draw: (x: number, y: number) => void) => {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(x + dx, y + dy);
  };
  for (let i = 0; i < 420; i++) {
    const x = random() * size;
    const sway = (random() - 0.5) * 14;
    ctx.strokeStyle = random() < 0.6 ? dark : light;
    ctx.globalAlpha = 0.04 + random() * 0.14;
    ctx.lineWidth = 1 + random() * 5;
    for (const dx of [-size, 0, size]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, 0);
      ctx.bezierCurveTo(x + dx + sway, size / 3, x + dx - sway, (2 * size) / 3, x + dx, size);
      ctx.stroke();
    }
  }
  // Rays: short, pale, wandering flecks across the grain.
  ctx.lineCap = "round";
  for (let i = 0; i < 150; i++) {
    const [cx, cy, long, lean] = [random() * size, random() * size, 14 + random() * 46, (random() - 0.5) * 34];
    const thick = 1.5 + random() * 4;
    const alpha = 0.1 + random() * 0.2;
    wrapped(cx, cy, (x, y) => {
      ctx.strokeStyle = light;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = thick;
      ctx.beginPath();
      ctx.moveTo(x - long / 2, y - lean / 2);
      ctx.quadraticCurveTo(x, y + lean / 2, x + long / 2, y + lean / 2);
      ctx.stroke();
    });
  }
  // Pores: fine dark dashes along the grain, sunk below the surface.
  for (let i = 0; i < 5200; i++) {
    const [x, y, long] = [random() * size, random() * size, 5 + random() * 26];
    ctx.globalAlpha = 0.25 + random() * 0.3;
    ctx.fillStyle = dark;
    ctx.fillRect(x, y, 1.2, long);
    up.fillStyle = "#505050";
    up.fillRect(x, y, 1.4, long);
  }
  ctx.globalAlpha = 1;
  return { map: finished(map, true), height: finished(height, false) };
}

/** The uneven glaze of the tiles, rounded off at the edges. Matches the sheet in tiles.ts. */
export const glaze = (): Texture => {
  const cell = 192;
  const [w, h] = [SHEET.columns * cell, SHEET.rows * cell];
  const ripple = noise(w, h, [9, 6], 3, 41);
  return fromPixels(w, h, (i, out) => {
    const edge = (v: number) => Math.min(v % cell, cell - 1 - (v % cell));
    const distance = Math.min(edge(i % w), edge(Math.floor(i / w)));
    out.fill(255 * (Math.min(1, Math.max(0, (distance + 0.5) / 4)) * 0.8 + ripple[i] * 0.2));
  }, false);
};

/** An aspidistra leaf: a pale midrib and many veins running along the blade. */
export function leaf(): { map: Texture; height: Texture } {
  const [w, h] = [256, 512];
  const cloud = noise(w, h, 4, 4, 51);
  const vein = (i: number) => {
    const across = (i % w) / w - 0.5;
    const rib = Math.exp(-((across / 0.022) ** 2));
    return { rib, lines: 0.5 + 0.5 * Math.cos(across * 2 * Math.PI * 22) };
  };
  return {
    map: fromPixels(w, h, (i, out) => {
      const { rib, lines } = vein(i);
      const light = 0.78 + 0.3 * cloud[i] + 0.09 * lines;
      out[0] = 44 * light + 62 * rib;
      out[1] = 84 * light + 62 * rib;
      out[2] = 40 * light + 34 * rib;
    }),
    height: fromPixels(w, h, (i, out) => {
      const { rib, lines } = vein(i);
      out.fill(255 * (0.6 - 0.45 * rib + 0.25 * lines));
    }, false),
  };
}

/** Burning coal: a dark, ashy crust with the fire showing through its cracks. */
export const embers = (): Texture => {
  const values = noise(256, 256, 5, 4, 61);
  const ash = noise(256, 256, 9, 3, 62);
  return fromPixels(256, 256, (i, out) => {
    const heat = Math.max(0, 1 - Math.abs(values[i] - 0.5) * 7) ** 1.5;
    const glow = 0.16 + 0.35 * ash[i] ** 2 + 0.75 * heat;
    out[0] = Math.min(255, 255 * glow);
    out[1] = Math.min(255, 150 * glow ** 2);
    out[2] = 24 * glow ** 3;
  });
};

type Painter = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

function painted(width: number, height: number, painter: Painter): Texture {
  const canvas = createCanvas(width, height);
  painter(context(canvas), width, height);
  return finished(canvas, true);
}

/** Pale and hot at the foot, deepening to orange at the tip. */
export const fire = (): Texture =>
  painted(8, 256, (ctx, w, h) => {
    const fade = ctx.createLinearGradient(0, h, 0, 0);
    fade.addColorStop(0, "#ffb347");
    fade.addColorStop(0.25, "#ffc862");
    fade.addColorStop(0.6, "#ff9226");
    fade.addColorStop(1, "#d9420a");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, h);
  });

/** Opal glass, lit from inside, with an etched wreath. */
export const opal = (): Texture =>
  painted(1024, 256, (ctx, w, h) => {
    const fade = ctx.createLinearGradient(0, h, 0, 0);
    fade.addColorStop(0, "#d9a45c");
    fade.addColorStop(0.45, "#ffe2b0");
    fade.addColorStop(1, "#e6b56e");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = ctx.strokeStyle = "rgba(196, 132, 66, 0.55)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 16; i++) {
      const x = ((i + 0.5) * w) / 16;
      ctx.beginPath();
      ctx.moveTo(x - w / 32, h / 2);
      ctx.quadraticCurveTo(x, h / 2 + (i % 2 ? 26 : -26), x + w / 32, h / 2);
      ctx.stroke();
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(x + s * 13, h / 2 + s * 24, 16, 7, s * 0.8, 0, 7);
        ctx.fill();
      }
    }
  });

/** An enamelled dial with Roman numerals. */
export const dial = (): Texture =>
  painted(512, 512, (ctx, w) => {
    const c = w / 2;
    ctx.fillStyle = "#efe8d4";
    ctx.fillRect(0, 0, w, w);
    ctx.strokeStyle = ctx.fillStyle = "#1c1814";
    for (const [r, line] of [[0.94, 5], [0.86, 2], [0.5, 2]]) {
      ctx.lineWidth = line;
      ctx.beginPath();
      ctx.arc(c, c, c * r, 0, 7);
      ctx.stroke();
    }
    ctx.font = "bold 62px Georgia, 'Times New Roman', serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((numeral, i) => {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate((i * Math.PI) / 6);
      ctx.scale(0.72, 1);
      ctx.fillText(numeral, 0, -c * 0.68);
      ctx.restore();
    });
    for (let i = 0; i < 60; i++) {
      const a = (i * Math.PI) / 30;
      ctx.lineWidth = i % 5 ? 2 : 6;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * c * 0.86, c + Math.sin(a) * c * 0.86);
      ctx.lineTo(c + Math.cos(a) * c * 0.94, c + Math.sin(a) * c * 0.94);
      ctx.stroke();
    }
  });

/** A letter in a flowing hand, too small to read. */
export const letter = (): Texture =>
  painted(512, 660, (ctx, w, h) => {
    const random = seeded(81);
    ctx.fillStyle = "#efe5cd";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#2a2430";
    ctx.lineWidth = 2;
    for (let line = 0; line < 17; line++) {
      const y = 84 + line * 30;
      let x = line === 0 ? 300 : line === 16 ? 270 : line === 1 ? 50 : 50 + (line === 2 ? 50 : 0);
      const end = line === 1 ? 210 : w - 45 - random() * 40;
      while (x < end) {
        const word = 18 + random() * 48;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < word; k += 6) {
          const tall = random() < 0.18 ? 19 : 8;
          ctx.quadraticCurveTo(x + k + 1, y - tall, x + k + 6, y + (random() < 0.08 ? 9 : 0));
        }
        ctx.stroke();
        x += word + 14;
      }
    }
  });

/** The edges of a book's pages. */
export const pages = (): Texture =>
  painted(256, 256, (ctx, w, h) => {
    const random = seeded(91);
    ctx.fillStyle = "#e6dabb";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i++) {
      ctx.fillStyle = `rgba(96, 70, 34, ${random() * 0.4})`;
      ctx.fillRect(i, 0, 1, h);
    }
  });
