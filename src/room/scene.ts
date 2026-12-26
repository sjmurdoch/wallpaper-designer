import {
  Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, PlaneGeometry,
  PointLight, RectAreaLight, Scene, SpotLight, type Material,
} from "three";
import { Builder, type Vec } from "./build";
import { CARPET } from "./carpet";
import * as furniture from "./furniture";
import { hoursVase } from "./hours";
import { tiledSurround } from "./scale";
import { SHEET, tileAt } from "./tiles";
import { softShadow } from "./textures";
import { urn } from "./urn";

type Spot = readonly [number, number];

// The room, in metres. The camera looks towards -z.
const LEFT = -2.7;
const RIGHT = 2.6;
const BACK = -2.3;
const FRONT = 3.6;
const BREAST = { left: -0.95, right: 0.95, z: -1.9 };
const DADO = 0.92;
const RAIL = 2.4;
const CEILING = 2.8;
const WINDOW = { near: -0.3, far: -1.72, low: 0.92, high: 2.25 };

/** The wallpaper is centred on the chimney breast, as a paperhanger would do it. */
export const PAPER_CENTRE = {
  u: FRONT - BACK + (BREAST.left - LEFT) + (BREAST.z - BACK) + (BREAST.right - BREAST.left) / 2,
  v: (DADO + RAIL) / 2,
};

/**
 * Build the room. For a photo, only real light sources are used and the room is closed
 * behind the camera, because the light is traced as it bounces around. With `separate`,
 * each piece of furniture is a mesh of its own.
 */
export function createRoom(wallpaper: Material, m: furniture.Materials, photo = false, separate = false): Scene {
  const scene = new Scene();
  scene.background = new Color("#2a2119");
  const b = new Builder(separate);
  walls(b, m, wallpaper);
  fireplace(b, m);
  bay(b, m);

  b.at([-1.4, 0, -0.6], 48, () => b.part("Morris chair", () => furniture.morrisChair(b, m)));
  // The writing table fills the alcove, with its chair drawn back from it.
  b.at([1.78, 0, -1.9], 0, () => {
    b.part("Writing table", () => furniture.writingTable(b, m));
    b.at([-0.12, 0.752, 0.1], 0, () => b.part("Writing things", () => furniture.writingThings(b, m)));
    b.at([0.24, 0.752, -0.16], 0, () => b.part("Oil lamp", () => furniture.oilLamp(b, m)));
    b.at([-0.48, 0.752, -0.14], 12, () => b.part("Books", () => furniture.books(b, m)));
  });
  b.at([1.55, 0, -1.0], 152, () => b.part("Sussex chair", () => furniture.sussexChair(b, m)));
  b.at([2.15, 0, 0.75], 0, () => {
    b.part("Round table", () => furniture.table(b, m));
    b.at([0, 0.7, 0], 0, () => b.part("Apollo vase", () => urn(b, m)));
  });
  b.at([-1.95, 0, -1.95], 0, () => b.part("Plant", () => furniture.plant(b, m)));
  if (photo) {
    const along = 2 * (FRONT - BACK) + 2 * (BREAST.z - BACK) + (RIGHT - LEFT);
    b.wall([RIGHT, FRONT], [LEFT, FRONT], DADO, RAIL, along, wallpaper);
    b.wall([RIGHT, FRONT], [LEFT, FRONT], RAIL, CEILING, 0, m.plaster);
    b.wall([RIGHT, FRONT], [LEFT, FRONT], 0, DADO, 0, m.paint);
  }
  const contents = b.finish();
  scene.add(contents);
  if (photo) {
    for (const mesh of contents.children)
      // The garden picture stands between the sun and the window.
      if (mesh instanceof Mesh && mesh.material === m.garden)
        Object.assign(mesh, { visibleToShadowRays: false });
    daylight(scene);
    return scene;
  }

  scene.add(
    shadows([
      [-1.4, -0.6, 1.25, 1.25], [1.55, -1.0, 0.75, 0.75], [2.15, 0.75, 0.95, 0.95],
      [-1.95, -1.95, 0.65, 0.65], [1.78, -1.9, 1.6, 1], [0, -1.7, 2.1, 0.75],
    ]),
  );
  lights(scene);
  return scene;
}

function walls(b: Builder, m: furniture.Materials, wallpaper: Material): void {
  const path: Spot[] = [
    [LEFT, FRONT], [LEFT, BACK], [BREAST.left, BACK], [BREAST.left, BREAST.z],
    [BREAST.right, BREAST.z], [BREAST.right, BACK], [RIGHT, BACK], [RIGHT, FRONT],
  ];
  let along = 0;
  path.slice(1).forEach((to, i) => {
    const from = path[i];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const chimney = i === 3;
    if (i === 0) {
      // Paper around the window.
      const near = FRONT - WINDOW.near;
      const far = FRONT - WINDOW.far;
      b.wall(from, [LEFT, WINDOW.near], DADO, RAIL, 0, wallpaper);
      b.wall([LEFT, WINDOW.near], [LEFT, WINDOW.far], WINDOW.high, RAIL, near, wallpaper);
      b.wall([LEFT, WINDOW.far], to, DADO, RAIL, far, wallpaper);
    } else b.wall(from, to, DADO, RAIL, along, wallpaper);
    b.wall(from, to, RAIL, CEILING, along, m.plaster);
    trim(b, m, from, to, length, chimney);
    along += length;
  });

  const floor = new PlaneGeometry(RIGHT - LEFT, FRONT - BACK).rotateX(-Math.PI / 2);
  const { position, uv } = floor.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / 1.1, position.getZ(i) / 1.9);
  floor.translate((LEFT + RIGHT) / 2, 0, (FRONT + BACK) / 2);
  b.add(floor, m.floor);
  b.at([0, 0, 0.35], 0, () => b.part("Carpet", () => {
    b.box([CARPET.width, 0.014, CARPET.depth], [0, 0, 0], m.rugEdge);
    b.add(
      new PlaneGeometry(CARPET.width, CARPET.depth).rotateX(-Math.PI / 2).translate(0, 0.0155, 0),
      m.rug,
    );
  }));

  b.box([RIGHT - LEFT + 1, 0.2, FRONT - BACK + 1], [0, CEILING, (FRONT + BACK) / 2], m.plaster);
  for (const z of [-1.35, 0.1, 1.55])
    b.hewn([RIGHT - LEFT, 0.18, 0.17], [(LEFT + RIGHT) / 2, CEILING - 0.17, z], m.beam);
}

/** Panelled dado, skirting, dado rail, picture rail and cornice along one wall. */
function trim(
  b: Builder, m: furniture.Materials, from: Spot, to: Spot, length: number, chimney: boolean,
): void {
  const degrees = (Math.atan2(-(to[1] - from[1]), to[0] - from[0]) * 180) / Math.PI;
  b.at([from[0], 0, from[1]], degrees, () => {
    // Strips on two walls overlap at a corner. Ending a millimetre short, and being a hair
    // taller on every other wall, keeps their faces from coinciding, which Blender draws black.
    const proud = from[1] === to[1] ? 0 : 0.0005;
    const strip = (low: number, high: number, depth: number, material: Material = m.paint) =>
      b.box(
        [length + 2 * depth - 0.002, high - low + 2 * proud, depth],
        [length / 2, low - proud, depth / 2], material,
      );
    strip(RAIL - 0.02, RAIL + 0.02, 0.045);
    strip(RAIL + 0.02, RAIL + 0.035, 0.03);
    strip(CEILING - 0.05, CEILING, 0.06, m.plaster);
    // The fire surround takes the place of the dado on the chimney breast.
    if (chimney) return;
    b.wall([0, 0], [length, 0], 0, DADO, 0, m.paint);
    strip(0, 0.15, 0.025);
    strip(0.15, 0.165, 0.016);
    strip(0.165, 0.23, 0.012);
    strip(DADO - 0.13, DADO - 0.04, 0.012);
    strip(DADO - 0.04, DADO - 0.015, 0.03);
    strip(DADO - 0.015, DADO + 0.012, 0.05);
    const panels = Math.max(1, Math.round(length / 0.46));
    for (let i = 0; i <= panels; i++)
      b.box([0.075, DADO - 0.36, 0.012], [(i * length) / panels, 0.23, 0.006], m.paint);
  });
}

function fireplace(b: Builder, m: furniture.Materials): void {
  const z = BREAST.z;
  // The tiles stand on the hearth and reach up to the frieze.
  const hearth = 0.03;
  const frieze = 0.942;
  const { tile, rows, columns, inner, half, high } = tiledSurround(frieze - hearth);
  const open = { half, high: hearth + high };
  // Painted boards either side, then the tiled slips around the opening.
  for (const s of [-1, 1]) {
    b.box([BREAST.right - inner, DADO + 0.1, 0.03], [(s * (BREAST.right + inner)) / 2, 0, z], m.paint);
    b.box([0.17, 1.1, 0.12], [s * (inner + 0.085), 0, z + 0.06], m.paint);
    b.box([0.2, 0.16, 0.15], [s * (inner + 0.1), 0, z + 0.075], m.paint);
    b.box([0.09, 0.72, 0.012], [s * (inner + 0.085), 0.25, z + 0.124], m.paint);
    b.box([0.2, 0.05, 0.15], [s * (inner + 0.1), 1.04, z + 0.075], m.paint);
    // The iron frame sits within the opening, clear of the tiles.
    b.box([0.036, open.high, 0.03], [s * (open.half - 0.018), 0, z + 0.05], m.iron);
  }
  b.box([1.4, 1.15 - frieze, 0.11], [0, frieze, z + 0.055], m.paint);
  b.box([1.44, 0.03, 0.16], [0, 1.15, z + 0.08], m.paint);
  b.box([1.6, 0.045, 0.25], [0, 1.18, z + 0.125], m.paint);
  const front = z + 0.04;
  b.at([0, 0, front], 0, () => {
    // Each tile is laid on its own, with a narrow joint around it.
    const joint = 0.0016;
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const x = (column + 0.5) * tile - inner;
        const y = hearth + (row + 0.5) * tile;
        if (Math.abs(x) < open.half && y < open.high) continue;
        const g = new PlaneGeometry(tile - joint, tile - joint);
        const { uv } = g.attributes;
        const from = tileAt(column, row);
        for (let i = 0; i < uv.count; i++)
          uv.setXY(i, (from.column + uv.getX(i)) / SHEET.columns, 1 - (from.row + 1 - uv.getY(i)) / SHEET.rows);
        b.add(g.translate(x, y, 0), m.tiles);
        b.add(new PlaneGeometry(tile, tile).translate(x, y, -0.001), m.grout);
      }
  });
  b.box([open.half * 2, 0.036, 0.03], [0, open.high - 0.036, z + 0.05], m.iron);

  // The recess, grate and fire.
  const deep = 0.38;
  b.box([open.half * 2, open.high, 0.02], [0, 0, z - deep], m.soot);
  for (const s of [-1, 1]) b.box([0.02, open.high, deep + 0.04], [s * open.half, 0, z - deep / 2 + 0.02], m.soot);
  b.box([open.half * 2, 0.02, deep + 0.04], [0, open.high - 0.02, z - deep / 2 + 0.02], m.soot);
  b.box([1.5, 0.03, 0.92], [0, 0, z + 0.05], m.iron);
  const grate = open.half - 0.045;
  for (let i = 0; i < 4; i++)
    b.rod([-grate, 0.14 + i * 0.05, z + 0.02], [grate, 0.14 + i * 0.05, z + 0.02], 0.007, m.iron);
  for (const x of [-grate, grate]) {
    b.rod([x, 0.03, z + 0.02], [x, 0.36, z + 0.02], 0.012, m.iron);
    b.ball(0.022, [x, 0.375, z + 0.02], m.brass);
  }
  for (let i = 0; i < 26; i++) {
    const spot: Vec = [
      Math.sin(i * 2.4) * (grate - 0.04), 0.15 + (i % 3) * 0.045, z - 0.14 + Math.cos(i * 1.7) * 0.1,
    ];
    b.ball(0.042, spot, i % 3 ? m.coals : m.soot, 0.8);
  }
  const flames = [[-0.17, 0.12], [-0.11, 0.2], [-0.05, 0.27], [0.01, 0.22], [0.06, 0.29], [0.12, 0.18], [0.17, 0.13]];
  flames.forEach(([x, high], i) =>
    b.at([x * grate * 4, 0.24, z - 0.15 + (i % 3) * 0.045], 0, () => furniture.flame(b, m, high, i * 1.9)));

  // A brass fender.
  b.rod([-0.72, 0.15, z + 0.48], [0.72, 0.15, z + 0.48], 0.012, m.brass);
  for (let i = -8; i <= 8; i++) b.rod([i * 0.09, 0.03, z + 0.48], [i * 0.09, 0.15, z + 0.48], 0.004, m.brass);

  const shelf = 1.225;
  const depth = z + 0.13;
  b.at([0, shelf, depth], 0, () => b.part("Mantel clock", () => furniture.mantelClock(b, m)));
  for (const s of [-1, 1]) {
    const side = s < 0 ? "left" : "right";
    b.at([s * 0.62, shelf, depth], 0, () => b.part(`Dancing Hours vase, ${side}`, () => hoursVase(b, m)));
    b.at([s * 0.36, shelf, depth], 0, () => b.part(`Candlestick, ${side}`, () => furniture.candlestick(b, m)));
  }

  // A framed landscape on the right-hand wall, hung from the picture rail.
  b.at([RIGHT, 1.38, 0.05], -90, () => b.part("Picture", () => {
    b.box([0.94, 0.72, 0.03], [0, 0, 0.018], m.brass);
    b.box([0.86, 0.64, 0.03], [0, 0.04, 0.024], m.darkOak);
    b.add(new PlaneGeometry(0.72, 0.5).translate(0, 0.36, 0.041), m.picture);
    for (const s of [-1, 1]) b.rod([s * 0.3, 0.7, 0.02], [0, 1.02, 0.03], 0.002, m.brass);
  }));
}

/** The window: a thick outer wall, leaded lights, curtains and the garden beyond. */
function bay(b: Builder, m: furniture.Materials): void {
  const thick = 0.32;
  const x = LEFT - thick / 2;
  const { near, far, low, high } = WINDOW;
  const slab = (z0: number, z1: number, y0: number, y1: number) =>
    b.box([thick, y1 - y0, z1 - z0], [x - 0.002, y0, (z0 + z1) / 2], m.plaster);
  slab(BACK - 0.5, far, 0, CEILING);
  slab(near, FRONT + 4, 0, CEILING);
  slab(far, near, 0, low);
  slab(far, near, high, CEILING);
  // An outer back wall keeps the sun from slipping behind the paper.
  b.box([RIGHT - LEFT + 1, CEILING, 0.1], [0, 0, BACK - 0.52], m.plaster);

  const middle = (near + far) / 2;
  const width = near - far;
  const plane = LEFT - 0.17;
  b.box([thick + 0.1, 0.035, width + 0.12], [LEFT - 0.11, low - 0.02, middle], m.paint);
  for (const y of [low, high - 0.06]) b.box([0.07, 0.06, width], [plane, y, middle], m.paint);
  for (const f of [0, 1 / 3, 2 / 3, 1])
    b.box([0.07, high - low, 0.055], [plane, low, far + 0.0275 + f * (width - 0.055)], m.paint);
  b.box([0.06, 0.045, width], [plane, low + 0.88, middle], m.paint);
  for (let i = 1; i < 12; i++)
    if (i % 4) b.rod([plane, low, far + (i * width) / 12], [plane, high, far + (i * width) / 12], 0.005, m.lead);
  for (let i = 1; i < 9; i++)
    b.rod([plane, low + i * 0.148, far], [plane, low + i * 0.148, near], 0.005, m.lead);
  b.add(
    new PlaneGeometry(6, 4).rotateY(Math.PI / 2).translate(LEFT - 1.3, 1.5, middle),
    m.garden,
  );

  const pole = high + 0.07;
  b.rod([LEFT + 0.09, pole, far - 0.42], [LEFT + 0.09, pole, near + 0.42], 0.015, m.brass);
  for (const z of [far - 0.42, near + 0.42]) b.ball(0.032, [LEFT + 0.09, pole, z], m.brass);
  for (const z of [far - 0.19, near + 0.19])
    b.at([LEFT + 0.1, 0.05, z], 0, () =>
      b.part(z < middle ? "Curtain, far" : "Curtain, near", () => furniture.curtain(b, m, 0.4, pole - 0.06)));
}

/** Soft dark patches where furniture meets the floor. */
function shadows(spots: [x: number, z: number, width: number, depth: number][]): Group {
  const group = new Group();
  const material = new MeshBasicMaterial({
    map: softShadow(), transparent: true, depthWrite: false, toneMapped: false,
  });
  for (const [x, z, width, depth] of spots) {
    const patch = new Mesh(new PlaneGeometry(width, depth).rotateX(-Math.PI / 2), material);
    patch.position.set(x, 0.034, z);
    group.add(patch);
  }
  return group;
}

const SUN = { from: [-7.4, 3.2, 1.6], to: [0, 0.95, -1.6] } as const;

/**
 * Where the garden picture hangs for Blender, which cannot let the sun through it: `sun`
 * is the gap that the sunbeam needs at that distance. Sizes are in metres.
 */
export const GARDEN = (() => {
  const beyond = 6;
  const drift = (beyond * (SUN.from[2] - SUN.to[2])) / (SUN.to[0] - SUN.from[0]);
  const room = 0.25;
  return {
    distance: LEFT - 0.17 - beyond, width: 15, height: 10,
    sun: { far: WINDOW.far + drift - room, near: WINDOW.near + drift + room },
  };
})();

/** The sun as a small, distant disc, and a second window behind the camera. */
function daylight(scene: Scene): void {
  const sun = new SpotLight("#ffdcae", 0, 0, 0.32, 0.1, 2);
  sun.position.set(...SUN.from);
  sun.target.position.set(...SUN.to);
  sun.intensity = 6.5 * sun.position.distanceToSquared(sun.target.position);
  Object.assign(sun, { radius: 0.05 });

  const windowLight = new RectAreaLight("#eef2f2", 10, 2.4, 1.5);
  windowLight.position.set(0.2, 1.65, FRONT - 0.02);
  windowLight.lookAt(0, 1.4, BACK);
  // The visible flames are kept dim enough to hold their colour, so the fire's
  // light on the room comes from here.
  const glow = new RectAreaLight("#ff7a2e", 16, 0.4, 0.22);
  glow.position.set(0, 0.36, BREAST.z + 0.045);
  glow.lookAt(0, 0.3, FRONT);
  Object.assign(glow, { visibleToCameraRays: false });
  scene.add(sun, sun.target, windowLight, glow);
}

function lights(scene: Scene): void {
  scene.add(new HemisphereLight("#fff3dc", "#6b4a30", 1.15));

  const sun = new DirectionalLight("#ffdca6", 9);
  sun.position.set(...SUN.from);
  sun.target.position.set(...SUN.to);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 4, bottom: -4, near: 0.5, far: 16 });
  scene.add(sun, sun.target);

  const point = (color: string, power: number, reach: number, spot: Vec) => {
    const light = new PointLight(color, power, reach, 2);
    light.position.set(...spot);
    scene.add(light);
  };
  // Daylight spreading from the window, the fire, and the lamp.
  point("#fff0d2", 5, 7, [LEFT + 0.8, 1.7, -0.7]);
  point("#ff7a30", 1.3, 3.2, [0, 0.45, BREAST.z + 0.45]);
  point("#ffc47a", 1.5, 3, [2.02, 1.17, -1.8]);
}
