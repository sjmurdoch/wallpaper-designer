import { expect, test } from "vitest";
import { fromPlain, readSaved, toPlain, withDesign } from "../src/saved";
import { DEFAULTS } from "../src/state";

const blue = { ...DEFAULTS, hue: 90, cropLeft: 0.1 };

test("a design comes back as it was, from this browser or another device", () => {
  const saved = withDesign([], "Hall", "ferns.png", blue);
  expect(saved).toMatchObject([{ name: "Hall", image: "ferns.png", design: blue }]);
  expect(readSaved(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  expect(fromPlain(toPlain(saved))).toEqual(saved);
});

test("the same name replaces, and keeps its place among other devices", () => {
  const first = withDesign([], "Hall", "ferns.png", blue);
  const next = withDesign(first, "hall", "ivy.png", { ...DEFAULTS });
  expect(next).toEqual([{ id: first[0].id, name: "hall", image: "ivy.png", design: DEFAULTS }]);
  expect(withDesign(next, "Attic", "", blue).map((item) => item.name)).toEqual(["Attic", "hall"]);
});

test("damaged data loses only what cannot be read", () => {
  expect(readSaved(null)).toEqual([]);
  const [only, ...rest] = readSaved([null, { id: 1, name: "x" }, { id: "a", name: "A", design: { hue: 9999 } }]);
  expect(rest).toEqual([]);
  expect(only).toEqual({ id: "a", name: "A", image: "", design: { ...DEFAULTS, hue: 180 } });
});
