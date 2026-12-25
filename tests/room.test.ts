import { describe, expect, it } from "vitest";
import { LIVE_BUDGET, Pace, median } from "../src/room/pace";
import { exposureFor, reflectance, textureUnit, tileMapping, toCentimetres } from "../src/room/scale";

const slow = LIVE_BUDGET * 2;
const quick = LIVE_BUDGET / 2;

describe("Pace", () => {
  it("starts live only when the typical update is quick", () => {
    const pace = new Pace();
    expect(pace.live).toBe(false);
    pace.start([quick, quick, slow, quick]);
    expect(pace.live).toBe(true);
    pace.start([slow, slow, quick, slow]);
    expect(pace.live).toBe(false);
  });

  it("falls back once when updates stay slow, but not for one hiccup", () => {
    const pace = new Pace();
    pace.start([quick]);
    expect([quick, slow, quick, quick, quick].some((t) => pace.record(t))).toBe(false);
    const drops = [slow, slow, slow, slow, slow].filter((t) => pace.record(t));
    expect(drops).toHaveLength(1);
    expect(pace.live).toBe(false);
  });

  it("never overrides the person's choice", () => {
    const pace = new Pace();
    pace.choose(true);
    pace.start([slow]);
    for (let i = 0; i < 10; i++) expect(pace.record(slow)).toBe(false);
    expect(pace.live).toBe(true);
    pace.choose(false);
    pace.start([quick]);
    expect(pace.live).toBe(false);
  });

  it("finds the median of odd and even lists", () => {
    expect(median([9, 1, 5])).toBe(5);
    expect(median([1, 9, 5, 7])).toBe(6);
  });
});

describe("wallpaper scale", () => {
  it("shows the default size as 27 cm", () => {
    expect(toCentimetres(180)).toBeCloseTo(27);
  });

  it("keeps textures within 2048 pixels", () => {
    expect(textureUnit({ width: 1, height: 1 }, 0.3)).toBeCloseTo(390);
    expect(textureUnit({ width: 2, height: 4 }, 0.9) * 4).toBeLessThanOrEqual(2048);
  });

  it("puts the middle of a tile at the chosen point", () => {
    const { repeat, offset } = tileMapping(0.5, 0.8, { u: 7.3, v: 1.6 });
    expect(7.3 * repeat[0] + offset[0]).toBeCloseTo(0.5);
    expect(1.6 * repeat[1] + offset[1]).toBeCloseTo(0.5);
  });
});

describe("exposure", () => {
  it("measures how much light a paper reflects", () => {
    expect(reflectance([255, 255, 255, 255])).toBeCloseTo(1);
    expect(reflectance([0, 0, 0, 255])).toBe(0);
    expect(reflectance([255, 255, 255, 255, 0, 0, 0, 255])).toBeCloseTo(0.5);
    // Green looks far brighter than blue.
    expect(reflectance([0, 255, 0, 255])).toBeGreaterThan(5 * reflectance([0, 0, 255, 255]));
  });

  it("is lower for paler paper", () => {
    expect(exposureFor(0.8)).toBeLessThan(exposureFor(0.3));
    expect(exposureFor(0.3)).toBeLessThan(exposureFor(0.02));
  });
});
