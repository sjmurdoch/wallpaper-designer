import {
  CircleGeometry, DoubleSide, LatheGeometry, Matrix4, MeshStandardMaterial, PlaneGeometry, SplineCurve, Vector2,
  type Material, type Texture,
} from "three";
import { smooth, type Builder } from "./build";
import * as textures from "./textures";

/** Set `photo` for true light levels, which path tracing needs. */
export function createMaterials(photo = false) {
  const standard = (options: ConstructorParameters<typeof MeshStandardMaterial>[0]) =>
    new MeshStandardMaterial({ roughness: 0.7, ...options });
  const glowing = (color: string, strength: number, options = {}) => {
    const material = standard({
      color: "#000", emissive: color, emissiveIntensity: strength, ...options,
    });
    material.userData.glows = true;
    return material;
  };
  const halfMetre = (texture: Texture) => {
    texture.repeat.set(2, 2);
    return texture;
  };
  const lit = (preview: number, real: number) => (photo ? real : preview);
  const plain = {
    paint: standard({ color: "#48645a", roughness: 0.5 }),
    plaster: standard({ color: "#e6dcc6", roughness: 0.95 }),
    oak: standard({ map: textures.wood("#76502e", "#2e1a0a", "#b98b57", 1), roughness: 0.55 }),
    darkOak: standard({ map: textures.wood("#452b18", "#170c04", "#7a5432", 2), roughness: 0.5 }),
    ebonised: standard({ color: "#17120f", roughness: 0.35 }),
    floor: standard({ map: textures.floorboards(), roughness: 0.5 }),
    rug: standard({ map: textures.rug(), roughness: 1 }),
    tiles: standard({ map: textures.tiles(), roughness: 0.2 }),
    rush: standard({ map: textures.rush(), roughness: 0.9 }),
    velvet: standard({ map: halfMetre(textures.cloth("#7c3323", "#d08a5c", 4)), roughness: 0.95 }),
    curtain: standard({
      map: halfMetre(textures.cloth("#8d5a2b", "#e0b878", 6)), roughness: 0.95, side: DoubleSide,
    }),
    iron: standard({ color: "#1b1a1a", roughness: 0.55, metalness: 0.5 }),
    soot: standard({ color: "#0c0a09", roughness: 1 }),
    brass: standard({ color: "#c08f3f", roughness: 0.28, metalness: 0.95 }),
    china: standard({ color: "#35588a", roughness: 0.15 }),
    cream: standard({ color: "#ece2c8", roughness: 0.4 }),
    lead: standard({ color: "#3c3d3d", roughness: 0.6, metalness: 0.4 }),
    leaf: standard({ color: "#33552f", roughness: 0.5, side: DoubleSide }),
    picture: standard({ map: textures.landscape(), roughness: 0.6 }),
    coals: glowing("#ff2c04", lit(1, 0.32)),
    flame: glowing("#ff8a1c", lit(1.15, 0.42)),
    shade: glowing("#ffd9a0", lit(1.1, 1.5)),
    garden: glowing("#ffffff", lit(1.25, 6), { emissiveMap: textures.garden() }),
  } satisfies Record<string, MeshStandardMaterial>;
  // Things that only photos tell apart from the materials they are made of.
  return {
    ...plain, jasper: plain.china, vase: plain.china, pot: plain.china, globe: plain.shade,
    dial: plain.cream, letter: plain.cream, pages: plain.cream,
  };
}

export type Materials = ReturnType<typeof createMaterials>;

/** The Sussex chair: ebonised beech with a rush seat, sold by Morris & Co. */
export function sussexChair(b: Builder, m: Materials): void {
  const [w, d] = [0.22, 0.2];
  b.box([0.43, 0.035, 0.4], [0, 0.43, 0], m.rush);
  b.add(new PlaneGeometry(0.43, 0.4).rotateX(-Math.PI / 2).translate(0, 0.4655, 0), m.rush);
  for (const x of [-w, w]) {
    b.rod([x, 0, d], [x, 0.68, d], 0.014, m.ebonised);
    b.rod([x, 0, -d], [x, 0.45, -d], 0.014, m.ebonised);
    b.rod([x, 0.45, -d], [x * 1.04, 0.9, -d - 0.09], 0.014, m.ebonised);
    b.rod([x, 0.68, d + 0.015], [x, 0.68, -d - 0.045], 0.014, m.ebonised);
    b.ball(0.018, [x, 0.685, d + 0.01], m.ebonised);
    for (const y of [0.14, 0.27]) b.rod([x, y, d], [x, y, -d], 0.009, m.ebonised);
    for (const z of [-0.07, 0.07]) b.rod([x, 0.45, z], [x, 0.68, z], 0.007, m.ebonised);
  }
  for (const y of [0.18, 0.31]) b.rod([-w, y, d], [w, y, d], 0.009, m.ebonised);
  const lean = (y: number) => -d - (0.09 * (y - 0.45)) / 0.45;
  for (const y of [0.58, 0.71, 0.77, 0.87]) b.rod([-w, y, lean(y)], [w, y, lean(y)], 0.01, m.ebonised);
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.055;
    b.rod([x, 0.77, lean(0.77)], [x, 0.87, lean(0.87)], 0.006, m.ebonised);
    b.rod([x, 0.58, lean(0.58)], [x, 0.71, lean(0.71)], 0.006, m.ebonised);
  }
}

/** The adjustable-back armchair known as the Morris chair. */
export function morrisChair(b: Builder, m: Materials): void {
  for (const x of [-0.34, 0.34]) {
    for (const z of [-0.34, 0.34]) {
      b.box([0.055, 0.6, 0.055], [x, 0, z], m.darkOak);
      b.ball(0.03, [x, 0.03, z], m.darkOak);
    }
    b.box([0.1, 0.035, 0.92], [x, 0.6, -0.03], m.darkOak);
    b.box([0.035, 0.05, 0.66], [x, 0.16, 0], m.darkOak);
    b.box([0.035, 0.07, 0.66], [x, 0.29, 0], m.darkOak);
    for (let i = -4; i <= 4; i++) {
      const z = i * 0.065;
      b.rod([x, 0.36, z], [x, 0.6, z], 0.01, m.darkOak);
      b.ball(0.017, [x, 0.48, z], m.darkOak);
    }
  }
  for (const z of [-0.34, 0.34]) b.box([0.66, 0.08, 0.035], [0, 0.26, z], m.darkOak);
  b.cushion([0.6, 0.17, 0.7], [0, 0.31, 0.03], m.velvet);
  const lean: [number, number, number] = [-0.32, 0, 0];
  b.cushion([0.58, 0.72, 0.16], [0, 0.42, -0.26], m.velvet, lean);
  for (const x of [-0.27, 0.27]) b.box([0.045, 0.82, 0.03], [x, 0.38, -0.36], m.darkOak, lean);
  for (const x of [-0.27, 0.27]) b.ball(0.03, [x, 1.18, -0.625], m.darkOak);
}

/** A small round table on a turned pillar. */
export function table(b: Builder, m: Materials): void {
  b.turned([[0, 0.67], [0.36, 0.67], [0.38, 0.685], [0.38, 0.7], [0, 0.7]], [0, 0, 0], m.oak, "flat", 48);
  b.turned(
    [[0.05, 0.13], [0.06, 0.2], [0.028, 0.27], [0.05, 0.4], [0.028, 0.52], [0.045, 0.62], [0.12, 0.67]],
    [0, 0, 0], m.oak,
  );
  for (let i = 0; i < 3; i++)
    b.at([0, 0, 0], i * 120 + 30, () => {
      b.box([0.05, 0.05, 0.34], [0, 0.09, 0.17], m.oak, [0.3, 0, 0]);
      b.ball(0.032, [0, 0.032, 0.33], m.oak);
    });
}

/** An oak writing table: plain boards, slatted ends and pegged tenons, left on show. */
export function writingTable(b: Builder, m: Materials): void {
  const [w, d] = [0.54, 0.27];
  b.box([1.28, 0.032, 0.68], [0, 0.72, 0], m.darkOak);
  for (const x of [-w, w]) {
    for (const z of [-d, d]) b.box([0.062, 0.72, 0.062], [x, 0, z], m.darkOak);
    b.box([0.03, 0.1, 2 * d], [x, 0.61, 0], m.darkOak);
    b.box([0.034, 0.06, 2 * d], [x, 0.13, 0], m.darkOak);
    for (let i = -2; i <= 2; i++) b.box([0.014, 0.42, 0.045], [x, 0.19, i * 0.085], m.darkOak);
    // The stretcher runs through each end and is held by a peg.
    const s = Math.sign(x);
    b.box([0.09, 0.036, 0.07], [x + s * 0.045, 0.142, 0], m.darkOak);
    b.box([0.016, 0.085, 0.024], [x + s * 0.045, 0.118, 0], m.oak);
  }
  b.box([2 * w, 0.03, 0.13], [0, 0.145, 0], m.darkOak);
  b.box([2 * w, 0.12, 0.024], [0, 0.6, -d], m.darkOak);
  b.box([2 * w, 0.12, 0.024], [0, 0.6, d], m.darkOak);
  for (const x of [-0.25, 0.25]) {
    b.box([0.42, 0.09, 0.012], [x, 0.615, d + 0.016], m.darkOak);
    b.box([0.07, 0.022, 0.006], [x, 0.65, d + 0.024], m.brass);
    b.rod([x - 0.025, 0.65, d + 0.034], [x + 0.025, 0.65, d + 0.034], 0.004, m.brass);
  }
}

/** Paper on a blotter, with an inkwell and pen. */
export function writingThings(b: Builder, m: Materials): void {
  b.box([0.44, 0.005, 0.32], [0, 0, 0], m.velvet);
  b.at([0.02, 0.005, 0.01], 7, () => {
    b.box([0.2, 0.003, 0.26], [0, 0, 0], m.cream);
    b.add(new PlaneGeometry(0.2, 0.26).rotateX(-Math.PI / 2).translate(0, 0.0034, 0), m.letter);
  });
  b.turned([[0, 0], [0.034, 0], [0.036, 0.03], [0.02, 0.045], [0.022, 0.055], [0, 0.055]], [0.29, 0, -0.1], m.china);
  b.rod([0.05, 0.012, 0.09], [0.15, 0.014, -0.05], 0.004, m.ebonised);
}

export function oilLamp(b: Builder, m: Materials): void {
  const brass = (profile: [number, number][]) => b.turned(profile, [0, 0, 0], m.brass, "metres", 64);
  brass([[0.085, 0], [0.085, 0.012]]);
  brass(smooth([[0.085, 0.012], [0.075, 0.02], [0.04, 0.04], [0.02, 0.08], [0.028, 0.12], [0.07, 0.155],
    [0.082, 0.185], [0.07, 0.22], [0.04, 0.243], [0.03, 0.256], [0.034, 0.28]], 72));
  brass([[0.034, 0.28], [0, 0.28]]);
  b.turned(
    smooth([[0.05, 0.28], [0.092, 0.305], [0.115, 0.36], [0.095, 0.415], [0.058, 0.443], [0.05, 0.46]]),
    [0, 0, 0], m.globe, "wrapped", 64,
  );
  b.turned(smooth([[0.022, 0.44], [0.025, 0.475], [0.02, 0.51], [0.02, 0.56]], 24), [0, 0, 0], m.shade, "metres", 48);
}

export function books(b: Builder, m: Materials): void {
  const stack: [number, Material, number][] = [[0.035, m.paint, 8], [0.03, m.velvet, -6], [0.025, m.china, 14]];
  let y = 0;
  for (const [thick, cover, turn] of stack) {
    b.at([0, y, 0], turn, () => {
      b.box([0.15, thick, 0.21], [0, 0, 0], cover);
      b.box([0.142, thick - 0.008, 0.212], [0.006, 0.004, 0], m.pages);
    });
    y += thick;
  }
}

export function vase(b: Builder, m: Materials, scale: number): void {
  const at = (points: [number, number][]) =>
    points.map(([r, y]): [number, number] => [r * scale, y * scale]);
  if (m.vase !== m.jasper) {
    // One smooth outline, evenly spaced so that the ornament keeps its shape.
    const outline = new SplineCurve(at([
      [0.05, 0], [0.06, 0.02], [0.1, 0.12], [0.095, 0.18], [0.085, 0.21],
      [0.045, 0.25], [0.04, 0.29], [0.06, 0.32],
    ]).map((point) => new Vector2(...point)));
    b.turned(outline.getSpacedPoints(64).map(({ x, y }) => [x, y]), [0, 0, 0], m.vase, "wrapped", 64);
    b.turned(at([[0.06, 0.32], [0.05, 0.32], [0.03, 0.28], [0, 0.27]]), [0, 0, 0], m.jasper, "metres", 64);
    return;
  }
  b.turned(at([[0, 0], [0.05, 0], [0.06, 0.02], [0.1, 0.12], [0.095, 0.18]]), [0, 0, 0], m.china);
  b.turned(at([[0.095, 0.18], [0.085, 0.21]]), [0, 0, 0], m.cream);
  b.turned(at([[0.085, 0.21], [0.045, 0.25], [0.04, 0.29], [0.06, 0.32], [0.05, 0.32], [0.03, 0.28]]),
    [0, 0, 0], m.china);
}

export function candlestick(b: Builder, m: Materials): void {
  const brass = (profile: [number, number][]) => b.turned(profile, [0, 0, 0], m.brass, "metres", 48);
  brass([[0.055, 0], [0.055, 0.008]]);
  brass(smooth([[0.055, 0.008], [0.048, 0.014], [0.02, 0.03], [0.012, 0.06], [0.022, 0.09], [0.012, 0.13],
    [0.014, 0.195], [0.03, 0.213]], 64));
  brass([[0.03, 0.213], [0.03, 0.216], [0, 0.216]]);
  b.turned([[0.011, 0.21], [0.011, 0.368]], [0, 0, 0], m.cream, "metres", 32);
  b.turned(smooth([[0.011, 0.368], [0.008, 0.372], [0, 0.373]], 8), [0, 0, 0], m.cream, "metres", 32);
  b.rod([0, 0.372, 0], [0.001, 0.381, 0], 0.0012, m.soot);
}

export function mantelClock(b: Builder, m: Materials): void {
  b.box([0.26, 0.03, 0.13], [0, 0, 0], m.ebonised);
  b.box([0.2, 0.24, 0.1], [0, 0.03, 0], m.ebonised);
  b.box([0.25, 0.025, 0.13], [0, 0.27, 0], m.ebonised);
  b.box([0.14, 0.05, 0.09], [0, 0.295, 0], m.ebonised);
  b.rod([0, 0.16, 0.045], [0, 0.16, 0.056], 0.078, m.brass);
  b.rod([0, 0.16, 0.05], [0, 0.16, 0.059], 0.068, m.cream);
  b.add(new CircleGeometry(0.068, 48).translate(0, 0.16, 0.0594), m.dial);
  b.rod([0, 0.16, 0.062], [0.026, 0.195, 0.062], 0.003, m.ebonised);
  b.rod([0, 0.16, 0.062], [-0.012, 0.214, 0.062], 0.0025, m.ebonised);
}

/** A tongue of flame: full near the base, drawn out to a wandering tip. */
export function flame(b: Builder, m: Materials, height: number, seed: number): void {
  const profile = [[0.004, 0], [0.7, 0.08], [1, 0.2], [0.86, 0.36], [0.55, 0.56], [0.27, 0.76], [0.09, 0.92], [0, 1]];
  const shape = new LatheGeometry(
    new SplineCurve(profile.map(([r, y]) => new Vector2(r * height * 0.2, y * height))).getPoints(20), 16,
  );
  const { position } = shape.attributes;
  for (let i = 0; i < position.count; i++) {
    const t = position.getY(i) / height;
    position.setX(i, position.getX(i) + Math.sin(t * 5 + seed) * 0.13 * height * t);
    position.setZ(i, position.getZ(i) * 0.6 + Math.cos(t * 4 + seed * 2) * 0.05 * height * t);
  }
  shape.computeVertexNormals();
  b.add(shape, m.flame);
}

/** An aspidistra in a blue pot on an oak stand. */
export function plant(b: Builder, m: Materials): void {
  b.box([0.34, 0.03, 0.34], [0, 0.6, 0], m.darkOak);
  for (const x of [-0.13, 0.13])
    for (const z of [-0.13, 0.13]) b.box([0.032, 0.6, 0.032], [x, 0, z], m.darkOak);
  b.box([0.26, 0.022, 0.26], [0, 0.18, 0], m.darkOak);
  b.turned(
    smooth([[0.08, 0.63], [0.105, 0.65], [0.147, 0.74], [0.15, 0.8], [0.146, 0.84], [0.16, 0.87]]),
    [0, 0, 0], m.pot, "wrapped", 64,
  );
  b.turned([[0.16, 0.87], [0.145, 0.87], [0.13, 0.82]], [0, 0, 0], m.jasper, "metres", 64);
  b.turned([[0.13, 0.82], [0, 0.82]], [0, 0, 0], m.pot === m.jasper ? m.jasper : m.soot);
  const random = textures.seeded(17);
  for (let i = 0; i < 30; i++) {
    const length = 0.4 + random() * 0.32;
    const width = 0.075 + random() * 0.035;
    const reach = 0.25 + random() * 0.75;
    const blade = new PlaneGeometry(1, 1, 4, 14);
    const { position } = blade.attributes;
    for (let k = 0; k < position.count; k++) {
      const across = position.getX(k) * 2;
      const t = position.getY(k) + 0.5;
      // A thin stem that widens into the blade, arching over as it rises.
      const spread = 0.05 + 0.95 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.22) / 0.78))) ** 0.8;
      const bend = reach * t * t;
      position.setXYZ(
        k,
        (across * width * spread) / 2,
        length * (t - 0.42 * reach * t * t * t),
        length * bend * 0.75 + Math.abs(across) * 0.012 * spread,
      );
    }
    blade.computeVertexNormals();
    const turn = new Matrix4()
      .makeRotationY(i * 2.4 + random() * 0.5)
      .setPosition((random() - 0.5) * 0.09, 0.82, (random() - 0.5) * 0.09);
    b.add(blade, m.leaf, turn);
  }
}

/** A gathered curtain hanging in the plane x = 0, running along z. */
export function curtain(b: Builder, m: Materials, width: number, height: number): void {
  const cloth = new PlaneGeometry(width, height, 72, 6);
  const { position, uv } = cloth.attributes;
  for (let i = 0; i < position.count; i++) {
    const across = position.getX(i);
    const up = position.getY(i) + height / 2;
    const depth = 0.028 + 0.014 * (1 - up / height);
    // The gathers take up twice the width in cloth.
    uv.setXY(i, across * 2, up);
    position.setXYZ(i, Math.sin((across / width) * 44) * depth, up, across);
  }
  cloth.computeVertexNormals();
  b.add(cloth, m.curtain);
}
