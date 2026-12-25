import type { ColorSettings } from "./color";
import { MIN_REMAINING, NO_CROP, SIDES, trim, type Crop } from "./crop";
import { TILINGS } from "./tilings";

export interface Design extends ColorSettings, Crop {
  tiling: string;
  /** Drop or brick shift, as 1/steps. */
  steps: number;
  /** Stretches the cell relative to the image's own proportions. */
  proportion: number;
  mode: "fill" | "stamp";
  /** What to paint where the image does not reach. */
  edge: "mirror" | "repeat" | "none";
  zoom: number;
  rotation: number;
  /** Offsets as a fraction of the domain's size. */
  x: number;
  y: number;
  stretch: number;
  skewX: number;
  skewY: number;
  flipX: boolean;
  flipY: boolean;
  background: string;
  transparent: boolean;
  /** Width of one copy, in pixels. */
  size: number;
}

export const DEFAULTS: Readonly<Design> = {
  tiling: "pmm", steps: 2, proportion: 1, mode: "fill", edge: "mirror",
  zoom: 1, rotation: 0, x: 0, y: 0, stretch: 1, skewX: 0, skewY: 0,
  flipX: false, flipY: false,
  hue: 0, saturation: 1, brightness: 1, contrast: 1,
  background: "#12363f", transparent: false, size: 180,
  ...NO_CROP,
};

/** Limits shared by the sliders, saved settings and the randomiser. */
export const LIMITS = {
  steps: [2, 4], proportion: [0.4, 2.5], zoom: [0.2, 5], rotation: [-180, 180],
  x: [-1, 1], y: [-1, 1], stretch: [0.4, 2.5], skewX: [-50, 50], skewY: [-50, 50],
  hue: [-180, 180], saturation: [0, 2.5], brightness: [0.3, 2], contrast: [0.3, 2],
  size: [40, 600],
  cropLeft: [0, 1 - MIN_REMAINING], cropRight: [0, 1 - MIN_REMAINING],
  cropTop: [0, 1 - MIN_REMAINING], cropBottom: [0, 1 - MIN_REMAINING],
} as const satisfies Partial<Record<keyof Design, readonly [number, number]>>;

export type NumericKey = keyof typeof LIMITS;

export const clamp = (value: number, [low, high]: readonly [number, number]): number =>
  Math.min(high, Math.max(low, value));

/** Build a valid design from untrusted saved data, using defaults for bad fields. */
export function sanitize(input: unknown): Design {
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const design: Design = { ...DEFAULTS };
  for (const key of Object.keys(LIMITS) as NumericKey[]) {
    const value = raw[key];
    if (typeof value === "number" && Number.isFinite(value)) design[key] = clamp(value, LIMITS[key]);
  }
  design.steps = Math.round(design.steps);
  // Opposite trims are valid alone but can still overlap.
  for (const side of SIDES) Object.assign(design, trim(design, side, design[side]));
  for (const key of ["flipX", "flipY", "transparent"] as const)
    if (typeof raw[key] === "boolean") design[key] = raw[key];
  if (TILINGS.some((t) => t.id === raw.tiling)) design.tiling = raw.tiling as string;
  if (raw.mode === "fill" || raw.mode === "stamp") design.mode = raw.mode;
  if (raw.edge === "mirror" || raw.edge === "repeat" || raw.edge === "none") design.edge = raw.edge;
  if (typeof raw.background === "string" && /^#[0-9a-f]{6}$/i.test(raw.background))
    design.background = raw.background;
  return design;
}

/** A new tiling and image placement. Colour, crop, size and mode are left alone. */
export function randomize(design: Design, random: () => number = Math.random): Design {
  const between = (low: number, high: number) => low + random() * (high - low);
  const others = TILINGS.filter((t) => t.id !== design.tiling);
  return {
    ...design,
    tiling: others[Math.floor(random() * others.length)].id,
    steps: 2 + Math.floor(random() * 3),
    zoom: design.mode === "fill" ? between(1, 2.4) : between(0.6, 1.3),
    rotation: Math.round(between(-180, 180)),
    x: design.mode === "fill" ? between(-0.5, 0.5) : 0,
    y: design.mode === "fill" ? between(-0.5, 0.5) : 0,
    flipX: random() < 0.5,
    flipY: random() < 0.5,
  };
}

/** Undo and redo over immutable snapshots. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(private present: T, private readonly limit = 100) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  commit(next: T): void {
    if (JSON.stringify(next) === JSON.stringify(this.present)) return;
    this.past.push(this.present);
    if (this.past.length > this.limit) this.past.shift();
    this.present = next;
    this.future = [];
  }

  undo(): T {
    const previous = this.past.pop();
    if (previous !== undefined) {
      this.future.push(this.present);
      this.present = previous;
    }
    return this.present;
  }

  redo(): T {
    const next = this.future.pop();
    if (next !== undefined) {
      this.past.push(this.present);
      this.present = next;
    }
    return this.present;
  }
}
