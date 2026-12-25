import { describe, expect, it } from "vitest";
import { HOME } from "../src/room/look";
import { specification } from "../src/specification";
import { readSpecification } from "../src/specification-reader";
import { DEFAULTS, type Design } from "../src/state";

const image = { name: 'a "bird".png', width: 640, height: 480 };
const write = (design: Design, look = { ...HOME }) =>
  specification({ design, image, look, revision: "abc1234" });

describe("readSpecification", () => {
  it("restores every setting", () => {
    const design: Design = {
      tiling: "drop", steps: 3, proportion: 1.5, mode: "fill", edge: "repeat",
      zoom: 1.7, rotation: -33, x: 0.25, y: -0.4, stretch: 0.8, skewX: 12, skewY: -7,
      flipX: true, flipY: true, hue: 40, saturation: 1.2, brightness: 0.9, contrast: 1.1,
      background: "#aabbcc", transparent: true, size: 250,
      cropLeft: 0.1, cropRight: 0.2, cropTop: 0.05, cropBottom: 0.3,
    };
    // Guards against a new setting being left out of the file.
    for (const key of Object.keys(DEFAULTS) as (keyof Design)[])
      if (key !== "mode") expect(design[key], key).not.toBe(DEFAULTS[key]);
    const look = { turn: -10.5, tilt: 3, distance: 2.25 };
    expect(readSpecification(write(design, look))).toEqual({ design, look, image, problems: [] });
  });

  it("restores a stamped image", () => {
    const design: Design = { ...DEFAULTS, mode: "stamp", zoom: 0.8 };
    expect(readSpecification(write(design))).toMatchObject({ design, problems: [] });
  });

  it("reads each offset", () => {
    for (const steps of [2, 3, 4]) {
      const { design, problems } = readSpecification(write({ ...DEFAULTS, tiling: "brick", steps }));
      expect(design.steps).toBe(steps);
      expect(problems).toEqual([]);
    }
  });

  it("uses defaults for what is missing", () => {
    expect(readSpecification("format = 1")).toEqual({
      design: DEFAULTS, look: HOME, image: {}, problems: [],
    });
  });

  it("names what it ignored or adjusted", () => {
    const { design, look, problems } = readSpecification(`
      format = 1
      constructor = 1
      [tiling]
      id = "nonsense"
      offset = 0.3
      [transform]
      zoom = 99
      rotat = 5
      flip_across = "yes"
      [room.view]
      turn = 500
      tilt = "up"
      toString = 1`);
    expect(design).toEqual({ ...DEFAULTS, zoom: 5, steps: 3 });
    expect(look).toEqual({ ...HOME, turn: 40 });
    expect(problems.sort()).toEqual([
      "constructor", "room.view.tilt", "room.view.toString", "room.view.turn",
      "tiling.id", "tiling.offset", "transform.flip_across", "transform.rotat", "transform.zoom",
    ]);
  });

  it("refuses files it cannot use", () => {
    expect(() => readSpecification("a = = 1")).toThrow("not valid TOML, at line 1");
    expect(() => readSpecification('name = "x"')).toThrow("not a wallpaper specification");
    expect(() => readSpecification("format = 2")).toThrow("format 2");
  });
});
