/** How much to trim from each side, as fractions of the image. */
export interface Crop {
  cropLeft: number;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
}

export type Side = keyof Crop;

export const NO_CROP: Readonly<Crop> = { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 };
export const SIDES = Object.keys(NO_CROP) as Side[];

/** The part that must remain in each direction. */
export const MIN_REMAINING = 0.05;

const OPPOSITE: Record<Side, Side> = {
  cropLeft: "cropRight", cropRight: "cropLeft", cropTop: "cropBottom", cropBottom: "cropTop",
};

export const isCropped = (crop: Crop): boolean => SIDES.some((side) => crop[side] > 0);

export const pickCrop = ({ cropLeft, cropRight, cropTop, cropBottom }: Crop): Crop => ({
  cropLeft, cropRight, cropTop, cropBottom,
});

/** Set one trim, stopping before it meets the opposite side. */
export function trim(crop: Crop, side: Side, value: number): Crop {
  const most = 1 - MIN_REMAINING - crop[OPPOSITE[side]];
  return { ...pickCrop(crop), [side]: Math.max(0, Math.min(most, value)) };
}

/**
 * Drag a crop by an offset in image fractions. With no sides the whole crop
 * moves, keeping its size and staying inside the image.
 */
export function dragCrop(crop: Crop, sides: readonly Side[], dx: number, dy: number): Crop {
  if (sides.length === 0) {
    const x = Math.max(-crop.cropLeft, Math.min(crop.cropRight, dx));
    const y = Math.max(-crop.cropTop, Math.min(crop.cropBottom, dy));
    return {
      cropLeft: crop.cropLeft + x, cropRight: crop.cropRight - x,
      cropTop: crop.cropTop + y, cropBottom: crop.cropBottom - y,
    };
  }
  const change: Crop = { cropLeft: dx, cropRight: -dx, cropTop: dy, cropBottom: -dy };
  return sides.reduce((c, side) => trim(c, side, crop[side] + change[side]), pickCrop(crop));
}

/** Which sides a point is close enough to grab, or null if it is outside the crop. */
export function grab(
  crop: Crop, x: number, y: number, reachX: number, reachY: number,
): Side[] | null {
  const left = x - crop.cropLeft;
  const right = 1 - crop.cropRight - x;
  const top = y - crop.cropTop;
  const bottom = 1 - crop.cropBottom - y;
  if (Math.min(left, right) < -reachX || Math.min(top, bottom) < -reachY) return null;
  const sides: Side[] = [];
  if (Math.min(left, right) < reachX) sides.push(left < right ? "cropLeft" : "cropRight");
  if (Math.min(top, bottom) < reachY) sides.push(top < bottom ? "cropTop" : "cropBottom");
  return sides;
}
