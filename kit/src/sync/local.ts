// What a device keeps for sync, in IndexedDB, which has transactions.

export type StoreName = 'meta' | 'records' | 'outbox';
const STORES: StoreName[] = ['meta', 'records', 'outbox'];

export interface Tx {
  get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined>;
  entries<T>(store: StoreName): Promise<[IDBValidKey, T][]>;
  put(store: StoreName, key: IDBValidKey, value: unknown): void;
  delete(store: StoreName, key: IDBValidKey): void;
  clear(store: StoreName): void;
}
export interface Local {
  /** Saves everything `work` does, or nothing. `work` must wait only for the transaction. */
  run<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  erase(): Promise<void>;
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export function openLocal(name: string): Local {
  let opening: Promise<IDBDatabase> | undefined;
  const database = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => STORES.forEach((store) => request.result.createObjectStore(store));
      request.onsuccess = () => {
        const db = request.result;
        // Let another tab delete or upgrade it.
        db.onversionchange = () => {
          db.close();
          opening = undefined;
        };
        db.onclose = () => (opening = undefined);
        resolve(db);
      };
      request.onerror = () => {
        opening = undefined;
        reject(request.error);
      };
    }));
  return {
    async run(work) {
      const db = await database();
      // Strict: a dose must be on disk, not in a buffer, before it is called saved.
      const tx = db.transaction(STORES, 'readwrite', { durability: 'strict' });
      const finished = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('not saved'));
      });
      finished.catch(() => {});
      try {
        const result = await work({
          get: (store, key) => done(tx.objectStore(store).get(key)),
          entries: async (store) => {
            const [keys, values] = await Promise.all([done(tx.objectStore(store).getAllKeys()), done(tx.objectStore(store).getAll())]);
            return keys.map((key, i) => [key, values[i]]);
          },
          put: (store, key, value) => void tx.objectStore(store).put(value, key),
          delete: (store, key) => void tx.objectStore(store).delete(key),
          clear: (store) => void tx.objectStore(store).clear(),
        });
        await finished;
        return result;
      } catch (error) {
        try {
          tx.abort();
        } catch {
          // Already finished.
        }
        throw error;
      }
    },
    async erase() {
      (await opening?.catch(() => undefined))?.close();
      opening = undefined;
      await done(indexedDB.deleteDatabase(name));
    },
  };
}
