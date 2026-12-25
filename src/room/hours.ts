import { Matrix4, Vector3, type BufferGeometry } from "three";
import { smooth, type Builder } from "./build";
import type { Materials } from "./furniture";
import { sculpt, type Limb } from "./sculpt";
import { block, strap, type Outline } from "./urn";

/*
 * A small Wedgwood vase with the Dancing Hours, from the 18th century: V&A WE.10838-2014,
 * https://collections.vam.ac.uk/item/O1768927/. Its proportions were measured by eye from
 * the museum's photograph, and from a front view of its black twin, 451-1890. They are in
 * units of 1/832 of its height of 20 cm.
 */
const UNIT = 0.2 / 832;

export const HOURS_FOOT: Outline = [
  [102, 104], [104, 111], ...smooth([[107, 114], [108, 120], [102, 127], [90, 130]], 12),
  ...smooth([[88, 131], [66, 145], [47, 172], [37, 210], [38, 236], [43, 249]], 30),
];

export const HOURS_BODY: Outline = [
  ...smooth([[43, 250], [68, 266], [98, 285], [122, 304], [138, 320]], 26),
  [142, 322], [142, 328],
  ...smooth([[141, 329], [154, 364], [168, 414], [177, 464], [182, 514], [185, 584], [185, 594]], 40),
];

export const HOURS_TOP: Outline = [
  ...smooth([[185, 594], [191, 598], [192, 605], [190, 611], [186, 614]], 10),
  ...smooth([[186, 616], [180, 645], [168, 677], [148, 706], [122, 725], [104, 732]], 34),
  [103, 736],
  ...smooth([[99, 737], [78, 746], [62, 764], [57, 783], [63, 801], [82, 810]], 26),
  ...smooth([[90, 811], [96, 816], [94, 823], [86, 829]], 10),
  [79, 830], [78, 832],
];

/** A satyr's face, turned outwards, below a handle. */
const SATYR: readonly Limb[] = ([
  [[162, 690, 0, 24], [172, 655, 0, 18]],
  [[176, 646, 0, 13], [180, 622, 0, 6]],
  [[185, 686, -4, 7], [180, 688, -17, 6]],
  [[185, 686, 4, 7], [180, 688, 17, 6]],
  [[188, 682, 0, 5], [197, 664, 0, 7]],
  [[184, 663, -11, 9], [180, 660, -14, 8]],
  [[184, 663, 11, 9], [180, 660, 14, 8]],
  [[190, 652, -3, 4], [183, 643, -15, 3]],
  [[190, 652, 3, 4], [183, 643, 15, 3]],
  [[187, 640, -4, 4], [187, 640, 4, 4]],
  [[166, 686, -23, 6], [162, 700, -32, 3]],
  [[166, 686, 23, 6], [162, 700, 32, 3]],
  ...[-16, -6, 6, 16].map((z) => [[172, 703, z, 8], [168, 709, z * 1.1, 7]]),
  ...[-14, 0, 14].map((z) => [[176, 632, z * 0.8, 6], [174, 616, z * 0.6, 4]]),
] as unknown) as readonly Limb[];

let mask: BufferGeometry | null = null;

/** The whole vase, at its real size. Its rim is open. */
export function hoursVase(b: Builder, m: Materials): void {
  const metres = (outline: Outline): Outline => outline.map(([r, y]) => [r * UNIT, y * UNIT]);
  block(b, m.jasper, 0, 13, 144, 142, UNIT);
  block(b, m.jasper, 13, 20, 141, 136, UNIT);
  block(b, m.hoursPlinth, 20, 84, 135, 133, UNIT);
  block(b, m.jasper, 84, 90, 136, 134, UNIT);
  block(b, m.jasper, 90, 104, 128, 126, UNIT);
  b.turned(metres(HOURS_FOOT), [0, 0, 0], m.hoursFoot, "wrapped", 64);
  b.turned(metres(HOURS_BODY), [0, 0, 0], m.hoursBody, "wrapped", 80);
  b.turned(metres(HOURS_TOP), [0, 0, 0], m.hoursTop, "wrapped", 72);
  b.turned(metres([[78, 832], [73, 832], ...smooth([[70, 828], [52, 803], [46, 783], [52, 762], [70, 740]], 16), [0, 700]]),
    [0, 0, 0], m.jasper, "metres", 48);

  mask ??= sculpt(SATYR, 2, 4);
  for (const side of [0, Math.PI]) {
    const place = new Matrix4().makeRotationY(side).scale(new Vector3(UNIT, UNIT, UNIT));
    b.add(mask.clone(), m.biscuit, place);
    // Two stems rise from the satyr's hair and lean out to a bar that joins them.
    for (const z of [-17, 17])
      b.add(strap([[152, 700, 9], [134, 728, 8.5], [127, 757, 8], [138, 784, 8], [162, 797, 8], [187, 797, 7.5]], 1)
        .translate(0, 0, z), m.biscuit, place);
    b.add(sculpt([[[187, 797, -18, 7.5], [187, 797, 18, 7.5]]], 2, 2), m.biscuit, place);
  }
}
