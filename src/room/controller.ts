import type { Pace } from "./pace";
import type { Paper, RoomView } from "./view";

interface Options {
  canvas: HTMLCanvasElement;
  pace: Pace;
  /** Draws the current design as wallpaper, or null while there is no image. */
  paper: () => Paper | null;
  /** Called whenever the status, pace or need for an update may have changed. */
  onChange: () => void;
}

const BENCHMARK_FRAMES = 4;

/** Connects the room to the design, live or on demand as the pace allows. */
export class RoomController {
  state: "closed" | "loading" | "ready" | "failed" = "closed";
  /** True when the room does not show the latest design. */
  stale = false;
  /** True after live updates were turned off for being slow. */
  slowed = false;
  private view: RoomView | null = null;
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
      const { RoomView } = await import("./view");
      // Let the loading message appear before the page is busy.
      await new Promise((resolve) => setTimeout(resolve, 30));
      this.view = new RoomView(this.options.canvas);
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
    if (this.options.pace.live) this.schedule(true);
    else if (!this.stale) {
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

  resetLook(): void {
    this.view?.resetLook();
    this.redraw();
  }

  /** Draw and copy at once, because the browser clears the drawing afterwards. */
  save(done: (blob: Blob | null) => void): void {
    this.update();
    this.options.canvas.toBlob(done, "image/png");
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
    this.options.onChange();
  }

  private bindLook(): void {
    const { canvas, pace } = this.options;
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
