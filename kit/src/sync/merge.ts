// Combining changes from several devices. Pure: no storage, network or clock.
//
// What is shown depends only on which changes are held, never on their order:
// a record is deleted if any change deletes it; otherwise each field holds the
// values that no other change replaces, and its rule chooses between them.
// See docs/sync-relay.md in web-dev, "Why every device ends the same".

/** One value of a field. More than one means that people disagreed. No `v` means the field was removed. */
export interface Head {
  /** "device.blob.index", unique to the change. */
  id: string;
  at: number;
  v?: unknown;
}
export interface Rec {
  k: string;
  f: Record<string, Head[]>;
}
/** null is a deleted record, remembered so that it stays deleted. */
export type Records = Map<string, Rec | null>;
/** Records, and exactly which changes they include: every batch from each device, up to this number. */
export interface State {
  records: Records;
  seen: Record<string, number>;
}
export const blank = (): State => ({ records: new Map(), seen: table() });
export const copyOf = ({ records, seen }: State): State => ({ records: new Map(records), seen: { ...seen } });

/** A field in `x` but not `f` is removed. */
export interface Change {
  r: string;
  k: string;
  /** The whole record is deleted. `x` then lists all that whoever deleted it had seen. */
  d?: true;
  f?: Record<string, unknown>;
  /** For each field, the heads this change replaces. */
  x?: Record<string, string[]>;
}
/** Changes made together, applied together. */
export interface Batch {
  device: string;
  n: number;
  /** The data version it was written with. */
  v: number;
  at: number;
  changes: Change[];
  /** Part of another state, for a relay that has lost changes. */
  merge?: Part;
}
export interface Part {
  records: [string, Rec | null][];
  /** What the state these came from included. */
  seen: Record<string, number>;
  /** All parts have now been sent, so `seen` holds for everything. */
  last: boolean;
}

/**
 * - latest: the later by the clock.
 * - ask: the later is shown, and all are listed in `conflicts` until someone chooses.
 * - safest: the function chooses. It must not depend on the order of the values.
 */
export type Rule = 'latest' | 'ask' | { safest: (values: any[]) => unknown };
/** An 'entry' is one value, for a log. '*' is the rule for fields not named; otherwise 'latest'. */
export type Kinds = Record<string, 'entry' | Record<string, Rule>>;

/** Records as an app sees them: kind, then ID, then the record. */
export type Plain = Record<string, Record<string, any>>;
export interface Conflict {
  kind: string;
  id: string;
  field: string;
  values: unknown[];
}
export interface View {
  data: Plain;
  conflicts: Conflict[];
  /** What this view was made from, so that a change can say what it replaces. */
  records: Records;
}

const ENTRY = 'e';
const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);
const table = <T>(): Record<string, T> => Object.create(null);

const includes = (seen: State['seen'], head: Head) => {
  const [device, n] = head.id.split('.') as [string, string];
  return (seen[device] ?? 0) >= Number(n);
};

/**
 * Merges part of another state. A value that only one side has is dropped if
 * the other side had seen it, as it was then replaced there.
 */
export function merge(state: State, part: Part, touched?: Set<string>): void {
  for (const [id, theirs] of part.records) {
    const ours = state.records.get(id);
    if (ours === null) continue;
    touched?.add(id);
    if (!theirs || !ours) {
      state.records.set(id, theirs);
      continue;
    }
    const fields: Rec['f'] = table();
    for (const name of new Set([...Object.keys(ours.f), ...Object.keys(theirs.f)])) {
      const [a, b] = [ours.f[name] ?? [], theirs.f[name] ?? []];
      const has = (heads: Head[], head: Head) => heads.some(({ id }) => id === head.id);
      fields[name] = [
        ...a.filter((head) => has(b, head) || !includes(part.seen, head)),
        ...b.filter((head) => !has(a, head) && !includes(state.seen, head)),
      ];
    }
    state.records.set(id, { k: ours.k, f: fields });
  }
  if (part.last) for (const [device, n] of Object.entries(part.seen)) state.seen[device] = Math.max(state.seen[device] ?? 0, n);
}

/** The records that `other` lacks or has differently; undefined if it includes all that `state` does. */
export function missing(state: State, other: State): Part['records'] | undefined {
  if (Object.entries(state.seen).every(([device, n]) => (other.seen[device] ?? 0) >= n)) return undefined;
  const ids = (rec: Rec | null | undefined) => rec && Object.entries(rec.f).map(([f, heads]) => [f, heads.map(({ id }) => id).sort()] as const).sort();
  return [...state.records].filter(([id, rec]) => JSON.stringify(ids(rec)) !== JSON.stringify(ids(other.records.get(id))));
}

/** Applies a batch, once. Records are replaced, not altered, so an earlier view stays as it was. */
export function apply(state: State, batch: Batch, touched?: Set<string>): void {
  const { records, seen } = state;
  if ((seen[batch.device] ?? 0) >= batch.n) return;
  if (batch.merge) merge(state, batch.merge, touched);
  seen[batch.device] = batch.n;
  batch.changes.forEach(({ r, k, d, f, x }, i) => {
    const old = records.get(r);
    if (old === null) return;
    touched?.add(r);
    if (d) {
      records.set(r, null);
      return;
    }
    const fields: Rec['f'] = Object.assign(table<Head[]>(), old?.f);
    for (const name of new Set([...Object.keys(f ?? {}), ...Object.keys(x ?? {})])) {
      const replaced = x?.[name] ?? [];
      const head: Head = { id: `${batch.device}.${batch.n}.${i}`, at: batch.at };
      if (f && own(f, name)) head.v = f[name];
      fields[name] = [...(fields[name] ?? []).filter((h) => !replaced.includes(h.id)), head];
    }
    records.set(r, { k: old?.k ?? k, f: fields });
  });
}

const latest = (heads: Head[]) => heads.reduce((a, b) => (b.at > a.at || (b.at === a.at && b.id > a.id) ? b : a));

/** `before` is an earlier view with the same kinds: what has not changed since is taken from it, so that a long log stays quick. */
export function view(records: Records, kinds: Kinds, before?: View): View {
  const data: Plain = table();
  for (const kind of Object.keys(kinds)) data[kind] = table();
  const conflicts: Conflict[] = [];
  const disputed = new Set(before?.conflicts.map(({ id }) => id));
  for (const [id, rec] of records) {
    // A kind from a newer version of the app is kept, but not shown.
    const rules = rec && own(kinds, rec.k) ? kinds[rec.k] : undefined;
    if (!rec || !rules) continue;
    // Records are replaced, never altered, so the same object is the same record.
    if (before && before.records.get(id) === rec && !disputed.has(id)) {
      data[rec.k]![id] = before.data[rec.k]![id];
      continue;
    }
    const out: Record<string, unknown> = {};
    for (const [field, heads] of Object.entries(rec.f)) {
      const rule = rules === 'entry' ? 'latest' : (rules[field] ?? rules['*'] ?? 'latest');
      const values = heads.filter((h) => 'v' in h).map((h) => h.v);
      if (typeof rule === 'object' && values.length) out[field] = values.length > 1 ? rule.safest(values) : values[0];
      else {
        const head = latest(heads);
        if ('v' in head) out[field] = head.v;
        const distinct = values.filter((v, i) => values.findIndex((w) => same(v, w)) === i);
        if (rule === 'ask' && distinct.length > 1) conflicts.push({ kind: rec.k, id, field, values: distinct });
      }
    }
    data[rec.k]![id] = rules === 'entry' ? out[ENTRY] : out;
  }
  return { data, conflicts, records };
}

/** Whether two views show the same, for these kinds. */
export function alike(a: View, b: View, kinds: string[]): boolean {
  return (
    same(a.conflicts, b.conflicts) &&
    kinds.every((kind) => {
      const [x, y] = [a.data[kind] ?? {}, b.data[kind] ?? {}];
      const ids = Object.keys(x);
      return ids.length === Object.keys(y).length && ids.every((id) => own(y, id) && same(x[id], y[id]));
    })
  );
}

/** Equal as JSON, whatever the order of keys. Undefined is the same as absent. */
export function same(a: any, b: any): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => same(a[key], b[key]));
}

/** The changes that turn what `from` showed into `next`. */
export function diff(from: View, next: Plain, kinds: Kinds): Change[] {
  const changes: Change[] = [];
  const heads = (id: string, field: string) => (from.records.get(id)?.f[field] ?? []).map((h) => h.id);
  for (const kind of Object.keys(kinds)) {
    const before = from.data[kind] ?? {};
    const after = next[kind] ?? {};
    for (const id of Object.keys(before)) {
      if (own(after, id)) continue;
      const fields = Object.keys(from.records.get(id)?.f ?? {});
      changes.push({ r: id, k: kind, d: true, x: Object.fromEntries(fields.map((field) => [field, heads(id, field)])) });
    }
    for (const [id, record] of Object.entries(after)) {
      if (own(before, id) && before[id] === record) continue;
      const pack = (value: any): Record<string, unknown> => (kinds[kind] === 'entry' ? { [ENTRY]: value } : value);
      const old = own(before, id) ? pack(before[id]) : {};
      const now = pack(record);
      const change: Change = { r: id, k: kind, f: {}, x: {} };
      for (const field of new Set([...Object.keys(old), ...Object.keys(now)])) {
        if (same(old[field], now[field])) continue;
        if (now[field] !== undefined) change.f![field] = now[field];
        change.x![field] = heads(id, field);
      }
      if (!own(before, id) || Object.keys(change.x!).length) changes.push(change);
    }
  }
  return changes;
}

/** Settles a conflict, even in favour of the value already shown. */
export const settle = (from: View, { kind, id, field }: Conflict, value: unknown): Change => ({
  r: id,
  k: kind,
  f: { [field]: value },
  x: { [field]: (from.records.get(id)?.f[field] ?? []).map((h) => h.id) },
});
