import {
  CanvasTexture, DirectionalLight, DoubleSide, Group, Mesh, MeshStandardMaterial, NoColorSpace,
  PlaneGeometry, RectAreaLight, SpotLight, Vector3, type BufferGeometry, type Light, type Material,
  type Object3D, type PerspectiveCamera, type Scene, type Texture,
} from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { context, createCanvas } from "../render";
import { createPhotoMaterials } from "./photo-materials";
import { loadPictures } from "./pictures";
import { metresPerUnit, slopes } from "./relief-export";
import { exposureFor } from "./scale";
import { createRoom, GARDEN } from "./scene";
import { hang, lightness, type Paper } from "./wallpaper";

/** glTF measures light in lumens, and Blender divides by this to get watts. */
const LUMENS_PER_WATT = 683;

const COPYRIGHT =
  "Photographs of the fireplace tiles © Victoria and Albert Museum, London, for non-commercial use only.";

/** The furnished room as a binary glTF file, which Blender can import. */
export async function exportRoom(paper: Paper, camera: PerspectiveCamera): Promise<Blob> {
  const wallpaper = new MeshStandardMaterial({ roughness: 0.9 });
  hang(wallpaper, paper, 1);
  const materials = createPhotoMaterials(await loadPictures());
  const scene = createRoom(wallpaper, materials, true, true);
  scene.name = "Wallpaper designer room";
  wallpaper.name = "Wallpaper";
  for (const [key, material] of Object.entries(materials)) material.name ||= title(key);

  // The format has nowhere to put the exposure, so it goes into the lights.
  const exposure = exposureFor(lightness(paper.tile));
  const used = meshesByMaterial(scene);
  for (const [material, geometries] of used) prepare(material, geometries, exposure);
  // Notes to ourselves would otherwise be written to the file.
  for (const geometry of [...used.values()].flat()) geometry.userData = {};
  scene.traverse((object) => {
    // What is not a piece of furniture is named after what it is made of.
    if (object instanceof Mesh) object.name ||= (object.material as Material).name;
    else if (object instanceof Group) object.name ||= "Room";
  });
  moveGarden(scene, materials.garden);
  replaceLights(scene, exposure);

  const view = camera.clone();
  view.name = "View from the app";
  scene.add(view);

  const exporter = new GLTFExporter();
  exporter.register((writer) => ({
    afterParse() {
      // The writer's own type leaves this out.
      const { json } = writer as unknown as { json: { asset: { copyright?: string } } };
      json.asset.copyright = COPYRIGHT;
    },
  }));
  try {
    const file = await exporter.parseAsync(scene, { binary: true });
    return new Blob([file as ArrayBuffer], { type: "model/gltf-binary" });
  } finally {
    for (const [material, geometries] of used) {
      for (const value of Object.values(material)) if (isTexture(value)) value.dispose();
      material.dispose();
      for (const geometry of geometries) geometry.dispose();
    }
  }
}

const isTexture = (value: unknown): value is Texture =>
  typeof value === "object" && value !== null && "isTexture" in value;

/** "darkOak" becomes "Dark oak". */
const title = (key: string): string => {
  const words = key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  return words[0].toUpperCase() + words.slice(1);
};

function meshesByMaterial(scene: Scene): Map<MeshStandardMaterial, BufferGeometry[]> {
  const used = new Map<MeshStandardMaterial, BufferGeometry[]>();
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    for (const material of [object.material].flat() as Material[]) {
      if (!(material instanceof MeshStandardMaterial)) continue;
      used.set(material, [...(used.get(material) ?? []), object.geometry]);
    }
  });
  return used;
}

function prepare(material: MeshStandardMaterial, geometries: BufferGeometry[], exposure: number): void {
  material.userData = {};
  material.emissiveIntensity *= exposure;
  // Colours need no more than JPEG. Relief does, because its faults would catch the light.
  for (const texture of [material.map, material.emissiveMap])
    if (texture) texture.userData.mimeType = "image/jpeg";
  if (!material.bumpMap) return;
  const size = metresPerUnit(geometries, material);
  material.normalMap = normalMap(material.bumpMap, material.bumpScale, size);
  material.bumpMap = null;
  material.bumpScale = 1;
}

/** Turn heights, in shares of `depth` metres, into the direction that each point faces. */
function normalMap(bump: Texture, depth: number, size: { u: number; v: number }): Texture {
  const image = bump.image as HTMLCanvasElement | HTMLImageElement;
  const { width, height } = image;
  const canvas = createCanvas(width, height);
  const ctx = context(canvas);
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height);
  const { repeat, offset, wrapS, wrapT, flipY, colorSpace } = bump;
  slopes(pixels.data, width, height, {
    across: (depth * width * repeat.x) / size.u,
    up: (depth * height * repeat.y) / size.v,
    linear: colorSpace === NoColorSpace,
  });
  ctx.putImageData(pixels, 0, 0);
  const texture = new CanvasTexture(canvas);
  Object.assign(texture, { wrapS, wrapT, flipY });
  texture.repeat.copy(repeat);
  texture.offset.copy(offset);
  return texture;
}

/**
 * Hang the garden picture further off, in two halves with a gap where the sun comes in.
 * From inside, the window only ever shows the nearer half.
 */
function moveGarden(scene: Scene, material: MeshStandardMaterial): void {
  scene.traverse((object) => {
    if (object instanceof Mesh && object.material === material) object.visible = false;
  });
  const { distance, sun, width, height } = GARDEN;
  const garden = new Group();
  garden.name = "Garden";
  for (const [name, z] of [["Garden view", sun.far - width / 2], ["Garden light", sun.near + width / 2]] as const) {
    const half = new Mesh(new PlaneGeometry(width, height).rotateY(Math.PI / 2), material);
    half.name = name;
    half.position.set(distance, 1.5, z);
    garden.add(half);
  }
  scene.add(garden);
}

/** Swap lights that the format lacks for ones that give the same light. */
function replaceLights(scene: Scene, exposure: number): void {
  const lights: Light[] = [];
  scene.traverse((object) => {
    if ("isLight" in object) lights.push(object as Light);
  });
  for (const light of lights) {
    scene.updateMatrixWorld();
    let swap: Object3D | null = null;
    if (light instanceof SpotLight) {
      // The sun, in lux where it falls.
      const to = light.target.getWorldPosition(new Vector3());
      const from = light.getWorldPosition(new Vector3());
      const lux = light.intensity / from.distanceToSquared(to);
      swap = aimed(new DirectionalLight(light.color, lux * exposure * LUMENS_PER_WATT), from, to);
      swap.name = "Sun";
      light.target.removeFromParent();
    } else if (light instanceof RectAreaLight) {
      const from = light.getWorldPosition(new Vector3());
      const ahead = from.clone().add(new Vector3(0, 0, -1).applyQuaternion(light.quaternion));
      if ("visibleToCameraRays" in light) {
        // A panel would be seen, so this one becomes a wide spotlight.
        const candela = light.intensity * light.width * light.height * exposure;
        swap = aimed(new SpotLight(light.color, candela * LUMENS_PER_WATT, 0, 1.45, 1, 2), from, ahead);
        swap.name = "Firelight";
      } else {
        const glow = new MeshStandardMaterial({
          name: "Window light", color: "#000", emissive: light.color, side: DoubleSide,
          emissiveIntensity: light.intensity * exposure,
        });
        swap = new Mesh(new PlaneGeometry(light.width, light.height), glow);
        swap.name = "Window light behind the camera";
        swap.position.copy(from);
        swap.quaternion.copy(light.quaternion);
      }
    }
    if (!swap) continue;
    light.removeFromParent();
    scene.add(swap);
  }
}

function aimed<T extends DirectionalLight | SpotLight>(light: T, from: Vector3, to: Vector3): T {
  light.position.copy(from);
  light.lookAt(to);
  light.add(light.target);
  light.target.position.set(0, 0, -1);
  return light;
}
