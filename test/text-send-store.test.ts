import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { TextSendStore, MAX_TEXT_SEND_BYTES } from '../src/server/text-send-store';
import type { HistoryItem } from '../src/types';

const owner = { userId: 1, sessionId: 'private-session-never-persist', account: '76561198000000001' };
const peerId = '76561198000000002';
const id = (n: number) => n.toString(16).padStart(32, '0');
const input = (n = 1, extra = {}) => ({ operationId: id(n), peerId, msg: ' raw\n文字 [text] ', ...extra });
const item: HistoryItem = { id: peerId, steamAccountId: owner.account, type: 'message', echo: true,
  message: ' raw\n文字 [text] ', date: '2026-11-28', name: 'Me', ordinal: null };
const status = (n: number) => (error: any) => error.statusCode === n;
function fixture(t: any) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'text-send-store-'));
  const filename = path.join(directory, 'private', 'ledger.sqlite');
  const store = new TextSendStore(filename);
  t.after(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
  return { store, filename, directory, db: () => (store as any).db as DatabaseSync };
}

test('lazy store commits immutable owner/raw bindings with FULL WAL and private permissions', t => {
  const f = fixture(t);
  assert.equal(readdirSync(f.directory).length, 0);
  const registered = f.store.register(owner, input());
  assert.equal(registered.created, true);
  assert.equal(registered.intent.originalText, input().msg);
  assert.match(registered.intent.digest, /^[a-f0-9]{64}$/);
  assert.equal(Object.isFrozen(registered.intent), true);
  assert.equal(Object.isFrozen(registered.intent.owner), true);
  assert.equal(f.db().prepare('PRAGMA synchronous').get()!.synchronous, 2);
  assert.equal(f.db().prepare('PRAGMA journal_mode').get()!.journal_mode, 'wal');
  assert.equal(f.db().prepare('PRAGMA locking_mode').get()!.locking_mode, 'exclusive');
  assert.equal(f.db().prepare('PRAGMA busy_timeout').get()!.timeout, 250);
  assert.equal(statSync(path.dirname(f.filename)).mode & 0o777, 0o700);
  for (const name of readdirSync(path.dirname(f.filename))) {
    assert.equal(statSync(path.join(path.dirname(f.filename), name)).mode & 0o777, 0o600);
    assert.equal(readFileSync(path.join(path.dirname(f.filename), name)).includes(owner.sessionId), false);
    assert.equal(name.includes('.lock'), false);
  }
  assert.equal(f.store.register(owner, input()).created, false);
  assert.deepEqual(f.store.get(owner, id(1)), registered.intent);
  assert.equal(f.store.get(owner, id(99)), undefined);
});

test('same ID is read-only; raw text, recipient and immutable parent conflicts do not overwrite', t => {
  const f = fixture(t), { store } = f;
  store.register(owner, input());
  const noWrites = t.mock.method(f.db(), 'exec', () => assert.fail('Duplicate registration must not begin/commit a transaction'));
  assert.equal(store.register(owner, input()).created, false);
  for (const changed of [{ msg: input().msg.trim() }, { peerId: '76561198000000003' }, { previousOperationId: id(7) }]) {
    assert.throws(() => store.register(owner, input(1, changed)), status(409));
  }
  assert.equal(store.get(owner, id(1))!.originalText, input().msg);
  noWrites.mock.restore();
});

test('initializing a ledger preserves the permissions of an existing shared data directory', t => {
  const f = fixture(t);
  mkdirSync(path.dirname(f.filename)); chmodSync(path.dirname(f.filename), 0o750);
  f.store.register(owner, input());
  assert.equal(statSync(path.dirname(f.filename)).mode & 0o777, 0o750);
  assert.equal(statSync(f.filename).mode & 0o777, 0o600);
});

test('malformed Unicode is rejected before the durable raw binding can change', t => {
  const f = fixture(t);
  for (const msg of ['broken\ud800', '\udc00broken']) {
    assert.throws(() => f.store.register(owner, input(1, { msg })), status(400));
  }
  assert.equal(readdirSync(f.directory).length, 0);
});

test('user, original session and account each isolate reads, duplicate registration and success', t => {
  const { store } = fixture(t); store.register(owner, input());
  for (const other of [{ ...owner, userId: 2 }, { ...owner, sessionId: 'new-session' }, { ...owner, account: peerId }]) {
    assert.throws(() => store.get(other, id(1)), status(403));
    assert.throws(() => store.register(other, input()), status(403));
    assert.throws(() => store.success(other, id(1), item), status(403));
  }
});

test('input validation has its own raw text bound and never truncates/normalizes', t => {
  const { store } = fixture(t);
  for (const changed of [{ operationId: 'wrong' }, { operationId: 'A'.repeat(32) }, { peerId: '../peer' },
    { msg: ' \n' }, { msg: null }, { msg: '\ud800' }, { previousOperationId: id(1) }, { previousOperationId: '' }]) {
    assert.throws(() => store.register(owner, input(1, changed)), status(400));
  }
  assert.throws(() => store.register(owner, input(1, { msg: 'a'.repeat(MAX_TEXT_SEND_BYTES + 1) })), status(413));
  assert.throws(() => store.register(owner, input(1, { msg: '文'.repeat(MAX_TEXT_SEND_BYTES / 2) })), status(413));
  assert.equal(store.get(owner, id(1)), undefined);
});

test('replacement child and single parent CAS commit atomically; success prevents a new child', t => {
  const { store } = fixture(t); store.register(owner, input());
  const child = input(2, { previousOperationId: id(1) });
  assert.equal(store.register(owner, child).created, true);
  assert.equal(store.get(owner, id(1))!.replacementId, id(2));
  assert.equal(store.get(owner, id(2))!.previousOperationId, id(1));
  assert.equal(store.register(owner, child).created, false);
  assert.throws(() => store.register(owner, input(3, { previousOperationId: id(1) })), status(409));
  assert.equal(store.get(owner, id(3)), undefined);
  // Late parent Ack is legal after a child has already been committed.
  store.success(owner, id(1), item);
  assert.equal(store.register(owner, child).created, false);
  assert.equal(store.get(owner, id(1))!.item!.type, 'message');
  store.register(owner, input(4)); store.success(owner, id(4), item);
  assert.throws(() => store.register(owner, input(5, { previousOperationId: id(4) })), status(409));
});

test('replacement validates owner/peer/raw text and rolls back child when parent CAS fails', t => {
  const f = fixture(t); f.store.register(owner, input());
  assert.throws(() => f.store.register({ ...owner, sessionId: 'other' }, input(2, { previousOperationId: id(1) })), status(403));
  for (const extra of [{ msg: 'changed' }, { peerId: '76561198000000003' }]) {
    assert.throws(() => f.store.register(owner, input(2, { previousOperationId: id(1), ...extra })), status(409));
  }
  const prepare = f.db().prepare.bind(f.db());
  const mock = t.mock.method(f.db(), 'prepare', (sql: string) => {
    if (sql.startsWith('UPDATE text_send_intents')) throw new Error('disk write failure');
    return prepare(sql);
  });
  assert.throws(() => f.store.register(owner, input(2, { previousOperationId: id(1) })), status(503));
  mock.mock.restore();
  assert.equal(f.store.get(owner, id(2)), undefined);
  assert.equal(f.store.get(owner, id(1))!.replacementId, undefined);
  assert.equal(f.store.register(owner, input(3, { previousOperationId: id(1) })).created, true);
});

test('early success without eventId can only gain a compatible trusted eventId', t => {
  const f = fixture(t); f.store.register(owner, input());
  f.store.success(owner, id(1), { ...item, persistence: { jsonl: 'ok', rocksdb: 'ok' }, secret: 'cookie' } as any);
  assert.equal(f.store.get(owner, id(1))!.item!.eventId, undefined);
  f.store.success(owner, id(1), { ...item, eventId: 'history-event', date: 'new history date' });
  const saved = f.store.get(owner, id(1))!.item!;
  assert.equal(saved.eventId, 'history-event'); assert.equal(saved.date, 'new history date');
  assert.equal('persistence' in saved, false); assert.equal('secret' in saved, false);
  f.store.success(owner, id(1), item); // Cannot remove an existing event ID.
  assert.throws(() => f.store.success(owner, id(1), { ...item, eventId: 'another-event' }), status(409));
  assert.throws(() => f.store.success(owner, id(1), { ...item, message: 'another message' }), status(409));
  for (const change of [{ id: owner.account }, { steamAccountId: peerId }, { echo: false }, { type: 'image' }, { ordinal: undefined as unknown }]) {
    assert.throws(() => f.store.success(owner, id(1), { ...item, ...change } as HistoryItem), status(400));
  }
  f.store.close();
  const reopened = new TextSendStore(f.filename);
  try { assert.equal(reopened.get(owner, id(1))!.item!.eventId, 'history-event'); } finally { reopened.close(); }
});

test('read fault and malformed JSON/schema are 503, never missing or success', t => {
  const f = fixture(t); f.store.register(owner, input()); f.store.success(owner, id(1), item);
  const prepare = f.db().prepare.bind(f.db());
  const mock = t.mock.method(f.db(), 'prepare', (sql: string) => {
    if (sql.startsWith('SELECT i.')) throw new Error('read fault');
    return prepare(sql);
  });
  assert.throws(() => f.store.get(owner, id(99)), status(503)); mock.mock.restore();
  for (const corrupt of ['not-json', '{}', JSON.stringify({ ...item, echo: false }), JSON.stringify({ ...item, unexpected: true })]) {
    f.db().exec('PRAGMA ignore_check_constraints=ON');
    f.db().prepare('UPDATE text_send_successes SET item_json=?').run(corrupt);
    assert.throws(() => f.store.get(owner, id(1)), status(503));
  }
  f.store.close();
  const db = new DatabaseSync(f.filename); db.exec('DROP TABLE text_send_successes'); db.close();
  const broken = new TextSendStore(f.filename);
  try { assert.throws(() => broken.get(owner, id(1)), status(503)); } finally { broken.close(); }
});

for (const afterCommit of [false, true]) test(`COMMIT failure ${afterCommit ? 'after' : 'before'} SQLite commit grants no execution and poisons reads`, t => {
  const f = fixture(t); f.store.get(owner, id(99));
  const exec = f.db().exec.bind(f.db());
  const mock = t.mock.method(f.db(), 'exec', (sql: string) => {
    if (sql === 'COMMIT') { if (afterCommit) exec(sql); throw new Error('ambiguous commit'); }
    return exec(sql);
  });
  assert.throws(() => f.store.register(owner, input()), status(503));
  mock.mock.restore();
  assert.throws(() => f.store.get(owner, id(1)), status(503));
  f.store.close();
  const reopened = new TextSendStore(f.filename);
  try { assert.equal(Boolean(reopened.get(owner, id(1))), afterCommit); } finally { reopened.close(); }
});

test('canonical Steam wrappers enrich the acknowledgement using the exact history event', t => {
  const f = fixture(t), message = 'https://example.test/original';
  f.store.register(owner, input(1, { msg: message }));
  f.store.success(owner, id(1), { ...item, message });
  const canonical: HistoryItem = { ...item, message: `[url=${message}]${message}[/url]`,
    eventId: 'canonical-event', name: 'Actual self', date: 'canonical history date' };
  f.store.success(owner, id(1), canonical);
  assert.deepEqual(f.store.get(owner, id(1))!.item, canonical);
  assert.throws(() => f.store.success(owner, id(1), { ...canonical, message: 'unrelated body' }), status(409));
  assert.deepEqual(f.store.get(owner, id(1))!.item, canonical);
});

test('every opened store confirms FULL/WAL; a downgraded connection fails closed', t => {
  const f = fixture(t); f.store.register(owner, input());
  f.db().exec('PRAGMA synchronous=NORMAL');
  assert.throws(() => f.store.register(owner, input(2)), status(503));
  f.db().exec('PRAGMA synchronous=FULL');
  assert.equal(f.store.get(owner, id(2)), undefined);
});

test('exclusive WAL blocks another SQLite connection/store and close releases the OS lock', t => {
  const f = fixture(t); f.store.register(owner, input());
  const raw = new DatabaseSync(f.filename);
  try { raw.exec('PRAGMA busy_timeout=10'); assert.throws(() => raw.prepare('SELECT * FROM text_send_intents').all(), /locked/); }
  finally { raw.close(); }
  const second = new TextSendStore(f.filename);
  const started = Date.now();
  try { assert.throws(() => second.get(owner, id(1)), status(503)); assert.ok(Date.now() - started < 2000); }
  finally { second.close(); }
  f.store.close();
  const next = new TextSendStore(f.filename);
  try { assert.equal(next.get(owner, id(1))!.id, id(1)); assert.equal(next.register(owner, input()).created, false); }
  finally { next.close(); }
});

test('process crash releases exclusive lock without any stale lockfile', async t => {
  const f = fixture(t);
  const program = `const {TextSendStore}=require(${JSON.stringify(require.resolve('../src/server/text-send-store'))});
    const s=new TextSendStore(process.argv[1]);s.register(${JSON.stringify(owner)},${JSON.stringify(input())});
    process.stdout.write('ready');setInterval(()=>{},1000);`;
  const child = spawn(process.execPath, ['-e', program, f.filename], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null) child.kill('SIGKILL'); });
  await new Promise<void>((resolve, reject) => {
    child.stdout.once('data', () => resolve()); child.once('error', reject);
    child.once('exit', code => { if (code !== null) reject(new Error(`Child exited ${code}`)); });
  });
  const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
  assert.equal(f.store.register(owner, input()).created, false);
  assert.equal(f.store.get(owner, id(1))!.item, undefined);
});
