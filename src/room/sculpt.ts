import { BufferGeometry, Float32BufferAttribute } from "three";

/** A rounded limb from one [x, y, z, radius] to another. */
export type Limb = readonly [readonly [number, number, number, number], readonly [number, number, number, number]];

/** Distance to a limb whose thickness changes evenly along it. */
function distance([a, b]: Limb, x: number, y: number, z: number): number {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const length = dx * dx + dy * dy + dz * dz;
  const along = (x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz;
  const t = length ? Math.min(1, Math.max(0, along / length)) : 0;
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy, z - a[2] - t * dz) - (a[3] + (b[3] - a[3]) * t);
}

/**
 * Model limbs as if in clay, blending each into the next over a distance of `blend`,
 * and return the surface as triangles about `cell` across.
 */
export function sculpt(limbs: readonly Limb[], cell: number, blend: number): BufferGeometry {
  const field = (x: number, y: number, z: number) => {
    let total = Infinity;
    for (const limb of limbs) {
      const d = distance(limb, x, y, z);
      if (d > total + blend) continue;
      const h = Math.max(0, blend - Math.abs(total - d)) / blend;
      total = Math.min(total, d) - (h * h * blend) / 4;
    }
    return total;
  };
  const ends = limbs.flat();
  const low = [0, 1, 2].map((axis) => Math.min(...ends.map((p) => p[axis] - p[3])) - blend - cell);
  const size = [0, 1, 2].map((axis) =>
    Math.ceil((Math.max(...ends.map((p) => p[axis] + p[3])) + blend + cell - low[axis]) / cell) + 1);
  const [nx, ny, nz] = size;
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const values = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        values[at(i, j, k)] = field(low[0] + i * cell, low[1] + j * cell, low[2] + k * cell);

  // Surface nets: one point in each cell that the surface passes through.
  const points: number[] = [];
  const normals: number[] = [];
  const pointIn = new Int32Array(values.length).fill(-1);
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, c >> 2]);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const sum = [0, 0, 0];
        let crossings = 0;
        for (let c = 0; c < 8; c++)
          for (let axis = 0; axis < 3; axis++) {
            if (corners[c][axis]) continue;
            const other = corners[c | (1 << axis)];
            const from = values[at(i + corners[c][0], j + corners[c][1], k + corners[c][2])];
            const to = values[at(i + other[0], j + other[1], k + other[2])];
            if (from < 0 === to < 0) continue;
            for (let d = 0; d < 3; d++) sum[d] += corners[c][d];
            sum[axis] += from / (from - to);
            crossings++;
          }
        if (!crossings) continue;
        const p = [i, j, k].map((v, d) => low[d] + (v + sum[d] / crossings) * cell);
        pointIn[at(i, j, k)] = points.length / 3;
        points.push(...p);
        const e = cell / 2;
        const slope = [0, 1, 2].map((d) => {
          const [a, b] = [[...p], [...p]];
          a[d] += e;
          b[d] -= e;
          return field(a[0], a[1], a[2]) - field(b[0], b[1], b[2]);
        });
        const steep = Math.hypot(...slope) || 1;
        normals.push(...slope.map((v) => v / steep));
      }

  const index: number[] = [];
  const step = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++)
        for (let axis = 0; axis < 3; axis++) {
          const [dx, dy, dz] = step[axis];
          const inside = values[at(i, j, k)] < 0;
          if (inside === values[at(i + dx, j + dy, k + dz)] < 0) continue;
          const [u, v] = [step[(axis + 1) % 3], step[(axis + 2) % 3]];
          const cellAt = (a: number, b: number) =>
            pointIn[at(i - a * u[0] - b * v[0], j - a * u[1] - b * v[1], k - a * u[2] - b * v[2])];
          const [p, q, r, s] = [cellAt(1, 1), cellAt(0, 1), cellAt(0, 0), cellAt(1, 0)];
          if (inside) index.push(p, q, r, p, r, s);
          else index.push(p, r, q, p, s, r);
        }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(new Float32Array((points.length / 3) * 2), 2));
  geometry.setIndex(index);
  return geometry;
}
