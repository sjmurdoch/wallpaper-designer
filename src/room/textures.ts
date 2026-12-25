import {
  CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture,
} from "three";
import { context, createCanvas } from "../render";

/** Small seeded generator, so the room looks the same every time. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Painter = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

function paint(width: number, height: number, painter: Painter): Texture {
  const canvas = createCanvas(width, height);
  painter(context(canvas), width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function grain(
  ctx: CanvasRenderingContext2D, random: () => number,
  x: number, width: number, height: number, dark: string, light: string, count: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, 0, width, height);
  ctx.clip();
  for (let i = 0; i < count; i++) {
    const cx = x + random() * width;
    const sway = (random() - 0.5) * 10;
    ctx.strokeStyle = random() < 0.6 ? dark : light;
    ctx.globalAlpha = 0.05 + random() * 0.16;
    ctx.lineWidth = 0.5 + random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    // Ends where it starts, so the texture repeats along the grain.
    ctx.bezierCurveTo(cx + sway, height / 3, cx - sway, (2 * height) / 3, cx, height);
    ctx.stroke();
  }
  ctx.restore();
}

/** Grain runs up the texture. */
export const wood = (base: string, dark: string, light: string, seed: number): Texture =>
  paint(512, 512, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    grain(ctx, seeded(seed), 0, w, h, dark, light, 260);
  });

export const floorboards = (): Texture =>
  paint(1024, 1024, (ctx, w, h) => {
    const random = seeded(5);
    const boards = 6;
    const width = w / boards;
    for (let i = 0; i < boards; i++) {
      ctx.fillStyle = `hsl(${25 + random() * 5} ${38 + random() * 8}% ${22 + random() * 7}%)`;
      ctx.fillRect(i * width, 0, width, h);
      grain(ctx, random, i * width, width, h, "#1d0f06", "#a06f42", 90);
      ctx.fillStyle = "rgba(12, 6, 2, 0.85)";
      ctx.fillRect(i * width, 0, 3, h);
      ctx.fillRect(i * width, random() * h, width, 3);
    }
  });

function flower(
  ctx: CanvasRenderingContext2D, x: number, y: number, r: number, petals: string, eye: string,
): void {
  ctx.fillStyle = petals;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.45, r * 0.24, a, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.28, 0, 7);
  ctx.fill();
}

/** A hand-knotted rug in the Persian style that Morris collected and copied. */
export const rug = (): Texture =>
  paint(1536, 1024, (ctx, w, h) => {
    const [red, navy, cream, gold, sage] = ["#7d2a22", "#1d2c43", "#d9c69c", "#b98a3c", "#5f7a63"];
    const band = (inset: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(inset, inset, w - 2 * inset, h - 2 * inset);
    };
    band(0, navy);
    band(14, gold);
    band(20, red);
    band(44, cream);
    band(50, navy);
    band(158, cream);
    band(164, gold);
    band(172, red);
    const border = (x: number, y: number, i: number) => {
      flower(ctx, x, y, i % 2 ? 26 : 36, i % 2 ? sage : red, cream);
      if (i % 2 === 0) flower(ctx, x, y, 17, cream, gold);
    };
    const across = 22;
    const down = 14;
    for (let i = 0; i <= across; i++)
      for (const y of [104, h - 104]) border(104 + (i * (w - 208)) / across, y, i);
    for (let i = 1; i < down; i++)
      for (const x of [104, w - 104]) border(x, 104 + (i * (h - 208)) / down, i);

    ctx.save();
    ctx.beginPath();
    ctx.rect(172, 172, w - 344, h - 344);
    ctx.clip();
    for (let row = 0; row < 9; row++)
      for (let col = 0; col < 16; col++) {
        const x = 200 + col * 78 + (row % 2) * 39;
        const y = 206 + row * 77;
        ctx.strokeStyle = sage;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y, 38, 0.4, 2.7);
        ctx.stroke();
        flower(ctx, x, y, 17, (row + col) % 3 ? gold : cream, navy);
      }
    const medallion = (rx: number, ry: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i <= 160; i++) {
        const a = (i / 160) * 2 * Math.PI;
        const scallop = 1 + 0.07 * Math.abs(Math.sin(a * 8));
        ctx.lineTo(w / 2 + Math.cos(a) * rx * scallop, h / 2 + Math.sin(a) * ry * scallop);
      }
      ctx.fill();
    };
    medallion(330, 235, cream);
    medallion(318, 224, navy);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 2 * Math.PI;
      flower(ctx, w / 2 + Math.cos(a) * 240, h / 2 + Math.sin(a) * 165, 27, i % 2 ? gold : red, cream);
    }
    medallion(165, 112, gold);
    medallion(156, 104, red);
    flower(ctx, w / 2, h / 2, 84, cream, navy);
    ctx.restore();

    // Rows of knots, and slight changes in the dye.
    const random = seeded(9);
    for (let y = 0; y < h; y += 3) {
      ctx.fillStyle = `rgba(${random() < 0.5 ? "0,0,0" : "255,235,200"}, ${random() * 0.1})`;
      ctx.fillRect(0, y, w, 2);
    }
  });

/** Four hand-painted tiles, blue on tin white. */
export const tiles = (): Texture =>
  paint(512, 512, (ctx, w) => {
    const size = w / 2;
    const random = seeded(3);
    for (let i = 0; i < 4; i++) {
      const x = (i % 2) * size;
      const y = Math.floor(i / 2) * size;
      ctx.fillStyle = `hsl(48 32% ${84 + random() * 4}%)`;
      ctx.fillRect(x, y, size, size);
      ctx.strokeStyle = "#8b8878";
      ctx.lineWidth = 5;
      ctx.strokeRect(x, y, size, size);
      ctx.save();
      ctx.translate(x + size / 2, y + size / 2);
      ctx.rotate((i % 2 ? 1 : -1) * 0.1);
      ctx.strokeStyle = "#2f5688";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-10, 104);
      ctx.bezierCurveTo(28, 50, -28, 20, 0, -34);
      ctx.stroke();
      ctx.fillStyle = "#4775a8";
      for (const [lx, ly, a] of [[36, 48, -0.6], [-36, 24, 0.6], [32, 4, -0.7]]) {
        ctx.beginPath();
        ctx.ellipse(lx, ly, 34, 13, a, 0, 7);
        ctx.fill();
      }
      ctx.restore();
      flower(ctx, x + size / 2, y + size / 2 - 46, 50, "#24487c", "#c9d6e2");
    }
  });

/** Woven rush, in the four triangles of a traditional seat. */
export const rush = (): Texture =>
  paint(256, 256, (ctx, w, h) => {
    const random = seeded(12);
    for (let i = 0; i < w / 2; i += 4) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = `hsl(${38 + random() * 8} ${38 + random() * 12}% ${42 + random() * 16}%)`;
      ctx.strokeRect(i, i, w - 2 * i, h - 2 * i);
    }
    ctx.strokeStyle = "rgba(50, 32, 10, 0.6)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, h);
    ctx.moveTo(w, 0);
    ctx.lineTo(0, h);
    ctx.stroke();
  });

export const cloth = (base: string, thread: string, seed: number): Texture =>
  paint(256, 256, (ctx, w, h) => {
    const random = seeded(seed);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = thread;
    for (let i = 0; i < 256; i += 2) {
      ctx.globalAlpha = random() * 0.22;
      ctx.fillRect(i, 0, 1, h);
      ctx.globalAlpha = random() * 0.22;
      ctx.fillRect(0, i, w, 1);
    }
  });

/** An evening river landscape for the picture frame. */
export const landscape = (): Texture =>
  paint(512, 384, (ctx, w, h) => {
    const random = seeded(21);
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.6);
    sky.addColorStop(0, "#6f8790");
    sky.addColorStop(1, "#e2bf85");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const hills: [number, string, number][] = [
      [0.5, "#7c8a7c", 22], [0.58, "#566a50", 30], [0.68, "#3c4d33", 20],
    ];
    for (const [y, color, swell] of hills) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 8)
        ctx.lineTo(x, h * y + Math.sin(x / 74 + y * 40) * swell);
      ctx.lineTo(w, h);
      ctx.fill();
    }
    ctx.fillStyle = "#d9b987";
    ctx.beginPath();
    ctx.moveTo(w * 0.46, h * 0.7);
    ctx.bezierCurveTo(w * 0.7, h * 0.78, w * 0.3, h * 0.86, w * 0.36, h);
    ctx.lineTo(w * 0.78, h);
    ctx.bezierCurveTo(w * 0.6, h * 0.86, w * 0.8, h * 0.78, w * 0.5, h * 0.7);
    ctx.fill();
    for (let i = 0; i < 420; i++) {
      const side = random() < 0.7 ? 0.15 : 0.87;
      const a = random() * 7;
      const r = Math.sqrt(random()) * 70;
      ctx.fillStyle = `hsl(${70 + random() * 45} 30% ${14 + random() * 20}%)`;
      ctx.beginPath();
      ctx.arc(w * side + Math.cos(a) * r, h * 0.46 + Math.sin(a) * r * 1.2, 3 + random() * 7, 0, 7);
      ctx.fill();
    }
  });

/** The garden, as a soft glow behind the leaded glass. */
export const garden = (): Texture =>
  paint(256, 256, (ctx, w, h) => {
    const random = seeded(31);
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#eaf2f2");
    sky.addColorStop(0.55, "#f8f0d6");
    sky.addColorStop(1, "#b9c79a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `hsla(${75 + random() * 40}, 32%, ${50 + random() * 28}%, 0.5)`;
      ctx.beginPath();
      ctx.arc(random() * w, h * (0.62 + random() * 0.4), 5 + random() * 13, 0, 7);
      ctx.fill();
    }
  });

/** Dark in the middle and clear at the rim: a cheap soft shadow under furniture. */
export const softShadow = (): Texture =>
  paint(128, 128, (ctx, w, h) => {
    const fade = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    fade.addColorStop(0, "rgba(10, 5, 2, 0.75)");
    fade.addColorStop(0.55, "rgba(10, 5, 2, 0.4)");
    fade.addColorStop(1, "rgba(10, 5, 2, 0)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, h);
  });
