import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { TextSendStore } from '../src/server/text-send-store';
import { TextSendOperations, TextSendOperationOptions, TextSendOperationView } from '../src/server/text-send-operations';
import type { HistoryItem } from '../src/types';

const owner = { userId: 1, sessionId: 'original-session', account: '76561198000000001' };
const peerId = '76561198000000002';
const id = (n: number) => n.toString(16).padStart(32, '0');
const input = (n = 1, extra = {}) => ({ operationId: id(n), peerId, msg: ' raw\n文字 [text] ', ...extra });
const item: HistoryItem = { id: peerId, steamAccountId: owner.account, type: 'message', echo: true,
  message: input().msg, date: '2026-11-28', name: 'Me', ordinal: null };
const okay = () => {};
const status = (n: number) => (error: any) => error.statusCode === n;
const failure = (extra = {}) => Object.assign(new Error('SDK rejected'), { uncertain: false, ...extra });
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function until(check: () => boolean) {
  for (let n = 0; n < 400; n++) { if (check()) return; await delay(5); }
  assert.fail('Timed out waiting for text operation');
}
function fixture(t: any, options: Partial<TextSendOperationOptions> = {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'text-send-ops-'));
  const filename = path.join(directory, 'ledger.sqlite');
  const store = new TextSendStore(filename);
  const manager = new TextSendOperations({ store, send: async () => item, tickMs: 2, windowMs: 2000, ...options });
  t.after(async () => { await manager.close(); rmSync(directory, { recursive: true, force: true }); });
  return { store, manager, filename };
}

test('admission refusal before intent publication is explicitly not sent', async t => {
  let calls = 0;
  const f = fixture(t, { maxUserTasks: 1, send: async () => { calls++; return item; } });
  assert.throws(() => f.manager.submit(owner, input(1), () => { throw new Error('Offline before admission'); }),
    (error: any) => error.uncertain === false);
  assert.equal(f.store.get(owner, id(1)), undefined);
  f.manager.submit(owner, input(2), okay);
  assert.throws(() => f.manager.submit(owner, input(3), okay),
    (error: any) => error.statusCode === 429 && error.uncertain === false);
  assert.equal(f.store.get(owner, id(3)), undefined);
  await until(() => f.manager.get(id(2), owner).state === 'sent');
  assert.equal(calls, 1);
});

test('submit returns queued synchronously after durable commit and never awaits/calls the SDK inline', async t => {
  const pending = deferred<HistoryItem>(); let calls = 0, authorizations = 0;
  const f = fixture(t, { send: data => {
    calls++; assert.equal(f.store.get(owner, data.id)!.originalText, input().msg);
    assert.deepEqual(data.owner, owner); assert.equal(data.peerId, peerId);
    assert.equal(data.originalText, input().msg); return pending.promise;
  } });
  const view = f.manager.submit(owner, input(), () => { authorizations++; });
  assert.equal(view.state, 'queued'); assert.equal(view.kind, 'text'); assert.equal(calls, 0);
  assert.equal(authorizations, 1); assert.ok(f.store.get(owner, view.id));
  await until(() => calls === 1); assert.equal(authorizations, 2);
  pending.resolve(item); await until(() => f.manager.get(view.id, owner).state === 'sent');
});

test('an expired queued task is known not sent while running timeouts remain unknown', async t => {
  const pending = deferred<HistoryItem>(); let calls = 0;
  const f = fixture(t, { windowMs: 500, send: async () => { calls++; return pending.promise; } });
  try {
    for (const n of [1, 2, 3]) f.manager.submit(owner, input(n), okay);
    await until(() => calls === 2);
    await until(() => f.manager.get(id(3), owner).state === 'failed');
    const queued = f.manager.get(id(3), owner);
    assert.equal(queued.retryable, true); assert.equal(queued.code, 'text_queue_timeout');
    assert.equal(f.manager.get(id(1), owner).state, 'unknown'); assert.equal(calls, 2);
    pending.resolve(item);
    await until(() => f.manager.get(id(1), owner).state === 'sent' && f.manager.get(id(2), owner).state === 'sent');
    f.manager.retry(id(3), owner, queued.version, okay);
    await until(() => f.manager.get(id(3), owner).state === 'sent');
    assert.equal(calls, 3);
  } finally { pending.resolve(item); }
});

test('concurrent duplicates are reads before capacity and online authorization; never reexecute', async t => {
  let calls = 0; const pending = deferred<HistoryItem>();
  const f = fixture(t, { maxTasks: 1, maxUserTasks: 1, send: () => { calls++; return pending.promise; } });
  f.manager.submit(owner, input(), okay);
  const results = await Promise.all(Array.from({ length: 30 }, async () => f.manager.submit(owner, input(), () => assert.fail('Duplicate authorized'))));
  assert.ok(results.every(view => view.id === id(1)));
  await until(() => calls === 1);
  for (let n = 0; n < 10; n++) f.manager.get(id(1), owner);
  assert.throws(() => f.manager.submit(owner, input(2), okay), status(429));
  pending.resolve(item); await until(() => f.manager.get(id(1), owner).state === 'sent');
  assert.equal(f.manager.submit(owner, input(), () => assert.fail('Sent duplicate authorized')).state, 'sent');
  assert.equal(calls, 1);
});

test('owner isolation, binding conflict, missing 410 and initial authorization failures create no work', async t => {
  let calls = 0;
  const f = fixture(t, { send: async () => { calls++; return item; } });
  assert.throws(() => f.manager.submit(owner, input(), () => { throw failure({ statusCode: 403 }); }), status(403));
  assert.equal(f.store.get(owner, id(1)), undefined);
  f.manager.submit(owner, input(), okay);
  for (const other of [{ ...owner, sessionId: 'another' }, { ...owner, userId: 2 }, { ...owner, account: peerId }]) {
    assert.throws(() => f.manager.get(id(1), other), status(403));
    assert.throws(() => f.manager.submit(other, input(), okay), status(403));
  }
  for (const extra of [{ msg: input().msg.trim() }, { peerId: owner.account }, { previousOperationId: id(5) }]) {
    assert.throws(() => f.manager.submit(owner, input(1, extra), okay), status(409));
  }
  assert.throws(() => f.manager.get(id(99), owner), status(410));
  await until(() => calls === 1);
});

test('fresh authorization is checked immediately before invoking send; callback protects later SDK boundary', async t => {
  let allowed = true, calls = 0;
  const authorize = () => { if (!allowed) throw failure({ statusCode: 403 }); };
  const f = fixture(t, { send: async data => { calls++; allowed = false; data.authorize(); return item; } });
  const first = f.manager.submit(owner, input(), authorize); allowed = false;
  await until(() => f.manager.get(first.id, owner).state === 'failed');
  assert.equal(calls, 0); assert.equal(f.manager.get(first.id, owner).retryable, false);
  allowed = true; f.manager.submit(owner, input(2), authorize);
  await until(() => f.manager.get(id(2), owner).state === 'failed');
  assert.equal(calls, 1); assert.equal(f.manager.get(id(2), owner).retryable, false);
});

test('read/write/ambiguous COMMIT faults are 503 and never cross the send barrier', async t => {
  let calls = 0; const f = fixture(t, { send: async () => { calls++; return item; } });
  f.store.get(owner, id(99));
  const db = (f.store as any).db;
  const prepare = db.prepare.bind(db);
  const read = t.mock.method(db, 'prepare', (sql: string) => {
    if (sql.startsWith('SELECT i.')) throw new Error('read failure'); return prepare(sql);
  });
  assert.throws(() => f.manager.submit(owner, input(), okay), status(503));
  assert.throws(() => f.manager.get(id(99), owner), status(503)); read.mock.restore();
  const write = t.mock.method(db, 'prepare', (sql: string) => {
    if (sql.startsWith('INSERT INTO text_send_intents')) throw new Error('write failure'); return prepare(sql);
  });
  assert.throws(() => f.manager.submit(owner, input(), okay), status(503)); write.mock.restore();
  const exec = db.exec.bind(db);
  const commit = t.mock.method(db, 'exec', (sql: string) => {
    exec(sql); if (sql === 'COMMIT') throw new Error('lost commit result');
  });
  assert.throws(() => f.manager.submit(owner, input(), okay), status(503)); commit.mock.restore();
  await delay(15); assert.equal(calls, 0);
  assert.throws(() => f.manager.submit(owner, input(), okay), status(503));
});

test('early confirmed Ack persists immediately; postprocessing rejection cannot downgrade or retry', async t => {
  const final = deferred<HistoryItem>(); let calls = 0, warnings = 0;
  const f = fixture(t, { send: data => {
    calls++; data.confirmed(item);
    assert.equal(f.store.get(owner, data.id)!.item!.type, 'message');
    return final.promise;
  }, onError: () => { warnings++; } });
  f.manager.submit(owner, input(), okay);
  await until(() => f.manager.get(id(1), owner).state === 'sent');
  assert.equal(f.manager.get(id(1), owner).item!.eventId, undefined);
  final.reject(failure({ statusCode: 429, retryable: true })); await delay(15);
  const view = f.manager.get(id(1), owner);
  assert.equal(view.state, 'sent'); assert.equal(view.retryable, false); assert.equal(calls, 1); assert.ok(warnings >= 1);
  assert.throws(() => f.manager.retry(id(1), owner, view.version, okay), status(409));
});

test('final history return enriches the early Ack eventId without changing its identity', async t => {
  const f = fixture(t, { send: async data => { data.confirmed(item); return { ...item, eventId: 'trusted-event' }; } });
  f.manager.submit(owner, input(), okay);
  await until(() => f.manager.get(id(1), owner).item?.eventId === 'trusted-event');
  assert.equal(f.store.get(owner, id(1))!.item!.eventId, 'trusted-event');
});

test('Ack remains sent after revocation and a conflicting later event cannot overwrite it', async t => {
  let allowed = true; const done = deferred<HistoryItem>();
  let confirm!: (item: HistoryItem) => void;
  const f = fixture(t, { send: data => { confirm = data.confirmed; return done.promise; } });
  f.manager.submit(owner, input(), () => { if (!allowed) throw failure({ statusCode: 403 }); });
  await until(() => !!confirm); allowed = false;
  confirm({ ...item, eventId: 'first' });
  assert.equal(f.store.get(owner, id(1))!.item!.eventId, 'first');
  done.resolve({ ...item, eventId: 'different' }); await delay(15);
  assert.equal(f.manager.get(id(1), owner).item!.eventId, 'first');
});

test('success write failure pins bounded in-memory sent evidence across expiry, duplicates and replacements', async t => {
  let calls = 0, warnings = 0;
  const f = fixture(t, { maxTasks: 1, resultMs: 1, send: async data => { calls++; data.confirmed(item); throw failure(); },
    onError: () => { warnings++; throw new Error('logger failed too'); } });
  t.mock.method(f.store, 'success', () => { throw new Error('disk full'); });
  f.manager.submit(owner, input(), okay);
  await until(() => f.manager.get(id(1), owner).state === 'sent'); await delay(20);
  assert.equal(f.manager.get(id(1), owner).state, 'sent');
  assert.equal(f.manager.submit(owner, input(), () => assert.fail('duplicate authorization')).state, 'sent');
  assert.throws(() => f.manager.submit(owner, input(2), okay), status(429));
  assert.throws(() => f.manager.submit(owner, input(2, { previousOperationId: id(1) }), okay), status(409));
  assert.equal(calls, 1); assert.ok(warnings >= 1);
  assert.equal((f.manager as any).operations.size, 1);
});

test('Ack COMMIT exception preserves sent reads/duplicate POST even when the ledger is poisoned', async t => {
  let calls = 0;
  const f = fixture(t, { resultMs: 0, send: async () => {
    calls++;
    const db = (f.store as any).db;
    const exec = db.exec.bind(db);
    t.mock.method(db, 'exec', (sql: string) => {
      exec(sql); if (sql === 'COMMIT') throw new Error('success COMMIT result lost');
    });
    return item;
  } });
  f.manager.submit(owner, input(), okay);
  await until(() => f.manager.get(id(1), owner).state === 'sent'); await delay(10);
  assert.equal(f.manager.get(id(1), owner).recovered, undefined);
  assert.throws(() => f.store.get(owner, id(1)), status(503));
  assert.equal(f.manager.submit(owner, input(), () => assert.fail('duplicate authorization')).state, 'sent');
  assert.throws(() => f.manager.submit(owner, input(1, { msg: 'changed' }), okay), status(409));
  assert.equal(calls, 1);
});

test('invalid Ack/history identity never creates success or a retryable failure', async t => {
  const f = fixture(t, { send: async data => {
    if (data.id === id(1)) data.confirmed({ ...item, echo: false });
    return { ...item, steamAccountId: peerId };
  } });
  for (const n of [1, 2]) {
    f.manager.submit(owner, input(n), okay);
    await until(() => f.manager.get(id(n), owner).state === 'unknown');
    assert.equal(f.store.get(owner, id(n))!.item, undefined);
    assert.equal(f.manager.get(id(n), owner).retryable, false);
  }
});

test('pending unknown and pinned sent both consume bounded capacity; another store cannot execute', async t => {
  const pending = deferred<HistoryItem>(); let calls = 0;
  const f = fixture(t, { maxTasks: 1, windowMs: 60000, resultMs: 0, send: () => { calls++; return pending.promise; } });
  f.manager.submit(owner, input(), okay);
  await until(() => calls === 1);
  // Expire an actually running send, not a queued intent which happened to
  // miss a 10ms scheduling window on a busy runner and was already GC'd.
  const afterDeadline = Date.now() + 60001;
  t.mock.method(Date, 'now', () => afterDeadline);
  try {
    await until(() => f.manager.get(id(1), owner).state === 'unknown');
    assert.throws(() => f.manager.submit(owner, input(2), okay), status(429));
    const second = new TextSendOperations({ store: new TextSendStore(f.filename), send: async () => { calls++; return item; } });
    try { assert.throws(() => second.submit(owner, input(2), okay), status(503)); }
    finally { await second.close(); }
  } finally { pending.resolve(item); }
  assert.equal(calls, 1);
});

test('manual retry claims exactly the failed version; stale duplicates and read faults cannot execute', async t => {
  let calls = 0; const pending = deferred<HistoryItem>();
  const f = fixture(t, { send: () => { if (++calls === 1) throw failure(); return pending.promise; } });
  f.manager.submit(owner, input(), okay);
  await until(() => f.manager.get(id(1), owner).state === 'failed');
  const failed = f.manager.get(id(1), owner);
  assert.equal(failed.retryable, true);
  const read = t.mock.method(f.store, 'get', () => { throw Object.assign(new Error('read failure'), { statusCode: 503 }); });
  assert.throws(() => f.manager.retry(id(1), owner, failed.version, okay), status(503)); read.mock.restore();
  assert.equal(calls, 1);
  assert.throws(() => f.manager.retry(id(1), owner, failed.version - 1, okay), status(409));
  const queued = f.manager.retry(id(1), owner, failed.version, okay);
  assert.equal(queued.state, 'queued'); assert.equal(calls, 1);
  assert.throws(() => f.manager.retry(id(1), owner, failed.version, okay), status(409));
  await until(() => calls === 2); pending.resolve(item);
  await until(() => f.manager.get(id(1), owner).state === 'sent');
});

test('only explicit uncertain:false fails; permanent errors cannot retry, rate limit metadata survives', async t => {
  const outcomes = [failure({ statusCode: 400 }), failure({ statusCode: 401 }), failure({ statusCode: 403 }),
    failure({ statusCode: 413 }), failure({ statusCode: 429, code: 'limited', retryAt: Date.now() + 2000, retryAfterMs: 2000 }),
    Object.assign(new Error('transport lost'), { statusCode: 502 }), failure({ uncertain: true })];
  let calls = 0;
  const f = fixture(t, { send: async () => { throw outcomes[calls++]; } });
  for (let n = 1; n <= outcomes.length; n++) {
    f.manager.submit(owner, input(n), okay);
    await until(() => ['failed', 'unknown'].includes(f.manager.get(id(n), owner).state));
    const view = f.manager.get(id(n), owner);
    assert.equal(view.state, n <= 5 ? 'failed' : 'unknown'); assert.equal(view.retryable, n === 5);
    if (n === 5) {
      assert.equal(view.code, 'limited'); assert.equal(view.retryAfterMs, 2000); assert.ok(view.retryAt! > Date.now());
      assert.throws(() => f.manager.retry(id(n), owner, view.version, okay), status(429));
    } else assert.throws(() => f.manager.retry(id(n), owner, view.version, okay), status(409));
  }
  await delay(15); assert.equal(calls, outcomes.length);
});

test('rate views project remaining shared cooldown without changing the retry CAS version', async t => {
  const target = Date.now() + 30000;
  let shared = 0, calls = 0;
  const f = fixture(t, { cooldownUntil: () => shared, send: async () => {
    if (++calls === 1) throw failure({ statusCode: 429, code: 'steam_rate_limited', retryAt: target, retryAfterMs: 30000 });
    return item;
  } });
  f.manager.submit(owner, input(), okay);
  await until(() => f.manager.get(id(1), owner).state === 'failed');
  const version = f.manager.get(id(1), owner).version;
  let clock = target - 20000;
  t.mock.method(Date, 'now', () => clock);
  let view = f.manager.get(id(1), owner);
  assert.equal(view.retryAt, target); assert.equal(view.retryAfterMs, 20000); assert.equal(view.serverNow, clock);
  clock += 10000;
  view = f.manager.get(id(1), owner);
  assert.equal(view.retryAt, target); assert.equal(view.retryAfterMs, 10000); assert.equal(view.version, version);
  shared = target + 15000;
  view = f.manager.get(id(1), owner);
  assert.equal(view.retryAt, shared); assert.equal(view.retryAfterMs, 25000); assert.equal(view.version, version);
  assert.throws(() => f.manager.retry(id(1), owner, version, okay), error => {
    const value = error as any;
    assert.equal(value.statusCode, 429); assert.equal(value.code, 'steam_rate_limited');
    assert.equal(value.retryAt, shared); assert.equal(value.retryAfterMs, 25000); return true;
  });
  assert.equal(calls, 1);
  clock = shared + 1;
  assert.equal(f.manager.get(id(1), owner).retryAfterMs, 0);
  f.manager.retry(id(1), owner, version, okay);
  assert.throws(() => f.manager.retry(id(1), owner, version, okay), status(409));
  await until(() => f.manager.get(id(1), owner).state === 'sent');
  assert.equal(calls, 2);
});

test('a shared cooldown extended during authorization prevents the retry claim', async t => {
  let shared = 0, calls = 0;
  const f = fixture(t, { cooldownUntil: () => shared, send: async () => {
    calls++;
    throw failure({ statusCode: 429, code: 'steam_rate_limited', retryAt: 0, retryAfterMs: 0 });
  } });
  f.manager.submit(owner, input(), okay);
  await until(() => f.manager.get(id(1), owner).state === 'failed');
  const version = f.manager.get(id(1), owner).version;
  assert.throws(() => f.manager.retry(id(1), owner, version, () => { shared = Date.now() + 30000; }), status(429));
  assert.equal(f.manager.get(id(1), owner).version, version);
  assert.equal(f.manager.get(id(1), owner).state, 'failed'); assert.equal(calls, 1);
});

test('restart/eviction recovery is read-only version 1: success sent, every other intent unknown', async t => {
  let calls = 0;
  const f = fixture(t, { resultMs: 0, send: async data => { calls++; if (data.id === id(2)) throw failure(); return item; } });
  f.manager.submit(owner, input(), okay);
  await until(() => !!f.store.get(owner, id(1))!.item);
  const recovered = f.manager.get(id(1), owner);
  assert.equal(recovered.state, 'sent'); assert.equal(recovered.version, 1); assert.equal(recovered.recovered, true);
  f.manager.submit(owner, input(2), okay); await until(() => calls === 2); await delay(10);
  assert.equal(f.manager.get(id(2), owner).state, 'unknown');
  await f.manager.close();
  const store = new TextSendStore(f.filename);
  const next = new TextSendOperations({ store, send: async () => { calls++; return item; }, tickMs: 2 });
  try {
    assert.equal(next.get(id(1), owner).state, 'sent');
    assert.equal(next.get(id(2), owner).state, 'unknown');
    for (const n of [1, 2]) {
      assert.equal(next.submit(owner, input(n), () => assert.fail('recovery authorization')).recovered, true);
      assert.throws(() => next.retry(id(n), owner, 1, okay), status(409));
    }
    await delay(20); assert.equal(calls, 2);
  } finally { await next.close(); }
});

test('preexisting intent never executes, including committed-before-submit crash recovery', async t => {
  let calls = 0; const f = fixture(t, { send: async () => { calls++; return item; } });
  f.store.register(owner, input());
  assert.equal(f.manager.submit(owner, input(), () => assert.fail('existing intent authorized')).state, 'unknown');
  await delay(15); assert.equal(calls, 0);
});

test('timeout only marks unknown, keeps hanging slots and permits a late explicit Ack', async t => {
  const sends: Array<{ finish: ReturnType<typeof deferred<HistoryItem>>; confirm: (item: HistoryItem) => void }> = [];
  const f = fixture(t, { windowMs: 20, resultMs: 1, send: data => {
    const finish = deferred<HistoryItem>(); sends.push({ finish, confirm: data.confirmed }); return finish.promise;
  } });
  f.manager.submit(owner, input(), okay); f.manager.submit(owner, input(2), okay);
  await until(() => sends.length === 2);
  await until(() => f.manager.get(id(1), owner).state === 'unknown');
  f.manager.submit(owner, input(3), okay); await delay(10);
  assert.equal(sends.length, 2); assert.equal(f.manager.get(id(3), owner).state, 'queued');
  assert.throws(() => f.manager.retry(id(1), owner, f.manager.get(id(1), owner).version, okay), status(409));
  sends[0].confirm(item); assert.equal(f.manager.get(id(1), owner).state, 'sent');
  await delay(5); assert.equal(sends.length, 2); // Ack alone does not drain the promise/slot.
  sends[0].finish.resolve(item); sends[1].finish.resolve(item);
  await until(() => sends.length === 3 || f.manager.get(id(3), owner).state === 'unknown');
  sends[2]?.finish.resolve(item);
});

test('replacement only for unknown; concurrent new IDs win one CAS, late parent Ack remains legal', async t => {
  const parent = deferred<HistoryItem>(); let calls = 0;
  const f = fixture(t, { windowMs: 20, send: data => { calls++; return data.id === id(1) ? parent.promise : Promise.resolve(item); } });
  f.manager.submit(owner, input(), okay);
  assert.throws(() => f.manager.submit(owner, input(2, { previousOperationId: id(1) }), okay), status(409));
  await until(() => f.manager.get(id(1), owner).state === 'unknown');
  const attempts = await Promise.allSettled([2, 3].map(async n => f.manager.submit(owner, input(n, { previousOperationId: id(1) }), okay)));
  assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1);
  const child = (attempts.find(x => x.status === 'fulfilled') as PromiseFulfilledResult<TextSendOperationView>).value;
  assert.equal(f.manager.get(id(1), owner).replacementId, child.id);
  parent.resolve(item);
  await until(() => f.manager.get(id(1), owner).state === 'sent' && f.manager.get(child.id, owner).state === 'sent');
  assert.equal(f.manager.submit(owner, { ...input(), operationId: child.id, previousOperationId: id(1) }, okay).id, child.id);
  assert.equal(calls, 2);
});

test('per-account running limit is two, per-user active limit is bounded and close drains only invoked sends', async t => {
  const sends: Array<{ finish: ReturnType<typeof deferred<HistoryItem>>; account: string }> = [];
  const updates: TextSendOperationView[] = [];
  const f = fixture(t, { maxUserTasks: 3, send: data => {
    const finish = deferred<HistoryItem>(); sends.push({ finish, account: data.owner.account }); return finish.promise;
  }, onChange: (_owner, view) => updates.push(view) });
  for (let n = 1; n <= 3; n++) f.manager.submit(owner, input(n), okay);
  assert.throws(() => f.manager.submit(owner, input(4), okay), status(429));
  const other = { ...owner, userId: 2, account: '76561198000000003' };
  f.manager.submit(other, input(4), okay);
  await until(() => sends.length === 3);
  assert.equal(sends.filter(x => x.account === owner.account).length, 2);
  let closed = false; const closing = f.manager.close().then(() => { closed = true; });
  assert.throws(() => f.manager.submit(owner, input(5), okay), status(503));
  assert.ok(updates.some(view => view.id === id(3) && view.state === 'failed' && view.code === 'not_sent'));
  await delay(10); assert.equal(closed, false);
  for (const send of sends) send.finish.resolve({ ...item, steamAccountId: send.account });
  await closing; assert.equal(sends.length, 3);
  const next = new TextSendStore(f.filename);
  try { assert.equal(next.get(owner, id(3))!.item, undefined); assert.equal(next.get(other, id(4))!.item!.type, 'message'); }
  finally { next.close(); }
});

test('one store permits only one manager, and close before scheduling invokes no SDK', async t => {
  let calls = 0; const updates: TextSendOperationView[] = [];
  const f = fixture(t, { send: async () => { calls++; return item; }, onChange: (_owner, view) => updates.push(view) });
  assert.throws(() => new TextSendOperations({ store: f.store, send: async () => item }), status(503));
  f.manager.submit(owner, input(), okay); await f.manager.close(); await delay(10);
  assert.equal(calls, 0);
  assert.ok(updates.some(view => view.state === 'failed' && view.code === 'not_sent' && !view.retryable));
});
