import { createHash } from 'node:crypto';
import { chmodSync, closeSync, constants, existsSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { SendOperationView, SendOwner } from './send-operations';

export type ImageSendIntent = Readonly<{
  id: string; owner: Readonly<{ userId: number; sessionHash: string; account: string }>;
  peerId: string; name: string; digest: string; createdAt: number;
  previousOperationId?: string; batchId?: string; batchIndex?: number; batchSize?: number;
}>;
type Binding = Pick<SendOperationView, 'peerId' | 'name' | 'previousOperationId' | 'batchId' | 'batchIndex' | 'batchSize'>;
const ID = /^[a-f0-9]{32}$/;
const HASH = /^[a-f0-9]{64}$/;
const fault = (message: string, statusCode: number) => Object.assign(new Error(message), { statusCode });
function check(value: unknown): asserts value { if (!value) throw new Error('Invalid image send record'); }
function record(value: unknown): asserts value is Record<string, any> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value));
}
function steamId(value: unknown): asserts value is string {
  check(typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= 0xffffffffffffffffn);
}
function wellFormed(value: string) { check(Buffer.from(value, 'utf8').toString('utf8') === value); }
function ownerBinding(owner: SendOwner) {
  record(owner); check(Number.isSafeInteger(owner.userId) && owner.userId > 0);
  check(typeof owner.sessionId === 'string' && owner.sessionId.length <= 8192 && owner.sessionId.trim().length > 0);
  wellFormed(owner.sessionId); steamId(owner.account);
  return { userId: owner.userId, sessionHash: createHash('sha256').update(owner.sessionId).digest('hex'), account: owner.account };
}
function canonicalBinding(binding: Binding, digest: string): Binding {
  record(binding); steamId(binding.peerId);
  check(typeof binding.name === 'string'); wellFormed(binding.name);
  const name = binding.name.slice(0, 240); wellFormed(name);
  check(typeof digest === 'string' && HASH.test(digest));
  check(binding.previousOperationId === undefined || typeof binding.previousOperationId === 'string' && ID.test(binding.previousOperationId));
  if (binding.batchId === undefined) check(binding.batchIndex === undefined && binding.batchSize === undefined);
  else {
    check(typeof binding.batchId === 'string' && ID.test(binding.batchId));
    check(Number.isSafeInteger(binding.batchSize) && binding.batchSize! >= 1 && binding.batchSize! <= 10);
    check(Number.isSafeInteger(binding.batchIndex) && binding.batchIndex! >= 0 && binding.batchIndex! < binding.batchSize!);
  }
  return { peerId: binding.peerId, name, previousOperationId: binding.previousOperationId,
    batchId: binding.batchId, batchIndex: binding.batchIndex, batchSize: binding.batchSize };
}

export function assertImageSendIntentBinding(intent: ImageSendIntent, binding: Binding, digest: string): void {
  let canonical: Binding;
  try { canonical = canonicalBinding(binding, digest); } catch { throw fault('Invalid image send binding', 400); }
  if (intent.digest !== digest || (Object.keys(canonical) as (keyof Binding)[]).some(key => intent[key] !== canonical[key])) {
    throw fault('Image send binding conflict', 409);
  }
}

const INTENTS = `CREATE TABLE image_send_intents (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=32 AND id NOT GLOB '*[^a-f0-9]*'),
  schema_version INTEGER NOT NULL CHECK(schema_version=1),
  user_id INTEGER NOT NULL CHECK(user_id>0),
  session_hash TEXT NOT NULL CHECK(length(session_hash)=64 AND session_hash NOT GLOB '*[^a-f0-9]*'),
  account TEXT NOT NULL, peer_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(name)<=240),
  digest TEXT NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^a-f0-9]*'),
  created_at INTEGER NOT NULL CHECK(created_at>=0),
  previous_operation_id TEXT CHECK(previous_operation_id IS NULL OR
    (length(previous_operation_id)=32 AND previous_operation_id NOT GLOB '*[^a-f0-9]*' AND previous_operation_id<>id)),
  batch_id TEXT, batch_index INTEGER, batch_size INTEGER,
  CHECK((batch_id IS NULL AND batch_index IS NULL AND batch_size IS NULL) OR
    (batch_id IS NOT NULL AND length(batch_id)=32 AND batch_id NOT GLOB '*[^a-f0-9]*'
      AND batch_index IS NOT NULL AND batch_size IS NOT NULL
      AND batch_size BETWEEN 1 AND 10 AND batch_index>=0 AND batch_index<batch_size))
) STRICT`;
const normalize = (sql: string) => sql.replace(/\s+/g, ' ').trim();

/** Permanent admission ledger, never a restartable work queue. */
export class ImageSendIntents {
  private db?: DatabaseSync;
  private closed = false;
  private broken = false;
  private executor?: object;
  private readonly filename: string;
  constructor(filename: string) { this.filename = path.resolve(filename); }

  claimExecutor(executor: object): void {
    if (this.closed || this.broken || this.executor && this.executor !== executor) throw fault('Image send executor unavailable', 503);
    this.executor = executor;
  }
  private checkPragmas(db: DatabaseSync): void {
    check(db.prepare('PRAGMA journal_mode').get()!.journal_mode === 'wal');
    check(db.prepare('PRAGMA synchronous').get()!.synchronous === 2);
    check(db.prepare('PRAGMA locking_mode').get()!.locking_mode === 'exclusive');
    check(db.prepare('PRAGMA busy_timeout').get()!.timeout === 250);
  }
  private checkSchema(db: DatabaseSync): void {
    check(db.prepare('PRAGMA user_version').get()!.user_version === 1);
    const schema = db.prepare("SELECT name, type, sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").all();
    check(schema.length === 1 && schema[0].name === 'image_send_intents' && schema[0].type === 'table'
      && typeof schema[0].sql === 'string' && normalize(schema[0].sql) === normalize(INTENTS));
  }
  private privateFiles(): void {
    for (const suffix of ['', '-wal', '-shm']) {
      const filename = this.filename + suffix;
      if (existsSync(filename)) {
        const stat = lstatSync(filename); check(stat.isFile() && !stat.isSymbolicLink());
        chmodSync(filename, 0o600);
      }
    }
  }
  private connection(): DatabaseSync {
    if (this.closed || this.broken) throw fault('Image send intents unavailable', 503);
    if (this.db) return this.db;
    let db: DatabaseSync | undefined;
    try {
      const directory = path.dirname(this.filename);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      check(lstatSync(directory).isDirectory() && !lstatSync(directory).isSymbolicLink());
      const fd = openSync(this.filename, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
      try { check(lstatSync(this.filename).isFile()); chmodSync(this.filename, 0o600); } finally { closeSync(fd); }
      this.privateFiles();
      // Importing this module never loads SQLite or opens a database.
      const { DatabaseSync: SQLite } = require('node:sqlite') as typeof import('node:sqlite');
      db = new SQLite(this.filename);
      db.exec('PRAGMA busy_timeout=250; PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
      this.checkPragmas(db);
      db.exec('BEGIN EXCLUSIVE');
      const version = db.prepare('PRAGMA user_version').get()!.user_version;
      const schema = db.prepare("SELECT name FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").all();
      if (version === 0 && schema.length === 0) { db.exec(INTENTS); db.exec('PRAGMA user_version=1'); }
      this.checkSchema(db);
      check(db.prepare('PRAGMA quick_check').get()!.quick_check === 'ok');
      for (const row of db.prepare('SELECT * FROM image_send_intents').all()) this.decode(row);
      db.exec('COMMIT');
      this.privateFiles();
      this.db = db;
      return db;
    } catch {
      try { db?.close(); } catch { /* The process also releases the OS lock on exit. */ }
      this.broken = true;
      throw fault('Image send intents initialization failed', 503);
    }
  }
  private access<T>(work: (db: DatabaseSync) => T): T {
    try {
      const db = this.connection(); this.checkPragmas(db); this.checkSchema(db); this.privateFiles();
      return work(db);
    } catch (error) {
      if ([400, 403, 409, 503].includes((error as any)?.statusCode)) throw error;
      throw fault('Image send intents read/write failed', 503);
    }
  }
  private decode(row: Record<string, unknown>): ImageSendIntent {
    check(Object.keys(row).sort().join(',') === ['id', 'schema_version', 'user_id', 'session_hash', 'account', 'peer_id',
      'name', 'digest', 'created_at', 'previous_operation_id', 'batch_id', 'batch_index', 'batch_size'].sort().join(','));
    check(row.schema_version === 1 && typeof row.id === 'string' && ID.test(row.id));
    check(Number.isSafeInteger(row.user_id) && Number(row.user_id) > 0);
    check(typeof row.session_hash === 'string' && HASH.test(row.session_hash));
    steamId(row.account); steamId(row.peer_id);
    check(typeof row.name === 'string' && row.name.length <= 240); wellFormed(row.name);
    check(Number.isSafeInteger(row.created_at) && Number(row.created_at) >= 0);
    check(row.previous_operation_id === null || typeof row.previous_operation_id === 'string'
      && ID.test(row.previous_operation_id) && row.previous_operation_id !== row.id);
    const binding: Binding = { peerId: row.peer_id, name: row.name,
      ...(row.previous_operation_id === null ? {} : { previousOperationId: row.previous_operation_id as string }),
      ...(row.batch_id === null ? {} : { batchId: row.batch_id as string }),
      ...(row.batch_index === null ? {} : { batchIndex: row.batch_index as number }),
      ...(row.batch_size === null ? {} : { batchSize: row.batch_size as number }) };
    canonicalBinding(binding, row.digest as string);
    return Object.freeze({ id: row.id, owner: Object.freeze({ userId: Number(row.user_id), sessionHash: row.session_hash, account: row.account }),
      ...binding, digest: row.digest as string, createdAt: Number(row.created_at) });
  }
  private read(db: DatabaseSync, id: string): ImageSendIntent | undefined {
    const row = db.prepare('SELECT * FROM image_send_intents WHERE id=?').get(id);
    if (!row) return undefined;
    check(row.id === id);
    return this.decode(row);
  }
  private checkOwner(intent: ImageSendIntent, owner: SendOwner): void {
    const binding = ownerBinding(owner);
    if (intent.owner.userId !== binding.userId || intent.owner.sessionHash !== binding.sessionHash || intent.owner.account !== binding.account) {
      throw fault('Image send owner mismatch', 403);
    }
  }
  get(owner: SendOwner, id: string): ImageSendIntent | undefined {
    try { ownerBinding(owner); check(typeof id === 'string' && ID.test(id)); }
    catch { throw fault('Invalid image send identity', 400); }
    return this.access(db => { const intent = this.read(db, id); if (intent) this.checkOwner(intent, owner); return intent; });
  }
  register(owner: SendOwner, operation: SendOperationView, digest: string): { created: boolean; intent: ImageSendIntent } {
    let binding: Binding;
    try {
      ownerBinding(owner); record(operation); check(typeof operation.id === 'string' && ID.test(operation.id));
      binding = canonicalBinding(operation, digest);
      check(operation.previousOperationId !== operation.id);
      check(Number.isSafeInteger(operation.createdAt) && operation.createdAt >= 0);
    } catch { throw fault('Invalid image send input', 400); }
    if (operation.steamAccountId !== owner.account) throw fault('Image send owner mismatch', 403);
    return this.access(db => {
      const existing = this.read(db, operation.id);
      if (existing) {
        this.checkOwner(existing, owner); assertImageSendIntentBinding(existing, binding, digest);
        return { created: false, intent: existing };
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        const ownerKey = ownerBinding(owner);
        db.prepare(`INSERT INTO image_send_intents
          (id,schema_version,user_id,session_hash,account,peer_id,name,digest,created_at,previous_operation_id,batch_id,batch_index,batch_size)
          VALUES (?,1,?,?,?,?,?,?,?,?,?,?,?)`).run(operation.id, ownerKey.userId, ownerKey.sessionHash, ownerKey.account,
          binding.peerId, binding.name, digest, operation.createdAt, binding.previousOperationId ?? null,
          binding.batchId ?? null, binding.batchIndex ?? null, binding.batchSize ?? null);
        const intent = this.read(db, operation.id); check(intent);
        try { db.exec('COMMIT'); }
        catch (error) { this.broken = true; throw error; }
        return { created: true, intent };
      } catch (error) {
        try { if (db.isTransaction) db.exec('ROLLBACK'); } catch { this.broken = true; }
        throw error;
      }
    });
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    try { this.db?.close(); } catch { throw fault('Image send intents close failed', 503); }
    finally { this.db = undefined; }
  }
}
