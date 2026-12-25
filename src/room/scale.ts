/** Real size of one preview pixel, so the default 180 px copy is 27 cm wide. */
export const METRES_PER_PIXEL = 0.0015;

const PIXELS_PER_METRE = 1300;
const MAX_TEXTURE = 2048;

export const toCentimetres = (pixels: number): number => pixels * METRES_PER_PIXEL * 100;

/** Tile pixels per tiling unit: sharp up close, but never a huge texture. */
export function textureUnit(
  layout: { width: number; height: number }, metresPerUnit: number,
): number {
  return Math.min(
    metresPerUnit * PIXELS_PER_METRE,
    MAX_TEXTURE / Math.max(layout.width, layout.height),
  );
}

/** Texture repeat and offset that put a tile centre at the point (u, v), in metres. */
export function tileMapping(
  width: number, height: number, centre: { u: number; v: number },
): { repeat: [number, number]; offset: [number, number] } {
  return {
    repeat: [1 / width, 1 / height],
    offset: [0.5 - centre.u / width, 0.5 - centre.v / height],
  };
}
