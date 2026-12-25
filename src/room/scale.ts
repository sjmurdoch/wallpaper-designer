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

/**
 * Exposure for a photo, from the share of light the paper reflects. Pale paper
 * lights up the whole room, so it needs less, as a photographer would find.
 */
export const exposureFor = (reflected: number): number => 2.8 / (1 + reflected);

/** The share of light that an area of RGBA pixels reflects, from 0 to 1. */
export function reflectance(pixels: ArrayLike<number>): number {
  const linear = (value: number) => (value / 255) ** 2.2;
  let total = 0;
  for (let i = 0; i < pixels.length; i += 4)
    total += 0.2126 * linear(pixels[i]) + 0.7152 * linear(pixels[i + 1]) + 0.0722 * linear(pixels[i + 2]);
  return total / (pixels.length / 4);
}

/**
 * A tiled fire surround made of whole tiles, given the height that it fills. Sizes are in
 * metres. `half` and `high` are the opening, and `inner` is half the width of the tiling.
 */
export function tiledSurround(height: number) {
  const [rows, above, beside, across] = [6, 2, 2, 3];
  const tile = height / rows;
  const columns = across + 2 * beside;
  return {
    tile, rows, columns, half: (across / 2) * tile, high: (rows - above) * tile, inner: (columns / 2) * tile,
  };
}
