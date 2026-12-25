/** Where the camera stands, relative to the point it looks at. Kept apart from Three.js. */
export interface Look {
  /** Degrees around the room. Positive is to the right, looking left. */
  turn: number;
  /** Degrees above the horizontal. */
  tilt: number;
  /** Metres. */
  distance: number;
}

/** The point the camera looks at, in metres: across, up, and towards the viewer. */
export const TARGET = [0, 1.2, -1.3] as const;
export const HOME: Readonly<Look> = { turn: 21, tilt: 4, distance: 4.6 };
export const RANGE = { turn: [-22, 40], tilt: [-6, 20], distance: [1.9, 4.6] } as const;
