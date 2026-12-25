import { describe, expect, it } from "vitest";
import { DEFAULTS, History, LIMITS, randomize, sanitize, type NumericKey } from "../src/state";

describe("sanitize", () => {
  it("returns the defaults for anything that is not a design", () => {
    for (const input of [null, undefined, 3, "x", []]) expect(sanitize(input)).toEqual(DEFAULTS);
  });

  it("keeps a valid design", () => {
    const design = { ...DEFAULTS, tiling: "p6m", zoom: 2, flipX: true, background: "#ABCDEF" };
    expect(sanitize(JSON.parse(JSON.stringify(design)))).toEqual(design);
  });

  it("keeps part of the image when opposite trims overlap", () => {
    const { cropLeft, cropRight } = sanitize({ cropLeft: 0.8, cropRight: 0.8 });
    expect(cropLeft + cropRight).toBeLessThanOrEqual(0.95 + 1e-9);
  });

  it("clamps numbers and rejects bad values", () => {
    const design = sanitize({
      zoom: 1e9, rotation: NaN, steps: 2.6, tiling: "nope", background: "red", flipX: "yes",
    });
    expect(design).toEqual({ ...DEFAULTS, zoom: LIMITS.zoom[1], steps: 3 });
  });
});

describe("randomize", () => {
  it("always changes the tiling and stays within the limits", () => {
    let design = { ...DEFAULTS };
    for (let i = 0; i < 300; i++) {
      const next = randomize(design);
      expect(next.tiling).not.toBe(design.tiling);
      expect(sanitize(next)).toEqual(next);
      for (const key of Object.keys(LIMITS) as NumericKey[]) expect(next[key]).not.toBeNaN();
      design = next;
    }
  });
});

describe("History", () => {
  it("undoes, redoes, and drops the redo list after a new change", () => {
    const history = new History(1);
    history.commit(2);
    history.commit(2);
    history.commit(3);
    expect(history.undo()).toBe(2);
    expect(history.undo()).toBe(1);
    expect(history.undo()).toBe(1);
    expect(history.redo()).toBe(2);
    history.commit(9);
    expect(history.canRedo).toBe(false);
    expect(history.undo()).toBe(2);
  });
});
