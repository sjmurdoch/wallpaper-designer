export type Point = readonly [number, number];

/** Affine matrix in canvas order: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Matrix = readonly [number, number, number, number, number, number];

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** The matrix that applies `n` first, then `m`. */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** Matrices in the order they are written: the last one is applied first. */
export const compose = (...ms: Matrix[]): Matrix => ms.reduce(multiply, IDENTITY);

export const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
export const scale = (x: number, y = x): Matrix => [x, 0, 0, y, 0, 0];
export const skew = (x: number, y: number): Matrix => [
  1, Math.tan(radians(y)), Math.tan(radians(x)), 1, 0, 0,
];

export function rotate(degrees: number, x = 0, y = 0): Matrix {
  const c = Math.cos(radians(degrees));
  const s = Math.sin(radians(degrees));
  return [c, s, -s, c, x - c * x + s * y, y - s * x - c * y];
}

/** Reflection in the line through the origin at the given angle. */
export function reflect(degrees: number): Matrix {
  const c = Math.cos(radians(2 * degrees));
  const s = Math.sin(radians(2 * degrees));
  return [c, s, s, -c, 0, 0];
}

export const determinant = (m: Matrix): number => m[0] * m[3] - m[1] * m[2];

export function invert(m: Matrix): Matrix {
  const det = determinant(m);
  if (Math.abs(det) < 1e-12) throw new Error("Matrix is not invertible");
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}

export const apply = (m: Matrix, [x, y]: Point): Point => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

export function bounds(points: readonly Point[]): Box {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function signedArea(polygon: readonly Point[]): number {
  return (
    polygon.reduce((sum, [x, y], i) => {
      const [nx, ny] = polygon[(i + 1) % polygon.length];
      return sum + x * ny - nx * y;
    }, 0) / 2
  );
}

/** Move each edge of a convex polygon outwards by `distance`. */
export function expand(polygon: readonly Point[], distance: number): Point[] {
  const sign = Math.sign(signedArea(polygon)) || 1;
  const count = polygon.length;
  const normal = (i: number): Point => {
    const [x, y] = polygon[i];
    const [nx, ny] = polygon[(i + 1) % count];
    const length = Math.hypot(nx - x, ny - y) || 1;
    return [(sign * (ny - y)) / length, (-sign * (nx - x)) / length];
  };
  return polygon.map(([x, y], i) => {
    const p = normal((i + count - 1) % count);
    const q = normal(i);
    const k = distance / Math.max(0.1, 1 + p[0] * q[0] + p[1] * q[1]);
    return [x + k * (p[0] + q[0]), y + k * (p[1] + q[1])];
  });
}

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}
