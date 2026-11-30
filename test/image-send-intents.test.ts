import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { ImageSendIntents, assertImageSendIntentBinding } from '../src/server/image-send-intents';
import { SendOperations, type SendOperationView } from '../src/server/send-operations';

const owner = { userId: 1, sessionId: 'private-image-cookie-never-persist', account: '76561198000000001' };
const peerId = '76561198000000002';
const id = (n: number) => n.toString(16).padStart(32, '0');
const image = Buffer.from('private-image-body-never-persist');
const digest = createHash('sha256').update(image).digest('hex');
const status = (n: number) => (error: any) => error.statusCode === n;
function operation(n = 1, extra = {}): SendOperationView {
  return { id: id(n), peerId, name: '图片.png', steamAccountId: owner.account, state: 'prepared', version: 1,
    phase: 'prepare', attempts: 0, totalAttempts: 0, maxAttempts: 6, nextRetryAt: 0, deadline: 0,
    createdAt: 123456, expiresAt: 234567, retryable: false, hasImage: false, cooldownUntil: 0, ...extra };
}
function fixture(t: any) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'image-send-intents-'));
  const filename = path.join(directory, 'private', 'intents.sqlite');
  const store = new ImageSendIntents(filename);
  t.after(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
  return { store, directory, filename, db: () => (store as any).db as DatabaseSync };
}

test('lazy FULL/WAL/EXCLUSIVE ledger persists only frozen immutable metadata and digest with private files', t => {
  const f = fixture(t);
  assert.deepEqual(readdirSync(f.directory), []);
  const result = f.store.register(owner, operation(), digest);
  assert.equal(result.created, true);
  assert.deepEqual(result.intent, { id: id(1), owner: { userId: owner.userId,
    sessionHash: createHash('sha256').update(owner.sessionId).digest('hex'), account: owner.account },
    peerId, name: '图片.png', digest, createdAt: 123456 });
  assert.equal(Object.isFrozen(result.intent), true); assert.equal(Object.isFrozen(result.intent.owner), true);
  for (const [pragma, expected] of [['synchronous', 2], ['journal_mode', 'wal'], ['locking_mode', 'exclusive'], ['busy_timeout', 250]] as const) {
    assert.equal(Object.values(f.db().prepare(`PRAGMA ${pragma}`).get()!)[0], expected);
  }
  assert.equal(statSync(path.dirname(f.filename)).mode & 0o777, 0o700);
  for (const filename of readdirSync(path.dirname(f.filename))) {
    const full = path.join(path.dirname(f.filename), filename);
    assert.equal(statSync(full).mode & 0o777, 0o600);
    assert.equal(readFileSync(full).includes(owner.sessionId), false);
    assert.equal(readFileSync(full).includes(image), false);
  }
  assert.equal(f.store.get(owner, id(99)), undefined);
  f.store.close();
  const reopened = new ImageSendIntents(f.filename);
  try {
    assert.deepEqual(reopened.get(owner, id(1)), result.intent);
    assert.equal(reopened.register(owner, operation(1, { createdAt: 999999, state: 'sent' }), digest).created, false);
  } finally { reopened.close(); }
});

test('existing directory permissions survive initialization and existing database modes become private', t => {
  const f = fixture(t);
  mkdirSync(path.dirname(f.filename), { mode: 0o750 }); chmodSync(path.dirname(f.filename), 0o750);
  writeFileSync(f.filename, ''); chmodSync(f.filename, 0o666);
  f.store.register(owner, operation(), digest);
  assert.equal(statSync(path.dirname(f.filename)).mode & 0o777, 0o750);
  assert.equal(statSync(f.filename).mode & 0o777, 0o600);
});

test('duplicate registrations do not write or grant execution and all binding fields remain immutable', t => {
  const f = fixture(t);
  const op = operation(1, { previousOperationId: id(7), batchId: id(8), batchIndex: 1, batchSize: 3 });
  const saved = f.store.register(owner, op, digest).intent;
  t.mock.method(f.db(), 'exec', () => assert.fail('A duplicate must never write'));
  assert.equal(f.store.register(owner, op, digest).created, false);
  assertImageSendIntentBinding(saved, op, digest);
  const conflicts: Partial<SendOperationView>[] = [{ peerId: owner.account }, { name: 'new' }, { previousOperationId: id(9) },
    { previousOperationId: undefined }, { batchId: id(9) }, { batchIndex: 0 }, { batchSize: 4 },
    { batchId: undefined, batchIndex: undefined, batchSize: undefined }];
  for (const change of conflicts) {
    assert.throws(() => f.store.register(owner, { ...op, ...change }, digest), status(409));
    assert.throws(() => assertImageSendIntentBinding(saved, { ...op, ...change }, digest), status(409));
  }
  assert.throws(() => f.store.register(owner, op, 'f'.repeat(64)), status(409));
  assert.deepEqual(f.store.get(owner, op.id), saved);
});

test('owner user/session/account isolate both lookup and registration', t => {
  const { store } = fixture(t); store.register(owner, operation(), digest);
  for (const other of [{ ...owner, userId: 2 }, { ...owner, sessionId: 'new' }, { ...owner, account: peerId }]) {
    assert.throws(() => store.get(other, id(1)), status(403));
    assert.throws(() => store.register(other, operation(), digest), status(403));
  }
});

test('input validation rejects malformed IDs, Unicode, digests and incomplete batch metadata before opening', t => {
  const f = fixture(t);
  for (const change of [{ id: '' }, { id: 'A'.repeat(32) }, { peerId: '18446744073709551616' },
    { name: '\ud800' }, { name: 'ok\udc00' }, { name: 'a'.repeat(239) + '😀' },
    { name: 'a'.repeat(240) + '\ud800' }, { previousOperationId: '' }, { previousOperationId: id(1) },
    { batchId: id(8) }, { batchIndex: 0 }, { batchSize: 1 },
    { batchId: id(8), batchIndex: 1, batchSize: 1 }, { batchId: id(8), batchIndex: 0, batchSize: 11 },
    { createdAt: -1 }, { createdAt: NaN }]) {
    assert.throws(() => f.store.register(owner, operation(1, change), digest), status(400));
  }
  for (const invalid of ['', 'g'.repeat(64), 'A'.repeat(64), 'a'.repeat(63), null]) {
    assert.throws(() => f.store.register(owner, operation(), invalid as string), status(400));
  }
  for (const other of [{ ...owner, userId: 0 }, { ...owner, sessionId: '' }, { ...owner, sessionId: '\ud800' }, { ...owner, account: '0' }]) {
    assert.throws(() => f.store.get(other, id(1)), status(400));
  }
  assert.deepEqual(readdirSync(f.directory), []);
  assert.equal(f.store.register(owner, operation(1, { name: 'a'.repeat(300) }), digest).intent.name, 'a'.repeat(240));
  assert.equal(f.store.register(owner, operation(1, { name: 'a'.repeat(240) + 'suffix' }), digest).created, false);
});

test('record corruption, read errors and schema drift fail closed instead of returning missing', t => {
  const f = fixture(t); f.store.register(owner, operation(), digest);
  const prepare = f.db().prepare.bind(f.db());
  const mock = t.mock.method(f.db(), 'prepare', (sql: string) => {
    if (sql.startsWith('SELECT * FROM image_send_intents')) throw new Error('disk read fault');
    return prepare(sql);
  });
  assert.throws(() => f.store.get(owner, id(99)), status(503));
  assert.throws(() => f.store.register(owner, operation(2), digest), status(503));
  mock.mock.restore();
  f.db().exec('PRAGMA ignore_check_constraints=ON');
  for (const sql of ["digest='bad'", "schema_version=2", "account='not-steam'", "name='" + 'a'.repeat(241) + "'",
    'batch_id=NULL,batch_index=1,batch_size=NULL', "previous_operation_id=id", 'user_id=0']) {
    f.db().exec(`UPDATE image_send_intents SET ${sql}`);
    assert.throws(() => f.store.get(owner, id(1)), status(503));
    f.db().prepare(`UPDATE image_send_intents SET digest=?,schema_version=1,account=?,name=?,
      batch_id=NULL,batch_index=NULL,batch_size=NULL,previous_operation_id=NULL,user_id=1`).run(digest, owner.account, '图片.png');
  }
  f.db().exec('CREATE TABLE unexpected(value TEXT) STRICT');
  assert.throws(() => f.store.get(owner, id(99)), status(503));
  f.store.close();
  const reopened = new ImageSendIntents(f.filename);
  try { assert.throws(() => reopened.get(owner, id(99)), status(503)); } finally { reopened.close(); }
});

test('corrupt file and corrupt stored records are not authoritative missing after restart', t => {
  const f = fixture(t); f.store.register(owner, operation(), digest);
  f.db().exec("PRAGMA ignore_check_constraints=ON; UPDATE image_send_intents SET peer_id='invalid'"); f.store.close();
  const reopened = new ImageSendIntents(f.filename);
  try { assert.throws(() => reopened.get(owner, id(99)), status(503)); } finally { reopened.close(); }
  writeFileSync(f.filename, 'not a SQLite database');
  const corrupt = new ImageSendIntents(f.filename);
  try { assert.throws(() => corrupt.get(owner, id(99)), status(503)); } finally { corrupt.close(); }
});

for (const afterCommit of [false, true]) test(`COMMIT error ${afterCommit ? 'after' : 'before'} persistence never grants execution and poisons the store`, t => {
  const f = fixture(t); f.store.get(owner, id(99));
  const exec = f.db().exec.bind(f.db());
  const mock = t.mock.method(f.db(), 'exec', (sql: string) => {
    if (sql === 'COMMIT') { if (afterCommit) exec(sql); throw new Error('ambiguous COMMIT'); }
    return exec(sql);
  });
  assert.throws(() => f.store.register(owner, operation(), digest), status(503)); mock.mock.restore();
  assert.throws(() => f.store.get(owner, id(1)), status(503));
  assert.throws(() => f.store.register(owner, operation(2), digest), status(503));
  f.store.close();
  const reopened = new ImageSendIntents(f.filename);
  try {
    assert.equal(Boolean(reopened.get(owner, id(1))), afterCommit);
    if (afterCommit) assert.equal(reopened.register(owner, operation(), digest).created, false);
  } finally { reopened.close(); }
});

test('write failure rolls back and a FULL downgrade cannot authorize a new intent', t => {
  const f = fixture(t); f.store.get(owner, id(99));
  const prepare = f.db().prepare.bind(f.db());
  const mock = t.mock.method(f.db(), 'prepare', (sql: string) => {
    if (sql.startsWith('INSERT INTO')) throw new Error('disk full');
    return prepare(sql);
  });
  assert.throws(() => f.store.register(owner, operation(), digest), status(503)); mock.mock.restore();
  assert.equal(f.store.get(owner, id(1)), undefined);
  f.db().exec('PRAGMA synchronous=NORMAL');
  assert.throws(() => f.store.register(owner, operation(), digest), status(503));
  f.db().exec('PRAGMA synchronous=FULL');
  assert.equal(f.store.get(owner, id(1)), undefined);
});

test('exclusive ownership blocks concurrent connections and manager claims cannot be shared', t => {
  const f = fixture(t); f.store.register(owner, operation(), digest);
  const executor = {}; f.store.claimExecutor(executor); f.store.claimExecutor(executor);
  assert.throws(() => f.store.claimExecutor({}), status(503));
  const raw = new DatabaseSync(f.filename);
  try { raw.exec('PRAGMA busy_timeout=10'); assert.throws(() => raw.prepare('SELECT * FROM image_send_intents').all(), /locked/); }
  finally { raw.close(); }
  const second = new ImageSendIntents(f.filename);
  try { assert.throws(() => second.register(owner, operation(1, { name: 'competitor' }), digest), status(503)); }
  finally { second.close(); }
  f.store.close();
  const next = new ImageSendIntents(f.filename);
  try {
    assert.equal(next.register(owner, operation(), digest).created, false);
    assert.throws(() => next.register(owner, operation(1, { name: 'competitor' }), digest), status(409));
  } finally { next.close(); }
});

test('crash releases the OS lock and durable intents still do not grant a second execution', async t => {
  const f = fixture(t);
  const program = `const {ImageSendIntents}=require(${JSON.stringify(require.resolve('../src/server/image-send-intents'))});
    const s=new ImageSendIntents(process.argv[1]);s.register(${JSON.stringify(owner)},${JSON.stringify(operation())},${JSON.stringify(digest)});
    process.stdout.write('ready');setInterval(()=>{},1000);`;
  const child = spawn(process.execPath, ['-e', program, f.filename], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null) child.kill('SIGKILL'); });
  await new Promise<void>((resolve, reject) => {
    child.stdout.once('data', () => resolve()); child.once('error', reject);
    child.once('exit', code => { if (code !== null) reject(new Error(`Child exited ${code}`)); });
  });
  const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
  assert.equal(f.store.register(owner, operation(), digest).created, false);
  assert.equal(readdirSync(path.dirname(f.filename)).some(name => name.endsWith('.lock')), false);
});

test('concurrent loaders converge on one intent and one SDK send with the first loaded binding', async t => {
  const f = fixture(t); let calls = 0, reservations = 0;
  const manager = new SendOperations({ tickMs: 2, refreshWebSession: async () => {},
    reserveIntent: (savedOwner, view, hash) => {
      reservations++;
      if (!f.store.register(savedOwner, view, hash).created) throw Object.assign(new Error('Already reserved'), { statusCode: 409, uncertain: true });
    },
    send: async () => { calls++; return { id: peerId, steamAccountId: owner.account, type: 'image', echo: true,
      message: 'image-url', date: 'today', name: 'Me', ordinal: 0 }; }
  });
  t.after(() => manager.close());
  const op = manager.prepare(owner, peerId, '图片.png', () => true, undefined, id(1));
  let first!: (buffer: Buffer) => void, second!: (buffer: Buffer) => void;
  const pending1 = manager.loadAndStart(op.id, owner, () => new Promise(resolve => { first = resolve; }));
  const pending2 = manager.loadAndStart(op.id, owner, () => new Promise(resolve => { second = resolve; }));
  second(image); await pending2;
  first(Buffer.from('different image')); await assert.rejects(pending1, status(409));
  for (let n = 0; n < 100 && !calls; n++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(calls, 1); assert.equal(reservations, 1);
  assert.equal(f.store.get(owner, op.id)!.digest, digest);
});
