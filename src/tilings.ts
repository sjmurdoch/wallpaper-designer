import {
  IDENTITY,
  compose,
  multiply,
  reflect,
  rotate,
  translate,
  type Matrix,
  type Point,
} from "./geometry";

/** One rectangular repeat, holding `ops.length` copies of the domain. */
export interface Layout {
  width: number;
  height: number;
  domain: Point[];
  ops: Matrix[];
}

export interface Tiling {
  id: string;
  name: string;
  /** International (IUC) name of the pattern's symmetry group. */
  symbol: string;
  family: string;
  description: string;
  /** Whether the domain can be stretched without breaking the symmetry. */
  freeAspect: boolean;
  hasOffset?: boolean;
  /** Domain `aspect` is height / width; `steps` is the drop, as 1/steps. */
  build(aspect: number, steps: number): Layout;
}

const flipX = (axis: number): Matrix => [-1, 0, 0, 1, 2 * axis, 0];
const flipY = (axis: number): Matrix => [1, 0, 0, -1, 0, 2 * axis];
const halfTurn = (x: number, y: number): Matrix => [-1, 0, 0, -1, 2 * x, 2 * y];

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const product = (outer: Matrix[], inner: Matrix[]) =>
  outer.flatMap((m) => inner.map((n) => multiply(m, n)));

function rectangular(
  across: number,
  down: number,
  ops: (h: number) => Matrix[],
): (aspect: number) => Layout {
  return (h) => ({
    width: across,
    height: down * h,
    domain: [[0, 0], [1, 0], [1, h], [0, h]],
    ops: ops(h),
  });
}

function square(domain: Point[], ops: Matrix[]): () => Layout {
  return () => ({ width: 2, height: 2, domain, ops });
}

// Hexagonal lattice with unit spacing. Its rectangular cell holds two lattice
// points. HEX_R is the distance from a lattice point to a corner of the regular
// hexagon around it; those corners lie at 30, 90, 150... degrees.
const HEX_R = 1 / Math.sqrt(3);
const polar = (r: number, degrees: number): Point => [
  r * Math.cos((degrees * Math.PI) / 180),
  r * Math.sin((degrees * Math.PI) / 180),
];

function hexagonal(domain: Point[], pointGroup: Matrix[]): () => Layout {
  const height = Math.sqrt(3);
  return () => ({
    width: 1,
    height,
    domain,
    ops: product([IDENTITY, translate(0.5, height / 2)], pointGroup),
  });
}

const turns = (n: number, x = 0, y = 0) => range(n).map((i) => rotate((360 / n) * i, x, y));

const SIMPLE = "Simple repeats";
const MIRROR = "Mirrors and glides";
const HALF = "Half turns";
const QUARTER = "Quarter turns";
const HEX = "Three and six-fold";

export const TILINGS: readonly Tiling[] = [
  {
    id: "grid", name: "Grid", symbol: "p1", family: SIMPLE, freeAspect: true,
    description: "The image repeats in straight rows and columns.",
    build: rectangular(1, 1, () => [IDENTITY]),
  },
  {
    id: "drop", name: "Drop", symbol: "p1", family: SIMPLE, freeAspect: true, hasOffset: true,
    description: "Each column starts lower than the last, the classic wallpaper repeat.",
    build: (h, n) =>
      rectangular(n, 1, () => range(n).map((i) => translate(i, (i * h) / n)))(h),
  },
  {
    id: "brick", name: "Brick", symbol: "p1", family: SIMPLE, freeAspect: true, hasOffset: true,
    description: "Each row is shifted sideways, like courses of brick.",
    build: (h, n) => rectangular(1, n, () => range(n).map((i) => translate(i / n, i * h)))(h),
  },
  {
    id: "pm", name: "Mirror", symbol: "pm", family: MIRROR, freeAspect: true,
    description: "Columns alternate with their mirror image.",
    build: rectangular(2, 1, () => [IDENTITY, flipX(1)]),
  },
  {
    id: "pg", name: "Glide", symbol: "pg", family: MIRROR, freeAspect: true,
    description: "Each row is flipped left to right, like footprints.",
    build: rectangular(1, 2, (h) => [IDENTITY, multiply(translate(0, h), flipX(0.5))]),
  },
  {
    id: "cm", name: "Mirror drop", symbol: "cm", family: MIRROR, freeAspect: true,
    description: "Mirrored pairs, staggered from row to row.",
    build: rectangular(2, 2, (h) =>
      product([IDENTITY, translate(1, h)], [IDENTITY, flipX(1)])),
  },
  {
    id: "pmm", name: "Kaleidoscope", symbol: "pmm", family: MIRROR, freeAspect: true,
    description: "Mirrored both ways, so every edge meets its own reflection.",
    build: rectangular(2, 2, (h) => product([IDENTITY, flipY(h)], [IDENTITY, flipX(1)])),
  },
  {
    id: "p2", name: "Half turn", symbol: "p2", family: HALF, freeAspect: true,
    description: "Every other row is turned upside down.",
    build: rectangular(1, 2, (h) => [IDENTITY, halfTurn(0.5, h)]),
  },
  {
    id: "pmg", name: "Mirror and turn", symbol: "pmg", family: HALF, freeAspect: true,
    description: "Mirrored columns, with half turns between the rows.",
    build: rectangular(2, 2, (h) =>
      product([IDENTITY, flipX(1)], [IDENTITY, halfTurn(0.5, h)])),
  },
  {
    id: "pgg", name: "Double glide", symbol: "pgg", family: HALF, freeAspect: true,
    description: "Flips and half turns with no mirror lines, like woven basketwork.",
    build: rectangular(2, 2, (h) => [
      IDENTITY,
      halfTurn(1, h),
      multiply(translate(1, 0), flipY(h / 2)),
      multiply(translate(0, h), flipX(0.5)),
    ]),
  },
  {
    id: "cmm", name: "Staggered mirrors", symbol: "cmm", family: HALF, freeAspect: true,
    description: "Mirrored both ways, with half turns between the mirrors.",
    build: rectangular(2, 4, (h) =>
      product(
        product([IDENTITY, flipY(2 * h)], [IDENTITY, flipX(1)]),
        [IDENTITY, halfTurn(0.5, h)],
      )),
  },
  {
    id: "p4", name: "Pinwheel", symbol: "p4", family: QUARTER, freeAspect: false,
    description: "Four copies turn around a shared corner.",
    build: square([[0, 0], [1, 0], [1, 1], [0, 1]], turns(4, 1, 1)),
  },
  {
    id: "p4m", name: "Square star", symbol: "p4m", family: QUARTER, freeAspect: false,
    description: "Eight mirrored triangles make a square star.",
    build: square(
      [[0, 0], [1, 0], [1, 1]],
      product(product([IDENTITY, flipX(1)], [IDENTITY, flipY(1)]), [IDENTITY, reflect(45)]),
    ),
  },
  {
    id: "p4g", name: "Mirrored pinwheel", symbol: "p4g", family: QUARTER, freeAspect: false,
    description: "Pinwheels that reverse direction across diagonal mirrors.",
    build: square(
      [[0, 0], [1, 0], [0, 1]],
      product(turns(4), [IDENTITY, compose(translate(1, 1), reflect(-45))]),
    ),
  },
  {
    id: "p3", name: "Tumbling blocks", symbol: "p3", family: HEX, freeAspect: false,
    description: "Three diamonds turn around a point to fill a hexagon.",
    build: hexagonal(
      [[0, 0], polar(HEX_R, -30), polar(HEX_R, 30), polar(HEX_R, 90)],
      turns(3),
    ),
  },
  {
    id: "p3m1", name: "Triangle mirrors", symbol: "p3m1", family: HEX, freeAspect: false,
    description: "Triangles reflected in all three sides, as in a toy kaleidoscope.",
    build: hexagonal(
      [[0, 0], polar(HEX_R, -30), polar(HEX_R, 30)],
      product(turns(3), [IDENTITY, reflect(30)]),
    ),
  },
  {
    id: "p31m", name: "Mirrored trefoil", symbol: "p31m", family: HEX, freeAspect: false,
    description: "Three-fold turns sitting between the mirror lines.",
    build: hexagonal(
      [[0, 0], [0.5, 0], polar(HEX_R, 30), polar(0.5, 60)],
      product(turns(3), [IDENTITY, reflect(0)]),
    ),
  },
  {
    id: "p6", name: "Hexagon wheel", symbol: "p6", family: HEX, freeAspect: false,
    description: "Six triangles turn around a point, with no reflections.",
    build: hexagonal([[0, 0], polar(HEX_R, -30), polar(HEX_R, 30)], turns(6)),
  },
  {
    id: "p6m", name: "Snowflake", symbol: "p6m", family: HEX, freeAspect: false,
    description: "Twelve mirrored slivers make a six-pointed star.",
    build: hexagonal(
      [[0, 0], [0.5, 0], polar(HEX_R, 30)],
      product(turns(6), [IDENTITY, reflect(0)]),
    ),
  },
];

export function findTiling(id: string): Tiling {
  const tiling = TILINGS.find((t) => t.id === id);
  if (!tiling) throw new Error(`Unknown tiling: ${id}`);
  return tiling;
}
