import {
  CanvasTexture, MathUtils, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap,
  PMREMGenerator, PerspectiveCamera, RepeatWrapping, SRGBColorSpace, Vector3, WebGLRenderer,
  type Scene,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { tileMapping } from "./scale";
import { PAPER_CENTRE, createRoom } from "./scene";

export interface Paper {
  tile: HTMLCanvasElement;
  /** Real size of the tile, in metres. */
  width: number;
  height: number;
}

const TARGET = new Vector3(-0.45, 1.24, -1.3);
const HOME = { turn: 27, tilt: 4, distance: 4.4 };
const RANGE = { turn: [-22, 40], tilt: [-6, 20], distance: [1.9, 4.6] } as const;

const limit = (value: number, [low, high]: readonly [number, number]) =>
  MathUtils.clamp(value, low, high);

export class RoomView {
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera = new PerspectiveCamera(46, 1, 0.05, 30);
  private readonly wallpaper = new MeshStandardMaterial({ roughness: 0.92 });
  private look = { ...HOME };
  private pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // Nothing that casts a shadow ever moves.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.scene = createRoom(this.wallpaper);
    const environment = new PMREMGenerator(this.renderer);
    this.scene.environment = environment.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    environment.dispose();
  }

  setPaper({ tile, width, height }: Paper): void {
    const texture = new CanvasTexture(tile);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const { repeat, offset } = tileMapping(width, height, PAPER_CENTRE);
    texture.repeat.set(...repeat);
    texture.offset.set(...offset);
    // The first texture changes the shader. Later ones only swap the image.
    if (!this.wallpaper.map) this.wallpaper.needsUpdate = true;
    this.wallpaper.map?.dispose();
    this.wallpaper.map = texture;
  }

  /** Draw the room, and wait for the graphics hardware to finish. */
  render(): void {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Keep a useful width of the room in view on tall screens.
    this.camera.fov = MathUtils.clamp(46 + (1.35 - this.camera.aspect) * 22, 42, 66);
    this.camera.updateProjectionMatrix();
    const { turn, tilt, distance } = this.look;
    this.camera.position
      .setFromSphericalCoords(
        distance, MathUtils.degToRad(90 - tilt), MathUtils.degToRad(turn),
      )
      .add(TARGET);
    this.camera.lookAt(TARGET);
    this.renderer.render(this.scene, this.camera);
    // Reading one pixel is the only dependable way to wait for the drawing.
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  /** Try a lower resolution. Returns false if it is already at the lowest. */
  lowerResolution(): boolean {
    if (this.pixelRatio <= 1) return false;
    this.pixelRatio = 1;
    return true;
  }

  fullResolution(): void {
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  }

  turn(degrees: number, tilt: number): void {
    this.look.turn = limit(this.look.turn + degrees, RANGE.turn);
    this.look.tilt = limit(this.look.tilt + tilt, RANGE.tilt);
  }

  zoom(ratio: number): void {
    this.look.distance = limit(this.look.distance * ratio, RANGE.distance);
  }

  resetLook(): void {
    this.look = { ...HOME };
  }
}
