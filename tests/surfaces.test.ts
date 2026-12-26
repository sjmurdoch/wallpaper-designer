import { Mesh, MeshStandardMaterial, PlaneGeometry } from "three";
import { describe, expect, it } from "vitest";
import { HOURS_BODY, HOURS_FOOT, HOURS_TOP } from "../src/room/hours";
import { tiledSurround } from "../src/room/scale";
import { SHEET, tileAt } from "../src/room/tiles";
import { Builder, smooth } from "../src/room/build";
import { metresPerUnit, slopes } from "../src/room/relief-export";
import { sculpt } from "../src/room/sculpt";
import { BODY, FOOT, shareAt, TOP } from "../src/room/urn";
import { blurred, hewnHeights, noise } from "../src/room/surfaces";

const [width, height] = [64, 32];

describe("noise", () => {
  const values = noise(width, height, [8, 4], 3, 1);

  it("stays between 0 and 1, varies, and is the same every time", () => {
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.2);
    expect(noise(width, height, [8, 4], 3, 1)).toEqual(values);
    expect(noise(width, height, [8, 4], 3, 2)).not.toEqual(values);
  });

  it("repeats without a seam", () => {
    const smooth = noise(width, height, [4, 2], 1, 1);
    const at = (x: number, y: number) => smooth[(y % height) * width + (x % width)];
    const step = (dx: number, dy: number, x: number, y: number) => Math.abs(at(x + dx, y + dy) - at(x, y));
    // The steepest slope of the easing curve is 1.5 for each cell of 16 pixels.
    for (let y = 0; y < height; y++) expect(step(1, 0, width - 1, y)).toBeLessThan(1.6 / 16);
    for (let x = 0; x < width; x++) expect(step(0, 1, x, height - 1)).toBeLessThan(1.6 / 16);
  });
});

describe("blurred", () => {
  it("leaves an even surface alone", () => {
    for (const v of blurred(new Float32Array(width * height).fill(0.5), width, height, 3))
      expect(v).toBeCloseTo(0.5);
  });

  it("spreads a point evenly, and around the sides", () => {
    const point = new Float32Array(width * height);
    point[16 * width] = 1;
    const result = blurred(point, width, height, 2);
    expect(result[16 * width + 1]).toBeCloseTo(result[16 * width + width - 1]);
    expect(result[16 * width + 1]).toBeGreaterThan(0);
    expect(result.reduce((sum, v) => sum + v, 0)).toBeCloseTo(1, 4);
  });
});

describe("Builder.hewn", () => {
  it("makes an uneven beam that stays close to its size", () => {
    const builder = new Builder();
    builder.hewn([4, 0.18, 0.17], [0, 1, 0], new MeshStandardMaterial());
    const mesh = builder.finish().children[0] as Mesh;
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox!;
    expect(max.x - min.x).toBeCloseTo(4);
    expect(Math.abs(max.y - 1.18)).toBeLessThan(0.01);
    expect(Math.abs(min.y - 1)).toBeLessThan(0.01);
    const { position } = mesh.geometry.attributes;
    const lowest = new Set<string>();
    for (let i = 0; i < position.count; i++) if (position.getY(i) < 1.01) lowest.add(position.getY(i).toFixed(4));
    expect(lowest.size).toBeGreaterThan(20);
  });
});

describe("hewnHeights", () => {
  const size = 128;
  const values = hewnHeights(size, 1);

  it("stays between 0 and 1, with cracks well below the rest", () => {
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(values.filter((v) => v < 0.3).length).toBeGreaterThan(0);
    expect(values.filter((v) => v < 0.3).length).toBeLessThan(values.length / 20);
  });

  it("repeats without a seam", () => {
    const step = (column: number) => {
      let sum = 0;
      for (let y = 0; y < size; y++) sum += Math.abs(values[y * size + ((column + 1) % size)] - values[y * size + column]);
      return sum / size;
    };
    const usual = Array.from({ length: size - 1 }, (_, column) => step(column));
    expect(step(size - 1)).toBeLessThanOrEqual(Math.max(...usual));
  });
});

describe("smooth", () => {
  const outline: [number, number][] = [[0.055, 0], [0.048, 0.006], [0.012, 0.05], [0.022, 0.09], [0.03, 0.2]];
  const curve = smooth(outline);

  it("keeps the ends and stays within the outline", () => {
    expect(curve[0][0]).toBeCloseTo(0.055);
    expect(curve[curve.length - 1][1]).toBeCloseTo(0.2);
    for (const [r, y] of curve) {
      expect(r).toBeGreaterThan(0.01);
      expect(r).toBeLessThan(0.0555);
      expect(y).toBeGreaterThan(-0.0005);
      expect(y).toBeLessThan(0.2005);
    }
  });

  it("has no sharp corners", () => {
    const angles = curve.slice(1).map(([r, y], i) => Math.atan2(y - curve[i][1], r - curve[i][0]));
    angles.slice(1).forEach((a, i) => expect(Math.abs(a - angles[i])).toBeLessThan(0.45));
  });
});

describe("tiledSurround", () => {
  it("never cuts a tile", () => {
    const { tile, half, high, inner } = tiledSurround(0.95);
    for (const length of [0.95, 2 * half, high, 0.95 - high, inner - half])
      expect(length / tile).toBeCloseTo(Math.round(length / tile), 9);
  });

  it("never puts a tile beside or above its double", () => {
    const { rows, columns } = tiledSurround(0.95);
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const here = tileAt(column, row);
        expect(here.column).toBeLessThan(SHEET.columns);
        expect(tileAt(column + 1, row)).not.toEqual(here);
        expect(tileAt(column, row + 1)).not.toEqual(here);
        expect(tileAt(column + 1, row + 1)).not.toEqual(here);
      }
  });
});

describe("sculpt", () => {
  it("makes a closed ball that faces outwards", () => {
    const { attributes, index } = sculpt([[[0, 0, 0, 5], [0, 0, 0, 5]]], 1, 1);
    const { position, normal } = attributes;
    for (let i = 0; i < position.count; i++) {
      const p = [position.getX(i), position.getY(i), position.getZ(i)];
      expect(Math.abs(Math.hypot(...p) - 5)).toBeLessThan(0.3);
      expect(p[0] * normal.getX(i) + p[1] * normal.getY(i) + p[2] * normal.getZ(i)).toBeGreaterThan(4);
    }
    // The volume, summed from the triangles, is positive only if they face outwards.
    let volume = 0;
    const at = (i: number) => [position.getX(index!.getX(i)), position.getY(index!.getX(i)), position.getZ(index!.getX(i))];
    for (let i = 0; i < index!.count; i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    expect(volume).toBeGreaterThan(480);
    expect(volume).toBeLessThan(530);
  });
});

describe("shareAt", () => {
  it("rises from the foot to the top of each part of the vase", () => {
    for (const outline of [FOOT, BODY, TOP]) {
      const [low, high] = [outline[0][1], outline[outline.length - 1][1]];
      const shares = [0, 0.25, 0.5, 0.75, 1].map((t) => shareAt(outline, low + (high - low) * t));
      expect(shares[0]).toBe(0);
      expect(shares[4]).toBeGreaterThan(0.85);
      shares.slice(1).forEach((s, i) => expect(s).toBeGreaterThan(shares[i]));
    }
  });
});

describe("the Dancing Hours vase", () => {
  it("rises without a gap from the plinth to a 20 cm rim", () => {
    const parts = [HOURS_FOOT, HOURS_BODY, HOURS_TOP];
    const heights = parts.flat().map(([, y]) => y);
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeGreaterThanOrEqual(heights[i - 1]);
    for (let i = 1; i < parts.length; i++) expect(parts[i][0][1] - parts[i - 1].at(-1)![1]).toBeLessThan(1.001);
    expect(heights.at(-1)).toBe(832);
  });
});

describe("exporting relief", () => {
  it("measures how much a texture covers", () => {
    const { u, v } = metresPerUnit([new PlaneGeometry(2, 0.5, 3, 3)]);
    expect(u).toBeCloseTo(2, 5);
    expect(v).toBeCloseTo(0.5, 5);
  });

  it("faces away from a rise", () => {
    // Rises to the right for half the width, then falls again.
    const heights = [0, 100, 200, 100];
    const pixels = Uint8ClampedArray.from([...heights, ...heights].flatMap((h) => [h, h, h, 255]));
    slopes(pixels, 4, 2, { across: 2, up: 2, linear: true });
    expect(pixels[4]).toBeLessThan(80);
    expect(pixels[12]).toBeGreaterThan(175);
    expect(Math.abs(pixels[5] - 127.5)).toBeLessThan(1);
  });
});

describe("Builder.part", () => {
  const [oak, brass] = [new MeshStandardMaterial(), new MeshStandardMaterial()];
  const build = (separate: boolean) => {
    const b = new Builder(separate);
    b.box([1, 1, 1], [0, 0, 0], oak);
    b.at([2, 0, 0], 0, () => b.part("Stool", () => {
      b.box([1, 1, 1], [0, 0, 0], oak);
      b.ball(0.1, [0, 1, 0], brass);
    }));
    return b.finish().children as Mesh[];
  };

  it("merges everything by material as a rule", () => {
    expect(build(false).map((mesh) => mesh.material)).toEqual([oak, brass]);
  });

  it("can keep each piece apart, standing at its own origin", () => {
    const [rest, stool] = build(true);
    expect(rest.material).toBe(oak);
    expect(stool.name).toBe("Stool");
    expect(stool.material).toEqual([oak, brass]);
    expect(stool.position.x).toBeCloseTo(2);
    stool.geometry.computeBoundingBox();
    expect(stool.geometry.boundingBox?.min.x).toBeCloseTo(-0.5);
    expect(metresPerUnit([stool.geometry], oak).u).toBeCloseTo(1, 1);
  });
});
