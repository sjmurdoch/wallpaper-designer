/*
 * Figures in low relief, drawn in greys for height. Each stands at the origin, one unit
 * tall, with y upwards.
 */
type Ctx = CanvasRenderingContext2D;
type Point = readonly [number, number];

const HIGH = "#fff";
const BODY = "#dcdcdc";
const EDGE = "#6c6c6c";

function shape(ctx: Ctx, points: readonly Point[], fill: string, closed = true): void {
  // A smooth outline through the middle of each pair of points.
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const last = points[points.length - 1];
  ctx.beginPath();
  if (closed) ctx.moveTo(...mid(last, points[0]));
  else ctx.moveTo(...points[0]);
  points.forEach((p, i) => {
    const next = points[i + 1] ?? (closed ? points[0] : p);
    ctx.quadraticCurveTo(...p, ...mid(p, next));
  });
  if (closed) {
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = 0.014;
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
  } else {
    ctx.strokeStyle = fill;
    ctx.stroke();
  }
}

function groove(ctx: Ctx, points: readonly Point[], width = 0.007, level = "#8a8a8a"): void {
  ctx.lineWidth = width;
  shape(ctx, points, level, false);
}

/** A limb or rod, edged so that it stands out from what is behind. */
function rod(ctx: Ctx, points: readonly Point[], width: number, level = HIGH): void {
  for (const [extra, style] of [[0.012, EDGE], [0, level]] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width + extra;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(...p);
    ctx.stroke();
  }
}

function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number, level = HIGH, turn = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, turn, 0, 7);
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 0.01;
  ctx.stroke();
  ctx.fillStyle = level;
  ctx.fill();
}

/** A head turned to one side: -1 for left, 1 for right, 0 for the front. */
function head(ctx: Ctx, x: number, y: number, turn: -1 | 0 | 1): void {
  rod(ctx, [[x * 0.4, y - 0.1], [x, y - 0.035]], 0.042, BODY);
  // Thick hair, drawn back into a knot, with the face in front of it.
  if (turn) oval(ctx, x - turn * 0.056, y + 0.006, 0.024, 0.022, BODY);
  oval(ctx, x - turn * 0.012, y + 0.012, 0.05, 0.052, BODY);
  for (const s of turn ? [-turn] : [-1, 1]) oval(ctx, x + s * 0.038, y - 0.014, 0.014, 0.026, BODY);
  oval(ctx, x + turn * 0.006, y - 0.006, 0.033, 0.045);
  if (turn) {
    ctx.beginPath();
    ctx.moveTo(x + turn * 0.03, y + 0.022);
    ctx.lineTo(x + turn * 0.049, y - 0.008);
    ctx.lineTo(x + turn * 0.03, y - 0.018);
    ctx.fill();
  } else {
    for (const s of [-1, 1]) oval(ctx, x + s * 0.014, y + 0.002, 0.0045, 0.003, "#777");
    groove(ctx, [[x - 0.01, y - 0.024], [x, y - 0.027], [x + 0.01, y - 0.024]], 0.004);
  }
  // Waved hair, held by a band.
  for (const s of [-1, 1])
    shape(ctx, [[x, y + 0.045], [x + s * 0.02, y + 0.044], [x + s * 0.042, y + 0.01], [x + s * 0.034, y - 0.006], [x + s * 0.018, y + 0.022]], BODY);
  groove(ctx, [[x - 0.046, y + 0.03], [x, y + 0.052], [x + 0.046, y + 0.03]], 0.007);
}

function lyre(ctx: Ctx, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  for (const s of [-1, 1])
    rod(ctx, [[s * 0.1, 0], [s * 0.3, 0.12], [s * 0.32, 0.35], [s * 0.18, 0.62], [s * 0.2, 0.85], [s * 0.32, 0.95]], 0.09);
  for (const s of [-1, 0, 1]) rod(ctx, [[s * 0.07, 0.05], [s * 0.07, 0.75]], 0.022, BODY);
  rod(ctx, [[-0.27, 0.75], [0.27, 0.75]], 0.06);
  oval(ctx, 0, 0.03, 0.2, 0.09);
  ctx.restore();
}

function mask(ctx: Ctx, x: number, y: number): void {
  oval(ctx, x, y + 0.012, 0.044, 0.056, BODY);
  oval(ctx, x, y - 0.004, 0.031, 0.044);
  for (const s of [-1, 1]) oval(ctx, x + s * 0.013, y + 0.008, 0.007, 0.005, "#555");
  oval(ctx, x, y - 0.024, 0.012, 0.009, "#555");
}

export interface Muse {
  /** Which way the head turns. */
  faces: -1 | 0 | 1;
  /** Elbow and hand of the arm on the left, then on the right. */
  left: readonly [Point, Point];
  right: readonly [Point, Point];
  /** What she carries, drawn behind her or in front. */
  behind?: (ctx: Ctx) => void;
  front?: (ctx: Ctx) => void;
  /** Mirror the fall of her drapery. */
  mirrored?: boolean;
}

/** A Muse in a long pleated gown, with a mantle wound about her. */
export function muse(ctx: Ctx, { faces, left, right, behind, front, mirrored }: Muse): void {
  ctx.lineCap = ctx.lineJoin = "round";
  behind?.(ctx);
  ctx.save();
  if (mirrored) ctx.scale(-1, 1);
  for (const x of [-0.055, 0.06]) oval(ctx, x, 0.008, 0.03, 0.013);
  shape(ctx, [
    [-0.05, 0.825], [0.05, 0.825], [0.09, 0.79], [0.078, 0.7], [0.064, 0.63], [0.092, 0.52], [0.1, 0.34],
    [0.108, 0.16], [0.135, 0.02], [0.08, 0.03], [0.03, 0.012], [-0.03, 0.03], [-0.08, 0.012], [-0.125, 0.025],
    [-0.095, 0.18], [-0.088, 0.36], [-0.09, 0.52], [-0.062, 0.63], [-0.078, 0.7], [-0.09, 0.79],
  ], BODY);
  // Her weight is on one leg. The other knee pushes the cloth forward.
  oval(ctx, 0.038, 0.33, 0.032, 0.1, HIGH, 0.12);
  for (let i = 0; i < 11; i++) {
    const t = i / 5 - 1;
    if (t > 0.1 && t < 0.62) {
      groove(ctx, [[0.02 + t * 0.06, 0.22], [t * 0.1, 0.12], [t * 0.118, 0.03]], 0.008);
      continue;
    }
    groove(ctx, [[t * 0.062, 0.56], [t * 0.082, 0.32], [t * 0.1, 0.16], [t * 0.116, 0.025]], i % 2 ? 0.006 : 0.01);
  }
  // Bodice, gathered at a high girdle.
  for (const t of [-0.75, -0.4, 0, 0.4, 0.75]) groove(ctx, [[t * 0.07, 0.8], [t * 0.09, 0.73], [t * 0.055, 0.675]], 0.006);
  rod(ctx, [[-0.062, 0.672], [0, 0.664], [0.062, 0.672]], 0.012);
  // The mantle, from one shoulder across to the other hip, with its end hanging free.
  shape(ctx, [
    [0.05, 0.825], [0.098, 0.79], [0.1, 0.66], [0.112, 0.5], [0.108, 0.42], [0.02, 0.4], [-0.07, 0.46], [-0.1, 0.55],
    [-0.055, 0.6], [0.02, 0.61], [0.05, 0.7],
  ], HIGH);
  for (const d of [0.02, 0.05, 0.08, 0.115])
    groove(ctx, [[0.085, 0.76 - d], [0.07, 0.62 - d * 0.8], [0, 0.575 - d], [-0.082 + d * 0.3, 0.56 - d]], 0.007);
  shape(ctx, [[0.088, 0.78], [0.12, 0.74], [0.128, 0.5], [0.15, 0.27], [0.105, 0.25], [0.1, 0.5]], BODY);
  for (const x of [0.108, 0.122]) groove(ctx, [[x - 0.008, 0.72], [x, 0.5], [x + 0.008, 0.29]], 0.006);
  ctx.restore();

  head(ctx, faces * 0.012, 0.925, faces);
  const arm = (s: -1 | 1, [elbow, hand]: readonly [Point, Point]) => {
    rod(ctx, [[s * 0.078, 0.785], elbow], 0.04);
    rod(ctx, [elbow, hand], 0.03);
    oval(ctx, ...hand, 0.017, 0.015);
  };
  arm(-1, left);
  arm(1, right);
  front?.(ctx);
}

/** Apollo, leaning on a pillar that holds his lyre, with a cloak over one arm. */
export function apollo(ctx: Ctx): void {
  ctx.lineCap = ctx.lineJoin = "round";
  // Pillar, draped with cloth.
  shape(ctx, [[0.075, 0.42], [0.2, 0.42], [0.195, 0.25], [0.21, 0.02], [0.08, 0.02], [0.09, 0.2]], BODY);
  for (const x of [0.11, 0.14, 0.175]) groove(ctx, [[x, 0.38], [x + 0.012, 0.2], [x - 0.006, 0.05]], 0.009);
  // The cloak, falling from his arm.
  shape(ctx, [
    [-0.09, 0.79], [-0.15, 0.74], [-0.17, 0.6], [-0.215, 0.5], [-0.195, 0.32], [-0.13, 0.24], [-0.05, 0.3],
    [0.02, 0.4], [0.08, 0.5], [0.06, 0.56], [-0.04, 0.54],
  ], BODY);
  for (const d of [0, 0.035, 0.07, 0.105, 0.14])
    groove(ctx, [[-0.13 + d * 0.5, 0.7 - d], [-0.18 + d * 0.7, 0.5 - d * 0.3], [-0.15 + d, 0.31 + d * 0.3]], 0.01);
  // Legs crossed at the shin.
  shape(ctx, [[0.0, 0.5], [0.085, 0.5], [0.09, 0.38], [0.075, 0.26], [0.13, 0.12], [0.14, 0.035], [0.105, 0.035], [0.085, 0.12], [0.03, 0.27]], BODY);
  oval(ctx, 0.135, 0.02, 0.036, 0.014, BODY);
  shape(ctx, [[-0.055, 0.52], [0.045, 0.52], [0.05, 0.4], [0.032, 0.28], [0.034, 0.18], [0.012, 0.05], [-0.022, 0.05], [-0.02, 0.18], [-0.022, 0.28], [-0.05, 0.4]], HIGH);
  oval(ctx, -0.012, 0.018, 0.026, 0.02);
  groove(ctx, [[-0.012, 0.29], [0.005, 0.28], [0.02, 0.29]], 0.006);
  // Torso.
  shape(ctx, [
    [-0.04, 0.83], [0.04, 0.83], [0.105, 0.8], [0.085, 0.7], [0.062, 0.62], [0.066, 0.53], [0, 0.49], [-0.062, 0.53],
    [-0.058, 0.62], [-0.082, 0.7], [-0.105, 0.8],
  ], HIGH);
  groove(ctx, [[0, 0.79], [-0.004, 0.7], [0, 0.57]], 0.006, "#b0b0b0");
  for (const s of [-1, 1]) {
    groove(ctx, [[s * 0.01, 0.722], [s * 0.045, 0.712], [s * 0.075, 0.74]], 0.007, "#a0a0a0");
    groove(ctx, [[s * 0.058, 0.565], [s * 0.03, 0.53], [s * 0.004, 0.505]], 0.007, "#a0a0a0");
  }
  for (const y of [0.67, 0.64, 0.61]) groove(ctx, [[-0.028, y], [0, y - 0.004], [0.028, y]], 0.004, "#bcbcbc");
  // A fold of the cloak across his hips.
  shape(ctx, [[-0.08, 0.53], [0, 0.505], [0.085, 0.55], [0.08, 0.49], [0.02, 0.43], [-0.05, 0.44], [-0.09, 0.48]], BODY);
  for (const d of [0.012, 0.035]) groove(ctx, [[-0.07, 0.515 - d], [0, 0.488 - d], [0.07, 0.525 - d]], 0.007);
  lyre(ctx, 0.135, 0.43, 0.27);
  rod(ctx, [[-0.095, 0.785], [-0.125, 0.64]], 0.046);
  rod(ctx, [[-0.125, 0.64], [-0.03, 0.55]], 0.034);
  oval(ctx, -0.022, 0.545, 0.019, 0.016);
  rod(ctx, [[0.095, 0.785], [0.19, 0.69]], 0.044);
  rod(ctx, [[0.19, 0.69], [0.1, 0.715]], 0.032);
  oval(ctx, 0.092, 0.717, 0.018, 0.015);
  for (const [x, y] of [[0.05, 0.86], [0.062, 0.83], [0.075, 0.8], [0.04, 0.89]]) oval(ctx, x, y, 0.02, 0.022, BODY);
  head(ctx, 0.002, 0.935, -1);
  oval(ctx, 0.012, 0.982, 0.024, 0.014, BODY);
}

/** Apollo's companions, going round the vase to his right, and the angle at which each stands. */
export const MUSES: readonly (readonly [degrees: number, muse: Muse])[] = [
  // Melpomene, with the mask of tragedy and the club of Hercules.
  [31, {
    faces: 0, mirrored: true, left: [[-0.13, 0.71], [-0.2, 0.745]], right: [[0.13, 0.64], [0.085, 0.545]],
    behind: (ctx) => rod(ctx, [[0.1, 0.53], [0.115, 0.3], [0.12, 0.02]], 0.034, BODY),
    front: (ctx) => mask(ctx, -0.235, 0.8),
  }],
  [82, { faces: -1, left: [[-0.1, 0.9], [-0.03, 1.0]], right: [[0.12, 0.66], [0.05, 0.6]] }],
  // Euterpe, with her double flute.
  [112, {
    faces: 1, left: [[-0.08, 0.67], [0.06, 0.79]], right: [[0.15, 0.7], [0.11, 0.81]],
    front: (ctx) => {
      rod(ctx, [[0.05, 0.9], [0.17, 0.72]], 0.013);
      rod(ctx, [[0.05, 0.9], [0.21, 0.77]], 0.013);
    },
  }],
  // Clio, reading from a scroll.
  [147, {
    faces: -1, mirrored: true, left: [[-0.12, 0.66], [-0.13, 0.76]], right: [[0.11, 0.65], [-0.04, 0.68]],
    front: (ctx) => {
      shape(ctx, [[-0.17, 0.83], [-0.06, 0.8], [-0.05, 0.68], [-0.16, 0.7]], HIGH);
      for (const y of [0.78, 0.755, 0.73]) groove(ctx, [[-0.14, y + 0.01], [-0.08, y - 0.005]], 0.005);
    },
  }],
  // Erato, with a lyre.
  [181, {
    faces: 1, left: [[-0.12, 0.66], [0.03, 0.65]], right: [[0.14, 0.68], [0.12, 0.76]],
    front: (ctx) => lyre(ctx, 0.1, 0.6, 0.24),
  }],
  // Terpsichore, dancing with a tambourine.
  [216, {
    faces: 1, mirrored: true, left: [[-0.15, 0.72], [-0.2, 0.62]], right: [[0.15, 0.85], [0.17, 0.95]],
    front: (ctx) => {
      oval(ctx, 0.2, 0.98, 0.055, 0.055);
      oval(ctx, 0.2, 0.98, 0.04, 0.04, "#a8a8a8");
    },
  }],
  // Urania, with a globe on a pillar.
  [257, {
    faces: 1, left: [[-0.11, 0.64], [-0.03, 0.6]], right: [[0.13, 0.66], [0.19, 0.6]],
    behind: (ctx) => {
      shape(ctx, [[0.15, 0.4], [0.27, 0.4], [0.26, 0.2], [0.27, 0.01], [0.15, 0.01], [0.16, 0.2]], BODY);
      oval(ctx, 0.21, 0.48, 0.066, 0.066);
      groove(ctx, [[0.15, 0.5], [0.21, 0.46], [0.27, 0.5]], 0.006);
      groove(ctx, [[0.2, 0.54], [0.23, 0.48], [0.2, 0.42]], 0.006);
    },
  }],
  // Polyhymnia, deep in thought, leaning on a staff beside a drum.
  [306, {
    faces: 1, left: [[-0.11, 0.66], [0.01, 0.6]], right: [[0.125, 0.7], [0.05, 0.86]],
    front: (ctx) => {
      rod(ctx, [[0.0, 0.61], [0.17, 0.05]], 0.012);
      oval(ctx, 0.15, 0.07, 0.05, 0.065, BODY);
      oval(ctx, 0.165, 0.07, 0.034, 0.055);
    },
  }],
  // Thalia, with a shepherd's crook and the mask of comedy.
  [328, {
    faces: 0, left: [[-0.12, 0.66], [-0.035, 0.73]], right: [[0.12, 0.66], [0.175, 0.7]],
    front: (ctx) => {
      rod(ctx, [[-0.06, 0.66], [0.04, 0.87], [0.075, 0.955], [0.11, 0.97], [0.128, 0.94], [0.115, 0.92]], 0.013);
      mask(ctx, 0.2, 0.755);
    },
  }],
];

/** One of the Hours: which way she looks, which way her skirt swings, and her dress. */
export interface Hour {
  faces: -1 | 0 | 1;
  swings: -1 | 1;
  /** A short overdress, a scarf blown out over one arm, or a plain gown. */
  dress: "tunic" | "scarf" | "gown";
  /** Hair loose on the wind. */
  loose?: boolean;
}

/** A dancing figure whose hands reach `reach` to either side, where they meet the next. */
export function dancer(ctx: Ctx, { faces, swings, dress, loose }: Hour, reach: number): void {
  ctx.lineCap = ctx.lineJoin = "round";
  // She leans away from her swinging skirt; only her hands stay in line with the others.
  const lean = -0.075 * swings;
  ctx.save();
  ctx.transform(1, 0, lean, 1, 0, 0);
  ctx.save();
  ctx.scale(swings, 1);
  // One foot takes her weight and the other is kicked back.
  oval(ctx, -0.07, 0.014, 0.036, 0.014);
  rod(ctx, [[0.16, 0.11], [0.23, 0.085], [0.25, 0.05]], 0.022);
  if (dress === "scarf") {
    shape(ctx, [[0.05, 0.82], [0.14, 0.84], [0.25, 0.73], [0.32, 0.7], [0.3, 0.6], [0.24, 0.62], [0.17, 0.7], [0.06, 0.74]], BODY);
    for (const d of [0, 0.035]) groove(ctx, [[0.09, 0.8 - d], [0.18, 0.77 - d], [0.29, 0.67 - d]], 0.008);
  }
  shape(ctx, [
    [-0.055, 0.66], [0.055, 0.66], [0.088, 0.52], [0.105, 0.38], [0.15, 0.26], [0.235, 0.17], [0.245, 0.085],
    [0.18, 0.075], [0.13, 0.03], [0.05, 0.045], [0, 0.015], [-0.07, 0.035], [-0.115, 0.02], [-0.1, 0.13], [-0.085, 0.32], [-0.09, 0.5],
  ], BODY);
  // The leg shows through the thin cloth, and the folds stream away from it.
  shape(ctx, [[-0.055, 0.55], [0.005, 0.54], [-0.005, 0.34], [-0.045, 0.14], [-0.08, 0.13], [-0.07, 0.34]], HIGH);
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    groove(ctx, [
      [-0.02 + t * 0.07, 0.56], [0.005 + t * 0.09, 0.36], [-0.01 + t * 0.14, 0.2], [-0.05 + t * 0.27, 0.045 + t * 0.07],
    ], i % 2 ? 0.007 : 0.011);
  }
  shape(ctx, [[-0.075, 0.825], [0.075, 0.825], [0.082, 0.74], [0.056, 0.65], [-0.056, 0.65], [-0.082, 0.74]], HIGH);
  for (const s of [-1, 1]) {
    oval(ctx, s * 0.034, 0.742, 0.029, 0.027);
    groove(ctx, [[s * 0.065, 0.81], [s * 0.05, 0.775], [0, 0.755]], 0.007);
  }
  rod(ctx, [[-0.055, 0.668], [0, 0.66], [0.055, 0.668]], 0.012);
  if (dress === "tunic") {
    shape(ctx, [
      [-0.06, 0.66], [0.06, 0.66], [0.11, 0.55], [0.19, 0.44], [0.17, 0.39], [0.12, 0.41], [0.07, 0.36], [0.01, 0.39],
      [-0.05, 0.35], [-0.1, 0.385], [-0.14, 0.4], [-0.1, 0.54],
    ], HIGH);
    for (const t of [-0.8, -0.45, -0.1, 0.25, 0.6, 0.9])
      groove(ctx, [[t * 0.045, 0.63], [t * 0.08 + 0.005, 0.5], [t * 0.125 + 0.02, 0.4]], 0.009);
  }
  ctx.restore();

  for (const s of [-1, 1]) {
    const hand = s * reach - lean * 0.5;
    const elbow = s * 0.18 + (hand - s * reach) * 0.4;
    const bend = 0.625 + s * swings * 0.025;
    rod(ctx, [[s * 0.066, 0.8], [s * 0.115, 0.745], [elbow, bend]], 0.036);
    rod(ctx, [[elbow, bend], [(elbow + hand) / 2, (bend + 0.5) / 2 - 0.008], [hand, 0.5]], 0.027);
    oval(ctx, hand, 0.495, 0.018, 0.015);
    // A short sleeve, open at the hem.
    shape(ctx, [[s * 0.04, 0.83], [s * 0.095, 0.805], [s * 0.145, 0.735], [s * 0.105, 0.705], [s * 0.07, 0.745]], BODY);
    groove(ctx, [[s * 0.075, 0.8], [s * 0.12, 0.725]], 0.006);
  }
  if (loose) {
    const back = faces ? [-faces] : [-1, 1];
    for (const s of back)
      for (const [y, long] of [[0.95, 0.11], [0.93, 0.13], [0.91, 0.1]])
        rod(ctx, [[s * 0.03, y], [s * 0.07, y + 0.012], [s * long, y - 0.012]], 0.015, BODY);
  }
  head(ctx, faces * 0.012, 0.93, faces);
  ctx.restore();
}

/** The eight Dancing Hours, after the frieze that Wedgwood issued. */
export const HOURS: readonly Hour[] = [
  { faces: -1, swings: 1, dress: "tunic", loose: true },
  { faces: 1, swings: -1, dress: "gown" },
  { faces: -1, swings: -1, dress: "scarf" },
  { faces: 0, swings: 1, dress: "tunic", loose: true },
  { faces: 1, swings: -1, dress: "gown", loose: true },
  { faces: -1, swings: 1, dress: "scarf" },
  { faces: 0, swings: -1, dress: "tunic", loose: true },
  { faces: 1, swings: 1, dress: "scarf" },
];
