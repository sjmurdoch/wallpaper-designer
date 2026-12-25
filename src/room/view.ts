import {
  MathUtils, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap,
  PMREMGenerator, PerspectiveCamera, Vector3, WebGLRenderer,
  type Scene,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { HOME, RANGE, TARGET, type Look } from "./look";
import { createMaterials } from "./furniture";
import type { Pictures } from "./pictures";
import { createRoom } from "./scene";
import { hang, type Paper } from "./wallpaper";

const CENTRE = new Vector3(...TARGET);

const limit = (value: number, [low, high]: readonly [number, number]) =>
  MathUtils.clamp(value, low, high);

export class RoomView {
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  readonly camera = new PerspectiveCamera(46, 1, 0.05, 30);
  private readonly wallpaper = new MeshStandardMaterial({ roughness: 0.92 });
  look: Look = { ...HOME };
  private pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  constructor(private readonly canvas: HTMLCanvasElement, pictures: Pictures) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // Nothing that casts a shadow ever moves.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.scene = createRoom(this.wallpaper, createMaterials(pictures));
    const environment = new PMREMGenerator(this.renderer);
    this.scene.environment = environment.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    environment.dispose();
  }

  setPaper(paper: Paper): void {
    hang(this.wallpaper, paper, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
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
      .add(CENTRE);
    this.camera.lookAt(CENTRE);
    this.renderer.render(this.scene, this.camera);
    // Reading one pixel is the only dependable way to wait for the drawing.
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  /** Shadows are drawn once and kept, so they must be redrawn if they are lost. */
  refreshShadows(): void {
    this.renderer.shadowMap.needsUpdate = true;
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

  setLook({ turn, tilt, distance }: Look): void {
    this.look = {
      turn: limit(turn, RANGE.turn), tilt: limit(tilt, RANGE.tilt),
      distance: limit(distance, RANGE.distance),
    };
  }

  resetLook(): void {
    this.look = { ...HOME };
  }
}
