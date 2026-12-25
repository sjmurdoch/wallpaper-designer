import type { MeshStandardMaterial, Texture } from "three";
import { CARPET } from "./carpet";
import type { Pictures } from "./pictures";
import { createMaterials, type Materials } from "./furniture";
import {
  bodyRelief, footRelief, jasperPot, plinthRelief, topRelief, type Relief,
} from "./relief";
import {
  hoursBodyRelief, hoursFootRelief, hoursPlinthRelief, hoursTopRelief,
} from "./hours-relief";
import * as surfaces from "./surfaces";

type Finish = Partial<Pick<
  MeshStandardMaterial, "map" | "bumpMap" | "roughnessMap" | "emissiveMap"
  | "bumpScale" | "roughness" | "metalness" | "emissiveIntensity"
>>;

/** Repeat a texture that covers PATCH metres. */
function laid(texture: Texture, metres = surfaces.PATCH): Texture {
  texture.repeat.set(1 / metres, 1 / metres);
  return texture;
}

/** Give a material maps, which take over from its plain colour, roughness and glow. */
function dress(material: MeshStandardMaterial, finish: Finish): void {
  if (finish.map) material.color.set("#fff");
  if (finish.emissiveMap) material.emissive.set("#fff");
  if (finish.roughnessMap) material.roughness = 1;
  Object.assign(material, finish);
}

/**
 * The room's materials as a photo shows them: true light levels, and surfaces
 * with their own texture, wear and relief. Relief is in metres.
 */
export function createPhotoMaterials(pictures: Pictures): Materials {
  const m = createMaterials(pictures, true);
  const { bumps, wear, mottled } = surfaces;

  const jasper = ({ map, height }: Relief, depth: number) => {
    const material = m.jasper.clone();
    dress(material, { map, bumpMap: height, bumpScale: depth });
    return material;
  };
  m.pot = jasper(jasperPot(), 0.0025);
  m.vaseBody = jasper(bodyRelief(), 0.0036);
  m.vaseTop = jasper(topRelief(), 0.0026);
  m.vaseFoot = jasper(footRelief(), 0.0018);
  m.vasePlinth = jasper(plinthRelief(), 0.0015);
  m.hoursBody = jasper(hoursBodyRelief(), 0.0024);
  m.hoursTop = jasper(hoursTopRelief(), 0.0016);
  m.hoursFoot = jasper(hoursFootRelief(), 0.0012);
  m.hoursPlinth = jasper(hoursPlinthRelief(), 0.0012);

  const oak = surfaces.oak("#76502e", "#2e1a0a", "#b98b57", 1);
  const darkOak = surfaces.oak("#452b18", "#170c04", "#7a5432", 2);
  dress(m.oak, { map: oak.map, bumpMap: oak.height, bumpScale: 0.0006, roughnessMap: laid(wear(0.35, 0.62, 5, 101)) });
  dress(m.darkOak, { map: darkOak.map, bumpMap: darkOak.height, bumpScale: 0.0006, roughnessMap: laid(wear(0.3, 0.6, 5, 102)) });
  dress(m.floor, { bumpMap: m.floor.map, bumpScale: 0.003, roughnessMap: wear(0.26, 0.5, 6, 103) });
  dress(m.ebonised, { roughnessMap: laid(wear(0.22, 0.5, 8, 104)) });

  // Brush strokes in the paint, and the marks of the plasterer's float.
  dress(m.paint, {
    map: laid(mottled("#4b685d", "#425d53", 0.4, [24, 3], 105)),
    bumpMap: laid(bumps([96, 4], 3, 106)), bumpScale: 0.00025,
    roughnessMap: laid(wear(0.44, 0.58, [24, 4], 107)),
  });
  dress(m.plaster, {
    map: laid(mottled("#e8dec9", "#d8ccb2", 0.5, 3, 108), 1.7),
    bumpMap: laid(bumps(6, 5, 109), 0.9), bumpScale: 0.008,
  });

  const pile = bumps(128, 2, 110);
  pile.repeat.set(CARPET.width / surfaces.PATCH, CARPET.depth / surfaces.PATCH);
  dress(m.rug, { bumpMap: pile, bumpScale: 0.004 });
  dress(m.rush, { bumpMap: m.rush.map, bumpScale: 0.006 });
  dress(m.velvet, { bumpMap: m.velvet.map, bumpScale: 0.002 });
  dress(m.curtain, { bumpMap: m.curtain.map, bumpScale: 0.002 });

  // Bright sun falls here, so the glaze must not be too white, or the drawing is lost.
  m.tiles.color.set("#c2c2c2");
  dress(m.tiles, { bumpMap: surfaces.glaze(), bumpScale: 0.0015, roughness: 0.27 });
  dress(m.china, { map: laid(mottled("#35588a", "#28456f", 0.7, 10, 111)) });
  dress(m.brass, {
    map: laid(mottled("#c08f3f", "#8f6428", 0.55, 12, 112)),
    roughnessMap: laid(wear(0.16, 0.42, 10, 113)),
  });
  dress(m.iron, { bumpMap: laid(bumps(64, 3, 114)), bumpScale: 0.0015, roughnessMap: laid(wear(0.45, 0.8, 10, 115)) });
  dress(m.soot, { map: laid(mottled("#0c0a09", "#2a2420", 0.8, 5, 116)), bumpMap: laid(bumps(24, 4, 117)), bumpScale: 0.004 });
  dress(m.lead, { roughnessMap: laid(wear(0.4, 0.75, 16, 118)) });

  const leaf = surfaces.leaf();
  dress(m.leaf, { map: leaf.map, bumpMap: leaf.height, bumpScale: 0.0012, roughness: 0.42 });
  // The weave of the canvas, under varnish.
  const canvas = bumps(128, 2, 119);
  dress(m.picture, { bumpMap: canvas, bumpScale: 0.0008, roughness: 0.32 });

  m.dial = m.cream.clone();
  m.letter = m.cream.clone();
  m.pages = m.cream.clone();
  dress(m.dial, { map: surfaces.dial(), roughness: 0.25 });
  dress(m.letter, { map: surfaces.letter(), roughness: 0.9 });
  dress(m.pages, { map: laid(surfaces.pages(), 0.12), roughness: 0.95 });

  m.globe = m.shade.clone();
  dress(m.globe, { emissiveMap: surfaces.opal(), emissiveIntensity: 1.6 });
  dress(m.coals, { emissiveMap: surfaces.embers(), emissiveIntensity: 0.9 });
  dress(m.flame, { emissiveMap: surfaces.fire(), emissiveIntensity: 0.6 });
  return m;
}
