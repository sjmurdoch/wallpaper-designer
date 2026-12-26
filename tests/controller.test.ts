import { beforeEach, describe, expect, it, vi } from "vitest";
import { RoomController } from "../src/room/controller";
import type { Pace } from "../src/room/pace";
import type { Paper } from "../src/room/wallpaper";

const taken = vi.hoisted(() => [] as unknown[]);
let lost = () => {};

vi.mock("../src/room/pictures", () => ({ loadPictures: async () => ({}) }));
vi.mock("../src/room/view", () => ({
  RoomView: class {
    look = { turn: 0, tilt: 0, distance: 1 };
    camera = {};
    setLook() {}
    setPaper() {}
    render() {}
  },
}));
vi.mock("../src/room/photo", () => ({
  PhotoView: {
    create: async (_canvas: unknown, _progress: unknown, onLost: () => void) => {
      lost = onLost;
      return { take: async (paper: unknown) => void taken.push(paper), stop() {} };
    },
  },
}));

describe("a photo's wallpaper", () => {
  let design = "stripes";
  let room: RoomController;
  beforeEach(async () => {
    taken.length = 0;
    design = "stripes";
    room = new RoomController({
      canvas: { addEventListener() {} } as unknown as HTMLCanvasElement,
      photoCanvas: {} as HTMLCanvasElement,
      pace: { live: true, start() {}, record: () => false } as unknown as Pace,
      paper: () => design as unknown as Paper,
      paperKey: () => design,
      onChange() {},
    });
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    await room.open();
    await room.takePhoto();
  });

  it("is sent once for each design", async () => {
    await room.takePhoto();
    expect(taken).toEqual(["stripes", null]);
  });
  it("follows a design changed in the room", async () => {
    design = "spots";
    room.designChanged();
    await room.takePhoto();
    expect(taken).toEqual(["stripes", "spots"]);
  });
  it("follows a design changed while the room was closed", async () => {
    room.close();
    design = "spots";
    await room.open();
    await room.takePhoto();
    expect(taken).toEqual(["stripes", "spots"]);
  });
  it("is sent again after the graphics hardware fails", async () => {
    lost();
    await room.takePhoto();
    expect(taken).toEqual(["stripes", "stripes"]);
  });
});
