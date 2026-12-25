export interface ColorSettings {
  /** Degrees. */
  hue: number;
  /** Multipliers, where 1 leaves the image unchanged. */
  saturation: number;
  brightness: number;
  contrast: number;
}

/** Rows of a 3x4 matrix acting on [r, g, b, 1], with channels from 0 to 255. */
export type ColorMatrix = number[];

const LUMA = [0.213, 0.715, 0.072];

export const isNeutral = (c: ColorSettings): boolean =>
  c.hue === 0 && c.saturation === 1 && c.brightness === 1 && c.contrast === 1;

/** Hue, then saturation, brightness and contrast, as the CSS filters define them. */
export function colorMatrix(c: ColorSettings): ColorMatrix {
  const cos = Math.cos((c.hue * Math.PI) / 180);
  const sin = Math.sin((c.hue * Math.PI) / 180);
  const [r, g, b] = LUMA;
  const hue = [
    r + cos * (1 - r) - sin * r, g - cos * g - sin * g, b - cos * b + sin * (1 - b),
    r - cos * r + sin * 0.143, g + cos * (1 - g) + sin * 0.14, b - cos * b - sin * 0.283,
    r - cos * r - sin * (1 - r), g - cos * g + sin * g, b + cos * (1 - b) + sin * b,
  ];
  const gain = c.brightness * c.contrast;
  const lift = 127.5 * (1 - c.contrast);
  const out: number[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const grey = r * hue[col] + g * hue[3 + col] + b * hue[6 + col];
      out.push(gain * (grey + c.saturation * (hue[row * 3 + col] - grey)));
    }
    out.push(lift);
  }
  return out;
}

/** Recolour RGBA pixels in place. Alpha is unchanged. */
export function recolor(data: Uint8ClampedArray, m: ColorMatrix): void {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    data[i] = m[0] * r + m[1] * g + m[2] * b + m[3];
    data[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
    data[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
  }
}
