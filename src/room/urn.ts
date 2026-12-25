import {
  BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Matrix4, SphereGeometry, Vector3,
  type Material,
} from "three";
import { smooth, type Builder } from "./build";
import type { Materials } from "./furniture";
import { sculpt, type Limb } from "./sculpt";

/*
 * The vase with Apollo and the Muses, made by Wedgwood in about 1790: V&A 2416&A-1901,
 * https://collections.vam.ac.uk/item/O148583/. Its proportions were measured by eye from
 * the museum's photograph, in units of 1/1037 of its height of 41.3 cm.
 */
export const UNIT = 0.413 / 1037;

export type Outline = [number, number][];

export const FOOT: Outline = [
  [99, 78], [99, 100], [94, 103],
  ...smooth([[94, 104], [75, 115], [51, 136], [37, 158], [33, 176], [37, 196], [41, 201]], 40),
  ...smooth([[52, 202], [61, 206], [61, 213], [52, 219], [40, 223]], 14),
];

export const BODY: Outline = smooth([
  [36, 224], [62, 238], [87, 258], [113, 283], [130, 308], [143, 333], [163, 383], [175, 450],
  [182, 530], [185, 600], [186, 638],
], 90);

export const TOP: Outline = [
  [186, 638], [195, 640], [196, 646], [195, 652], [180, 655],
  ...smooth([[177, 657], [174, 674], [161, 696], [139, 713], [117, 721]], 26),
  [117, 722], [117, 728],
  ...smooth([[111, 729], [92, 744], [78, 762], [75, 777], [83, 793], [104, 807]], 30),
  [108, 808], [109, 811],
  ...smooth([[126, 813], [129, 818], [122, 829], [103, 840]], 14),
  [99, 841], [99, 847], [79, 848],
  ...smooth([[78, 850], [75, 864], [63, 879], [42, 888], [0, 891]], 26),
];

/** The share of the way along an outline, from 0 to 1, at which it reaches a height. */
export function shareAt(outline: Outline, height: number): number {
  let [total, found] = [0, -1];
  for (let i = 1; i < outline.length; i++) {
    const [[r0, y0], [r1, y1]] = [outline[i - 1], outline[i]];
    const step = Math.hypot(r1 - r0, y1 - y0);
    if (found < 0 && y1 >= height)
      found = total + (y1 > y0 ? Math.max(0, (height - y0) / (y1 - y0)) : 0) * step;
    total += step;
  }
  return found < 0 ? 1 : found / total;
}

/** Square, with sides that may slope, and the texture once across each side. */
export function block(
  b: Builder, m: Material, low: number, high: number, wide: number, narrow: number, unit = UNIT,
): void {
  const [p, n, t]: number[][] = [[], [], []];
  const quad = (corners: number[][], normal: number[]) => {
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      p.push(...corners[i].map((v) => v * unit));
      n.push(...normal);
      t.push(...uv[i]);
    }
  };
  for (const [c, s] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    // Each side is the front one, turned about the vertical.
    const turn = (x: number, y: number, z: number) => [c * x + s * z, y, -s * x + c * z];
    quad([turn(-wide, low, wide), turn(wide, low, wide), turn(narrow, high, narrow), turn(-narrow, high, narrow)],
      turn(0, 0, 1));
  }
  quad([[-narrow, high, narrow], [narrow, high, narrow], [narrow, high, -narrow], [-narrow, high, -narrow]], [0, 1, 0]);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new Float32BufferAttribute(n, 3));
  g.setAttribute("uv", new Float32BufferAttribute(t, 2));
  b.add(g, m);
}

/** A strap in the plane of the handles, through [x, y, half its thickness] points. */
export function strap(points: readonly (readonly [number, number, number])[], depth: number): BufferGeometry {
  const steps = points.length * 10;
  const sides = 14;
  const line = new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0)), false, "centripetal");
  const width = new CatmullRomCurve3(points.map(([, , r], i) => new Vector3(i, r, 0)));
  const [position, uv, index]: number[][] = [[], [], []];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const at = line.getPoint(t);
    const along = line.getTangent(t);
    const r = width.getPoint(t).y;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * 2 * Math.PI;
      // A groove down each face, as if two rolls were joined.
      const face = Math.sin(a) * (1 - 0.3 * Math.exp(-((Math.cos(a) / 0.3) ** 2)));
      position.push(at.x - along.y * r * Math.cos(a), at.y + along.x * r * Math.cos(a), depth * r * face);
      uv.push(k / sides, t);
      if (i < steps && k < sides) {
        const c = i * (sides + 1) + k;
        const d = c + sides + 1;
        index.push(c, c + 1, d, c + 1, d + 1, d);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function handle(b: Builder, m: Material, side: 1 | -1): void {
  // Turning about the vertical keeps the surface the right way out.
  const place = new Matrix4().makeRotationY(side > 0 ? 0 : Math.PI).scale(new Vector3(UNIT, UNIT, UNIT));
  const add = (g: BufferGeometry) => b.add(g, m, place);
  add(strap([
    [193, 640, 15], [186, 668, 14], [180, 705, 14], [184, 750, 14], [190, 795, 13.5], [189, 832, 13],
    [173, 860, 12], [146, 870, 11], [120, 861, 9.5], [109, 843, 8], [116, 829, 6],
  ], 0.95));
  // The scroll's rosette, a leaf curling off the inside, and leaves at the foot.
  const ball = (x: number, y: number, r: number, z = 0, flat = 1) =>
    add(new SphereGeometry(r, 14, 10).scale(1, 1, flat).translate(x, y, z));
  ball(124, 845, 15.5, 0, 0.62);
  for (const z of [-9, 9]) {
    ball(124, 845, 4, z);
    for (let i = 0; i < 5; i++)
      ball(124 + 8.5 * Math.cos(i * 1.2566), 845 + 8.5 * Math.sin(i * 1.2566), 4.2, z, 0.55);
  }
  add(strap([[182, 812, 5], [175, 790, 7], [166, 773, 6], [153, 768, 2]], 1.3));
  add(strap([[200, 636, 9], [196, 660, 10], [190, 690, 7], [188, 716, 2]], 1.7));
  for (const [y, r] of [[735, 5], [765, 6], [800, 6], [830, 5]]) ball(195 - Math.abs(y - 790) * 0.06, y, r, 0, 1.6);
}

/** Pegasus rearing over a rock, facing right. */
function pegasus(): Limb[] {
  const limbs: Limb[] = [];
  const limb = (...points: [number, number, number, number][]) =>
    points.slice(1).forEach((p, i) => limbs.push([points[i], p]));
  limb([-33, 938, 0, 17], [-4, 952, 0, 14.5], [24, 975, 0, 15]);
  limb([26, 978, 0, 14], [31, 1000, 0, 11], [31, 1020, 0, 8.5], [38, 1026, 0, 7.5], [47, 1012, 0, 5.2], [52, 1003, 0, 4.2]);
  limb([20, 1008, 0, 5], [22, 1022, 0, 4.5], [32, 1033, 0, 3.5]);
  for (const s of [-1, 1]) {
    limb([36, 1031, s * 4, 2.2], [36, 1038, s * 4.5, 1]);
    // Haunch, hock and hoof.
    limb([-31, 934, s * 7, 13], [-24, 918, s * 9, 8], [-43, 911, s * 9, 5], [-20, 902, s * 10, 4], [-12, 899, s * 10, 4.5]);
    const forward = s > 0 ? 0 : -9;
    limb([30, 970, s * 7, 9], [60 + forward, 978, s * 8, 5], [68 + forward, 962, s * 8, 3.8], [66 + forward, 946, s * 8, 4.6]);
    // Feathers fan out from the leading edge of each wing.
    limb([10, 984, s * 11, 6], [-10, 1006, s * 15, 5], [-32, 1038, s * 19, 2.6]);
    const tips = [[-31, 1026], [-28, 1014], [-24, 1002], [-18, 992], [-10, 984]];
    tips.forEach(([x, y], i) =>
      limb([4 - (4 - i) * 3.4, 988 + (4 - i) * 5.4, s * (13 + (4 - i) * 0.8), 4], [x, y, s * (17 - i * 0.6), 2]));
  }
  limb([-48, 944, 0, 5], [-59, 934, 0, 6], [-60, 918, 0, 7], [-52, 903, 0, 5]);
  limb([-46, 895, 0, 8], [-20, 893, 6, 11], [10, 894, 0, 15], [34, 895, 0, 13]);
  limb([-6, 902, -6, 12], [12, 912, 2, 12], [30, 922, -2, 13], [46, 938, 0, 10], [54, 948, 3, 6]);
  limb([36, 905, 8, 10], [44, 925, 4, 9]);
  return limbs;
}

let finial: BufferGeometry | null = null;

/** The whole vase, at its real size. */
export function urn(b: Builder, m: Materials): void {
  const metres = (outline: Outline): Outline => outline.map(([r, y]) => [r * UNIT, y * UNIT]);
  block(b, m.jasper, 0, 12, 123, 121);
  block(b, m.vasePlinth, 12, 68, 115, 111);
  block(b, m.jasper, 68, 74, 113, 113);
  block(b, m.jasper, 74, 79, 106, 104);
  b.turned(metres(FOOT), [0, 0, 0], m.vaseFoot, "wrapped", 64);
  b.turned(metres(BODY), [0, 0, 0], m.vaseBody, "wrapped", 96);
  b.turned(metres(TOP), [0, 0, 0], m.vaseTop, "wrapped", 80);
  const beads = (count: number, ring: number, y: number, r: number) => {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 2 * Math.PI;
      const spot = new Matrix4().setPosition(Math.sin(a) * ring * UNIT, y * UNIT, Math.cos(a) * ring * UNIT);
      b.add(new SphereGeometry(r * UNIT, 12, 8), m.biscuit, spot);
    }
  };
  beads(18, 38, 167, 6.3);
  beads(28, 80, 772, 8.6);
  handle(b, m.biscuit, 1);
  handle(b, m.biscuit, -1);
  finial ??= sculpt(pegasus(), 1.9, 5);
  b.add(finial.clone(), m.biscuit, new Matrix4().makeScale(UNIT, UNIT, UNIT));
}
