import { describe, expect, it } from "vitest";
import { smooth } from "../src/room/build";
import { blurred, noise } from "../src/room/surfaces";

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
