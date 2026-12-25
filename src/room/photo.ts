import {
  MeshStandardMaterial, NeutralToneMapping, WebGPURenderer, type PerspectiveCamera, type Scene,
} from "three/webgpu";
import { initUNetFromURL } from "oidn-webgpu";
import weightsUrl from "oidn-weights/rt_hdr_alb_nrm.tza?url";
import { OIDNDenoiser, WebGPUPathTracer } from "three-gpu-pathtracer/webgpu";
import { loadPictures, type Pictures } from "./pictures";
import { createPhotoMaterials } from "./photo-materials";
import { createRoom } from "./scene";
import { exposureFor } from "./scale";
import { hang, lightness, type Paper } from "./wallpaper";

export type PhotoStage = "preparing" | "tracing" | "cleaning" | "done";

export interface PhotoProgress {
  stage: PhotoStage;
  /** Share of the samples taken, from 0 to 1. */
  share: number;
}

/**
 * Light paths traced for each pixel before the last of the grain is cleaned up.
 * Quality comes before speed here: the quick view is there for everything else.
 */
const SAMPLES = 160;
const BOUNCES = 10;

/** Path traces the room, following light as it bounces between the surfaces. */
export class PhotoView {
  private readonly wallpaper = new MeshStandardMaterial({ roughness: 0.9 });
  private readonly scene: Scene;
  private readonly tracer: WebGPUPathTracer;
  private frame = 0;
  private ready = false;
  private finished = false;
  private turn = 0;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly renderer: WebGPURenderer,
    pictures: Pictures,
    private readonly onProgress: (progress: PhotoProgress) => void,
  ) {
    this.scene = createRoom(this.wallpaper, createPhotoMaterials(pictures), true);
    renderer.toneMapping = NeutralToneMapping;
    this.tracer = new WebGPUPathTracer(renderer);
    this.tracer.maxSamples = SAMPLES;
    this.tracer.maxBounces = BOUNCES;
    this.tracer.targetFrameTime = 40;
    // Begin with little work in each frame. It soon grows to fill the time above, but
    // starting high can stall slow graphics hardware until the browser gives up on it.
    this.tracer.frameBudget = 10_000;
    const denoiser = new OIDNDenoiser({
      initUNetFromURL, auxWeightsUrl: new URL(weightsUrl, document.baseURI).href,
    });
    denoiser.addEventListener("error", ({ error }) => {
      // The picture is still good without it, only grainier.
      console.warn("The photo could not be cleaned up", error);
      this.finished = true;
    });
    this.tracer.setDenoiser(denoiser);
    this.tracer.addEventListener("progress", ({ stage, samples }) => {
      if (!this.frame) return;
      if (stage === "rendering") {
        if (samples) onProgress({ stage: "tracing", share: Math.min(1, samples.avg / SAMPLES) });
      } else onProgress({ stage: stage === "denoising" ? "cleaning" : "preparing", share: 0 });
    });
    this.tracer.addEventListener("complete", () => {
      // This arrives while a frame is being drawn, so the loop stops itself.
      this.finished = true;
    });
  }

  /** Rejects if the browser or graphics hardware cannot do this. */
  static async create(
    canvas: HTMLCanvasElement,
    onProgress: (progress: PhotoProgress) => void,
    onLost: () => void,
  ): Promise<PhotoView> {
    if (!(await navigator.gpu?.requestAdapter())) throw new Error("WebGPU is not available");
    const renderer = new WebGPURenderer({ canvas, antialias: false });
    await renderer.init();
    const view = new PhotoView(canvas, renderer, await loadPictures(), onProgress);
    renderer.onDeviceLost = () => {
      view.stop();
      onLost();
    };
    return view;
  }

  /** Start a new picture of the given paper, from the given camera. */
  async take(paper: Paper | null, camera: PerspectiveCamera): Promise<void> {
    this.stop();
    if (paper) {
      hang(this.wallpaper, paper, 1);
      this.renderer.toneMappingExposure = exposureFor(lightness(paper.tile));
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.canvas.clientWidth, this.canvas.clientHeight, false);
    this.finished = false;
    this.run();
    if (!this.ready) {
      // Asking again before the first scene is ready replaces the earlier request.
      const turn = ++this.turn;
      await this.tracer.setScene(this.scene, camera.clone());
      if (turn === this.turn) this.ready = true;
    } else {
      this.tracer.setCamera(camera.clone());
      if (paper) this.tracer.updateMaterials();
      this.tracer.reset();
    }
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** Draw again so that the canvas can be copied in the same moment. */
  present(): void {
    this.tracer.renderSample();
  }

  private run(): void {
    this.frame = requestAnimationFrame(() => {
      this.run();
      // The frame after the last one presents the cleaned-up picture.
      const last = this.finished;
      this.tracer.renderSample();
      if (!last) return;
      this.stop();
      this.onProgress({ stage: "done", share: 1 });
    });
  }
}
