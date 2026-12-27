// What the relay does, apart from Cloudflare: storage is passed in, so that the
// same code can be tested with failures at every step.
//
// Every request is one transaction, and is safe to repeat. The rules, and what
// Cloudflare does and does not promise, are in docs/sync-relay.md.

export interface Sql {
  exec(query: string, ...values: unknown[]): { toArray(): any[] };
}
export interface Storage {
  sql: Sql;
  /** Commits everything or, if `work` throws, nothing. */
  transactionSync<T>(work: () => T): T;
  /** Bytes used. */
  size(): number;
}

const DAY = 86_400_000;
export const LIMITS = {
  blob: 1_500_000,
  /** Blobs in one reply, and about how many bytes. */
  page: 200,
  pageBytes: 1_500_000,
  space: 50_000_000,
  parts: 60,
  /** Covered changes are kept this long, so that a mistake can be undone. */
  keep: 30 * DAY,
  /** A closed or deleted space still answers for this long. */
  marker: 90 * DAY,
  /** A new space that nothing moved to. */
  unused: 7 * DAY,
  join: DAY,
  /** A link that no longer works is remembered this long, so that nobody can open it again as their own. */
  joinMarker: 30 * DAY,
  invite: 30 * DAY,
  /** A restore that was not finished. */
  restoring: DAY,
  /** How often an ordinary read records that a device was heard from. */
  heard: 5 * 60_000,
};

export type Reply = { is: string; [key: string]: any };
const no = (is: string, more: object = {}): Reply => ({ is, ...more });

abstract class Stored {
  protected readonly storage: Storage;
  constructor(storage: Storage) {
    this.storage = storage;
  }
  protected all(query: string, ...values: unknown[]): any[] {
    return this.storage.sql.exec(query, ...values).toArray();
  }
  /** Nothing is written for an address that nobody created, so strangers cannot fill storage. */
  protected get exists(): boolean {
    return this.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'").length > 0;
  }
  protected get<T>(key: string): T | undefined {
    const [row] = this.all('SELECT v FROM meta WHERE k = ?', key);
    return row && JSON.parse(row.v);
  }
  protected set(key: string, value: unknown) {
    this.all('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', key, JSON.stringify(value));
  }
  /** When to tidy up next, or undefined if there is nothing to wait for. */
  abstract due(now: number): number | undefined;
  /** Removes what has expired. Returns true if nothing is left and the storage can be erased. */
  abstract tidy(now: number): boolean;
}

export interface SpaceRequest {
  op: string;
  /** A hash of the token that was sent. */
  auth: string;
  [key: string]: any;
}

// A blob's data is null once dropped. The rest of its row is kept, to recognise a repeat.
const SPACE_TABLES = `
  CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS blobs (
    no INTEGER PRIMARY KEY, device TEXT NOT NULL, n INTEGER NOT NULL,
    hash TEXT NOT NULL, mark TEXT NOT NULL, at INTEGER NOT NULL,
    data BLOB
  );
  CREATE UNIQUE INDEX IF NOT EXISTS blobs_device ON blobs (device, n);
  CREATE TABLE IF NOT EXISTS heard (device TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS parts (
    snapshot TEXT NOT NULL, part INTEGER NOT NULL, at INTEGER NOT NULL, data BLOB NOT NULL,
    PRIMARY KEY (snapshot, part)
  );`;

interface Snapshot {
  id: string;
  upto: number;
  parts: number;
  at: number;
}
/** What a space was when a backup of it was begun. */
export interface AsOf {
  state: string;
  unused: boolean;
  snapshot?: string;
  dropped: number;
  head: number;
}
/** One space as it was, to be put back. See docs/sync-backup.md. */
export interface RestoreRequest {
  step: 'plan' | 'begin' | 'rows' | 'finish';
  /** Which backup, so that only one is put back at a time. */
  backup: string;
  at: number;
  /** The last blob it should have. */
  head?: number;
  meta?: { k: string; v: string }[];
  heard?: { device: string; at: number }[];
  blobs?: { no: number; device: string; n: number; hash: string; mark: string; at: number; data: Uint8Array | null }[];
  parts?: { snapshot: string; part: number; at: number; data: Uint8Array }[];
}
type State = { is: 'open' } | { is: 'moved'; handover: string; until: number } | { is: 'deleted'; until: number };

export class Space extends Stored {
  /** Every condition is checked inside the transaction that acts on it. */
  handle(request: SpaceRequest, now: number): Reply {
    return this.storage.transactionSync(() => {
      const { op, auth } = request;
      // Nobody sees half a space. Devices take this for no answer, and try again.
      if (this.restoring) return no('busy');
      if (op === 'create') return this.create(request, now);
      if (!this.exists) return no('missing');
      const mayWrite = auth === this.get('write');
      if (!mayWrite && auth !== this.get('read')) return no('missing');
      const state = this.get<State>('state')!;
      if (state.is !== 'open' && now >= state.until) return no('missing');
      // Before anything else: a repeat of what succeeded must still succeed,
      // even if the space has since moved.
      if (op === 'add' && mayWrite) {
        const [old] = this.all('SELECT no, hash, mark FROM blobs WHERE device = ? AND n = ?', request.device, request.n);
        if (old) return old.hash === request.hash ? { is: 'ok', no: old.no, mark: old.mark } : no('clash');
      }
      if (state.is === 'moved') return op === 'move' && state.handover === request.handover ? { is: 'ok' } : no('moved', { handover: state.handover });
      if (state.is === 'deleted') return op === 'delete' ? { is: 'ok' } : no('deleted');
      const unused = this.get<number>('unused');
      if (unused && now >= unused) return no('missing');
      if (request.app && !this.get('app')) this.set('app', request.app);
      if (op === 'read') return this.read(request, now);
      if (op === 'part') return this.part(request);
      if (!mayWrite) return no('forbidden');
      switch (op) {
        case 'add':
          return this.add(request, now);
        case 'put-part':
          return this.putPart(request, now);
        case 'snapshot':
          return this.snapshot(request, now);
        case 'activate':
          this.all("DELETE FROM meta WHERE k = 'unused'");
          return { is: 'ok' };
        case 'allow':
          return this.allow(request);
        case 'vouch':
          // Asked by the Worker before it opens a link, so that strangers cannot store anything.
          return { is: 'ok' };
        case 'move':
          if (this.lacks(request.after, request.mark) || request.ifHead !== this.head()) return no('newer');
          return this.close({ is: 'moved', handover: request.handover, until: now + LIMITS.marker });
        case 'delete':
          return this.close({ is: 'deleted', until: now + LIMITS.marker }, true);
        default:
          return no('unknown');
      }
    });
  }

  private tables() {
    for (const statement of SPACE_TABLES.split(';')) if (statement.trim()) this.all(statement);
  }
  private get restoring(): { backup: string; since: number; head: number; meta: { k: string; v: string }[] } | undefined {
    return this.exists ? this.get('restoring') : undefined;
  }

  private head(): number {
    return this.all('SELECT MAX(no) AS head FROM blobs')[0].head ?? 0;
  }
  private mark(position: number): string | undefined {
    return position === 0 ? this.get('origin') : this.all('SELECT mark FROM blobs WHERE no = ?', position)[0]?.mark;
  }
  /**
   * Whether this has gone back to before what a device has read, by being
   * restored. Nothing may be stored before what it is based on, or devices
   * that had read that and devices that had not would never agree.
   * Devices with an older version of the app do not say what they have read.
   */
  private lacks(after: number | undefined, known: string): boolean {
    return after !== undefined && (after > this.head() || this.mark(after) !== known);
  }
  /** The last blob dropped: anyone behind it needs the snapshot. */
  private dropped(): number {
    return this.get<number>('dropped') ?? 0;
  }

  private create({ read, write, provisional }: SpaceRequest, now: number): Reply {
    if (this.exists) return this.get('write') === write ? { is: 'ok' } : no('taken');
    this.tables();
    this.set('read', read);
    this.set('write', write);
    this.set('state', { is: 'open' });
    this.set('origin', mark());
    if (provisional) this.set('unused', now + LIMITS.unused);
    return { is: 'ok' };
  }

  /**
   * Notes when a device was heard from. The reply then waits until this is
   * confirmed, which an instance that has been replaced cannot do. The value
   * always differs, as SQLite writes nothing for one that is the same.
   */
  private hear(device: string, now: number): void {
    this.all('INSERT INTO heard (device, at) VALUES (?, ?) ON CONFLICT (device) DO UPDATE SET at = CASE at WHEN excluded.at THEN at + 1 ELSE excluded.at END', device, now);
  }

  private add({ device, n, hash, data, ifHead, after, mark: known }: SpaceRequest, now: number): Reply {
    // First, as a refusal must be confirmed too.
    this.hear(device, now);
    if (this.lacks(after, known)) return no('rewound');
    const last = this.all('SELECT MAX(n) AS n FROM blobs WHERE device = ?', device)[0].n ?? 0;
    if (n !== last + 1) return no('gap', { last });
    const head = this.head();
    if (ifHead !== undefined && ifHead !== head) return no('newer');
    if (this.storage.size() + data.byteLength > LIMITS.space) return no('full');
    const added = { no: head + 1, mark: mark() };
    this.all('INSERT INTO blobs (no, device, n, hash, mark, at, data) VALUES (?, ?, ?, ?, ?, ?, ?)', added.no, device, n, hash, added.mark, now, data);
    return { is: 'ok', ...added };
  }

  private read({ device, after, mark: known, fresh, prove }: SpaceRequest, now: number): Reply {
    if (device) {
      const [row] = this.all('SELECT at FROM heard WHERE device = ?', device);
      if (prove || !row || now - row.at > LIMITS.heard) {
        this.hear(device, now);
      }
    }
    const head = this.head();
    const common = {
      now,
      head,
      heard: Object.fromEntries(this.all('SELECT device, at FROM heard').map((row) => [row.device, row.at])),
    };
    const snapshot = this.get<Snapshot>('snapshot');
    if (!fresh && this.lacks(after ?? 0, known)) return no('rewound', common);
    if (snapshot && (fresh || after < this.dropped())) {
      return { is: 'snapshot', ...common, snapshot, mark: this.mark(snapshot.upto) };
    }
    const from = fresh ? 0 : after;
    const blobs: object[] = [];
    let bytes = 0;
    // The size first, so that a page is never too large for memory.
    for (const row of this.all('SELECT no, LENGTH(data) AS size FROM blobs WHERE no > ? ORDER BY no LIMIT ?', from, LIMITS.page)) {
      bytes += row.size;
      if (blobs.length && bytes > LIMITS.pageBytes) break;
      blobs.push(this.all('SELECT no, device, n, mark, data FROM blobs WHERE no = ?', row.no)[0]);
    }
    return {
      is: 'ok',
      ...common,
      origin: this.get('origin'),
      blobs,
      more: from + blobs.length < head,
      snapshotAt: snapshot?.at,
      snapshotUpto: snapshot?.upto ?? 0,
    };
  }

  private part({ snapshot, part }: SpaceRequest): Reply {
    // Another device may have replaced it while this one was reading.
    if (this.get<Snapshot>('snapshot')?.id !== snapshot) return no('replaced');
    const [row] = this.all('SELECT data FROM parts WHERE snapshot = ? AND part = ?', snapshot, part);
    return row ? { is: 'ok', data: row.data } : no('missing');
  }
  private putPart({ snapshot, part, data }: SpaceRequest, now: number): Reply {
    if (!(part >= 0 && part < LIMITS.parts)) return no('full');
    if (this.get<Snapshot>('snapshot')?.id === snapshot) return { is: 'ok' };
    // Half as much again, as a snapshot is how a full space is made smaller.
    if (this.storage.size() + data.byteLength > LIMITS.space * 1.5) return no('full');
    this.all('INSERT INTO parts (snapshot, part, at, data) VALUES (?, ?, ?, ?) ON CONFLICT (snapshot, part) DO UPDATE SET data = excluded.data', snapshot, part, now, data);
    return { is: 'ok' };
  }
  private snapshot({ snapshot: id, upto, parts }: SpaceRequest, now: number): Reply {
    const current = this.get<Snapshot>('snapshot');
    if (current?.id === id) return { is: 'ok' };
    if (current && upto <= current.upto) return no('older');
    if (upto > this.head()) return no('rewound');
    const [row] = this.all('SELECT COUNT(*) AS n FROM parts WHERE snapshot = ? AND part < ?', id, parts);
    if (!parts || row.n !== parts) return no('incomplete');
    this.set('snapshot', { id, upto, parts, at: now } satisfies Snapshot);
    if (current) this.all('DELETE FROM parts WHERE snapshot = ?', current.id);
    return { is: 'ok' };
  }

  /** For the owner's page: sizes and times, as the contents cannot be read. Changes nothing. */
  about(now: number): Reply {
    return this.storage.transactionSync(() => {
      if (!this.exists || this.restoring) return no('missing');
      const state = this.get<State>('state')!;
      const unused = this.get<number>('unused');
      const until = state.is === 'open' ? unused : state.until;
      if (until && now >= until) return no('missing');
      const [blobs] = this.all('SELECT COUNT(*) AS changes, MIN(at) AS started FROM blobs');
      const [heard] = this.all('SELECT COUNT(*) AS devices, MAX(at) AS heard FROM heard');
      return { is: state.is, app: this.get('app'), until, unused: Boolean(unused), size: this.storage.size(), ...blobs, ...heard, next: this.get('next') ?? [] };
    });
  }

  /**
   * For a backup: first what the space is, and then, given that, a page of its
   * blobs or a part of its snapshot. 'changed' if it is no longer the same, so
   * that a backup is never made of two different moments. Changes nothing.
   */
  dump({ as, after = 0, part }: { as?: AsOf; after?: number; part?: number }, now: number): Reply {
    return this.storage.transactionSync(() => {
      if (!this.exists || this.restoring) return no('missing');
      const state = this.get<State>('state')!;
      const unused = this.get<number>('unused');
      const until = state.is === 'open' ? unused : state.until;
      if (until && now >= until) return no('missing');
      const snapshot = this.get<Snapshot>('snapshot');
      const is: AsOf = { state: state.is, unused: Boolean(unused), dropped: this.dropped(), head: this.head(), ...(snapshot && { snapshot: snapshot.id }) };
      if (!as) return { is: 'ok', now, as: is, parts: snapshot?.parts ?? 0, meta: this.all("SELECT k, v FROM meta WHERE k <> 'restored'"), heard: this.all('SELECT device, at FROM heard') };
      if (as.state !== is.state || as.snapshot !== is.snapshot || as.dropped !== is.dropped) return no('changed');
      if (part !== undefined) return { is: 'ok', parts: this.all('SELECT snapshot, part, at, data FROM parts WHERE snapshot = ? AND part = ?', as.snapshot ?? '', part) };
      const blobs: object[] = [];
      let bytes = 0;
      for (const row of this.all('SELECT no, LENGTH(data) AS size FROM blobs WHERE no > ? AND no <= ? ORDER BY no LIMIT ?', after, as.head, LIMITS.page)) {
        bytes += row.size;
        if (blobs.length && bytes > LIMITS.pageBytes) break;
        blobs.push(this.all('SELECT no, device, n, hash, mark, at, data FROM blobs WHERE no = ?', row.no)[0]);
      }
      return { is: 'ok', blobs };
    });
  }

  /**
   * Puts back a space that is no longer here, in steps that can be repeated.
   * It never touches one that is here, which has moved on since the backup.
   * `known`: the owner's list has it, so it was here once.
   */
  restore({ step, backup, at, head = 0, meta = [], heard = [], blobs = [], parts = [] }: RestoreRequest, known: boolean, now: number): Reply {
    return this.storage.transactionSync(() => {
      const restoring = this.restoring;
      if (this.exists && !restoring) return this.get('restored') === backup && step === 'finish' ? { is: 'ok' } : no('kept');
      if (step === 'plan' || step === 'begin') {
        const saved = new Map(meta.map(({ k, v }) => [k, JSON.parse(v)]));
        const state = saved.get('state') as State | undefined;
        if (!state || !['read', 'write', 'origin'].every((key) => typeof saved.get(key) === 'string')) return no('unknown');
        const until = state.is === 'open' ? saved.get('unused') : state.until;
        if (until && now >= until) return no('expired');
        // It may have closed after the backup, and then been forgotten. Open again,
        // it would divide devices between it and the space that replaced it.
        if (known && now >= at + LIMITS.marker) return no('erased');
        if (step === 'plan' || restoring?.backup === backup) return { is: 'ok' };
        if (restoring) for (const name of ['meta', 'blobs', 'parts', 'heard']) this.all(`DELETE FROM ${name}`);
        this.tables();
        for (const row of heard) this.all('INSERT INTO heard (device, at) VALUES (?, ?)', row.device, row.at);
        this.set('restoring', { backup, since: now, head, meta });
        return { is: 'ok' };
      }
      if (restoring?.backup !== backup) return no('missing');
      if (step === 'rows') {
        for (const b of blobs) {
          this.all('INSERT OR REPLACE INTO blobs (no, device, n, hash, mark, at, data) VALUES (?, ?, ?, ?, ?, ?, ?)', b.no, b.device, b.n, b.hash, b.mark, b.at, b.data);
        }
        for (const p of parts) this.all('INSERT OR REPLACE INTO parts (snapshot, part, at, data) VALUES (?, ?, ?, ?)', p.snapshot, p.part, p.at, p.data);
        return { is: 'ok' };
      }
      // Open only once all of it is here.
      const saved = new Map(restoring.meta.map(({ k, v }) => [k, JSON.parse(v)]));
      const snapshot = saved.get('snapshot') as Snapshot | undefined;
      const [{ n, bare }] = this.all('SELECT COUNT(*) AS n, COUNT(*) - COUNT(data) AS bare FROM blobs');
      const [{ whole }] = this.all('SELECT COUNT(*) AS whole FROM parts WHERE snapshot = ? AND part < ?', snapshot?.id ?? '', snapshot?.parts ?? 0);
      const dropped = (saved.get('state') as State).is === 'deleted' ? 0 : (saved.get('dropped') ?? 0);
      if (n !== restoring.head || n !== this.head() || bare !== dropped || whole !== (snapshot?.parts ?? 0)) return no('incomplete');
      this.all('DELETE FROM meta');
      for (const { k, v } of restoring.meta) this.all('INSERT INTO meta (k, v) VALUES (?, ?)', k, v);
      this.set('restored', backup);
      return { is: 'ok' };
    });
  }

  /** Remembers which spaces may take over, so that creating one needs no invite. */
  private allow({ next }: SpaceRequest): Reply {
    const allowed = this.get<string[]>('next') ?? [];
    if (!allowed.includes(next)) {
      if (allowed.length >= 100) return no('full');
      this.set('next', [...allowed, next]);
    }
    return { is: 'ok' };
  }

  private close(state: State, erase = false): Reply {
    this.set('state', state);
    if (erase) {
      for (const name of ['blobs', 'parts', 'heard']) this.all(`DELETE FROM ${name}`);
      this.all("DELETE FROM meta WHERE k IN ('snapshot', 'next')");
    }
    return { is: 'ok' };
  }

  due(now: number): number | undefined {
    if (!this.exists) return undefined;
    if (this.restoring) return this.restoring.since + LIMITS.restoring;
    const state = this.get<State>('state')!;
    if (state.is !== 'open') return state.until;
    return this.get<number>('unused') ?? now + DAY;
  }

  tidy(now: number): boolean {
    return this.storage.transactionSync(() => {
      if (!this.exists) return false;
      if (this.restoring) return now >= this.restoring.since + LIMITS.restoring;
      const state = this.get<State>('state')!;
      if (now >= (state.is === 'open' ? (this.get<number>('unused') ?? Infinity) : state.until)) return true;
      if (state.is !== 'open') return false;
      const snapshot = this.get<Snapshot>('snapshot');
      // Parts of a snapshot that was never finished.
      this.all('DELETE FROM parts WHERE snapshot <> ? AND at < ?', snapshot?.id ?? '', now - DAY);
      if (snapshot) {
        // Only an unbroken run from the start, whatever the clock has done.
        const [kept] = this.all('SELECT MIN(no) AS no FROM blobs WHERE no > ? AND at >= ?', this.dropped(), now - LIMITS.keep);
        const upto = Math.min(snapshot.upto, (kept.no ?? Infinity) - 1);
        if (upto > this.dropped()) {
          this.all('UPDATE blobs SET data = NULL WHERE no > ? AND no <= ?', this.dropped(), upto);
          this.set('dropped', upto);
        }
      }
      return false;
    });
  }
}

const mark = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * One link for adding a device. Whoever claims it first is the only one who can be let in.
 *
 * Anyone who sees the link can make its token. So the device that opened it also
 * has a secret that is not in the link, and only that device can answer. Otherwise,
 * someone else could answer first, and bring the new device into a space of theirs.
 */
export class Join extends Stored {
  handle(request: SpaceRequest, now: number): Reply {
    return this.storage.transactionSync(() => {
      const { op, auth, claimant, opener, data } = request;
      if (op === 'open') {
        if (this.exists) return this.get('auth') === auth && this.get('opener') === opener && !this.get('done') ? { is: 'ok' } : no('taken');
        this.all('CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID');
        this.set('auth', auth);
        // Older versions of the apps do not send one.
        if (opener) this.set('opener', opener);
        this.set('until', now + LIMITS.join);
        this.set('erase', now + LIMITS.join + LIMITS.joinMarker);
        return { is: 'ok' };
      }
      if (!this.exists || this.get('auth') !== auth) return no('missing');
      const claim = this.get<{ claimant: string; data: string }>('claim');
      const answer = this.get<{ is: string; data?: string }>('answer');
      // The deadline is checked here, not left to an alarm, which can be late.
      const over = this.get('done') || now >= this.get<number>('until')!;
      if (op === 'answer') {
        if (this.get('opener') && this.get('opener') !== opener) return no('forbidden');
        // The first counts. The reply says which it was, even afterwards: whoever
        // answered may not have heard, and must know whether the device got in.
        let answered = this.get<string>('answered') ?? answer?.is ?? (this.get('done') ? 'yes' : undefined);
        if (!answered) {
          if (over) return no('missing');
          if (!claim) return no('waiting');
          answered = data ? 'yes' : 'no';
          this.set('answer', data ? { is: 'yes', data } : { is: 'no' });
          this.set('answered', answered);
        }
        return { is: 'ok', answer: answered };
      }
      if (over) return no('missing');
      switch (op) {
        case 'claim':
          if (claim) return claim.claimant === claimant ? { is: 'ok' } : no('used');
          this.set('claim', { claimant, data });
          return { is: 'ok' };
        case 'look':
          return claim ? { is: 'claimed', data: claim.data } : no('waiting');
        case 'collect':
          // Can be repeated: the reply that carries the key may be lost.
          if (claim?.claimant !== claimant) return no('used');
          return answer ?? no('waiting');
        case 'done':
          if (claim?.claimant !== claimant) return no('used');
          if (!answer) return no('waiting');
          this.set('done', true);
          this.forget();
          return { is: 'ok' };
        default:
          return no('unknown');
      }
    });
  }
  private forget(): void {
    this.all("DELETE FROM meta WHERE k IN ('claim', 'answer')");
  }
  /** Links from before there was a marker have only `until`. */
  private erase(): number {
    return this.get<number>('erase') ?? this.get<number>('until')!;
  }
  due(now: number): number | undefined {
    if (!this.exists) return undefined;
    const until = this.get<number>('until')!;
    return now < until && !this.get('done') ? until : this.erase();
  }
  tidy(now: number): boolean {
    return this.storage.transactionSync(() => {
      if (!this.exists) return false;
      if (now >= this.erase()) return true;
      if (now >= this.get<number>('until')!) this.forget();
      return false;
    });
  }
}

/** Invites, each good for one space. */
export class Owner extends Stored {
  private tables() {
    this.all('CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, until INTEGER NOT NULL, space TEXT) WITHOUT ROWID');
    // Added later, so apart from the first.
    this.all('CREATE TABLE IF NOT EXISTS invite_apps (hash TEXT PRIMARY KEY, app TEXT NOT NULL) WITHOUT ROWID');
    this.all('CREATE TABLE IF NOT EXISTS later_spaces (space TEXT PRIMARY KEY) WITHOUT ROWID');
  }
  invite(hash: string, now: number, app?: string): Reply {
    return this.storage.transactionSync(() => {
      this.tables();
      if (app) this.all('INSERT INTO invite_apps (hash, app) VALUES (?, ?) ON CONFLICT (hash) DO NOTHING', hash, app);
      this.all('INSERT INTO invites (hash, until) VALUES (?, ?) ON CONFLICT (hash) DO NOTHING', hash, now + LIMITS.invite);
      return { is: 'ok' };
    });
  }
  /** Ties an invite to a space. Repeating it for the same space succeeds, so a lost reply does no harm. */
  redeem(hash: string, space: string, now: number): Reply {
    return this.storage.transactionSync(() => {
      if (!this.all("SELECT name FROM sqlite_master WHERE name = 'invites'").length) return no('no-invite');
      const [row] = this.all('SELECT until, space FROM invites WHERE hash = ?', hash);
      if (row?.space === space) return { is: 'ok' };
      if (!row || row.space || now >= row.until) return no('no-invite');
      this.all('UPDATE invites SET space = ? WHERE hash = ?', space, hash);
      return { is: 'ok' };
    });
  }
  /** Notes a space that replaces another, and so has no invite of its own. */
  follow(space: string): Reply {
    return this.storage.transactionSync(() => {
      this.tables();
      this.all('INSERT INTO later_spaces (space) VALUES (?) ON CONFLICT (space) DO NOTHING', space);
      return { is: 'ok' };
    });
  }
  /** Whether there was ever such a space, as far as this knows. */
  knows(space: string): boolean {
    return this.storage.transactionSync(() => {
      this.tables();
      return this.all('SELECT space FROM invites WHERE space = ? UNION SELECT space FROM later_spaces WHERE space = ?', space, space).length > 0;
    });
  }
  /** Everything, for a backup. */
  dump(): Reply {
    return this.storage.transactionSync(() => {
      this.tables();
      return { is: 'ok', invites: this.all('SELECT hash, until, space FROM invites'), apps: this.all('SELECT hash, app FROM invite_apps'), later: this.all('SELECT space FROM later_spaces') };
    });
  }
  /** Adds what is not here. An invite that was used, here or in the backup, stays used. */
  restore({ invites = [], apps = [], later = [] }: { invites?: any[]; apps?: any[]; later?: any[] }): Reply {
    return this.storage.transactionSync(() => {
      this.tables();
      for (const { hash, until, space } of invites) {
        this.all('INSERT INTO invites (hash, until, space) VALUES (?, ?, ?) ON CONFLICT (hash) DO UPDATE SET space = COALESCE(space, excluded.space)', hash, until, space);
      }
      for (const { hash, app } of apps) this.all('INSERT INTO invite_apps (hash, app) VALUES (?, ?) ON CONFLICT (hash) DO NOTHING', hash, app);
      for (const { space } of later) this.all('INSERT INTO later_spaces (space) VALUES (?) ON CONFLICT (space) DO NOTHING', space);
      return { is: 'ok' };
    });
  }
  /** Every invite, newest first, and every space that was begun. */
  list(limit = 200): Reply {
    return this.storage.transactionSync(() => {
      this.tables();
      const invites = this.all('SELECT until, space, app FROM invites LEFT JOIN invite_apps USING (hash) ORDER BY until DESC LIMIT ?', limit + 1);
      const later = this.all('SELECT space FROM later_spaces LIMIT ?', limit + 1);
      const spaces = [...invites, ...later].flatMap((row) => row.space ?? []);
      return {
        is: 'ok',
        invites: invites.map(({ until, space, app }) => ({ made: until - LIMITS.invite, until, used: Boolean(space), app })),
        spaces: [...new Set(spaces)],
        more: invites.length > limit || later.length > limit,
      };
    });
  }
  due() {
    return undefined;
  }
  tidy() {
    return false;
  }
}
