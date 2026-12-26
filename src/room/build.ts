import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, CylinderGeometry, Euler, Float32BufferAttribute, Group,
  LatheGeometry, Matrix4, Mesh, Quaternion, SphereGeometry, Vector2, Vector3, type Material,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Vec = readonly [number, number, number];

/**
 * Collects simple shapes and merges them into one mesh per material, so the
 * whole room takes a few dozen draw calls. Sizes are in metres, and shapes are
 * positioned by the centre of their base.
 */
export class Builder {
  private readonly parts = new Map<Material, BufferGeometry[]>();
  private frame = new Matrix4();
  /** Whole pieces of furniture, kept apart from the rest. */
  private readonly pieces: Mesh[] = [];

  /** With `separate`, each part is a mesh of its own, with several materials. */
  constructor(private readonly separate = false) {}

  /** Mark what is added inside `build` as one thing, which may be moved on its own. */
  part(name: string, build: () => void): void {
    if (!this.separate) return build();
    const outer = new Map(this.parts);
    this.parts.clear();
    build();
    const materials = [...this.parts.keys()];
    const merged = materials.map((material) => mergeGeometries(this.parts.get(material) ?? []));
    // Sharing corners makes for a smaller file, and meshes that are easier to edit.
    const geometry = mergeVertices(mergeGeometries(merged, true).applyMatrix4(this.frame.clone().invert()));
    geometry.userData.materials = materials;
    const mesh = new Mesh(geometry, materials);
    mesh.name = name;
    mesh.applyMatrix4(this.frame);
    this.pieces.push(mesh);
    this.parts.clear();
    for (const [material, geometries] of outer) this.parts.set(material, geometries);
  }

  /** Place everything added inside `build` at a position, turned about the vertical. */
  at(position: Vec, degrees: number, build: () => void): void {
    const outer = this.frame;
    this.frame = outer.clone().multiply(
      new Matrix4()
        .makeRotationY((degrees * Math.PI) / 180)
        .setPosition(...position),
    );
    build();
    this.frame = outer;
  }

  add(geometry: BufferGeometry, material: Material, matrix = new Matrix4()): void {
    const plain = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(plain.attributes))
      if (!["position", "normal", "uv"].includes(name)) plain.deleteAttribute(name);
    plain.applyMatrix4(matrix).applyMatrix4(this.frame);
    const list = this.parts.get(material);
    if (list) list.push(plain);
    else this.parts.set(material, [plain]);
  }

  box(size: Vec, base: Vec, material: Material, rotation: Vec = [0, 0, 0]): void {
    this.add(grained(bevelled(size), size), material, place(size[1], base, rotation));
  }

  /** A beam along x, squared by hand, so that its faces and edges waver by about a centimetre. */
  hewn(size: Vec, base: Vec, material: Material): void {
    const beam = grained(new BoxGeometry(...size, Math.round(size[0] / 0.06), 8, 8), size);
    const { position } = beam.attributes;
    for (let i = 0; i < position.count; i++) {
      const p = new Vector3().fromBufferAttribute(position, i);
      const [sy, sz] = [(2 * p.y) / size[1], (2 * p.z) / size[2]];
      // Where the beam lies in the room sets the waver, so that no two are alike.
      const waver = (around: number) => {
        const x = p.x + base[2] * 7 + around * 3;
        return (Math.sin(x * 2.3) + 0.7 * Math.sin(x * 5.9 + around) + 0.5 * Math.sin(x * 13.7 + around * 2)) / 2.2;
      };
      // The corners were bark or were knocked off, more in some places than others.
      const corner = Math.abs(sy * sz) > 0.99 ? 0.011 + 0.007 * waver(sy + 2 * sz + 4) : 0;
      position.setY(i, p.y - sy * corner + 0.005 * sy * waver(sz + 1));
      position.setZ(i, p.z - sz * corner + 0.005 * sz * waver(sy + 5));
    }
    beam.computeVertexNormals();
    this.add(beam, material, place(size[1], base, [0, 0, 0]));
  }

  cushion(size: Vec, base: Vec, material: Material, rotation: Vec = [0, 0, 0]): void {
    const radius = Math.min(...size) * 0.42;
    this.add(grained(new RoundedBoxGeometry(...size, 4, radius), size), material, place(size[1], base, rotation));
  }

  /** A turned shape from [radius, height] points. */
  turned(
    profile: [number, number][], base: Vec, material: Material,
    mapping: TurnedMapping = "metres", segments = 28,
  ): void {
    const points = profile.map(([r, y]) => new Vector2(r, y));
    const shape = new LatheGeometry(points, segments);
    mapTurned(shape, points, mapping);
    this.add(shape, material, new Matrix4().setPosition(...base));
  }

  ball(radius: number, centre: Vec, material: Material, squash = 1): void {
    this.add(
      new SphereGeometry(radius, 24, 16),
      material,
      new Matrix4().makeScale(1, squash, 1).setPosition(...centre),
    );
  }

  rod(from: Vec, to: Vec, radius: number, material: Material): void {
    const a = new Vector3(...from);
    const b = new Vector3(...to);
    const length = a.distanceTo(b);
    const turn = new Quaternion().setFromUnitVectors(
      new Vector3(0, 1, 0),
      b.clone().sub(a).normalize(),
    );
    const shape = new CylinderGeometry(radius, radius, length, 12);
    const { uv } = shape.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * radius, uv.getY(i) * length);
    this.add(
      shape,
      material,
      new Matrix4().compose(a.add(b).multiplyScalar(0.5), turn, new Vector3(1, 1, 1)),
    );
  }

  /** An upright wall panel from a to b, seen from the left-hand side of its reverse. */
  wall(
    [ax, az]: readonly [number, number], [bx, bz]: readonly [number, number],
    low: number, high: number, start: number, material: Material,
  ): void {
    const length = Math.hypot(bx - ax, bz - az);
    const normal = [-(bz - az) / length, 0, (bx - ax) / length];
    const corners = [
      [ax, low, az, start, low], [bx, low, bz, start + length, low],
      [bx, high, bz, start + length, high],
      [ax, low, az, start, low], [bx, high, bz, start + length, high], [ax, high, az, start, high],
    ];
    const geometry = new BufferGeometry();
    geometry.setAttribute("position",
      new Float32BufferAttribute(corners.flatMap((c) => c.slice(0, 3)), 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(corners.flatMap(() => normal), 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(corners.flatMap((c) => c.slice(3)), 2));
    this.add(geometry, material);
  }

  finish(): Group {
    const group = new Group();
    for (const [material, geometries] of this.parts) {
      const mesh = new Mesh(mergeGeometries(geometries), material);
      // Glowing and see-through surfaces let the light past.
      mesh.castShadow = !material.transparent && !material.userData.glows;
      mesh.receiveShadow = !material.userData.glows;
      group.add(mesh);
      for (const g of geometries) g.dispose();
    }
    this.parts.clear();
    if (this.pieces.length) group.add(...this.pieces);
    return group;
  }
}

function place(height: number, base: Vec, rotation: Vec): Matrix4 {
  const turn = new Quaternion().setFromEuler(new Euler(...rotation));
  // Rotation is about the middle of the base.
  return new Matrix4()
    .compose(new Vector3(...base), turn, new Vector3(1, 1, 1))
    .multiply(new Matrix4().makeTranslation(0, height / 2, 0));
}

/** Real edges are never perfectly sharp, and catch the light. */
function bevelled(size: Vec): BufferGeometry {
  const radius = Math.min(0.004, Math.min(...size) * 0.3);
  return new RoundedBoxGeometry(...size, 2, radius);
}

/** Round off a [radius, height] outline into a flowing curve through the same points. */
export function smooth(profile: [number, number][], steps = 48): [number, number][] {
  // This kind of curve does not overshoot where points are close together.
  const curve = new CatmullRomCurve3(profile.map(([r, y]) => new Vector3(r, y, 0)), false, "centripetal");
  return curve.getSpacedPoints(steps).map(({ x, y }) => [Math.max(0, x), y]);
}

/**
 * How a texture covers a turned shape: in metres around and along it, once
 * around and along it, or in metres as seen from above.
 */
export type TurnedMapping = "metres" | "wrapped" | "flat";

function mapTurned(shape: BufferGeometry, points: Vector2[], mapping: TurnedMapping): void {
  const { position, uv } = shape.attributes;
  const along = [0];
  points.slice(1).forEach((p, i) => along.push(along[i] + p.distanceTo(points[i])));
  const total = along[along.length - 1];
  const widest = Math.max(...points.map((p) => p.x));
  for (let i = 0; i < position.count; i++) {
    const distance = along[i % points.length];
    if (mapping === "flat") uv.setXY(i, position.getX(i), position.getZ(i));
    else if (mapping === "wrapped") uv.setY(i, distance / total);
    else uv.setXY(i, uv.getX(i) * 2 * Math.PI * widest, distance);
  }
}

let offset = 0;

/** Texture coordinates in metres, with the grain along the longest side. */
function grained(geometry: BufferGeometry, size: Vec): BufferGeometry {
  const long = size.indexOf(Math.max(...size));
  const { position, normal, uv } = geometry.attributes;
  offset = (offset + 0.37) % 1;
  for (let i = 0; i < position.count; i++) {
    const p = [position.getX(i), position.getY(i), position.getZ(i)];
    const n = [normal.getX(i), normal.getY(i), normal.getZ(i)].map(Math.abs);
    const facing = n.indexOf(Math.max(...n));
    const [across, along] = facing === long
      // The ends show the layers through the thickness.
      ? [0, 1, 2].filter((axis) => axis !== long).sort((a, b) => size[a] - size[b])
      : [[0, 1, 2].find((axis) => axis !== long && axis !== facing) ?? 0, long];
    uv.setXY(i, p[across] + offset, p[along] + offset);
  }
  return geometry;
}
