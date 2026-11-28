import { createHash } from 'node:crypto';
import { chmodSync, closeSync, constants, existsSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { HistoryItem } from '../types';
import { replayMessage } from '../storage/history-message';
import type { SendOwner } from './send-operations';

export type { SendOwner } from './send-operations';
export type TextSendInput = { operationId: string; peerId: string; msg: string; previousOperationId?: string };
export type TextSendIntent = Readonly<{
  id: string; owner: Readonly<{ userId: number; sessionHash: string; account: string }>;
  peerId: string; originalText: string; digest: string; createdAt: number;
  previousOperationId?: string; replacementId?: string; item?: Readonly<HistoryItem>;
}>;
// Independent of Steam's wire budget, which the actual sender must also check.
export const MAX_TEXT_SEND_BYTES = 64 * 1024;
const MAX_ITEM_BYTES = 256 * 1024;
const ID = /^[a-f0-9]{32}$/;
const HASH = /^[a-f0-9]{64}$/;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const fault = (message: string, statusCode: number) => Object.assign(new Error(message), { statusCode });
function check(value: unknown): asserts value { if (!value) throw new Error('Invalid text send record'); }
function record(value: unknown): asserts value is Record<string, any> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value));
}
function text(value: unknown, max: number, nonempty = false): asserts value is string {
  check(typeof value === 'string' && value.length <= max && (!nonempty || value.trim().length > 0));
}
function steamId(value: unknown): asserts value is string {
  check(typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= 0xffffffffffffffffn);
}
function ownerBinding(owner: SendOwner) {
  record(owner); check(Number.isSafeInteger(owner.userId) && owner.userId > 0);
  text(owner.sessionId, 8192, true); steamId(owner.account);
  return { userId: owner.userId, sessionHash: hash(owner.sessionId), account: owner.account };
}
export function validateTextSendInput(owner: SendOwner, input: TextSendInput): void {
  try {
    ownerBinding(owner); record(input); check(typeof input.operationId === 'string' && ID.test(input.operationId));
    steamId(input.peerId); check(typeof input.msg === 'string' && input.msg.trim().length > 0);
    // SQLite binds UTF-8; reject malformed UTF-16 instead of silently changing
    // the immutable raw request into replacement characters during persistence.
    check(Buffer.from(input.msg, 'utf8').toString('utf8') === input.msg);
    if (input.previousOperationId !== undefined) {
      check(typeof input.previousOperationId === 'string' && ID.test(input.previousOperationId));
      check(input.previousOperationId !== input.operationId);
    }
  } catch { throw fault('Invalid text send input', 400); }
  if (input.msg.length > MAX_TEXT_SEND_BYTES || Buffer.byteLength(input.msg) > MAX_TEXT_SEND_BYTES) {
    throw fault('Text send input exceeds 64 KiB', 413);
  }
}
export function assertTextSendBinding(intent: TextSendIntent, input: TextSendInput): void {
  if (intent.peerId !== input.peerId || intent.originalText !== input.msg || intent.digest !== hash(input.msg)
    || intent.previousOperationId !== input.previousOperationId) throw fault('Text send binding conflict', 409);
}

// Project trusted Ack/history data; never persist cookies, diagnostics or arbitrary fields.
export function textSendItem(intent: Pick<TextSendIntent, 'peerId' | 'owner'>, input: unknown, strict = false): HistoryItem {
  record(input);
  const allowed = ['id', 'steamAccountId', 'type', 'echo', 'message', 'date', 'name', 'ordinal', 'eventId', 'sentAt', 'steamMetadata'];
  if (strict) check(Object.keys(input).every(key => allowed.includes(key)));
  check(input.id === intent.peerId && input.steamAccountId === intent.owner.account && input.echo === true && input.type === 'message');
  text(input.message, MAX_ITEM_BYTES, true); text(input.date, 128); text(input.name, 1024);
  check(input.ordinal === null || typeof input.ordinal === 'string'
    || Number.isSafeInteger(input.ordinal) && input.ordinal >= 0);
  if (typeof input.ordinal === 'string') text(input.ordinal, 128);
  const item: HistoryItem = { id: input.id, steamAccountId: input.steamAccountId, type: 'message', echo: true,
    message: input.message, date: input.date, name: input.name, ordinal: input.ordinal };
  if (input.eventId !== undefined) { text(input.eventId, 1024, true); item.eventId = input.eventId; }
  if (input.sentAt !== undefined) { text(input.sentAt, 128, true); item.sentAt = input.sentAt; }
  if (input.steamMetadata !== undefined) { check(input.steamMetadata === false); item.steamMetadata = false; }
  check(Buffer.byteLength(JSON.stringify(item)) <= MAX_ITEM_BYTES);
  return item;
}
export function enrichTextSendItem(previous: Readonly<HistoryItem> | undefined, next: HistoryItem): HistoryItem {
  if (!previous) return next;
  if (previous.id !== next.id || previous.steamAccountId !== next.steamAccountId || previous.type !== next.type
    || previous.echo !== next.echo || replayMessage(previous.message) !== replayMessage(next.message)
    || previous.eventId !== undefined && next.eventId !== undefined && previous.eventId !== next.eventId) {
    throw fault('Conflicting text send acknowledgement', 409);
  }
  // Once canonical history assigns an event identity, retain its full immutable
  // representation (including name/time/Steam wrappers), not provisional metadata.
  if (previous.eventId === undefined && next.eventId !== undefined) return { ...next };
  return { ...previous };
}

const INTENTS = `CREATE TABLE text_send_intents (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=32 AND id NOT GLOB '*[^a-f0-9]*'),
  schema_version INTEGER NOT NULL CHECK(schema_version=1),
  user_id INTEGER NOT NULL CHECK(user_id>0),
  session_hash TEXT NOT NULL CHECK(length(session_hash)=64 AND session_hash NOT GLOB '*[^a-f0-9]*'),
  account TEXT NOT NULL, peer_id TEXT NOT NULL, raw_text TEXT NOT NULL,
  digest TEXT NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^a-f0-9]*'),
  created_at INTEGER NOT NULL CHECK(created_at>=0),
  parent_id TEXT UNIQUE REFERENCES text_send_intents(id),
  replacement_id TEXT UNIQUE REFERENCES text_send_intents(id),
  CHECK(parent_id IS NULL OR parent_id<>id), CHECK(replacement_id IS NULL OR replacement_id<>id)
) STRICT`;
const SUCCESSES = `CREATE TABLE text_send_successes (
  operation_id TEXT PRIMARY KEY NOT NULL REFERENCES text_send_intents(id),
  item_json TEXT NOT NULL CHECK(json_valid(item_json) AND json_type(item_json)='object')
) STRICT`;
const normalize = (sql: string) => sql.replace(/\s+/g, ' ').trim();

export class TextSendStore {
  private db?: DatabaseSync;
  private closed = false;
  private broken = false;
  private executor?: object;
  private readonly filename: string;
  constructor(filename: string) { this.filename = path.resolve(filename); }

  /** A store is a ledger for exactly one execution manager, never a work queue. */
  claimExecutor(executor: object): void {
    if (this.closed || this.broken || this.executor && this.executor !== executor) throw fault('Text send executor unavailable', 503);
    this.executor = executor;
  }
  private connection(): DatabaseSync {
    if (this.closed || this.broken) throw fault('Text send store unavailable', 503);
    if (this.db) return this.db;
    let db: DatabaseSync | undefined;
    try {
      const directory = path.dirname(this.filename);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      check(lstatSync(directory).isDirectory() && !lstatSync(directory).isSymbolicLink());
      const fd = openSync(this.filename, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
      try { check(lstatSync(this.filename).isFile()); chmodSync(this.filename, 0o600); } finally { closeSync(fd); }
      // Lazy loading keeps importing the module independent of node:sqlite availability.
      const { DatabaseSync: SQLite } = require('node:sqlite') as typeof import('node:sqlite');
      db = new SQLite(this.filename);
      db.exec('PRAGMA busy_timeout=250; PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON');
      this.checkPragmas(db);
      // In exclusive WAL mode COMMIT retains the OS lock until this connection closes.
      db.exec('BEGIN EXCLUSIVE');
      const version = db.prepare('PRAGMA user_version').get()!.user_version;
      const schema = db.prepare("SELECT name, type, sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").all();
      if (version === 0 && schema.length === 0) {
        db.exec(INTENTS); db.exec(SUCCESSES); db.exec('PRAGMA user_version=1');
      } else {
        check(version === 1 && schema.length === 2);
        for (const [name, sql] of [['text_send_intents', INTENTS], ['text_send_successes', SUCCESSES]]) {
          const entry = schema.find(row => row.name === name);
          check(entry?.type === 'table' && typeof entry.sql === 'string' && normalize(entry.sql) === normalize(sql));
        }
      }
      check(db.prepare('PRAGMA quick_check').get()!.quick_check === 'ok');
      check(db.prepare('PRAGMA foreign_key_check').all().length === 0);
      db.exec('COMMIT');
      for (const suffix of ['-wal', '-shm']) if (existsSync(this.filename + suffix)) chmodSync(this.filename + suffix, 0o600);
      this.db = db;
      return db;
    } catch {
      try { db?.close(); } catch { /* OS also releases this lock at process exit. */ }
      this.broken = true;
      throw fault('Text send store initialization failed', 503);
    }
  }
  private checkPragmas(db: DatabaseSync) {
    check(db.prepare('PRAGMA journal_mode').get()!.journal_mode === 'wal');
    check(db.prepare('PRAGMA synchronous').get()!.synchronous === 2);
    check(db.prepare('PRAGMA locking_mode').get()!.locking_mode === 'exclusive');
    check(db.prepare('PRAGMA foreign_keys').get()!.foreign_keys === 1);
    check(db.prepare('PRAGMA busy_timeout').get()!.timeout === 250);
  }
  private access<T>(work: (db: DatabaseSync) => T): T {
    try { const db = this.connection(); this.checkPragmas(db); return work(db); }
    catch (error) {
      if ([400, 403, 409, 410, 413, 503].includes((error as any)?.statusCode)) throw error;
      throw fault('Text send store read/write failed', 503);
    }
  }
  private transaction<T>(db: DatabaseSync, work: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      try { db.exec('COMMIT'); }
      catch (error) {
        // A thrown COMMIT cannot grant execution, even if its bytes reached disk.
        this.broken = true;
        throw error;
      }
      return result;
    } catch (error) {
      try { if (db.isTransaction) db.exec('ROLLBACK'); } catch { this.broken = true; }
      throw error;
    }
  }
  private read(db: DatabaseSync, id: string): TextSendIntent | undefined {
    const row = db.prepare(`SELECT i.*, s.item_json FROM text_send_intents i
      LEFT JOIN text_send_successes s ON s.operation_id=i.id WHERE i.id=?`).get(id);
    if (!row) {
      check(!db.prepare('SELECT 1 FROM text_send_successes WHERE operation_id=?').get(id));
      return undefined;
    }
    check(row.schema_version === 1 && row.id === id && ID.test(id));
    check(Number.isSafeInteger(row.user_id) && Number(row.user_id) > 0);
    check(typeof row.session_hash === 'string' && HASH.test(row.session_hash));
    steamId(row.account); steamId(row.peer_id); text(row.raw_text, MAX_TEXT_SEND_BYTES, true);
    check(Buffer.byteLength(row.raw_text) <= MAX_TEXT_SEND_BYTES && row.digest === hash(row.raw_text));
    check(Number.isSafeInteger(row.created_at) && Number(row.created_at) >= 0);
    for (const key of ['parent_id', 'replacement_id']) check(row[key] === null || typeof row[key] === 'string' && ID.test(row[key] as string) && row[key] !== id);
    const intent: TextSendIntent = { id, owner: Object.freeze({ userId: Number(row.user_id), sessionHash: row.session_hash, account: row.account }),
      peerId: row.peer_id, originalText: row.raw_text, digest: row.digest as string, createdAt: Number(row.created_at),
      ...(row.parent_id === null ? {} : { previousOperationId: row.parent_id as string }),
      ...(row.replacement_id === null ? {} : { replacementId: row.replacement_id as string }),
      ...(row.item_json === null ? {} : { item: Object.freeze(this.readItem(row.item_json, row.peer_id, row.account)) }) };
    for (const [relatedId, link] of [[intent.previousOperationId, 'replacement_id'], [intent.replacementId, 'parent_id']] as const) {
      if (!relatedId) continue;
      const related = db.prepare('SELECT * FROM text_send_intents WHERE id=?').get(relatedId);
      check(related && related[link] === id && related.user_id === row.user_id && related.session_hash === row.session_hash
        && related.account === row.account && related.peer_id === row.peer_id && related.raw_text === row.raw_text && related.digest === row.digest);
    }
    return Object.freeze(intent);
  }
  private readItem(json: unknown, peerId: string, account: string) {
    text(json, MAX_ITEM_BYTES, true); check(Buffer.byteLength(json) <= MAX_ITEM_BYTES);
    return textSendItem({ peerId, owner: { userId: 0, sessionHash: '', account } }, JSON.parse(json), true);
  }
  private checkOwner(intent: TextSendIntent, owner: SendOwner) {
    const binding = ownerBinding(owner);
    if (intent.owner.userId !== binding.userId || intent.owner.sessionHash !== binding.sessionHash || intent.owner.account !== binding.account) {
      throw fault('Text send owner mismatch', 403);
    }
  }
  get(owner: SendOwner, id: string): TextSendIntent | undefined {
    try { ownerBinding(owner); check(typeof id === 'string' && ID.test(id)); }
    catch { throw fault('Invalid text send identity', 400); }
    return this.access(db => { const intent = this.read(db, id); if (intent) this.checkOwner(intent, owner); return intent; });
  }
  register(owner: SendOwner, input: TextSendInput): { created: boolean; intent: TextSendIntent } {
    validateTextSendInput(owner, input);
    return this.access(db => {
      const existing = this.read(db, input.operationId);
      if (existing) { this.checkOwner(existing, owner); assertTextSendBinding(existing, input); return { created: false, intent: existing }; }
      return this.transaction(db, () => {
        const binding = ownerBinding(owner);
        if (input.previousOperationId) {
          const previous = this.read(db, input.previousOperationId);
          if (!previous) throw fault('Previous text send is missing', 410);
          this.checkOwner(previous, owner);
          if (previous.peerId !== input.peerId || previous.originalText !== input.msg) {
            throw fault('Previous text send cannot be replaced', 409);
          }
          if (previous.replacementId) throw Object.assign(fault('Previous text send already has a replacement', 409), { replacementId: previous.replacementId });
          if (previous.item) throw fault('Previous text send cannot be replaced', 409);
        }
        db.prepare(`INSERT INTO text_send_intents
          (id,schema_version,user_id,session_hash,account,peer_id,raw_text,digest,created_at,parent_id,replacement_id)
          VALUES (?,1,?,?,?,?,?,?,?,?,NULL)`).run(input.operationId, binding.userId, binding.sessionHash, binding.account,
          input.peerId, input.msg, hash(input.msg), Date.now(), input.previousOperationId ?? null);
        if (input.previousOperationId) {
          const result = db.prepare(`UPDATE text_send_intents SET replacement_id=? WHERE id=? AND replacement_id IS NULL
            AND NOT EXISTS(SELECT 1 FROM text_send_successes WHERE operation_id=?)`).run(input.operationId, input.previousOperationId, input.previousOperationId);
          if (result.changes !== 1) throw fault('Previous text send replacement conflict', 409);
        }
        return { created: true, intent: this.read(db, input.operationId)! };
      });
    });
  }
  success(owner: SendOwner, id: string, item: HistoryItem): void {
    // Validate caller identity before entering SQL; missing/corrupt intent is never success.
    const existing = this.get(owner, id);
    if (!existing) throw fault('Text send intent missing', 410);
    let projected: HistoryItem;
    try { projected = textSendItem(existing, item); } catch { throw fault('Invalid text send acknowledgement', 400); }
    this.access(db => this.transaction(db, () => {
      const intent = this.read(db, id);
      check(intent); this.checkOwner(intent, owner);
      const result = enrichTextSendItem(intent.item, projected);
      if (!intent.item) db.prepare('INSERT INTO text_send_successes(operation_id,item_json) VALUES (?,?)').run(id, JSON.stringify(result));
      else if (!intent.item.eventId && result.eventId) db.prepare('UPDATE text_send_successes SET item_json=? WHERE operation_id=?').run(JSON.stringify(result), id);
    }));
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    try { this.db?.close(); } catch { throw fault('Text send store close failed', 503); }
    finally { this.db = undefined; }
  }
}
