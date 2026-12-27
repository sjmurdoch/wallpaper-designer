import { showDataControls } from "../kit/src/data-controls.ts";
import { createStore, type DataFormat, type Store } from "../kit/src/data.ts";
import { ask } from "../kit/src/dom.ts";
import type { Host } from "../kit/src/sync/host.ts";
import { wasOn, watchLinks, type Link } from "../kit/src/sync/link.ts";
import type { Kinds, Plain } from "../kit/src/sync/merge.ts";
import { sanitize, type Design } from "./state";

const RELAY = "https://sync.dcs2002.org";
const APP = "wallpaper-designer";
const STORAGE_KEY = `${APP}:designs`;

/** A design kept under a name. Like a specification, it has the image's name but not the image. */
export interface Saved {
  id: string;
  name: string;
  image: string;
  design: Design;
}

/** A design is one thing: two versions of it are never mixed, and the later is kept. */
export const KINDS: Kinds = { design: {} };

export const toPlain = (saved: Saved[]): Plain =>
  ({ design: Object.fromEntries(saved.map(({ id, ...rest }) => [id, rest])) });

export const fromPlain = (plain: Plain): Saved[] =>
  readSaved(Object.entries(plain.design ?? {}).map(([id, value]) => ({ ...value, id })));

/** What is usable in saved or shared data, in the order it is listed. */
export function readSaved(input: unknown): Saved[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((item) => typeof item?.id === "string" && typeof item.name === "string")
    .map(({ id, name, image, design }) => ({
      id, name, image: typeof image === "string" ? image : "", design: sanitize(design),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
}

/** The exported file, with a version so that a later version of the app can still read it. */
export const format: DataFormat<Saved[]> = {
  app: APP,
  version: 1,
  migrations: {},
  validate(data) {
    if (!Array.isArray(data)) throw new Error("not a list of designs");
    return readSaved(data);
  },
};

/** With new IDs for those not here now, as a design that was deleted stays deleted on every device. */
export const withNewIds = (designs: Saved[], current: Saved[]): Saved[] =>
  designs.map((item) => (current.some(({ id }) => id === item.id) ? item : { ...item, id: crypto.randomUUID() }));

/** The list with this design in it, in place of any with the same name. */
export function withDesign(saved: Saved[], name: string, image: string, design: Design): Saved[] {
  const old = saved.find((item) => item.name.toLowerCase() === name.toLowerCase());
  const id = old?.id ?? crypto.randomUUID();
  return readSaved([...saved.filter((item) => item !== old), { id, name, image, design }]);
}

/**
 * The "Saved designs" section. While sync is on, it holds the designs and this
 * browser's storage does not, so that there are never two lists that differ.
 */
export function bindSaved(section: HTMLElement, options: {
  current: () => { design: Design; image: string };
  load: (saved: Saved) => void;
  /** Deletes the design being worked on from this browser. */
  forget: () => void;
}): void {
  const part = <T extends HTMLElement>(selector: string) => section.querySelector<T>(selector)!;
  const [form, name, list, note] = [part("form"), part<HTMLInputElement>("#design-name"), part("ul"), part("#saved-note")];
  const [sync, setUp] = [part("#sync"), part("#set-up-sync")];
  let saved: Saved[] = [];
  let host: Host<Saved[]> | undefined;
  let opening: Promise<void> | undefined;
  const describe = ({ length }: Saved[]) => (length === 1 ? "1 design" : `${length} designs`);

  const say = (text: string) => { note.textContent = text; };

  function store(next: Saved[]): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }
  function keep(next: Saved[], done: string): void {
    const failed = (error?: unknown) => say((error as { code?: string } | undefined)?.code === "update"
      ? "Not saved. A newer version of the app is open in another window. Close every window of the app, then open it again."
      : "There is no room to save this here. Download a specification instead.");
    try {
      if (host?.on) host.save(next).catch(failed);
      else store(next);
    } catch {
      failed();
      return;
    }
    saved = next;
    show();
    say(done);
  }

  function button(text: string, label: string, action: () => void): HTMLButtonElement {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = text;
    element.ariaLabel = label;
    element.addEventListener("click", action);
    return element;
  }
  function show(): void {
    list.replaceChildren(...saved.map((item) => {
      const row = document.createElement("li");
      row.append(
        button(item.name, `Open ${item.name}`, () => options.load(item)),
        button("Delete", `Delete ${item.name}`, () => void remove(item)),
      );
      return row;
    }));
  }
  async function remove(item: Saved): Promise<void> {
    const where = host?.on ? "It will be deleted on every device that syncs." : "This cannot be undone.";
    if (!(await ask(`Delete ${item.name}?`, [where], "Delete"))) return;
    keep(saved.filter(({ id }) => id !== item.id), `${item.name} deleted.`);
    name.focus();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const wanted = name.value.trim();
    if (!wanted) return;
    const { design, image } = options.current();
    const replaced = saved.some((item) => item.name.toLowerCase() === wanted.toLowerCase());
    keep(withDesign(saved, wanted, image, design), `${wanted} ${replaced ? "replaced" : "saved"}.`);
  });

  function readStored(): void {
    try {
      saved = readSaved(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]"));
    } catch {
      saved = [];
    }
    show();
  }

  async function open(link?: Link): Promise<void> {
    try {
      const { openSync } = await import("../kit/src/sync/host.ts");
      host = await openSync<Saved[]>({
        app: APP,
        version: 1,
        kinds: KINDS,
        relay: RELAY,
        toPlain,
        fromPlain,
        current: () => saved,
        isEmpty: (designs) => !designs.length,
        describe,
        combine: async (mine, shared) =>
          [...shared, ...mine.filter((item) => !shared.some(({ id }) => id === item.id))],
        show(designs) {
          saved = designs;
          show();
        },
        forget: () => localStorage.removeItem(STORAGE_KEY),
        keep(designs) {
          store(designs);
          saved = designs;
          show();
        },
        exportCopy: () => part("#saved-data button").click(),
      }, link);
      sync.replaceChildren(host.section);
      form.inert = false;
      say("");
    } catch (error) {
      console.warn("sync could not be opened", error);
      say("Sync could not be opened, so designs cannot be saved here just now. Close every window of the app, then try again. You can still download a specification.");
    }
  }
  const start = (link?: Link) => (opening ??= open(link));

  const files: Store<Saved[]> = {
    ...createStore(format),
    raw: () => (host?.on ? null : localStorage.getItem(STORAGE_KEY)),
    replace(designs) {
      if (!host?.on) store(designs);
    },
    deleteEverything() {
      localStorage.removeItem(STORAGE_KEY);
      options.forget();
    },
  };
  showDataControls(part("#saved-data"), {
    app: APP,
    store: files,
    current: () => (saved.length ? saved : undefined),
    describe,
    shared: () => host?.on ?? wasOn(APP),
    async deleteMore() {
      await opening;
      if (host?.on) await host.leave();
      else if (wasOn(APP)) throw new Error("sync could not be opened");
    },
    changed(designs = []) {
      if (host?.on) keep(withNewIds(designs, saved), "");
      else saved = designs;
      say("");
      show();
    },
  });

  setUp.addEventListener("click", () => void start());
  const link = watchLinks(APP, (found) => {
    if (host) host.follow(found);
    else void start(found);
    section.scrollIntoView();
  });
  // Another window may have saved a design.
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY && !host?.on) readStored();
  });
  if (wasOn(APP)) {
    form.inert = true;
    say("Opening your designs…");
  } else readStored();
  if (link || wasOn(APP)) void start(link).then(() => link && section.scrollIntoView());
}
