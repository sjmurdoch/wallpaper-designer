import { TARGET, type Look } from "./room/look";
import { toCentimetres } from "./room/scale";
import type { Design } from "./state";
import { findTiling } from "./tilings";

/** Raised if the meaning of a setting ever changes. */
export const FORMAT = 1;

export interface Subject {
  design: Design;
  image: { name: string; width: number; height: number };
  look: Look;
  revision: string;
}

/** A whole number, written without a decimal point. */
class Whole {
  constructor(readonly value: number) {}
}

type Value = string | number | boolean | Whole | readonly number[];

/** Everything needed to make the design again from the same image, as TOML. */
export function specification({ design, image, look, revision }: Subject): string {
  const tiling = findTiling(design.tiling);
  const fill = design.mode === "fill";
  const tables: [name: string, note: string, values: Record<string, Value | undefined>][] = [
    ["image", "The image itself is not included.", {
      name: image.name, width: new Whole(image.width), height: new Whole(image.height),
    }],
    ["crop", "Trimmed from each side, as fractions of the image.", {
      left: design.cropLeft, right: design.cropRight, top: design.cropTop, bottom: design.cropBottom,
    }],
    ["tiling", "The name and symmetry group follow from the id.", {
      id: tiling.id, name: tiling.name, symmetry_group: tiling.symbol,
      // Settings that this tiling does not use are left out.
      offset: tiling.hasOffset ? 1 / design.steps : undefined,
      cell_proportion: tiling.freeAspect ? design.proportion : undefined,
    }],
    ["size", "Width of one copy, on screen and in the room. Only the pixels are used on loading.", {
      pixels: design.size, centimetres: toCentimetres(design.size),
    }],
    ["transform", "Angles are in degrees. Moves are fractions of a cell.", {
      image_use: design.mode, past_edge: fill ? design.edge : undefined,
      zoom: design.zoom, rotate: design.rotation, move_across: design.x, move_down: design.y,
      stretch: design.stretch, slant_across: design.skewX, slant_down: design.skewY,
      flip_across: design.flipX, flip_down: design.flipY,
    }],
    ["colour", "Hue is in degrees. The rest are multiples of the original.", {
      hue: design.hue, saturation: design.saturation, brightness: design.brightness,
      contrast: design.contrast, background: design.background,
      transparent: design.transparent,
    }],
    ["room.view", "Camera angles in degrees and lengths in metres, around the point looked at.", {
      turn: look.turn, tilt: look.tilt, distance: look.distance, target: TARGET,
    }],
  ];
  const lines = [
    "# Wallpaper designer specification",
    `format = ${FORMAT}`,
    `revision = ${toml(revision)}`,
  ];
  for (const [name, note, values] of tables) {
    lines.push("", `[${name}]`);
    if (note) lines.push(`# ${note}`);
    for (const [key, value] of Object.entries(values))
      if (value !== undefined) lines.push(`${key} = ${toml(value)}`);
  }
  return `${lines.join("\n")}\n`;
}

function toml(value: Value): string {
  if (value instanceof Whole) return String(Math.round(value.value));
  if (typeof value === "string") return quoted(value);
  if (typeof value === "number") return decimal(value);
  if (typeof value === "boolean") return String(value);
  return `[${value.map(decimal).join(", ")}]`;
}

/** Always with a decimal point, so that a setting never changes type between files. */
function decimal(value: number): string {
  const text = value.toFixed(6).replace(/0+$/, "").replace(/\.$/, ".0");
  return text === "-0.0" ? "0.0" : text;
}

/** JSON strings are valid TOML, apart from the delete character and broken surrogates. */
function quoted(text: string): string {
  return JSON.stringify(text.replace(/[\ud800-\udfff]/gu, "\ufffd")).replace(/\x7f/g, "\\u007f");
}
