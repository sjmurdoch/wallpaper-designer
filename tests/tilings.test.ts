import { describe, expect, it } from "vitest";
import {
  apply, determinant, expand, invert, multiply, signedArea,
  type Matrix, type Point,
} from "../src/geometry";
import { TILINGS, findTiling, type Layout } from "../src/tilings";

const variants = TILINGS.flatMap((tiling) =>
  (tiling.hasOffset ? [2, 3, 4] : [2]).flatMap((steps) =>
    (tiling.freeAspect ? [0.6, 1, 1.7] : [1]).map((aspect) => ({
      label: `${tiling.id} (aspect ${aspect}, offset 1/${steps})`,
      layout: tiling.build(aspect, steps),
    })),
  ),
);

function inside(polygon: Point[], [x, y]: Point): boolean {
  const sign = Math.sign(signedArea(polygon));
  return polygon.every(([ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % polygon.length];
    return sign * ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) > 0;
  });
}

/** How many copies of the domain cover a point of the repeated pattern. */
function coverage({ width, height, domain, ops }: Layout, [x, y]: Point): number {
  let count = 0;
  for (const op of ops) {
    const inverse = invert(op);
    for (let i = -3; i <= 3; i++)
      for (let j = -3; j <= 3; j++)
        if (inside(domain, apply(inverse, [x + i * width, y + j * height]))) count++;
  }
  return count;
}

const isWhole = (v: number) => Math.abs(v - Math.round(v)) < 1e-9;

function sameModuloCell(m: Matrix, n: Matrix, { width, height }: Layout): boolean {
  return (
    [0, 1, 2, 3].every((i) => Math.abs(m[i] - n[i]) < 1e-9) &&
    isWhole((m[4] - n[4]) / width) &&
    isWhole((m[5] - n[5]) / height)
  );
}

describe.each(variants)("$label", ({ layout }) => {
  it("covers every point exactly once", () => {
    for (let i = 0; i < 400; i++) {
      // Low-discrepancy points that avoid landing on polygon edges.
      const p: Point = [
        ((i * 0.7548776662466927 + 0.1234) % 1) * layout.width,
        ((i * 0.5698402909980532 + 0.4321) % 1) * layout.height,
      ];
      expect(coverage(layout, p), `at ${p}`).toBe(1);
    }
  });

  it("uses operations that preserve size and form a group", () => {
    for (const m of layout.ops) {
      expect(Math.abs(determinant(m))).toBeCloseTo(1);
      for (const n of layout.ops) {
        const both = multiply(m, n);
        expect(layout.ops.some((op) => sameModuloCell(op, both, layout))).toBe(true);
      }
    }
  });
});

describe("symmetry groups", () => {
  // Highest rotation order, and whether the group has true mirrors and glides,
  // from the standard classification of the 17 plane groups.
  const expected: Record<string, [order: number, mirrors: boolean]> = {
    p1: [1, false], pm: [1, true], pg: [1, false], cm: [1, true],
    p2: [2, false], pmm: [2, true], pmg: [2, true], pgg: [2, false], cmm: [2, true],
    p4: [4, false], p4m: [4, true], p4g: [4, true],
    p3: [3, false], p3m1: [3, true], p31m: [3, true], p6: [6, false], p6m: [6, true],
  };

  /** All reflections without a glide part, from a few neighbouring cells. */
  function mirrors({ ops, width, height }: Layout): Matrix[] {
    const found: Matrix[] = [];
    for (const op of ops.filter((m) => determinant(m) < 0))
      for (let i = -3; i <= 3; i++)
        for (let j = -3; j <= 3; j++) {
          const m = multiply([1, 0, 0, 1, i * width, j * height], op);
          const twice = multiply(m, m);
          if (Math.hypot(twice[4], twice[5]) < 1e-9) found.push(m);
        }
    return found;
  }

  const fixes = (m: Matrix, p: Point) => {
    const q = apply(m, p);
    return Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9;
  };

  it("includes all 17", () => {
    expect(new Set(TILINGS.map((t) => t.symbol))).toEqual(new Set(Object.keys(expected)));
  });

  it.each(TILINGS.map((t) => [t.id, t] as const))("%s has the right symmetries", (_, tiling) => {
    const layout = tiling.build(1.3, 2);
    const angles = new Set(
      layout.ops
        .filter((m) => determinant(m) > 0)
        .map((m) => (Math.round((Math.atan2(m[1], m[0]) * 180) / Math.PI) + 360) % 360),
    );
    const [order, hasMirrors] = expected[tiling.symbol];
    expect(angles.size).toBe(order);
    expect(mirrors(layout).length > 0).toBe(hasMirrors);
  });

  it("separates p3m1 from p31m, and p4m from p4g, by centres off the mirrors", () => {
    const hexCorner: Point = [0.5, 0.5 / Math.sqrt(3)];
    const onMirror = (id: string, p: Point) =>
      mirrors(findTiling(id).build(1, 2)).some((m) => fixes(m, p));
    expect(onMirror("p3m1", hexCorner)).toBe(true);
    expect(onMirror("p31m", hexCorner)).toBe(false);
    expect(onMirror("p4m", [0, 0])).toBe(true);
    expect(onMirror("p4g", [0, 0])).toBe(false);
  });
});

describe("expand", () => {
  it.each([
    ["clockwise", [[0, 0], [2, 0], [2, 2], [0, 2]]],
    ["anticlockwise", [[0, 2], [2, 2], [2, 0], [0, 0]]],
  ] as [string, Point[]][])("grows a %s square on every side", (_, polygon) => {
    expect(Math.abs(signedArea(expand(polygon, 0.5)))).toBeCloseTo(9);
  });
});
