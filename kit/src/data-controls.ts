// The "Your data" section: export, import and delete everything.

import { DataError, type Store } from './data.ts';
import { ask, make } from './dom.ts';

export interface DataControlsOptions<T> {
  store: Store<T>;
  /** The app's name, for the export's file name. */
  app: string;
  /** What the app holds now; undefined if there is nothing, or it cannot be read. */
  current(): T | undefined;
  /** What data contains, in words: "3 people, 41 doses". */
  describe(data: T): string;
  /** Called after an import (with the new data) or a deletion (with undefined). */
  changed(data: T | undefined): void;
  /** True while sync is on, so that an import is said to change every device. */
  shared?(): boolean;
  /** Deletes anything kept outside the store, such as an IndexedDB database. */
  deleteMore?(): Promise<void>;
}

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  make('a', { href: url, download: name }).click();
  // Revoking at once can cancel the download.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const day = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Fills `section`, which should already have its heading. */
export function showDataControls<T>(section: HTMLElement, options: DataControlsOptions<T>): void {
  const { store, describe } = options;
  const status = make('p');
  status.setAttribute('role', 'status');
  const say = (text: string) => (status.textContent = text);
  const attempt = async (work: () => void | Promise<void>) => {
    try {
      say('');
      await work();
    } catch (error) {
      if (!(error instanceof DataError)) console.error(error);
      say(error instanceof DataError ? error.message : 'That did not work. Nothing was changed.');
    }
  };

  const exportNow = () => {
    const data = options.current();
    const name = `${options.app}-${new Date().toISOString().slice(0, 10)}`;
    if (data !== undefined) {
      download(store.exportText(data), `${name}.json`);
      say(`Exported ${describe(data)}. Check that the file has been saved.`);
    } else if (store.raw() !== null) {
      // Unreadable here, but perhaps not to a newer version, or a person.
      download(store.raw()!, `${name}-unread.json`);
      say('Exported the saved data as it is. This version of the app cannot read it.');
    } else {
      say('There is nothing to export.');
    }
  };

  const file = make('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.addEventListener('change', () =>
    attempt(async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      const text = await chosen.text();
      file.value = ''; // so that choosing the same file again is noticed
      const incoming = store.readExport(text);
      const now = options.current();
      const agreed = await ask(
        'Replace your data?',
        [
          `The file has ${describe(incoming.data)}` + (incoming.exportedAt ? `, exported ${day(incoming.exportedAt)}.` : '.'),
          now === undefined ? 'It will replace anything saved here.' : `It will replace what is here now: ${describe(now)}.`,
          ...(options.shared?.() ? ['This changes it on every device that syncs, not only this one.'] : []),
        ],
        'Replace',
      );
      if (!agreed) return;
      store.replace(incoming.data);
      options.changed(incoming.data);
      say(`Imported ${describe(incoming.data)}.`);
    }),
  );

  const remove = () =>
    attempt(async () => {
      const now = options.current();
      const agreed = await ask(
        'Delete everything?',
        [
          now === undefined ? 'This deletes anything saved in this browser.' : `This deletes ${describe(now)} from this browser.`,
          ...(options.shared?.() ? ['Your other devices keep their copies. This one stops syncing.'] : []),
          'It cannot be undone. Export first if you might want it again. Files you have exported are not deleted.',
        ],
        'Delete everything',
      );
      if (!agreed) return;
      await options.deleteMore?.();
      store.deleteEverything();
      options.changed(undefined);
      say('Everything has been deleted from this browser.');
    });

  const button = (textContent: string, onclick: () => void, className = '') =>
    make('button', { type: 'button', textContent, onclick, className });
  section.append(
    button('Export', () => void attempt(exportNow)), ' ',
    button('Import…', () => file.click()), ' ',
    button('Delete everything…', () => void remove(), 'danger'),
    file, status,
  );
}
