// Connects an app to sync. While sync is on it holds the app's data; while it
// is off, the app keeps its own, and nothing here is loaded.

import { rememberOn, wasOn, type Link } from './link.ts';
import { openLocal } from './local.ts';
import type { Conflict, Plain } from './merge.ts';
import { Sync, type Status, type SyncOptions } from './sync.ts';
import { showSync } from './ui.ts';

export interface HostOptions<T> extends Pick<SyncOptions, 'app' | 'version' | 'migrations' | 'kinds' | 'relay' | 'onLost'> {
  /** The data as records. `shared` is what they were last, for keeping things such as an order. */
  toPlain(data: T, shared: Plain): Plain;
  /** It must accept records with fields missing, and references to records deleted elsewhere. */
  fromPlain(plain: Plain): T;
  /** What the app holds now. */
  current(): T;
  isEmpty(data: T): boolean;
  /** What data contains, in words: "3 people, 41 doses". */
  describe(data: T): string;
  /** Puts this device's data together with what is shared; undefined if the person changed their mind. */
  combine?(mine: T, shared: T): Promise<T | undefined>;
  /** Data came from another device, or sync has just been turned on. */
  show(data: T, conflicts: Conflict[]): void;
  /** Sync has the data now: the app must delete its own copy, so that there are not two that differ. */
  forget(): void | Promise<void>;
  /** Sync is stopping: store `data` as the app's own, and throw if that fails. */
  keep(data: T): void | Promise<void>;
  exportCopy(): void;
  onStatus?(status: Status): void;
  /** Checks that prove the relay is current, for data where being out of date could do harm. */
  prove?: boolean;
}

export interface Host<T> {
  sync: Sync;
  /** To be put in the page by the app, under its own heading. */
  section: HTMLElement;
  readonly on: boolean;
  /** Rejects if the change could not be stored: tell the person. */
  save(data: T): Promise<void>;
  /** Saves only if nobody has changed anything the app has not seen. */
  claim(data: T): ReturnType<Sync['claim']>;
  follow(link: Link): void;
  /** Stops syncing and forgets the data here, for "Delete everything". Others are unaffected. */
  leave(): Promise<void>;
}

/** Throws SyncError 'update' if a newer version of the app stored the data. */
export async function openSync<T>(options: HostOptions<T>, link?: Link): Promise<Host<T>> {
  const { app } = options;
  const section = document.createElement('div');
  let on = false;
  let ui: ReturnType<typeof showSync> | undefined;
  const sync = new Sync({
    ...options,
    local: openLocal(`${app}:sync`),
    onChange(data, conflicts) {
      if (on) options.show(options.fromPlain(data), conflicts);
    },
    onStatus(status) {
      ui?.update();
      options.onStatus?.(status);
    },
  });
  const plain = (data: T) => options.toPlain(data, sync.data);
  const started = async () => {
    on = true;
    rememberOn(app, true);
    await options.forget();
    options.show(options.fromPlain(sync.data), sync.conflicts);
    sync.start();
    await sync.handedOver();
  };
  const { combine } = options;
  if (await sync.load()) {
    // If the app was closed while sync was being turned on or off, it still has
    // its own copy, which may hold what was not yet shared. That one counts.
    if (wasOn(app) || options.isEmpty(options.current())) await started();
    else if (sync.unfinished) {
      // The invite works only once, so go on with the space that it made.
      await sync.save(plain(options.current()));
      await started();
    } else await sync.leave();
  } else rememberOn(app, false);
  ui = showSync(
    section,
    {
      sync,
      current: () => plain(options.current()),
      stamp: () => JSON.stringify(options.current()),
      isEmpty: (data) => options.isEmpty(options.fromPlain(data)),
      describe: (data) => options.describe(options.fromPlain(data)),
      ...(combine && {
        combine: async (mine: Plain, shared: Plain) => {
          const both = await combine(options.fromPlain(mine), options.fromPlain(shared));
          return both && options.toPlain(both, shared);
        },
      }),
      started,
      async stopped(data) {
        await options.keep(options.fromPlain(data));
        on = false;
        rememberOn(app, false);
      },
      exportCopy: options.exportCopy,
    },
    link,
  );
  return {
    sync,
    section,
    get on() {
      return on;
    },
    save: (data) => sync.save(plain(data)),
    claim: (data) => sync.claim(plain(data)),
    follow: (found) => ui.follow(found),
    async leave() {
      await sync.leave();
      on = false;
      rememberOn(app, false);
    },
  };
}
