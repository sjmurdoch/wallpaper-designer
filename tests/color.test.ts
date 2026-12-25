import { describe, expect, it } from "vitest";
import { colorMatrix, isNeutral, recolor, type ColorSettings } from "../src/color";

const neutral: ColorSettings = { hue: 0, saturation: 1, brightness: 1, contrast: 1 };

function convert(rgba: number[], change: Partial<ColorSettings>): number[] {
  const data = new Uint8ClampedArray(rgba);
  recolor(data, colorMatrix({ ...neutral, ...change }));
  return [...data];
}

describe("recolor", () => {
  it("leaves pixels alone with neutral settings", () => {
    expect(isNeutral(neutral)).toBe(true);
    expect(convert([12, 130, 250, 77], {})).toEqual([12, 130, 250, 77]);
  });

  it("makes greys at zero saturation", () => {
    const [r, g, b] = convert([200, 40, 90, 255], { saturation: 0 });
    expect([g, b]).toEqual([r, r]);
  });

  it("scales brightness and pivots contrast on mid grey", () => {
    expect(convert([50, 100, 200, 255], { brightness: 1.5 })).toEqual([75, 150, 255, 255]);
    expect(convert([0, 255, 0, 255], { contrast: 0.5 })).toEqual([64, 191, 64, 255]);
  });

  it("keeps greys grey when the hue turns, and returns after a full turn", () => {
    for (const v of convert([120, 120, 120, 255], { hue: 90 }).slice(0, 3))
      expect(Math.abs(v - 120)).toBeLessThanOrEqual(1);
    expect(convert([200, 40, 90, 255], { hue: 360 })).toEqual([200, 40, 90, 255]);
  });
});
