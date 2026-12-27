// The relay for an app's browser tests: node kit/relay/test-server.ts <port>
// The same logic as the real one, without Cloudflare. Not for real data: it
// keeps everything in memory, and an invite is any code starting "test-".

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { Join, Owner, Space, type Reply, type Storage } from './core.ts';

const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

export function sqlite(): Storage & { db: DatabaseSync } {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    sql: {
      exec(query, ...values) {
        const rows = db.prepare(query).all(...(values as any[]));
        return { toArray: () => rows.map((row) => ({ ...row })) };
      },
    },
    transactionSync(work) {
      db.exec('BEGIN');
      try {
        const result = work();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    size: () => {
      const [{ page_count: pages }, { page_size: bytes }] = [db.prepare('PRAGMA page_count').get(), db.prepare('PRAGMA page_size').get()] as any[];
      return pages * bytes;
    },
  };
}

/** What relay/src/index.ts does between a request and the logic, for one process. */
export class LocalRelay {
  spaces = new Map<string, { core: Space; storage: ReturnType<typeof sqlite> }>();
  joins = new Map<string, Join>();
  owner = new Owner(sqlite());

  private space(id: string) {
    let found = this.spaces.get(id);
    if (!found) {
      const storage = sqlite();
      this.spaces.set(id, (found = { core: new Space(storage), storage }));
    }
    return found.core;
  }
  invite(code: string, now: number) {
    this.owner.invite(hash(code), now);
  }
  handle(path: string, body: any, now: number): Reply {
    const [, kind, id] = path.split('/').slice(-3) as [string, string, string];
    const { token, ...rest } = structuredClone(body);
    const call = { ...rest, auth: hash(String(token)) };
    if (kind === 'join') {
      if (call.op === 'open') {
        if (call.space === undefined) return { is: 'update' };
        const member = this.space(call.space).handle({ op: 'vouch', auth: hash(String(call.member)) }, now);
        if (member.is !== 'ok') return member;
        delete call.space;
        delete call.member;
      }
      for (const key of ['claimant', 'opener']) if (call[key]) call[key] = hash(String(call[key]));
      if (!this.joins.has(id)) this.joins.set(id, new Join(sqlite()));
      return this.joins.get(id)!.handle(call, now);
    }
    if (typeof call.data === 'string') {
      call.data = new Uint8Array(Buffer.from(call.data, 'base64'));
      call.hash = hash(call.data);
    }
    if (call.op === 'create') {
      const allowed = call.from
        ? this.space(call.from.id).handle({ op: 'allow', auth: hash(call.from.token), next: id }, now)
        : this.owner.redeem(hash(String(call.invite)), id, now);
      if (allowed.is !== 'ok') return allowed;
      if (call.from) this.owner.follow(id);
      Object.assign(call, { provisional: Boolean(call.from), read: hash(call.read), write: hash(call.write) });
    }
    return this.space(id).handle(call, now);
  }
  /** The owner's requests, from which relay/backup.ts is made. */
  owned(path: string, body: any, now: number): Reply {
    const [, kind, id] = path.split('/') as [string, string, string | undefined];
    const { secret: _, ...rest } = structuredClone(body);
    if (kind === 'backup') return id ? this.space(id).dump(rest, now) : this.owner.dump();
    if (!id) return this.owner.restore(rest);
    for (const row of [...(rest.blobs ?? []), ...(rest.parts ?? [])]) if (row.data !== null) row.data = new Uint8Array(Buffer.from(row.data, 'base64'));
    return this.space(id).restore(rest, this.owner.knows(id), now);
  }
  static text = (reply: Reply) => JSON.stringify(reply, (_, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v));
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const relay = new LocalRelay();
  createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    let reply: Reply = { is: 'unknown' };
    if (request.method === 'POST') {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      if (String(body.invite).startsWith('test-')) relay.invite(body.invite, Date.now());
      reply = relay.handle(request.url!, body, Date.now());
    }
    response.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }).end(LocalRelay.text(reply));
  }).listen(Number(process.argv[2] ?? 8799), 'localhost');
}
