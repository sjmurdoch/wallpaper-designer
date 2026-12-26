// Saved data: versions, migration, export, import and deletion.
//
// The rules:
// - Data always carries its schema version. Each version has one migration, to
//   the next, and none is ever removed, so any old copy or export can be read.
// - Data that cannot be read is never overwritten. It may be from a newer
//   version of the app, and is someone's only copy.
// - An import is checked and migrated in full before anything is replaced.
// - Deleting removes every copy this app made, and nothing of another app's:
//   storage is shared by every app on the same origin.

/** A problem to show to the person, in words meant for them. */
export class DataError extends Error {}

export interface DataFormat<T> {
  /** The app's name: the prefix of its storage keys, and checked on import. */
  app: string;
  /** The current schema version, from 1. */
  version: number;
  /** migrations[n] turns version n into n + 1. It must not change its input. */
  migrations: Record<number, (data: any) => unknown>;
  /** Checks data at the current version, and throws if it is not usable. */
  validate(data: unknown): T;
  /** Recognises files the app exported before it used this format. */
  legacy?(file: any): { version: number; data: unknown } | undefined;
}

interface Envelope {
  app: string;
  version: number;
  data: unknown;
  exportedAt?: string;
}

export interface Imported<T> {
  data: T;
  /** The version the file was, before migration. */
  version: number;
  /** ISO 8601, or undefined if the file does not say. */
  exportedAt: string | undefined;
}

export function migrate<T>(format: DataFormat<T>, version: number, data: unknown): T {
  if (!Number.isInteger(version) || version < 1) throw new DataError('This data has no valid version.');
  if (version > format.version) {
    throw new DataError('This data is from a newer version of the app. Update the app, then try again.');
  }
  let current = data;
  for (let v = version; v < format.version; v++) {
    const step = format.migrations[v];
    if (!step) throw new Error(`${format.app} has no migration from version ${v}`);
    current = step(current);
  }
  return format.validate(current);
}

function parse<T>(format: DataFormat<T>, text: string): Imported<T> {
  let file: any;
  try {
    file = JSON.parse(text);
  } catch {
    throw new DataError('This is not a complete export file.');
  }
  const isObject = typeof file === 'object' && file !== null;
  const known: Partial<Envelope> | undefined =
    isObject && 'app' in file && 'data' in file ? file : isObject ? format.legacy?.(file) : undefined;
  if (!known) throw new DataError('This is not an export from this app.');
  if (known.app !== undefined && known.app !== format.app) {
    throw new DataError(`This is an export from another app, ${String(known.app)}.`);
  }
  try {
    const data = migrate(format, known.version as number, known.data);
    return { data, version: known.version as number, exportedAt: known.exportedAt };
  } catch (error) {
    if (error instanceof DataError) throw error;
    throw new DataError('This data is damaged and cannot be read.', { cause: error });
  }
}

export interface Store<T> {
  /** The saved data, migrated if need be; undefined if there is none. Throws DataError if unreadable. */
  load(): T | undefined;
  /** Throws DataError rather than overwrite data that this version cannot read. */
  save(data: T): void;
  exportText(data: T, now?: Date): string;
  /** Reads an export without storing anything. */
  readExport(text: string): Imported<T>;
  /** Replaces what is saved, even if it is unreadable. */
  replace(data: T): void;
  /** Exactly what is saved, for rescuing data that cannot be read. */
  raw(): string | null;
  /** Removes everything this app saved, including the copy kept before a migration. */
  deleteEverything(): void;
}

/** A store in localStorage, for up to a few megabytes. For more, use IndexedDB, with `migrate` for imports. */
export function createStore<T>(format: DataFormat<T>, storage: Storage = localStorage): Store<T> {
  // The colon stops an app called "notes" from matching "notes-old:data".
  const prefix = `${format.app}:`;
  const key = `${prefix}data`;
  const beforeMigration = `${prefix}before-migration`;

  const write = (data: T) => {
    const envelope: Envelope = { app: format.app, version: format.version, data };
    storage.setItem(key, JSON.stringify(envelope));
  };

  const store: Store<T> = {
    load() {
      const text = storage.getItem(key);
      if (text === null) return undefined;
      const { data, version } = parse(format, text);
      if (version < format.version) {
        // Kept until the next migration, in case this one proves to be wrong.
        storage.setItem(beforeMigration, text);
        write(data);
      }
      return data;
    },
    save(data) {
      // Another tab may be running a newer version, and have migrated.
      const text = storage.getItem(key);
      if (text !== null) parse(format, text);
      write(data);
    },
    exportText(data, now = new Date()) {
      const envelope: Envelope = {
        app: format.app,
        version: format.version,
        exportedAt: now.toISOString(),
        data,
      };
      return JSON.stringify(envelope, null, 2) + '\n';
    },
    readExport: (text) => parse(format, text),
    replace: write,
    raw: () => storage.getItem(key),
    deleteEverything() {
      const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)!);
      for (const k of keys) if (k.startsWith(prefix)) storage.removeItem(k);
    },
  };
  return store;
}
