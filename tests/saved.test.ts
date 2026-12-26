import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { createStore } from "../kit/src/data";
import { format, fromPlain, readSaved, toPlain, withDesign, withNewIds } from "../src/saved";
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

const files = createStore(format, {} as Storage);

test("an export comes back as it was, from every released version", () => {
  const saved = withDesign([], "Hall", "ferns.png", blue);
  expect(files.readExport(files.exportText(saved)).data).toEqual(saved);
  const v1 = files.readExport(readFileSync(new URL("fixtures/export-v1.json", import.meta.url), "utf8")).data;
  expect(v1).toEqual([{ id: "a1", name: "Hall", image: "ferns.png", design: blue }]);
  expect(() => files.readExport('{"app":"wallpaper-designer","version":1,"data":{}}')).toThrow("damaged");
});

test("an imported design that was deleted gets a new ID, and one that is here keeps its own", () => {
  const [here] = withDesign([], "Hall", "", blue);
  const [kept, back] = withNewIds([here, { ...here, id: "gone" }], [here]);
  expect(kept).toEqual(here);
  expect(back.id).not.toBe("gone");
});
