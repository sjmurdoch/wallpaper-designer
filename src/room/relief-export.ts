import type { BufferGeometry, Material } from "three";

type Vector = [number, number, number];

/**
 * How many metres one unit of texture coordinates covers, each way, averaged over the
 * surfaces that use a material.
 */
export function metresPerUnit(
  geometries: readonly BufferGeometry[], material?: Material,
): { u: number; v: number } {
  let [u, v, total] = [0, 0, 0];
  for (const geometry of geometries) {
    const { position, uv } = geometry.attributes;
    const { index } = geometry;
    // Meshes with several materials list them in the same order as their groups.
    const materials = geometry.userData.materials as Material[] | undefined;
    const groups = materials
      ? geometry.groups.filter((g) => materials[g.materialIndex ?? 0] === material)
      : [{ start: 0, count: index ? index.count : position.count }];
    for (const { start, count } of groups)
      for (let i = start; i < start + count; i += 3) {
        const [a, b, c] = [i, i + 1, i + 2].map((n) => (index ? index.getX(n) : n));
        const side = (n: number): Vector => [
          position.getX(n) - position.getX(a), position.getY(n) - position.getY(a), position.getZ(n) - position.getZ(a),
        ];
        const [p, q] = [side(b), side(c)];
        const [pu, pv] = [uv.getX(b) - uv.getX(a), uv.getY(b) - uv.getY(a)];
        const [qu, qv] = [uv.getX(c) - uv.getX(a), uv.getY(c) - uv.getY(a)];
        const det = pu * qv - qu * pv;
        const area = Math.hypot(p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]);
        if (Math.abs(det) < 1e-12 || !area) continue;
        const length = (f: number, g: number) => Math.hypot(...p.map((x, k) => (x * f - q[k] * g) / det));
        u += area * length(qv, pv);
        v += area * length(qu, pu);
        total += area;
      }
  }
  return total ? { u: u / total, v: v / total } : { u: 1, v: 1 };
}

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/**
 * Replace the heights in some RGBA pixels, whose edges meet, by directions. `across` and
 * `up` turn a difference in height between neighbours into a slope.
 */
export function slopes(
  pixels: Uint8ClampedArray, width: number, height: number,
  { across, up, linear }: { across: number; up: number; linear: boolean },
): void {
  const heights = Float32Array.from({ length: width * height }, (_, i) => {
    const value = pixels[i * 4] / 255;
    return linear ? value : toLinear(value);
  });
  for (let y = 0; y < height; y++) {
    const above = ((y + height - 1) % height) * width;
    const below = ((y + 1) % height) * width;
    for (let x = 0; x < width; x++) {
      const row = y * width;
      const dx = ((heights[row + ((x + 1) % width)] - heights[row + ((x + width - 1) % width)]) / 2) * across;
      const dy = ((heights[above + x] - heights[below + x]) / 2) * up;
      const long = Math.hypot(dx, dy, 1);
      const i = (row + x) * 4;
      pixels[i] = 127.5 * (1 - dx / long);
      pixels[i + 1] = 127.5 * (1 - dy / long);
      pixels[i + 2] = 127.5 * (1 + 1 / long);
    }
  }
}
