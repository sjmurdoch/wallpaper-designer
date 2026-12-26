import { HOME, type Look } from "./look";
import type { Pace } from "./pace";
import type { PhotoProgress, PhotoView } from "./photo";
import type { RoomView } from "./view";
import type { Paper } from "./wallpaper";

interface Options {
  canvas: HTMLCanvasElement;
  /** Lies over the room, and shows the photo once there is something to see. */
  photoCanvas: HTMLCanvasElement;
  pace: Pace;
  /** Draws the current design as wallpaper, or null while there is no image. */
  paper: () => Paper | null;
  /** Changes whenever `paper` would draw something different. */
  paperKey: () => string;
  /** Called whenever the status, pace or need for an update may have changed. */
  onChange: () => void;
}

const BENCHMARK_FRAMES = 4;

/** The share of a photo after which it looks better than the quick view. */
const PRESENTABLE = 0.1;

const sameLook = (a: Look, b: Look): boolean =>
  a.turn === b.turn && a.tilt === b.tilt && a.distance === b.distance;

/** Connects the room to the design, live or on demand as the pace allows. */
export class RoomController {
  state: "closed" | "loading" | "ready" | "failed" = "closed";
  /** True when the room does not show the latest design. */
  stale = false;
  /** True after live updates were turned off for being slow. */
  slowed = false;
  /** How the photo is getting on, or null when none has been asked for. */
  photo: PhotoProgress | "unavailable" | "lost" | null = null;
  /** Whether the photo covers the quick view. */
  photoShown = false;
  /** Counts photos, so that work for an abandoned one can be recognised. */
  private photoRun = 0;
  /** The view that the photo shows. */
  private photoLook: Look = { ...HOME };
  /**
   * The design that the photo's walls have. It is compared each time, as the
   * design can also change while the room is closed.
   */
  private photoPaper: string | null = null;
  private photoView: Promise<PhotoView> | null = null;
  private view: RoomView | null = null;
  /** The view to start with when the room is first opened. */
  private firstLook: Look = { ...HOME };
  private frame = 0;
  private repaper = false;

  constructor(private readonly options: Options) {
    this.bindLook();
  }

  async open(): Promise<void> {
    if (this.state === "loading") return;
    if (this.view) {
      this.state = "ready";
      this.update();
      return;
    }
    this.state = "loading";
    this.options.onChange();
    try {
      const [{ RoomView }, pictures] = await Promise.all([
        import("./view"), import("./pictures").then(({ loadPictures }) => loadPictures()),
      ]);
      // Let the loading message appear before the page is busy.
      await new Promise((resolve) => setTimeout(resolve, 30));
      this.view = new RoomView(this.options.canvas, pictures);
      this.view.setLook(this.firstLook);
      this.benchmark(this.view);
      this.state = "ready";
      this.stale = false;
    } catch (error) {
      console.warn("The room could not be drawn", error);
      this.state = "failed";
    }
    this.options.onChange();
  }

  /** The design changed: follow it if live, otherwise mark the room out of date. */
  designChanged(): void {
    if (this.state !== "ready") return;
    // Say so at once: the next drawing may be slow to arrive.
    if (this.photo) this.stopPhoto();
    if (this.options.pace.live) this.schedule(true);
    else {
      this.stale = true;
      this.options.onChange();
    }
  }

  /** Draw the latest design now, whatever the pace. */
  update(): void {
    this.repaper = true;
    this.draw();
  }

  redraw(): void {
    if (this.state === "ready") this.schedule(false);
  }

  /** Where the camera is, or would be when the room is first opened. */
  get look(): Look {
    return { ...(this.view?.look ?? this.firstLook) };
  }

  setLook(look: Look): void {
    this.firstLook = { ...look };
    this.view?.setLook(look);
    this.redraw();
  }

  /** Whether a photo is being rendered now. */
  get photoBusy(): boolean {
    return typeof this.photo === "object" && this.photo !== null && this.photo.stage !== "done";
  }

  /** Render one photo of the current design and view. It is never repeated unasked. */
  async takePhoto(): Promise<void> {
    if (this.state !== "ready" || !this.view) return;
    // Puts the camera where the photo is to be taken from.
    if (this.stale) this.update();
    else this.draw();
    this.dropPhoto();
    this.photoLook = this.look;
    const run = this.photoRun;
    this.photo = { stage: "preparing", share: 0 };
    this.options.onChange();
    try {
      this.photoView ??= import("./photo").then(({ PhotoView }) =>
        PhotoView.create(
          this.options.photoCanvas,
          (progress) => this.photoProgress(progress),
          () => this.photoLost(),
        ));
      const photo = await this.photoView;
      // It may have been stopped while the code was loading.
      if (run !== this.photoRun) return;
      const key = this.options.paperKey();
      const paper = key === this.photoPaper ? null : this.options.paper();
      this.photoPaper = key;
      await photo.take(paper, this.view.camera);
    } catch (error) {
      console.warn("The photo could not be rendered", error);
      // Losing the hardware is reported separately, and also breaks whatever was waiting on it.
      if (run === this.photoRun) this.abandonPhoto("unavailable");
    }
  }

  /** Stop rendering, or put away a finished photo, and go back to the quick view. */
  stopPhoto(): void {
    this.dropPhoto();
    this.options.onChange();
  }

  /** Stop work while the room is out of sight. */
  close(): void {
    this.dropPhoto();
  }

  resetLook(): void {
    this.view?.resetLook();
    this.redraw();
  }

  /** Draw and copy at once, because the browser clears the drawing afterwards. */
  save(done: (blob: Blob | null) => void): void {
    if (this.photoShown) {
      void this.photoView?.then((photo) => {
        photo.present();
        this.options.photoCanvas.toBlob(done, "image/png");
      });
      return;
    }
    this.update();
    this.options.canvas.toBlob(done, "image/png");
  }

  /** The room with the current design and view, as a file for Blender. */
  async exportForBlender(): Promise<Blob> {
    const paper = this.options.paper();
    if (!paper || !this.view) throw new Error("There is no room to export yet");
    // Puts the camera where it was last asked to be.
    if (!this.photo) this.draw();
    const { exportRoom } = await import("./blender");
    return exportRoom(paper, this.view.camera);
  }

  private dropPhoto(): void {
    this.photoRun++;
    this.photo = null;
    this.photoShown = false;
    void this.photoView?.then((photo) => photo.stop(), () => {});
  }

  /** The graphics hardware failed, which only matters to the person if a photo was in progress. */
  private photoLost(): void {
    const wanted = this.photoBusy || this.photoShown;
    this.abandonPhoto(wanted ? "lost" : null);
  }

  /** Give up, so that the next request starts afresh. */
  private abandonPhoto(reason: "unavailable" | "lost" | null): void {
    this.dropPhoto();
    this.photoView = null;
    this.photoPaper = null;
    this.photo = reason;
    this.options.onChange();
  }

  private photoProgress(progress: PhotoProgress): void {
    if (!this.photoBusy) return;
    this.photo = progress;
    if (progress.stage !== "preparing" && progress.share >= PRESENTABLE) this.photoShown = true;
    this.options.onChange();
  }

  private benchmark(view: RoomView): void {
    const run = () => {
      const paper = this.options.paper();
      if (paper) view.setPaper(paper);
      view.render();
    };
    const measure = () =>
      Array.from({ length: BENCHMARK_FRAMES }, () => {
        const start = performance.now();
        run();
        return performance.now() - start;
      });
    // The first frame compiles shaders and draws shadows, so it does not count.
    run();
    const { pace } = this.options;
    pace.start(measure());
    if (!pace.live && view.lowerResolution()) {
      run();
      pace.start(measure());
      if (!pace.live) {
        // Speed no longer matters, so draw it at its best.
        view.fullResolution();
        run();
      }
    }
  }

  private schedule(repaper: boolean): void {
    this.repaper ||= repaper;
    this.frame ||= requestAnimationFrame(() => this.draw());
  }

  private draw(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!this.view || this.state !== "ready") return;
    const start = performance.now();
    if (this.repaper) {
      const paper = this.options.paper();
      if (paper) this.view.setPaper(paper);
    }
    this.view.render();
    if (this.repaper) {
      this.stale = false;
      if (this.options.pace.record(performance.now() - start)) this.slowed = true;
    }
    this.repaper = false;
    // Redrawing alone, as after a click or a change of window size, leaves the photo be.
    if (this.photo && !sameLook(this.look, this.photoLook)) this.dropPhoto();
    this.options.onChange();
  }

  private bindLook(): void {
    const { canvas, pace } = this.options;
    canvas.addEventListener("webglcontextrestored", () => {
      this.view?.refreshShadows();
      this.redraw();
    });
    let last: [number, number] | null = null;
    const moved = () => {
      if (pace.live) this.redraw();
    };
    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      canvas.setPointerCapture(event.pointerId);
      last = [event.clientX, event.clientY];
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!last || !event.isPrimary) return;
      this.view?.turn((last[0] - event.clientX) * 0.12, (event.clientY - last[1]) * 0.08);
      last = [event.clientX, event.clientY];
      moved();
    });
    const end = () => {
      if (last) this.redraw();
      last = null;
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);

    let settle = 0;
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.view?.zoom(2 ** (Math.max(-60, Math.min(60, event.deltaY)) / 400));
      moved();
      window.clearTimeout(settle);
      settle = window.setTimeout(() => this.redraw(), 200);
    }, { passive: false });

    const keys: Record<string, () => void> = {
      ArrowLeft: () => this.view?.turn(-4, 0),
      ArrowRight: () => this.view?.turn(4, 0),
      ArrowUp: () => this.view?.turn(0, 3),
      ArrowDown: () => this.view?.turn(0, -3),
      "+": () => this.view?.zoom(0.92),
      "=": () => this.view?.zoom(0.92),
      "-": () => this.view?.zoom(1.09),
    };
    canvas.addEventListener("keydown", (event) => {
      const move = keys[event.key];
      if (!move || event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      move();
      this.redraw();
    });
  }
}
