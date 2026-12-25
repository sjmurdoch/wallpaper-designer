import { parse } from "smol-toml";
import { HOME, RANGE, type Look } from "./room/look";
import { FORMAT } from "./specification";
import { DEFAULTS, clamp, sanitize, type Design } from "./state";

export interface Loaded {
  design: Design;
  look: Look;
  /** The image it was made for, as far as the file says. */
  image: { name?: string; width?: number; height?: number };
  /** Names of settings that were not understood, or were out of range. */
  problems: string[];
}

/** A reason the whole file cannot be used, worded for the person. */
export class SpecificationError extends Error {}

type Table = Record<string, unknown>;

/** Every setting that is read back, by its name in the file. */
const SETTINGS: Record<string, keyof Design> = {
  "crop.left": "cropLeft", "crop.right": "cropRight", "crop.top": "cropTop",
  "crop.bottom": "cropBottom",
  "tiling.id": "tiling", "tiling.offset": "steps", "tiling.cell_proportion": "proportion",
  "size.pixels": "size",
  "transform.image_use": "mode", "transform.past_edge": "edge", "transform.zoom": "zoom",
  "transform.rotate": "rotation", "transform.move_across": "x", "transform.move_down": "y",
  "transform.stretch": "stretch", "transform.slant_across": "skewX",
  "transform.slant_down": "skewY", "transform.flip_across": "flipX",
  "transform.flip_down": "flipY",
  "colour.hue": "hue", "colour.saturation": "saturation", "colour.brightness": "brightness",
  "colour.contrast": "contrast", "colour.background": "background",
  "colour.transparent": "transparent",
};

/** Written to help the reader of the file, and worked out afresh by the app. */
const INFORMATION = new Set([
  "format", "revision", "image.name", "image.width", "image.height",
  "tiling.name", "tiling.symmetry_group", "size.centimetres", "room.view.target",
]);

/** Read a file written by `specification`, perhaps edited by hand since. */
export function readSpecification(text: string): Loaded {
  let data: Table;
  try {
    data = parse(text);
  } catch (error) {
    const line = (error as { line?: number }).line;
    throw new SpecificationError(`It is not valid TOML${line ? `, at line ${line}` : ""}.`);
  }
  if (typeof data.format !== "number") throw new SpecificationError("It is not a wallpaper specification.");
  if (data.format !== FORMAT)
    throw new SpecificationError(`It uses format ${data.format}, and this version of the app reads format ${FORMAT}.`);

  const values = flatten(data);
  const problems: string[] = [];
  const raw: Table = {};
  const look: Look = { ...HOME };
  for (const [name, value] of values) {
    const key = Object.hasOwn(SETTINGS, name) ? SETTINGS[name] : undefined;
    const angle = name.replace(/^room\.view\./, "") as keyof Look;
    if (key) raw[key] = key === "steps" && typeof value === "number" ? stepsFrom(value) : value;
    else if (name !== angle && Object.hasOwn(RANGE, angle)) {
      if (typeof value === "number" && Number.isFinite(value)) look[angle] = clamp(value, RANGE[angle]);
      if (look[angle] !== value) problems.push(name);
    } else if (!INFORMATION.has(name)) problems.push(name);
  }

  const design = sanitize({ ...DEFAULTS, ...raw });
  for (const [name, key] of Object.entries(SETTINGS))
    if (key in raw && !same(design[key], raw[key])) problems.push(name);

  const name = values.get("image.name");
  const size = (side: string) => {
    const value = values.get(side);
    return typeof value === "number" ? value : undefined;
  };
  return {
    design, look, problems,
    image: {
      name: typeof name === "string" ? name : undefined,
      width: size("image.width"), height: size("image.height"),
    },
  };
}

/** An offset is 1 / steps, written to six places. Anything else is left for checking. */
function stepsFrom(offset: number): number {
  const steps = 1 / offset;
  return Math.abs(steps - Math.round(steps)) < 1e-4 ? Math.round(steps) : steps;
}

/** Crops lose a little precision when they are trimmed, which is not worth reporting. */
const same = (a: unknown, b: unknown) =>
  a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-9);

/** All values by dotted name. Lists count as values. */
function flatten(table: Table, prefix = "", into = new Map<string, unknown>()): Map<string, unknown> {
  for (const [key, value] of Object.entries(table)) {
    const plain = typeof value === "object" && value !== null
      && !Array.isArray(value) && !(value instanceof Date);
    if (plain) flatten(value as Table, `${prefix}${key}.`, into);
    else into.set(prefix + key, value);
  }
  return into;
}
