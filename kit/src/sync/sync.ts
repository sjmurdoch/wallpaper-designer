// Keeps an app's data the same on several devices, through a relay that cannot
// read it. The design is docs/sync-design.md in web-dev.
//
// While sync is on, this holds the app's data. The app reads `data`, passes its
// next state to `save`, and is told of changes from elsewhere by `onChange`.

import {
  deviceKeys, derive, fromBase64, fromCode, hex, joinDigits, joinKeys, open, random, seal, sharedKey, spaceKeys, toBase64, toCode,
  type DeviceKeys, type SpaceKeys,
} from './crypto.ts';
import type { Local, Tx } from './local.ts';
import {
  alike, apply, blank, copyOf, diff, merge, missing, settle, view,
  type Batch, type Change, type Conflict, type Kinds, type Part, type Plain, type Rec, type State, type View,
} from './merge.ts';

export interface SyncOptions {
  app: string;
  /** The version of the data, and how to turn each into the next, one field at a time. */
  version: number;
  migrations?: Record<number, (kind: string, field: string, value: any) => unknown>;
  kinds: Kinds;
  relay: string;
  local: Local;
  /** Being out of date could do harm, so the relay must prove, in every check, that its answer is not an old one. */
  prove?: boolean;
  /** Data changed elsewhere. Called with nothing of the app's waiting to be saved. */
  onChange?(data: Plain, conflicts: Conflict[]): void;
  onStatus?(status: Status): void;
  /** An edit made here to something that was deleted elsewhere, so that it can be offered back. */
  onLost?(lost: { kind: string; id: string; fields: Record<string, unknown> }[]): void;
  /** For tests. */
  fetch?: typeof fetch;
  clock?: () => number;
  /** Several devices in one process must not share the lock that several tabs do. */
  locks?: Pick<LockManager, 'request'> | undefined;
}

export interface DeviceInfo {
  id: string;
  name: string;
  me: boolean;
  /** When the relay last heard from it, by this device's clock. */
  heard: number | undefined;
}
export interface Status {
  /**
   * - off: not set up. - current: the last check worked. - behind: it has not, or not yet.
   * - blocked: there are changes that cannot be used; see `why`.
   * - moved: another member changed the key; `accept()` follows. - ended: no longer shared; see `why`.
   */
  state: 'off' | 'current' | 'behind' | 'blocked' | 'moved' | 'ended';
  why?: 'update' | 'damaged' | 'full' | 'deleted' | 'removed' | 'lost' | undefined;
  /** When it was last known to be current. */
  at: number | undefined;
  /** Changes not yet stored on this device, which closing the app now could lose. */
  saving: number;
  /** Changes the relay does not have, including those still being stored. */
  unsent: number;
  /** The oldest change not yet sent. */
  unsentSince: number | undefined;
  devices: DeviceInfo[];
  /** Devices that followed a link and are waiting to be let in. */
  requests: { code: string; name: string; digits: string }[];
  /** False until the recovery code for the present key has been saved. */
  codeSaved: boolean;
  moved?: { by: string; removed: string | undefined } | undefined;
}

interface Me {
  secret: Uint8Array<ArrayBuffer>;
  /** Who sends. It changes if a copy of this device appears, and when the key changes. */
  device: string;
  n: number;
  /** This device's own record, which does not change. */
  rec: string;
  keys: DeviceKeys;
  pos: number;
  mark: string;
  seen: State['seen'];
  v: number;
  offset: number;
  heard: Record<string, number>;
  activate: boolean;
  codeSaved: boolean;
  /** Made here, and the app has not yet handed over its data. */
  made?: boolean;
  why?: Status['why'];
  moved?: { secret: Uint8Array<ArrayBuffer>; by: string; removed: string | undefined };
  /** Goes up with each save, so that another tab can tell. */
  rev: number;
}
interface Entry {
  device: string;
  n: number;
  at: number;
  changes: Change[];
  merge?: Part;
  /** Encrypted once, so that what is sent again is identical. */
  data?: Uint8Array<ArrayBuffer>;
  /** Its number, once the relay has it. It stays here until it is read back. */
  ack?: number;
  /** Only to be added if nothing is newer than what this names. */
  only?: Claim | undefined;
}
interface Claim {
  /** Its own, as numbers can be used again. */
  id: string;
  ifHead: number;
}
/** New names for what changes replace: a new number, or for a refused claim, what it would have replaced. */
interface Renamed {
  ids: Map<string, string>;
  refused: Map<string, Record<string, string[]>>;
}
interface Link {
  code: string;
  /** Proves that this device made the link. Never in the link itself. Links from older versions have none. */
  opener?: string;
  until: number;
  claim?: Claimant & { digits: string };
  /** The device was listed, to be let in. Until the relay says how that ended, it may have to be taken off again. */
  adding?: boolean;
}
/** What a new device says of itself. */
interface Claimant {
  name: string;
  pub: string;
  rec: string;
  device: string;
}
interface Joining {
  code: string;
  claimant: string;
  keys: DeviceKeys;
  name: string;
  rec: string;
  device: string;
}
interface Handover {
  next: string;
  by: string;
  byKey: string;
  removed: string | undefined;
  keys: Record<string, string>;
}

/** The relay could not be reached, or did not answer properly. Nothing is known about what it did. */
class Unreachable extends Error {}

const DEVICE = '$device';
const DAY = 86_400_000;
const BATCH = 300_000;
const PART = 1_000_000;
const HOUR = 3_600_000;
const newId = () => hex(random(12));
const isId = (id: unknown) => typeof id === 'string' && /^[0-9a-f]{24}$/.test(id);
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);
const chunk = <T>(items: T[], limit: number): T[][] => {
  const chunks: T[][] = [];
  let size = Infinity;
  for (const item of items) {
    const length = JSON.stringify(item).length;
    if (size + length > limit) {
      chunks.push([]);
      size = 0;
    }
    chunks.at(-1)!.push(item);
    size += length;
  }
  return chunks;
};

export class Sync {
  private me: Me | undefined;
  /** Use `pair`, as another tab can change `me` to another space before these follow. */
  private keys: SpaceKeys | undefined;
  private base = blank();
  private outbox = new Map<number, Entry>();
  private links: Link[] = [];
  private shown: View;
  private readonly kinds: Kinds;
  /** Saves not yet on disk. */
  private pending = 0;
  private temporary = 0;
  /** From a provisional ID to the one it was saved with. */
  private stamps = new Map<string, string>();
  /** Changes worked out but not yet recorded. */
  private held = new Set<Change[]>();
  private queue: Promise<unknown> = Promise.resolve();
  private asked: { wall: number; steady: number } | undefined;
  private othersActive = -Infinity;
  private blocked: Status['why'];
  private refused = new Set<string>();
  /** Goes up when the app is given something it had not seen. */
  private generation = 0;
  private running: Promise<unknown> = Promise.resolve();
  private snapshotAfter = 0;
  /** Something that another tab saved has been taken in, but not shown. */
  private unshown = false;
  private stopPolling = () => {};
  private channel: BroadcastChannel | undefined;

  private readonly options: SyncOptions;

  constructor(options: SyncOptions) {
    this.options = options;
    this.kinds = { ...options.kinds, [DEVICE]: {} };
    this.shown = view(this.base.records, this.kinds);
  }

  private clock = () => (this.options.clock ?? Date.now)();
  /** The time, corrected by the relay's clock. */
  now = () => this.clock() + (this.me?.offset ?? 0);

  // ── What the app uses ────────────────────────────────────────────────────

  /** Reads what is on this device. Returns false if sync is off. */
  async load(): Promise<boolean> {
    await this.options.local.run(async (tx) => {
      await this.reload(tx);
      if (this.me) this.upgrade(tx, this.me);
    });
    await this.renew();
    this.show();
    return this.me !== undefined;
  }

  /** Brings what an older version of the app stored up to date. */
  private upgrade(tx: Tx, me: Me): void {
    const { version } = this.options;
    if (me.v > version) throw new SyncError('update');
    if (me.v === version) return;
    const records = [...this.base.records];
    this.migrateAll(me.v, records);
    for (const [id, rec] of records) tx.put('records', id, rec);
    for (const [key, entry] of this.outbox) {
      // One already encrypted stays as it is: it says which version it is.
      entry.changes = entry.changes.map((change) => this.migrated(me.v, change));
      if (entry.merge) this.migrateAll(me.v, entry.merge.records);
      tx.put('outbox', key, entry);
    }
    me.v = version;
    me.rev++;
    tx.put('meta', 'me', me);
  }

  get on() {
    return this.me !== undefined;
  }
  get data(): Plain {
    return this.shown.data;
  }
  get conflicts(): Conflict[] {
    return this.shown.conflicts;
  }

  /**
   * Records the difference between what the app was last given and `next`.
   * `data` changes at once. The promise settles once it is safely on this
   * device, and rejects if it could not be: tell the person.
   */
  save(next: Plain): Promise<void> {
    return this.record(diff(this.shown, { ...next, [DEVICE]: this.shown.data[DEVICE]! }, this.kinds));
  }
  settle(conflict: Conflict, value: unknown): Promise<void> {
    return this.record([settle(this.shown, conflict, value)]);
  }

  /**
   * Saves `next` only if nobody has changed anything that the app has not seen.
   * Of two devices that try at once, one is refused. 'unconfirmed' means that
   * the relay did not answer: it is saved here, and may yet be refused.
   */
  async claim(next: Plain): Promise<'accepted' | 'refused' | 'unconfirmed'> {
    const { generation } = this;
    // Worked out now: compared later, whatever is saved while waiting would look deleted.
    const changes = diff(this.shown, { ...next, [DEVICE]: this.shown.data[DEVICE]! }, this.kinds);
    this.held.add(changes);
    let reached;
    try {
      reached = await this.step(true);
      await this.queue;
    } finally {
      this.held.delete(changes);
    }
    if (generation !== this.generation) return 'refused';
    if (!reached || !this.me) {
      await this.record(changes);
      return 'unconfirmed';
    }
    const id = newId();
    await this.record(changes, { id, ifHead: this.me.pos });
    await this.step();
    if (this.refused.has(id)) return 'refused';
    return [...this.outbox.values()].some((entry) => entry.only?.id === id && entry.ack === undefined) ? 'unconfirmed' : 'accepted';
  }

  /**
   * True once the relay has everything saved here before the call, and this
   * device has everything that the relay had after that. So if two devices each
   * save that they are starting something and then call this, at least one of
   * them sees the other. Unlike a claim, what was saved stays.
   */
  async confirm(): Promise<boolean> {
    return (await this.step(true)) && this.isCurrent(60_000);
  }

  /**
   * True only if the relay has confirmed, for a request made within the last
   * `ms`, that this device has every change. Anything unexpected is false.
   */
  isCurrent(ms: number): boolean {
    if (!this.me || !this.asked || this.blocked || this.me.why || this.me.moved) return false;
    const wall = this.clock() - this.asked.wall;
    // Two clocks, as one can be changed and the other can stop during sleep.
    const steady = performance.now() - this.asked.steady;
    return wall >= -1000 && Math.max(wall, steady) <= ms;
  }
  /** Runs `otherwise` unless current. Both are required, so that neither can be forgotten. */
  ifCurrent<T>(ms: number, conclude: () => T, otherwise: (at: number | undefined) => T): T {
    return this.isCurrent(ms) ? conclude() : otherwise(this.asked?.wall);
  }

  get status(): Status {
    const { me } = this;
    const waiting = [...this.outbox.values()].filter((entry) => entry.ack === undefined);
    const why = me?.why ?? this.blocked;
    return {
      state: !me ? 'off' : me.why ? 'ended' : me.moved ? 'moved' : this.blocked ? 'blocked' : this.isCurrent(120_000) ? 'current' : 'behind',
      why,
      at: this.asked?.wall,
      saving: this.pending,
      unsent: waiting.length + this.pending,
      unsentSince: waiting.length ? Math.min(...waiting.map((entry) => entry.at)) - (me?.offset ?? 0) : undefined,
      devices: Object.entries(this.shown.data[DEVICE] ?? {}).map(([id, device]) => ({
        id: id.slice(DEVICE.length),
        name: String(device.name),
        me: id === DEVICE + me?.rec,
        heard: me?.heard[device.sender] === undefined ? undefined : me.heard[device.sender]! - me.offset,
      })),
      requests: this.links.flatMap(({ code, claim }) => (claim ? [{ code, name: claim.name, digits: claim.digits }] : [])),
      codeSaved: me?.codeSaved ?? false,
      moved: me?.moved && { by: me.moved.by, removed: me.moved.removed },
    };
  }

  /** Checks on opening, on returning, and regularly while the page is visible. */
  start(): void {
    this.stopPolling();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let stopped = false;
    const check = async () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        failures = (await this.step()) ? 0 : failures + 1;
        // Stopped while it waited.
        if (stopped) return;
        const wait = this.clock() - this.othersActive < 120_000 ? 5_000 : 30_000;
        clearTimeout(timer);
        timer = setTimeout(check, Math.min(wait * 2 ** Math.max(0, failures - 3), 300_000) * (0.9 + Math.random() * 0.2));
      }
      this.tell();
    };
    const now = () => void check();
    // Asks before closing in the moment when that could lose a change. iPhones do not support this.
    const closing = (event: BeforeUnloadEvent) => {
      if (this.pending) event.preventDefault();
    };
    window.addEventListener('beforeunload', closing);
    document.addEventListener('visibilitychange', now);
    window.addEventListener('online', now);
    this.channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel(`${this.options.app}:sync`) : undefined;
    this.channel?.addEventListener('message', () =>
      this.enqueue(() => this.fromOtherTab()).catch((error) => {
        this.trouble(error);
        this.tell();
      }),
    );
    this.stopPolling = () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', now);
      window.removeEventListener('online', now);
      window.removeEventListener('beforeunload', closing);
      this.channel?.close();
      // One that is closed throws if it is used, and sync can be turned on again.
      this.channel = undefined;
    };
    now();
  }
  stop(): void {
    this.stopPolling();
    this.stopPolling = () => {};
  }

  // ── Turning it on ────────────────────────────────────────────────────────

  /** Makes a space holding `data`. If it fails, call it again with the same invite. */
  async create(invite: string, name: string, data: Plain): Promise<void> {
    const key = `invite:${invite}`;
    // Kept first: the invite works for only one space, so a second try needs the same one.
    let me = await this.options.local.run((tx) => tx.get<Me>('meta', key));
    if (!me) {
      me = await this.newMe(random(32));
      await this.options.local.run(async (tx) => tx.put('meta', key, me));
    }
    const state = blank();
    const first = { ...data, [DEVICE]: { [DEVICE + me.rec]: { name, pub: me.keys.publicKey, sender: me.device } } };
    const changes = diff(view(state.records, this.kinds), first, this.kinds);
    apply(state, { device: newId(), n: 1, v: this.options.version, at: this.now(), changes });
    const keys = await spaceKeys(me.secret);
    this.expect(await this.call(keys, { op: 'create', invite, read: keys.readToken, write: keys.writeToken }));
    await this.sendSnapshot(keys, state, 0);
    await this.enter({ ...me, made: true }, (tx) => tx.delete('meta', key));
    // An earlier try may have got as far as sending what the app held then.
    await this.save(data);
  }

  /** Whether the app closed after `create`, before `handedOver`. What the app holds then still counts. */
  get unfinished(): boolean {
    return this.me?.made ?? false;
  }
  /** The app has given up its own copy. */
  async handedOver(): Promise<void> {
    if (this.unfinished) await this.enqueue(() => this.update(async (_, me) => void delete me.made));
  }

  /** Uses a recovery code. */
  async recover(code: string, name: string): Promise<void> {
    const bytes = fromCode(code, 34);
    if (!bytes || !(await checksum(bytes.slice(0, 32))).every((byte, i) => byte === bytes[32 + i])) throw new SyncError('code');
    const me = await this.newMe(bytes.slice(0, 32));
    await this.enter(me);
    await this.introduce(name);
  }
  /** The key itself, to be printed or saved. Anyone with it can read everything. */
  async recoveryCode(): Promise<string> {
    const { secret } = this.me!;
    const all = new Uint8Array(34);
    all.set(secret);
    all.set(await checksum(secret), 32);
    return toCode(all).match(/.{1,5}/g)!.join('-');
  }
  async confirmCodeSaved(): Promise<void> {
    await this.enqueue(() => this.update(async (_, me) => void (me.codeSaved = true)));
    this.tell();
  }

  // ── Adding a device ──────────────────────────────────────────────────────

  /** On a device that is in: a code for a link, good for a day and one device. */
  async invite(): Promise<string> {
    const bytes = random(10);
    const { id, token } = await joinKeys(bytes);
    const code = toCode(bytes);
    const opener = hex(random(32));
    await this.renew();
    const { keys } = this;
    if (!keys) throw new Unreachable();
    // The relay opens links only for members.
    this.expect(await this.post(`join/${id}`, { op: 'open', token, opener, space: keys.id, member: keys.writeToken }));
    await this.editLinks((links) => [...links, { code, opener, until: this.now() + DAY }]);
    return code;
  }
  /** Lets in, or refuses, a device in `status.requests`. */
  async answer(code: string, yes: boolean): Promise<void> {
    const link = this.links.find((l) => l.code === code);
    if (!link?.claim || !this.me) return;
    const { claim } = link;
    if (!yes) return this.conclude(link, claim);
    if (!this.admissible(claim)) {
      await this.editLinks((links) => links.filter((l) => l.code !== code));
      throw new SyncError('unsafe');
    }
    // Listed by the device that lets it in, so that it cannot join unseen. Noted
    // first, so that it is taken off again if it never gets in.
    await this.editLinks((links) => links.map((l) => (l.code === code ? { ...l, adding: true } : l)));
    const fields = { name: claim.name, pub: claim.pub, sender: claim.device };
    if (!this.shown.data[DEVICE]![DEVICE + claim.rec]) await this.record([{ r: DEVICE + claim.rec, k: DEVICE, f: fields }]);
    const sent = (await this.step()) && ![...this.outbox.values()].some((entry) => entry.ack === undefined);
    if (!sent || !this.me) throw this.blocked === 'full' ? new SyncError('full') : new Unreachable();
    const { secret, keys } = this.me;
    const { id, key } = await joinKeys(fromCode(code, 10)!);
    const sealed = await seal(await sharedKey(keys.privateKey, claim.pub, `join ${id}`), toBase64(secret), id);
    await this.conclude(link, claim, toBase64(await seal(key, { pub: keys.publicKey, secret: toBase64(sealed) }, 'answer')));
  }
  /** Answers with `data`, or refuses without. The first answer counts, and may be one whose reply was lost. */
  private async conclude({ code, opener }: Link, claim: Claimant, data?: string): Promise<void> {
    const { id, token } = await joinKeys(fromCode(code, 10)!);
    const reply = await this.post(`join/${id}`, { op: 'answer', token, opener, data });
    const asked = data ? 'yes' : 'no';
    const listed = this.shown.data[DEVICE]?.[DEVICE + claim.rec];
    const mine = listed?.pub === claim.pub ? listed : undefined;
    let answer: string = reply.answer ?? asked;
    // The link has gone. If the relay has heard from the device, it had got in.
    if (reply.is === 'missing') answer = mine && this.me?.heard[mine.sender] !== undefined ? 'yes' : 'no';
    else this.expect(reply);
    if (answer === 'no' && mine) {
      const { [DEVICE + claim.rec]: _, ...others } = this.shown.data[DEVICE]!;
      await this.record(diff(this.shown, { ...this.shown.data, [DEVICE]: others }, this.kinds));
    }
    await this.editLinks((links) => links.filter((l) => l.code !== code));
    this.tell();
    if (answer !== asked) throw new SyncError(answer === 'yes' ? 'added' : reply.is === 'missing' ? 'missing' : 'refused');
  }
  /** A new device must be new, or it could pass for one that is listed, and nobody would see that it had joined. */
  private admissible({ rec, device, pub }: Claimant): boolean {
    if (!isId(rec) || !isId(device) || typeof pub !== 'string') return false;
    const all = this.shown.data[DEVICE]!;
    const listed = all[DEVICE + rec];
    // Listed already by an earlier try at letting it in.
    if (listed) return listed.pub === pub;
    return !this.isDeleted(DEVICE + rec) && !Object.values(all).some((other) => other.sender === device || other.pub === pub);
  }

  /** On the new device. Returns the digits to compare; then call `finishJoining` until it is done. */
  async join(code: string, name: string): Promise<string> {
    const bytes = fromCode(code, 10);
    if (!bytes) throw new SyncError('code');
    const clean = toCode(bytes);
    const saved = await this.options.local.run((tx) => tx.get<Joining>('meta', 'joining'));
    const joining: Joining =
      saved?.code === clean ? saved : { code: clean, claimant: newId() + newId(), keys: await deviceKeys(), name, rec: newId(), device: newId() };
    await this.options.local.run(async (tx) => tx.put('meta', 'joining', joining));
    const { id, token, key } = await joinKeys(bytes);
    const { keys, rec, device, claimant } = joining;
    const data = toBase64(await seal(key, { name: joining.name, pub: keys.publicKey, rec, device }, 'claim'));
    this.expect(await this.post(`join/${id}`, { op: 'claim', token, claimant, data }));
    return joinDigits(bytes, keys.publicKey);
  }
  /** A link being followed when the app was last closed. */
  async joining(): Promise<string | undefined> {
    return (await this.options.local.run((tx) => tx.get<Joining>('meta', 'joining')))?.code;
  }
  async finishJoining(): Promise<'waiting' | 'joined' | 'refused'> {
    const joining = await this.options.local.run((tx) => tx.get<Joining>('meta', 'joining'));
    if (!joining) return this.me ? 'joined' : 'refused';
    const { id, token, key } = await joinKeys(fromCode(joining.code, 10)!);
    const { claimant } = joining;
    const reply = await this.post(`join/${id}`, { op: 'collect', token, claimant });
    if (reply.is === 'waiting') return 'waiting';
    if (reply.is !== 'yes') {
      await this.stopJoining();
      return 'refused';
    }
    const { pub, secret } = await open<{ pub: string; secret: string }>(key, fromBase64(reply.data), 'answer');
    const sealed = await sharedKey(joining.keys.privateKey, pub, `join ${id}`);
    const me = await this.newMe(fromBase64(await open<string>(sealed, fromBase64(secret), id)), joining);
    try {
      // The key is on this device before the relay is told to forget it.
      await this.enter(me, async (tx) => {
        // In the same transaction, so that it either joins or was cancelled.
        if ((await tx.get<Joining>('meta', 'joining'))?.claimant !== claimant) throw new SyncError('cancelled');
        tx.delete('meta', 'joining');
      });
    } catch (error) {
      if (error instanceof Closed) await this.stopJoining();
      else if (!(error instanceof SyncError && error.code === 'cancelled')) throw error;
      return 'refused';
    }
    await this.post(`join/${id}`, { op: 'done', token, claimant }).catch(() => {});
    return 'joined';
  }
  async stopJoining(): Promise<void> {
    await this.options.local.run(async (tx) => tx.delete('meta', 'joining'));
  }

  // ── Leaving, removing and deleting ───────────────────────────────────────

  async rename(name: string): Promise<void> {
    await this.introduce(name);
  }

  /**
   * Changes the key, and gives it to every other device except `without`.
   * With nobody left out, this makes everything deleted so far unreadable.
   */
  changeKey(without?: string): Promise<void> {
    return this.exclusive(() => this.replaceKey(without));
  }
  private async replaceKey(without?: string): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (!(await this.exchange())) throw new Unreachable();
      if (this.blocked === 'update') throw new SyncError('update');
      const { base } = this;
      const pair = this.pair();
      if (!pair) continue;
      const { me, keys } = pair;
      // What waits goes to the new space instead, if there is no room in this one:
      // a lost device must not stay because of that.
      if (this.outbox.size && !(this.blocked === 'full' && [...this.outbox.values()].every((entry) => entry.ack === undefined))) continue;
      const secret = random(32);
      const next = await spaceKeys(secret);
      const devices = view(base.records, this.kinds).data[DEVICE]!;
      const removed = without === undefined ? undefined : devices[DEVICE + without]?.name;
      const state = copyOf(base);
      if (without !== undefined) state.records.set(DEVICE + without, null);
      const from = { id: keys.id, token: keys.writeToken };
      this.expect(await this.call(next, { op: 'create', from, read: next.readToken, write: next.writeToken }));
      await this.sendSnapshot(next, state, 0);
      const handover: Handover = { next: next.id, by: me.rec, byKey: me.keys.publicKey, removed, keys: {} };
      for (const [id, device] of Object.entries(devices)) {
        const rec = id.slice(DEVICE.length);
        if (rec === without) continue;
        const shared = await sharedKey(me.keys.privateKey, device.pub, `move ${keys.id}`);
        handover.keys[rec] = toBase64(await seal(shared, toBase64(secret), next.id));
      }
      const sealed = toBase64(await seal(keys.key, handover, `move|${keys.id}`));
      const reply = await this.call(keys, { op: 'move', ifHead: me.pos, after: me.pos, mark: me.mark, handover: sealed });
      // Someone wrote meanwhile, or moved it first. Take that in, and start again.
      if (reply.is === 'newer') continue;
      if (reply.is === 'moved') {
        await this.exchange();
        throw new SyncError('moved');
      }
      this.expect(reply);
      // If this is where it stops, this device follows its own handover later.
      await this.follow(secret);
      return;
    }
    throw new Unreachable();
  }

  /** After `status.moved`: takes the new key, and erases the old one. */
  async accept(): Promise<void> {
    await this.exclusive(async () => {
      if (this.me?.moved) await this.follow(this.me.moved.secret);
    });
  }

  /** Forgets the space on this device. Returns the data, for the app to keep if wanted. */
  async leave(): Promise<Plain> {
    this.stop();
    return this.exclusive(() => this.forget());
  }
  private async forget(): Promise<Plain> {
    const { data } = this;
    await this.options.local.erase();
    Object.assign(this, { me: undefined, keys: undefined, base: blank(), outbox: new Map(), links: [], asked: undefined, blocked: undefined });
    this.show();
    this.tell();
    return data;
  }
  /** Deletes the relay's copy. Other devices stop syncing, and keep theirs until told otherwise. */
  async deleteEverywhere(): Promise<void> {
    await this.renew();
    if (this.keys) this.expect(await this.call(this.keys, { op: 'delete' }));
  }

  // ── Saving ───────────────────────────────────────────────────────────────

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work).finally(() => {
      if (this.unshown && !this.pending) this.show();
    });
    this.queue = result.catch(() => {});
    return result;
  }

  private record(changes: Change[], only?: Claim): Promise<void> {
    if (!this.me) throw new Error('sync is off');
    if (!changes.length) return Promise.resolve();
    // Shown at once, under a provisional ID until it has been saved.
    const at = this.now();
    const n = ++this.temporary;
    changes = structuredClone(changes);
    const records = new Map(this.shown.records);
    apply({ records, seen: {} }, { device: '~', n, v: this.options.version, at, changes });
    this.shown = view(records, this.kinds, this.shown);
    this.pending++;
    // At once, so that it never says all is sent when this is not.
    this.tell();
    return this.enqueue(async () => {
      try {
        const saved = await this.update(async (tx, me) => {
          const entries: [number, Entry][] = [];
          // Usually one. Only a very large change is divided, and never a claim, which must succeed or fail as one.
          for (const part of only ? [changes] : chunk(changes, BATCH)) {
            const n = ++me.n;
            const key = Math.max(0, ...this.outbox.keys(), ...entries.map(([k]) => k)) + 1;
            const entry: Entry = { device: me.device, n, at, changes: part, ...(only && { only }) };
            this.restamp(part);
            tx.put('outbox', key, entry);
            entries.push([key, entry]);
          }
          return entries;
        });
        let index = 0;
        for (const [key, entry] of saved) {
          this.outbox.set(key, entry);
          entry.changes.forEach((_, i) => this.stamps.set(`~.${n}.${index++}`, `${entry.device}.${entry.n}.${i}`));
        }
      } finally {
        this.pending--;
        if (!this.pending) this.show();
        this.tell();
      }
    }).then(() => {
      if (!only) void this.step();
    });
  }

  /** Whether this was deleted, on any device. It cannot be added again under the same ID. */
  isDeleted(id: string): boolean {
    return this.shown.records.get(id) === null;
  }

  private restamp(changes: Change[]): void {
    for (const { x } of changes) for (const heads of Object.values(x ?? {})) heads.forEach((id, i) => (heads[i] = this.stamps.get(id) ?? id));
  }

  /** Changes what is stored about this device, in one transaction with anything else. */
  private async update<T>(work: (tx: Tx, me: Me) => Promise<T>): Promise<T> {
    let saved: Me | undefined;
    const result = await this.options.local.run(async (tx) => {
      const stored = await tx.get<Me>('meta', 'me');
      if (!stored) throw new Error('sync is off');
      // Another tab may have saved since this one looked.
      if (stored.rev !== this.me!.rev) await this.reload(tx);
      const me = { ...stored };
      const result = await work(tx, me);
      me.rev++;
      tx.put('meta', 'me', me);
      saved = me;
      return result;
    });
    this.me = saved;
    this.channel?.postMessage(0);
    return result;
  }

  /** The keys of the space that this device is in, if they are ready. Read together, and never kept while waiting. */
  private pair(): { me: Me; keys: SpaceKeys } | undefined {
    const { me, keys } = this;
    return me && keys && equal(me.secret, keys.secret) ? { me, keys } : undefined;
  }
  /** Makes `pair` ready, after another tab has followed a new key. */
  private async renew(): Promise<void> {
    while (this.me && !this.pair()) {
      const keys = await spaceKeys(this.me.secret);
      if (this.me && equal(this.me.secret, keys.secret)) this.keys = keys;
    }
    if (!this.me) this.keys = undefined;
  }

  private async reload(tx: Tx): Promise<void> {
    const me = await tx.get<Me>('meta', 'me');
    if (me && me.v > this.options.version) {
      // Another tab has a newer version of the app. What it has brought up to date must not be sent as if it were old.
      this.blocked = 'update';
      throw new SyncError('update');
    }
    const [records, outbox, links] = [
      await tx.entries<Rec | null>('records'),
      await tx.entries<Entry>('outbox'),
      await tx.get<Link[]>('meta', 'links'),
    ];
    this.unshown = true;
    this.me = me;
    this.base = { records: new Map(records as [string, Rec | null][]), seen: me?.seen ?? {} };
    this.outbox = new Map(outbox as [number, Entry][]);
    this.links = links ?? [];
  }
  private async fromOtherTab(): Promise<void> {
    const stored = await this.options.local.run((tx) => tx.get<Me>('meta', 'me'));
    if (stored?.rev === this.me?.rev) return;
    await this.options.local.run((tx) => this.reload(tx));
    await this.renew();
    if (!this.pending) this.show();
    this.tell();
  }

  /** What is on this device: what has been read, then what has not yet been read back. */
  private current(): State {
    const state = copyOf(this.base);
    for (const [, { device, n, at, changes }] of [...this.outbox].sort(([a], [b]) => a - b)) {
      apply(state, { device, n, v: this.options.version, at, changes });
    }
    return state;
  }
  private show(): void {
    const before = this.shown;
    this.unshown = false;
    this.shown = view(this.current().records, this.kinds, before);
    for (const changes of this.held) this.restamp(changes);
    this.stamps.clear();
    if (!alike(before, this.shown, Object.keys(this.options.kinds))) {
      this.generation++;
      this.options.onChange?.(this.shown.data, this.shown.conflicts);
    }
  }
  private tell(): void {
    this.options.onStatus?.(this.status);
  }

  // ── Talking to the relay ─────────────────────────────────────────────────

  private async post(path: string, body: object): Promise<{ is: string; [key: string]: any }> {
    let reply;
    try {
      const response = await (this.options.fetch ?? fetch)(`${this.options.relay}/v1/${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(20_000),
      });
      reply = await response.json();
    } catch (cause) {
      throw new Unreachable('no answer', { cause });
    }
    if (typeof reply?.is !== 'string' || reply.is === 'busy') throw new Unreachable('busy');
    return reply;
  }
  private call(keys: SpaceKeys, body: object) {
    return this.post(`space/${keys.id}`, { token: keys.writeToken, ...body });
  }
  private expect(reply: { is: string }): void {
    if (reply.is !== 'ok') throw new SyncError(reply.is);
  }
  private context = (keys: SpaceKeys, what: string) => `${this.options.app}|${keys.id}|${what}`;

  /** One at a time in this tab, and among tabs: nothing may move the position or the key while another is reading. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const locked = async (): Promise<T> => {
      await this.queue;
      const locks = 'locks' in this.options ? this.options.locks : globalThis.navigator?.locks;
      return locks ? locks.request(`${this.options.app}:sync`, work) : work();
    };
    const result = this.running.then(locked, locked);
    this.running = result.catch(() => {});
    return result.finally(() => this.tell());
  }

  /** Sends, then reads. Returns false if the relay could not be reached, or sync has stopped. */
  step(prove = this.options.prove ?? false): Promise<boolean> {
    return this.exclusive(async () => {
      try {
        return await this.exchange(prove);
      } catch (error) {
        this.trouble(error);
        return false;
      }
    });
  }
  /** Says what is wrong. Only what nobody expected is called damage. */
  private trouble(error: unknown): void {
    if (error instanceof Unreachable) return;
    if (error instanceof SyncError && error.code === 'update') this.blocked = 'update';
    else {
      console.error(error);
      this.blocked = 'damaged';
    }
  }
  private async exchange(prove = this.options.prove ?? false): Promise<boolean> {
    await this.enqueue(() => this.fromOtherTab());
    const pair = this.pair();
    if (!pair || pair.me.moved) return false;
    if (pair.me.why) {
      if (pair.me.why !== 'lost') return false;
      // The relay may have been lost, and since restored from a backup.
      const { is } = await this.call(pair.keys, { op: 'read', after: pair.me.pos, mark: pair.me.mark });
      if (is === 'missing') return false;
      await this.enqueue(() => this.update(async (_, me) => void delete me.why));
      return this.exchange(prove);
    }
    if (pair.me.activate) {
      const reply = await this.call(pair.keys, { op: 'activate' });
      if (reply.is !== 'ok') return this.closed(reply, pair.keys);
      await this.enqueue(() => this.update(async (_, me) => void (me.activate = false)));
    }
    await this.checkLinks();
    try {
      return (await this.send()) && (await this.receive(prove));
    } catch (error) {
      if (error instanceof Closed) return this.closed(error.reply, error.keys);
      throw error;
    }
  }

  private async end(why: Status['why']): Promise<boolean> {
    await this.enqueue(() => this.update(async (_, me) => void (me.why = why)));
    return false;
  }

  private async send(): Promise<boolean> {
    for (let turn = 0; turn < 2000; turn++) {
      const pair = this.pair();
      if (!pair) {
        if (!this.me) return true;
        await this.renew();
        continue;
      }
      const { keys, me } = pair;
      const [key, entry] = [...this.outbox].sort(([a], [b]) => a - b).find(([, e]) => e.ack === undefined) ?? [];
      if (key === undefined || !entry) return true;
      if (!entry.data) {
        const { device, n, at, changes, merge } = entry;
        const data = await seal(keys.key, { v: this.options.version, at, changes, merge }, this.context(keys, `${device}|${n}`));
        // On disk before it is sent, so that it is never encrypted twice: also
        // not by another tab, which may have been first in a browser without locks.
        await this.amend(key, entry, (now) => ({ ...now, data: now.data ?? data }));
        continue;
      }
      const { device, n, only } = entry;
      const reply = await this.call(keys, { op: 'add', device, n, data: toBase64(entry.data), ifHead: only?.ifHead, after: me.pos, mark: me.mark });
      switch (reply.is) {
        case 'ok':
          await this.amend(key, entry, (now) => ({ ...now, ack: reply.no }));
          if (this.blocked === 'full') this.blocked = undefined;
          break;
        case 'newer':
          // Someone was first. Its number is not used again: if the relay had
          // accepted it and was then restored, two changes would share one.
          if (only) this.refused.add(only.id);
          await this.enqueue(async () => {
            await this.renumber(newId(), 1, key);
            if (!this.pending) this.show();
            this.reintroduce();
          });
          break;
        case 'clash':
          await this.enqueue(() => this.becomeCopy());
          break;
        case 'gap':
        case 'rewound':
          // The relay has lost something this device sent, or had read.
          await this.resync(keys, true);
          break;
        case 'full':
          this.blocked = 'full';
          return true;
        default:
          return this.closed(reply, keys);
      }
    }
    return false;
  }

  /** Changes what waits under `key`, unless another tab has dealt with it. */
  private amend(key: number, { device, n }: Entry, work: (now: Entry) => Entry): Promise<void> {
    return this.enqueue(async () => {
      let next: Entry | undefined;
      await this.update(async (tx) => {
        const now = await tx.get<Entry>('outbox', key);
        if (now?.device !== device || now.n !== n) return;
        next = work(now);
        tx.put('outbox', key, next);
      });
      if (next) this.outbox.set(key, next);
    });
  }

  /** Gives waiting changes new numbers, from `first`, as if sent by `device`. */
  private async renumber(device: string, first: number, drop?: number, also?: (tx: Tx, me: Me) => void): Promise<void> {
    let next = this.outbox;
    const renamed: Renamed = { ids: new Map(), refused: new Map() };
    await this.update(async (tx, me) => {
      // Inside, as `update` may first have read what another tab saved.
      const waiting = [...this.outbox].filter(([, e]) => e.ack === undefined).sort(([a], [b]) => a - b);
      next = new Map(this.outbox);
      me.device = device;
      me.n = first - 1;
      for (const [key, entry] of waiting) {
        if (key === drop) {
          this.leaveOut(entry, renamed);
          tx.delete('outbox', key);
          next.delete(key);
          continue;
        }
        const { data: _, ...rest } = entry;
        const now = this.renumbered(rest, device, ++me.n, renamed);
        tx.put('outbox', key, now);
        next.set(key, now);
      }
      also?.(tx, me);
    });
    this.outbox = next;
    for (const [from, to] of this.stamps) this.stamps.set(from, renamed.ids.get(to) ?? to);
  }

  /** Another device has this one's identity: storage was copied. Take a new one. */
  private async becomeCopy(): Promise<void> {
    const mine = this.shown.data[DEVICE]?.[DEVICE + this.me!.rec];
    const keys = await deviceKeys();
    const rec = newId();
    await this.renumber(newId(), 1, undefined, (_, me) => Object.assign(me, { rec, keys }));
    void this.introduce(`${mine?.name ?? 'Device'} (copy)`);
  }

  /** The space of `keys` is no longer open. */
  private async closed(reply: { is: string; [key: string]: any }, keys: SpaceKeys): Promise<boolean> {
    const { me } = this;
    // Another tab has already left it.
    if (!me || !equal(me.secret, keys.secret)) return false;
    if (reply.is === 'deleted') return this.end('deleted');
    if (reply.is === 'missing') return this.end('lost');
    // Ending is for good, unless the space is lost and comes back, so never for a reply that nobody expected.
    if (reply.is !== 'moved') throw new SyncError(reply.is);
    const { handover, secret } = await this.handed(me, keys, reply.handover);
    if (!secret) return this.end('removed');
    if (handover.by === me.rec) {
      await this.follow(secret);
      return false;
    }
    const by = String(this.shown.data[DEVICE]?.[DEVICE + handover.by]?.name ?? 'Another device');
    await this.enqueue(() => this.update(async (_, me) => void (me.moved = { secret, by, removed: handover.removed })));
    return false;
  }

  /** What a closed space says of the one that replaced it. No secret means that this device was left out. */
  private async handed(me: Pick<Me, 'rec' | 'keys'>, keys: SpaceKeys, sealed: string): Promise<{ handover: Handover; secret: Me['secret'] | undefined }> {
    const handover = await open<Handover>(keys.key, fromBase64(sealed), `move|${keys.id}`);
    const mine = handover.keys[me.rec];
    if (!mine) return { handover, secret: undefined };
    const shared = await sharedKey(me.keys.privateKey, handover.byKey, `move ${keys.id}`);
    return { handover, secret: fromBase64(await open<string>(shared, fromBase64(mine), handover.next)) };
  }

  private async read(keys: SpaceKeys, body: object) {
    const wall = this.clock();
    const steady = performance.now();
    const reply = await this.call(keys, { op: 'read', ...body });
    // Counted from when it was asked: a slow answer describes the past.
    return { reply, asked: { wall, steady }, offset: reply.now === undefined ? 0 : reply.now - (wall + this.clock()) / 2 };
  }

  private async unseal(keys: SpaceKeys, { device, n, data }: { device: string; n: number; data: string }): Promise<Batch | undefined> {
    const { v, at, changes, merge } = await open<Omit<Batch, 'device' | 'n'>>(keys.key, fromBase64(data), this.context(keys, `${device}|${n}`));
    if (v > this.options.version) return undefined;
    const migrated = changes.map((change) => this.migrated(v, change));
    if (merge) this.migrateAll(v, merge.records);
    return { device, n, v, at, changes: migrated, ...(merge ? { merge } : {}) };
  }
  private migrated(from: number, change: Change): Change {
    if (!change.f) return change;
    return { ...change, f: Object.fromEntries(Object.entries(change.f).map(([f, value]) => [f, this.migrate(from, change.k, f, value)])) };
  }
  private migrateAll(from: number, records: Part['records']): void {
    if (from < this.options.version) {
      for (const [, rec] of records) {
        for (const [field, heads] of Object.entries(rec?.f ?? {})) for (const head of heads) if ('v' in head) head.v = this.migrate(from, rec!.k, field, head.v);
      }
    }
  }
  private migrate(from: number, kind: string, field: string, value: unknown): unknown {
    for (let v = from; v < this.options.version && kind !== DEVICE; v++) {
      const step = this.options.migrations?.[v];
      if (step) value = step(kind, field, value);
    }
    return value;
  }

  private async receive(prove: boolean): Promise<boolean> {
    let unsent = false;
    for (let turn = 0; turn < 10_000; turn++) {
      const pair = this.pair();
      if (!pair) {
        if (!this.me) return false;
        await this.renew();
        continue;
      }
      const { me, keys } = pair;
      const { reply, asked, offset } = await this.read(keys, { device: me.device, after: me.pos, mark: me.mark, prove });
      if (reply.is === 'rewound') {
        await this.resync(keys, true);
        // What it had lost is now waiting to be sent.
        if (!(await this.send())) return false;
        continue;
      }
      if (reply.is === 'snapshot') {
        await this.resync(keys);
        if (!(await this.send())) return false;
        continue;
      }
      if (reply.is !== 'ok') return this.closed(reply, keys);
      const batches: { batch: Batch; no: number; mark: string }[] = [];
      let newer = false;
      for (const blob of reply.blobs) {
        const batch = await this.unseal(keys, blob);
        if (!batch) {
          newer = true;
          break;
        }
        batches.push({ batch, no: blob.no, mark: blob.mark });
      }
      if (batches.some(({ batch }) => batch.device !== me.device)) this.othersActive = this.clock();
      let overtaken = false;
      await this.enqueue(async () => {
        if (this.copied(reply.blobs)) {
          await this.becomeCopy();
          unsent = true;
        }
        const taken = await this.take(batches, me, reply.heard, reply.head, offset);
        if (taken === 'again') unsent = true;
        overtaken = taken === 'overtaken';
      });
      if (overtaken) continue;
      this.blocked = newer ? 'update' : this.blocked === 'full' ? 'full' : undefined;
      if (newer) return true;
      if (reply.more) continue;
      if (unsent) {
        unsent = false;
        if (!(await this.send())) return false;
        continue;
      }
      this.asked = asked;
      await this.maybeSnapshot(keys, reply);
      return true;
    }
    return false;
  }

  /**
   * Whether a copy of this device has used the number of something here. Then
   * what is read is not what was sent, to the byte, or nothing was sent yet.
   */
  private copied(blobs: { device: string; n: number; data: string }[]): boolean {
    const others = [...this.outbox.values()].filter(({ device, n, data }) =>
      blobs.some((blob) => blob.device === device && blob.n === n && !(data && toBase64(data) === blob.data)),
    );
    for (const entry of others) {
      if (entry.ack === undefined) continue;
      // The relay had confirmed it, and was then restored to before that.
      delete entry.ack;
      delete entry.only;
    }
    return others.length > 0;
  }

  /**
   * Applies what was read and moves the position, together. 'again': the relay
   * has lost something, now waiting to be sent. 'overtaken': in a browser without
   * locks, another tab has read this already or left the space, so read again.
   */
  private async take(
    batches: { batch: Batch; no: number; mark: string }[],
    /** What this device was when it asked. */
    asker: Me,
    heard: Me['heard'],
    /** How many changes the relay has. */
    head: number,
    offset: number,
  ): Promise<'again' | 'overtaken' | undefined> {
    const beyond = [...this.outbox.values()].some(({ ack }) => ack !== undefined && ack > head);
    const same = Object.keys(heard).length === Object.keys(this.me!.heard).length && Object.entries(heard).every(([k, v]) => this.me!.heard[k] === v);
    if (!batches.length && !beyond && same && Math.abs(offset - this.me!.offset) < 1000) return undefined;
    let again = false;
    let overtaken = false;
    let base = this.base;
    const gone: number[] = [];
    const lost: { kind: string; id: string; fields: Record<string, unknown> }[] = [];
    await this.update(async (tx, me) => {
      overtaken = me.pos !== asker.pos || !equal(me.secret, asker.secret);
      if (overtaken) return;
      me.heard = heard;
      me.offset = offset;
      base = copyOf(this.base);
      const touched = new Set<string>();
      // An edit is not lost if this device then deleted the record itself.
      const deletedHere = new Set([...this.outbox.values()].flatMap(({ changes }) => changes.filter(({ d }) => d).map(({ r }) => r)));
      for (const { batch, no, mark } of batches) {
        if (no !== me.pos + 1) throw new Error('out of order');
        for (const { r, k, d, x } of batch.changes) {
          const old = d && batch.device !== me.device && k !== DEVICE && base.records.get(r);
          if (!old || deletedHere.has(r)) continue;
          // Edits made here that whoever deleted it had not seen.
          const unseen = Object.entries(old.f).flatMap(([field, heads]) =>
            heads.filter(({ id }) => id.startsWith(`${me.device}.`) && !x?.[field]?.includes(id)).map(({ v }) => [field, v] as const),
          );
          if (unseen.length) lost.push({ kind: k, id: r, fields: Object.fromEntries(unseen) });
        }
        apply(base, batch, touched);
        me.pos = no;
        me.mark = mark;
        // This device's own, from before it lost some of its storage.
        if (batch.device === me.device && batch.n > me.n) me.n = batch.n;
      }
      me.seen = base.seen;
      for (const id of touched) tx.put('records', id, base.records.get(id) ?? null);
      for (const [key, entry] of this.outbox) {
        if (entry.ack === undefined || (entry.ack > me.pos && entry.ack <= head)) continue;
        if ((base.seen[entry.device] ?? 0) < entry.n) {
          // The relay lost it, and may have used its number for something else.
          // A claim was accepted, so it is now a change like any other.
          delete entry.ack;
          delete entry.only;
          tx.put('outbox', key, entry);
          again = true;
          continue;
        }
        gone.push(key);
        tx.delete('outbox', key);
        for (const { r, k, f } of entry.changes) if (f && k !== DEVICE && base.records.get(r) === null && !deletedHere.has(r)) lost.push({ kind: k, id: r, fields: f });
      }
    });
    if (overtaken) {
      if (!this.pending) this.show();
      return 'overtaken';
    }
    this.base = base;
    gone.forEach((key) => this.outbox.delete(key));
    if (!this.pending) this.show();
    // Found both ways if both arrived at once.
    const each = new Map(lost.map((item) => [item.id, item]));
    if (each.size) this.options.onLost?.([...each.values()]);
    return again ? 'again' : undefined;
  }

  /** Reads a whole space from the start. */
  private async readAll(keys: SpaceKeys, device?: string): Promise<{ base: State; pos: number; mark: string }> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const base = blank();
      let pos = 0;
      let mark = '';
      let { reply } = await this.read(keys, { fresh: true, device });
      if (reply.is === 'snapshot') {
        const { id, upto, parts } = reply.snapshot;
        let replaced = false;
        for (let part = 0; part < parts; part++) {
          const got = await this.call(keys, { op: 'part', snapshot: id, part });
          if (got.is !== 'ok') {
            replaced = true;
            break;
          }
          const { v, records, seen } = await open<{ v: number } & Omit<Part, 'last'>>(keys.key, fromBase64(got.data), this.context(keys, `snapshot ${id}|${part}|${parts}`));
          if (v > this.options.version) throw new SyncError('update');
          this.migrateAll(v, records);
          for (const [id, rec] of records) base.records.set(id, rec);
          base.seen = seen;
        }
        if (replaced) continue;
        pos = upto;
        mark = reply.mark;
        ({ reply } = await this.read(keys, { after: pos, mark }));
      } else if (reply.is === 'ok') mark = reply.origin;
      for (;;) {
        if (reply.is !== 'ok') break;
        for (const blob of reply.blobs) {
          const batch = await this.unseal(keys, blob);
          if (!batch) return { base, pos, mark };
          apply(base, batch);
          pos = blob.no;
          mark = blob.mark;
        }
        if (!reply.more) return { base, pos, mark };
        ({ reply } = await this.read(keys, { after: pos, mark }));
      }
      if (reply.is !== 'snapshot' && reply.is !== 'rewound') throw new Closed(reply, keys);
    }
    throw new Unreachable();
  }

  /**
   * Takes in everything the relay has, without giving up anything held here
   * that it lacks: that is sent to it. It happens if this device was away for
   * so long that it needs the snapshot, if the relay has gone back in time, and
   * when the key changes.
   */
  private async resync(keys: SpaceKeys, renew = false, also?: (me: Me) => void): Promise<void> {
    const { base: theirs, pos, mark } = await this.readAll(keys, also ? undefined : this.me!.device);
    await this.enqueue(async () => {
      let left = false;
      let base = this.base;
      let fresh = renew;
      const seen = ({ device, n }: Entry) => (base.seen[device] ?? 0) >= n;
      const apart = (tx: Tx, me: Me) => {
        const lacking = missing(this.base, theirs);
        base = copyOf(this.base);
        merge(base, { records: [...theirs.records], seen: theirs.seen, last: true });
        Object.assign(me, { pos, mark, seen: base.seen });
        also?.(me);
        tx.clear('records');
        for (const [id, rec] of base.records) tx.put('records', id, rec);
        return lacking;
      };
      await this.update(async (tx, me) => {
        // In a browser without locks, another tab may have left this space while it was read.
        left = !also && !equal(me.secret, keys.secret);
        if (left) return;
        // What the records sent below include. Not the merged list: they do not have what the relay does.
        const held = { ...this.base.seen };
        const lacking = apart(tx, me);
        const entries = [...this.outbox].sort(([a], [b]) => a - b);
        // What a claim follows can no longer be told.
        const claims = entries.filter(([, { only, ack }]) => only && ack === undefined);
        for (const [, { only }] of claims) this.refused.add(only!.id);
        // If the relay had forgotten some of this device's numbers, or a copy
        // of this device has used some that wait here, they cannot be used again.
        fresh = renew || Boolean(lacking) || claims.length > 0 || entries.some(([, entry]) => entry.ack === undefined && seen(entry));
        if (fresh) Object.assign(me, { device: newId(), n: 0 });
        const next = new Map<number, Entry>();
        const renamed: Renamed = { ids: new Map(), refused: new Map() };
        let key = 0;
        const add = (entry: Entry) => next.set(++key, entry);
        const parts = lacking ? chunk(lacking, BATCH) : [];
        if (lacking && !parts.length) parts.push([]);
        parts.forEach((records, i) =>
          add({ device: me.device, n: ++me.n, at: this.now(), changes: [], merge: { records, seen: held, last: i === parts.length - 1 } }),
        );
        for (const [, entry] of entries) {
          // Only what was sent from here. A copy may have used the number of one that was not.
          if (entry.ack !== undefined && seen(entry)) continue;
          if (entry.ack === undefined && entry.only) {
            this.leaveOut(entry, renamed);
            continue;
          }
          if (entry.device === me.device) {
            add(entry);
            continue;
          }
          const { data: _, ack: __, only: ___, ...rest } = entry;
          add(this.renumbered(rest, me.device, ++me.n, renamed));
        }
        tx.clear('outbox');
        for (const [key, entry] of next) tx.put('outbox', key, entry);
        this.outbox = next;
        for (const [from, to] of this.stamps) this.stamps.set(from, renamed.ids.get(to) ?? to);
      });
      if (!left) {
        this.base = base;
        this.keys = keys;
      }
      if (!this.pending) this.show();
      if (fresh && !left) this.reintroduce();
    });
  }
  private renumbered(entry: Entry, device: string, n: number, renamed: Renamed): Entry {
    const changes = structuredClone(entry.changes);
    changes.forEach((change, i) => {
      renamed.ids.set(`${entry.device}.${entry.n}.${i}`, `${device}.${n}.${i}`);
      this.relink(change, renamed);
    });
    return { ...entry, device, n, changes };
  }
  /** A refused claim. What replaced it must now replace what it would have: a copy of this device can use its number. */
  private leaveOut(entry: Entry, renamed: Renamed): void {
    structuredClone(entry.changes).forEach((change, i) => {
      this.relink(change, renamed);
      renamed.refused.set(`${entry.device}.${entry.n}.${i}`, change.x ?? {});
    });
  }
  private relink({ x }: Change, { ids, refused }: Renamed): void {
    for (const [field, heads] of Object.entries(x ?? {})) {
      x![field] = [...new Set(heads.flatMap((id) => refused.get(id)?.[field] ?? (refused.has(id) ? [] : (ids.get(id) ?? id))))];
    }
  }
  /** Tells the others which device now sends under this one's new number. */
  private reintroduce(): void {
    const mine = this.shown.data[DEVICE]?.[DEVICE + this.me!.rec];
    void this.introduce(String(mine?.name ?? 'Device')).catch(console.error);
  }

  private async sendSnapshot(keys: SpaceKeys, { records: all, seen }: State, upto: number): Promise<void> {
    const id = newId();
    const parts = chunk([...all], PART);
    if (!parts.length) parts.push([]);
    for (const [part, records] of parts.entries()) {
      const data = await seal(keys.key, { v: this.options.version, records, seen }, this.context(keys, `snapshot ${id}|${part}|${parts.length}`));
      const reply = await this.call(keys, { op: 'put-part', snapshot: id, part, data: toBase64(data) });
      if (CLOSED.includes(reply.is)) throw new Closed(reply, keys);
      this.expect(reply);
    }
    const reply = await this.call(keys, { op: 'snapshot', snapshot: id, upto, parts: parts.length });
    if (CLOSED.includes(reply.is)) throw new Closed(reply, keys);
    // Another device was first, which does as well.
    if (reply.is !== 'older') this.expect(reply);
  }
  private async maybeSnapshot(keys: SpaceKeys, { snapshotAt, snapshotUpto }: { [key: string]: any }): Promise<void> {
    const { pos } = this.me!;
    const since = pos - snapshotUpto;
    if (since < 300 && !(since > 0 && this.now() - (snapshotAt ?? this.now()) > 7 * DAY)) return;
    if (this.now() < this.snapshotAfter) return;
    // Not again at every check if it is refused: each try leaves parts there for a day.
    this.snapshotAfter = this.now() + HOUR;
    try {
      await this.sendSnapshot(keys, this.base, pos);
      this.snapshotAfter = 0;
    } catch (error) {
      if (error instanceof Closed) throw error;
      // It only saves room. The check itself has succeeded.
      console.warn('no snapshot was stored', error);
    }
  }

  // ── Joining and moving ───────────────────────────────────────────────────

  private async newMe(secret: Me['secret'], from?: Pick<Joining, 'keys' | 'rec' | 'device'>): Promise<Me> {
    return {
      secret, device: from?.device ?? newId(), n: 0, rec: from?.rec ?? newId(), keys: from?.keys ?? (await deviceKeys()),
      pos: 0, mark: '', seen: {}, v: this.options.version, offset: 0, heard: {}, activate: false, codeSaved: false, rev: 1,
    };
  }
  /** Takes up a space, once all of it has been read. */
  private async enter(me: Me, also?: (tx: Tx) => Promise<void> | void): Promise<void> {
    const { keys, base, pos, mark } = await this.latest(me);
    // It may have been begun by an older version of the app, but all this was read by the present one.
    Object.assign(me, { pos, mark, seen: base.seen, v: this.options.version });
    await this.options.local.run(async (tx) => {
      await also?.(tx);
      tx.put('meta', 'me', me);
      tx.clear('outbox');
      tx.clear('records');
      for (const [id, rec] of base.records) tx.put('records', id, rec);
    });
    Object.assign(this, { me, keys, base, outbox: new Map(), blocked: undefined });
    this.show();
    this.channel?.postMessage(0);
    await this.step();
  }
  /** Reads the space that a device is to enter. If its key has been changed since the device was let in, the next one. */
  private async latest(me: Me) {
    for (;;) {
      const keys = await spaceKeys(me.secret);
      try {
        return { keys, ...(await this.readAll(keys, me.device)) };
      } catch (error) {
        if (!(error instanceof Closed) || error.reply.is !== 'moved') throw error;
        const { secret } = await this.handed(me, keys, error.reply.handover);
        // A recovery code that has been replaced, or a device that was removed again.
        if (!secret) throw error;
        Object.assign(me, { secret, activate: true });
      }
    }
  }
  private async introduce(name: string): Promise<void> {
    const { me } = this;
    if (!me) return;
    const next = structuredClone(this.shown.data);
    next[DEVICE]![DEVICE + me.rec] = { name, pub: me.keys.publicKey, sender: me.device };
    await this.record(diff(this.shown, next, this.kinds));
  }
  /** Moves to a new key. What the old space had not accepted is sent to the new one. */
  private async follow(secret: Me['secret']): Promise<void> {
    for (;;) {
      const keys = await spaceKeys(secret);
      const { reply } = await this.read(keys, { fresh: true });
      if (reply.is === 'moved') {
        // The key was changed again before this device returned.
        const next = await this.handed(this.me!, keys, reply.handover);
        if (!next.secret) return void (await this.end('removed'));
        secret = next.secret;
        continue;
      }
      if (reply.is === 'deleted' || reply.is === 'missing') return void (await this.end(reply.is === 'deleted' ? 'deleted' : 'lost'));
      const found = secret;
      try {
        return await this.resync(keys, true, (me) => {
          Object.assign(me, { secret: found, activate: true, codeSaved: false });
          delete me.moved;
        });
      } catch (error) {
        // Closed since it was read above. Nothing has been taken from it yet: look
        // again, which ends, as a closed space stays closed.
        if (!(error instanceof Closed) || !CLOSED.includes(error.reply.is)) throw error;
      }
    }
  }

  /** Changes what is stored, not a list read earlier: another tab, or a tap while this one waited, may have changed it. */
  private editLinks(work: (links: Link[]) => Link[]): Promise<void> {
    return this.enqueue(async () => {
      let links: Link[] = [];
      await this.update(async (tx) => {
        links = work((await tx.get<Link[]>('meta', 'links')) ?? []);
        tx.put('meta', 'links', links);
      });
      this.links = links;
    });
  }
  private async checkLinks(): Promise<void> {
    const now = this.now();
    if (this.links.some((link) => link.until <= now && !link.adding)) await this.editLinks((links) => links.filter((link) => link.until > now || link.adding));
    for (const link of this.links) {
      if (link.until <= now && link.claim) {
        // Listed, but perhaps never let in. This asks which, and refuses it if it can.
        await this.conclude(link, link.claim).catch((error) => {
          if (!(error instanceof SyncError)) throw error;
        });
        continue;
      }
      if (link.claim) continue;
      const code = fromCode(link.code, 10)!;
      const { id, token, key } = await joinKeys(code);
      const reply = await this.post(`join/${id}`, { op: 'look', token });
      if (reply.is !== 'claimed') continue;
      // Not made with this link's code, or by a device that may not have it.
      const claim = await open<Claimant>(key, fromBase64(reply.data), 'claim').catch(() => undefined);
      if (!claim || !this.admissible(claim)) {
        await this.editLinks((links) => links.filter((l) => l.code !== link.code));
        continue;
      }
      const { rec, pub, device } = claim;
      const known = { rec, pub, device, name: String(claim.name).slice(0, 60), digits: await joinDigits(code, pub) };
      await this.editLinks((links) => links.map((l) => (l.code === link.code ? { ...l, claim: known } : l)));
    }
  }
}

/** Refused for a reason the person can be told. */
export class SyncError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}
/** Replies that say a space is no longer open. */
const CLOSED = ['moved', 'deleted', 'missing'];
/** A space was moved or deleted while all of it was being read. */
class Closed extends SyncError {
  readonly reply: { is: string; [key: string]: any };
  readonly keys: SpaceKeys;
  constructor(reply: { is: string; [key: string]: any }, keys: SpaceKeys) {
    super(reply.is);
    this.reply = reply;
    this.keys = keys;
  }
}
const checksum = async (secret: Uint8Array<ArrayBuffer>) => derive(secret, 'checksum', 2);
