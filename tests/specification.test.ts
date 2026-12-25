import { describe, expect, it } from "vitest";
import { HOME } from "../src/room/look";
import { specification, type Subject } from "../src/specification";
import { DEFAULTS, type Design } from "../src/state";

const write = (design: Partial<Design> = {}, rest: Partial<Subject> = {}) =>
  specification({
    design: { ...DEFAULTS, ...design },
    image: { name: "bird.png", width: 640, height: 480 },
    look: { ...HOME }, revision: "abc1234", ...rest,
  }).split("\n");

describe("specification", () => {
  it("records the tiling, size and room view", () => {
    const lines = write({}, { look: { turn: -10.5, tilt: 3, distance: 2.25 } });
    for (const line of [
      'id = "pmm"', "cell_proportion = 1.0", "pixels = 180.0", "centimetres = 27.0",
      "width = 640", "[room.view]", "turn = -10.5", "tilt = 3.0", "distance = 2.25",
      "target = [0.0, 1.2, -1.3]", "flip_across = false",
    ]) expect(lines).toContain(line);
  });

  it("leaves out settings that have no effect", () => {
    const starts = (lines: string[], key: string) => lines.some((l) => l.startsWith(`${key} =`));
    expect(starts(write({ tiling: "p6m" }), "cell_proportion")).toBe(false);
    expect(starts(write({ tiling: "p6m" }), "offset")).toBe(false);
    expect(starts(write({ mode: "stamp" }), "past_edge")).toBe(false);
    expect(starts(write({ mode: "fill" }), "past_edge")).toBe(true);
  });

  it("writes numbers plainly", () => {
    const lines = write({ x: -1e-9, y: 1 / 3, zoom: 5 });
    expect(lines).toContain("move_across = 0.0");
    expect(lines).toContain("move_down = 0.333333");
    expect(lines).toContain("zoom = 5.0");
  });

  it("escapes awkward image names", () => {
    const image = { name: 'a"b\\c\n\x7f\ud800é🐦.png', width: 1, height: 1 };
    expect(write({}, { image })).toContain('name = "a\\"b\\\\c\\n\\u007f\ufffdé🐦.png"');
  });
});
