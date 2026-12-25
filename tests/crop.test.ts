import { describe, expect, it } from "vitest";
import { MIN_REMAINING, NO_CROP, dragCrop, grab, trim, type Crop } from "../src/crop";

const crop: Crop = { cropLeft: 0.2, cropRight: 0.3, cropTop: 0.1, cropBottom: 0.4 };

function expectCrop(actual: Crop, expected: Crop) {
  for (const side of Object.keys(expected) as (keyof Crop)[])
    expect(actual[side], side).toBeCloseTo(expected[side]);
}

describe("trim", () => {
  it("stops at the image edge and before the opposite side", () => {
    expect(trim(crop, "cropLeft", -1).cropLeft).toBe(0);
    expect(trim(crop, "cropLeft", 1).cropLeft).toBeCloseTo(1 - 0.3 - MIN_REMAINING);
  });
});

describe("dragCrop", () => {
  it("moves a corner", () => {
    expectCrop(dragCrop(crop, ["cropLeft", "cropBottom"], 0.1, 0.1), {
      ...crop, cropLeft: 0.3, cropBottom: 0.3,
    });
  });

  it("moves the whole crop without resizing it, stopping at the edges", () => {
    expectCrop(dragCrop(crop, [], 0.9, -0.9), {
      cropLeft: 0.5, cropRight: 0, cropTop: 0, cropBottom: 0.5,
    });
  });
});

describe("grab", () => {
  it("finds corners, edges, the interior and the outside", () => {
    expect(grab(crop, 0.21, 0.11, 0.03, 0.03)).toEqual(["cropLeft", "cropTop"]);
    expect(grab(crop, 0.69, 0.35, 0.03, 0.03)).toEqual(["cropRight"]);
    expect(grab(crop, 0.45, 0.35, 0.03, 0.03)).toEqual([]);
    expect(grab(crop, 0.05, 0.35, 0.03, 0.03)).toBeNull();
    expect(grab(NO_CROP, 1, 1, 0.03, 0.03)).toEqual(["cropRight", "cropBottom"]);
  });
});
