import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { SendOperations, SendOperationOptions, SendOperationView } from '../src/server/send-operations';
import type { HistoryItem } from '../src/types';
const owner = { userId: 1, sessionId: 'session-one', account: '76561198000000001' };
const peer = '76561198000000002';
const image = Buffer.from('original image');
const sent: HistoryItem = { eventId: 'confirmed', id: peer, steamAccountId: owner.account, type: 'image', echo: true,
  message: 'https://images.example.test/image.png', date: '2026-01-01', name: 'Sender', ordinal: 0 };
async function until(check: () => boolean) {
  for (let n = 0; n < 600; n++) { if (check()) return; await delay(5); }
  assert.fail('Timed out waiting for operation');
}
const transient = (extra = {}) => Object.assign(new Error('Temporary failure'), { uncertain: false, retryable: true, imageUploadPhase: 'begin', ...extra });
const config = { tickMs: 2, windowMs: 1000, delaysMs: [2, 3, 4, 5, 6], random: () => 0.5 };

test('synchronous intent reservation precedes bytes, queue publication and SDK and receives independent objects', async t => {
  let reservations = 0, calls = 0;
  const payload = Buffer.from(image);
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {},
    reserveIntent: (savedOwner, view, digest) => {
      reservations++;
      assert.deepEqual(savedOwner, owner); assert.equal(view.state, 'prepared'); assert.equal(view.hasImage, false);
      assert.match(digest, /^[a-f0-9]{64}$/);
      assert.equal(manager.get(view.id, owner).hasImage, false);
      assert.throws(() => manager.image(view.id, owner), (e: any) => e.statusCode === 410);
      savedOwner.account = peer; view.peerId = owner.account; view.name = 'mutated';
      payload.fill(0);
    },
    onChange: (_owner, view) => { if (view.state === 'queued') assert.equal(reservations, 1); },
    send: async input => {
      calls++; assert.equal(reservations, 1); assert.equal(input.account, owner.account);
      assert.equal(input.peerId, peer); assert.deepEqual(input.buffer, image); return sent;
    }
  });
  t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'original', () => true);
  manager.start(op.id, owner, payload);
  assert.equal(manager.get(op.id, owner).name, 'original');
  manager.start(op.id, owner, image);
  await until(() => manager.get(op.id, owner).state === 'sent');
  manager.start(op.id, owner, image);
  assert.equal(reservations, 1); assert.equal(calls, 1);
});

test('intent reservation failures propagate synchronously without retaining bytes, queueing or SDK work', async t => {
  for (const statusCode of [409, 503]) {
    let reservations = 0, calls = 0;
    const failure = Object.assign(new Error('Intent unavailable'), { statusCode, uncertain: true });
    const manager = new SendOperations({ ...config, refreshWebSession: async () => {},
      reserveIntent: () => { reservations++; throw failure; }, send: async () => { calls++; return sent; } });
    t.after(() => manager.close());
    const op = manager.prepare(owner, peer, 'photo', () => true);
    for (let i = 0; i < 2; i++) assert.throws(() => manager.start(op.id, owner, image), error => error === failure);
    await delay(15);
    assert.equal(reservations, 2); assert.equal(calls, 0);
    const view = manager.get(op.id, owner);
    assert.equal(view.state, 'prepared'); assert.equal(view.hasImage, false); assert.equal(view.version, op.version);
    assert.equal((manager as any).operations.get(op.id).digest, undefined);
  }
});

test('intent reservation runs once across automatic and explicit safe precommit retry rounds', async t => {
  let reservations = 0, calls = 0;
  const manager = new SendOperations({ ...config, maxAttempts: 2, refreshWebSession: async () => {},
    reserveIntent: () => { reservations++; }, send: async () => { if (++calls <= 2) throw transient(); return sent; } });
  t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'photo', () => true); manager.start(op.id, owner, image);
  await until(() => manager.get(op.id, owner).state === 'failed');
  assert.equal(manager.start(op.id, owner, image).state, 'failed');
  manager.retry(op.id, owner, manager.get(op.id, owner).version);
  await until(() => manager.get(op.id, owner).state === 'sent');
  assert.equal(calls, 3); assert.equal(reservations, 1);
});

test('batch reservations keep immutable ordering metadata and a failed reservation cannot bypass predecessors', async t => {
  const calls: string[] = [], reserved: SendOperationView[] = [];
  let denyFirst = true;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {},
    reserveIntent: (_owner, view) => {
      if (view.batchIndex === 0 && denyFirst) throw Object.assign(new Error('disk failure'), { statusCode: 503 });
      reserved.push({ ...view }); view.batchIndex = 0; view.batchSize = 1; view.batchId = 'mutated';
    }, send: async input => { calls.push(input.operationId); return sent; } });
  t.after(() => manager.close());
  const [one, two] = manager.prepareBatch(owner, peer, ['One', 'Two'], () => true, manager.instanceId).operations;
  manager.start(two.id, owner, image);
  assert.throws(() => manager.start(one.id, owner, image), (e: any) => e.statusCode === 503);
  await delay(15); assert.deepEqual(calls, []);
  assert.equal(manager.get(two.id, owner).waitingForOperationId, one.id);
  denyFirst = false; manager.start(one.id, owner, image);
  await until(() => manager.get(two.id, owner).state === 'sent');
  assert.deepEqual(calls, [one.id, two.id]);
  assert.deepEqual(reserved.map(view => [view.id, view.batchId, view.batchIndex, view.batchSize]),
    [[two.id, two.batchId, 1, 2], [one.id, one.batchId, 0, 2]]);
  assert.equal(manager.get(two.id, owner).batchIndex, 1);
});

test('confirmed success awaits receipt publication before notifying sent and shutdown drains it', async () => {
  let publish!: () => void;
  let persisted = false, observedBeforePersistence = false, calls = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {},
    send: async input => { calls++; input.phase('commit'); return sent; },
    saveReceipt: async (savedOwner, view, digest) => {
      assert.deepEqual(savedOwner, owner); assert.equal(view.state, 'sent');
      assert.equal(view.item?.eventId, sent.eventId); assert.equal(view.hasImage, false);
      assert.match(digest, /^[a-f0-9]{64}$/);
      await new Promise<void>(resolve => { publish = resolve; }); persisted = true;
    },
    onChange: (_owner, view) => { if (view.state === 'sent' && !persisted) observedBeforePersistence = true; }
  });
  try {
    const op = manager.prepare(owner, peer, 'photo.png', () => true);
    manager.start(op.id, owner, image); await until(() => Boolean(publish));
    assert.notEqual(manager.get(op.id, owner).state, 'sent');
    let closed = false;
    const closing = manager.close().then(() => { closed = true; });
    await delay(15); assert.equal(closed, false);
    publish(); await closing;
    assert.equal(calls, 1); assert.equal(persisted, true); assert.equal(observedBeforePersistence, false);
  } finally { publish?.(); await manager.close(); }
});

test('receipt write failure after a Steam acknowledgement never enters the retry path', async t => {
  let calls = 0, failures = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => assert.fail('Cannot refresh a successful send'),
    send: async input => { calls++; input.phase('commit'); return sent; },
    saveReceipt: async () => { throw transient({ uncertain: false, retryable: true }); },
    onReceiptError: () => { failures++; throw new Error('Even the error logger failed'); }
  });
  t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'photo.png', () => true);
  manager.start(op.id, owner, image);
  await until(() => manager.get(op.id, owner).state === 'sent'); await delay(20);
  assert.equal(calls, 1); assert.equal(failures, 1);
  assert.equal(manager.get(op.id, owner).retryable, false);
});

test('unknown commit has no success receipt and cannot be promoted by a storage callback', async t => {
  let receipts = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {},
    send: async input => { input.phase('commit'); throw transient({ uncertain: true }); },
    saveReceipt: async () => { receipts++; }
  });
  t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'unknown.png', () => true); manager.start(op.id, owner, image);
  await until(() => manager.get(op.id, owner).state === 'unknown');
  assert.equal(receipts, 0);
});

test('prepared ID, immutable payload, duplicate starts and retry recovery produce one confirmed result', async t => {
  let calls = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: async input => {
    input.phase('begin'); assert.equal(input.buffer.toString(), image.toString());
    if (++calls < 3) throw transient(); return sent;
  } }); t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'photo.png', () => true);
  assert.equal(calls, 0); const payload = Buffer.from(image);
  manager.start(op.id, owner, payload); payload.fill(0);
  assert.equal(manager.start(op.id, owner, image).id, op.id);
  assert.throws(() => manager.start(op.id, owner, Buffer.from('different')), (e: any) => e.statusCode === 409);
  await until(() => manager.get(op.id, owner).state === 'sent');
  assert.equal(calls, 3); assert.equal(manager.get(op.id, owner).item?.eventId, sent.eventId);
  assert.equal(manager.start(op.id, owner, image).state, 'sent'); assert.equal(calls, 3);
  assert.throws(() => manager.get(op.id, { ...owner, sessionId: 'another' }), (e: any) => e.statusCode === 403);
});

test('one budget includes login refresh and retries; double-click manual retry starts one new round', async t => {
  let calls = 0, refreshes = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => { refreshes++; }, send: async input => {
    input.phase('begin'); calls++;
    if (calls === 1) throw transient({ eresult: 21, retryable: false });
    if (calls <= 6) throw transient(); return sent;
  } }); t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'Image', () => true); manager.start(op.id, owner, image);
  await until(() => manager.get(op.id, owner).state === 'failed');
  let view = manager.get(op.id, owner);
  assert.equal(calls, 6); assert.equal(view.attempts, 6); assert.equal(refreshes, 1); assert.equal(view.retryable, true);
  manager.retry(op.id, owner, view.version); manager.retry(op.id, owner, view.version);
  await until(() => manager.get(op.id, owner).state === 'sent'); view = manager.get(op.id, owner);
  assert.equal(calls, 7); assert.equal(view.attempts, 1); assert.equal(view.totalAttempts, 7);
});

test('commit uncertainty is never retried or converted to unsent by cancel', async t => {
  let calls = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => assert.fail('Cannot refresh unknown submission'), send: async input => {
    calls++; input.phase('commit'); throw transient({ uncertain: true, eresult: 21 });
  } }); t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'Image', () => true); manager.start(op.id, owner, image);
  await until(() => manager.get(op.id, owner).state === 'unknown');
  const view = manager.get(op.id, owner);
  assert.throws(() => manager.retry(op.id, owner, view.version));
  assert.equal(manager.cancel(op.id, owner).state, 'unknown'); await delay(30); assert.equal(calls, 1);
});

test('stopping commit only stops waiting; a later confirmed response still becomes sent', async t => {
  let finish!: (item: HistoryItem) => void;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: input => {
    input.phase('commit'); return new Promise(resolve => { finish = resolve; });
  } }); t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'Image', () => true); manager.start(op.id, owner, image);
  await until(() => Boolean(finish)); assert.equal(manager.cancel(op.id, owner).state, 'unknown');
  finish(sent); await until(() => manager.get(op.id, owner).state === 'sent');
});

test('cancel before commit aborts future work and cannot be revived by start', async t => {
  let calls = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: input => {
    calls++; input.phase('upload'); return new Promise((_resolve, reject) => input.signal.addEventListener('abort', () => reject(transient()), { once: true }));
  } }); t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'Image', () => true); manager.start(op.id, owner, image);
  await until(() => calls === 1); assert.equal(manager.cancel(op.id, owner).state, 'cancelled');
  assert.equal(manager.start(op.id, owner, image).state, 'cancelled'); await delay(20); assert.equal(calls, 1);
});

test('offline wait uses no attempts, permission loss and elapsed window stop future work', async t => {
  let online = false, allowed = true, calls = 0;
  const manager = new SendOperations({ ...config, windowMs: 60, refreshWebSession: async () => {}, send: async () => { calls++; return sent; } });
  t.after(() => manager.close());
  const authorize = () => { if (!allowed) throw new Error('Permission revoked'); return online; };
  const one = manager.prepare(owner, peer, 'One', authorize); manager.start(one.id, owner, image);
  await until(() => manager.get(one.id, owner).state === 'waiting_connection');
  assert.equal(manager.get(one.id, owner).attempts, 0); online = true;
  await until(() => manager.get(one.id, owner).state === 'sent'); assert.equal(calls, 1);
  online = false; const two = manager.prepare(owner, peer, 'Two', authorize); manager.start(two.id, owner, image);
  await until(() => manager.get(two.id, owner).state === 'waiting_connection'); allowed = false;
  await until(() => manager.get(two.id, owner).state === 'failed');
  assert.equal(manager.get(two.id, owner).retryable, false); assert.equal(calls, 1);
  allowed = true; const three = manager.prepare(owner, peer, 'Three', authorize); manager.start(three.id, owner, image);
  await until(() => manager.get(three.id, owner).state === 'failed'); online = true; await delay(20); assert.equal(calls, 1);
});

test('per-account concurrency is two and a pending retry does not occupy a slot', async t => {
  const completions: Array<(item: HistoryItem) => void> = [];
  let calls = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: input => {
    calls++; input.phase('upload'); return new Promise(resolve => completions.push(resolve));
  } }); t.after(() => manager.close());
  const ids = Array.from({ length: 3 }, () => { const op = manager.prepare(owner, peer, 'Image', () => true); manager.start(op.id, owner, image); return op.id; });
  await until(() => calls === 2); assert.equal(manager.get(ids[2], owner).state, 'queued');
  completions[0](sent); await until(() => calls === 3); completions[1](sent); completions[2](sent);
  await until(() => ids.every(id => manager.get(id, owner).state === 'sent'));
});

test('account rate-limit cooldown is shared and cannot be bypassed by expedite', async t => {
  let calls = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: async input => {
    calls++; input.phase('begin'); throw transient({ eresult: 84 });
  } }); t.after(() => manager.close());
  const one = manager.prepare(owner, peer, 'One', () => true); manager.start(one.id, owner, image);
  await until(() => manager.get(one.id, owner).state === 'retry_wait');
  const view = manager.get(one.id, owner); assert.ok(view.cooldownUntil > Date.now() + 29000);
  assert.throws(() => manager.expedite(one.id, owner, view.version), (e: any) => e.statusCode === 429);
  const two = manager.prepare(owner, peer, 'Two', () => true); manager.start(two.id, owner, image);
  await until(() => manager.get(two.id, owner).state === 'retry_wait'); assert.equal(calls, 1);
});

test('rate limits reported by text sends also hold image tasks for the same account', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const calls: string[] = [];
  const manager = new SendOperations({ ...config, windowMs: 120000, refreshWebSession: async () => {}, send: async input => {
    calls.push(input.account); return { ...sent, steamAccountId: input.account };
  } });
  t.after(() => manager.close());
  const retryAt = manager.rateLimited(owner.account, 1);
  assert.equal(retryAt, Date.now() + 30000);
  const limited = manager.prepare(owner, peer, 'Limited', () => true); manager.start(limited.id, owner, image);
  await until(() => manager.get(limited.id, owner).state === 'retry_wait');
  const another = { ...owner, account: '76561198000000003' };
  const free = manager.prepare(another, peer, 'Other account', () => true); manager.start(free.id, another, image);
  await until(() => manager.get(free.id, another).state === 'sent');
  assert.deepEqual(calls, [another.account]);
  t.mock.timers.tick(30000);
  await until(() => manager.get(limited.id, owner).state === 'sent');
  assert.deepEqual(calls, [another.account, owner.account]);
  assert.equal(manager.cooldownUntil(owner.account), 0);
});

test('payload budgets, expiration and restart never turn a missing ID into a new send', async () => {
  let calls = 0;
  const options: SendOperationOptions = { ...config, maxBytes: 20, userBytes: 20, imageMs: 15, resultMs: 15, preparedMs: 15,
    refreshWebSession: async () => {}, send: async () => { calls++; throw transient({ retryable: false }); } };
  const manager = new SendOperations(options);
  try {
    const op = manager.prepare(owner, peer, 'Image', () => true); manager.start(op.id, owner, image);
    const second = manager.prepare(owner, peer, 'Image', () => true);
    assert.throws(() => manager.start(second.id, owner, image), (e: any) => e.statusCode === 429);
    await until(() => manager.get(op.id, owner).state === 'failed'); assert.equal(calls, 1);
    await delay(30); assert.throws(() => manager.get(second.id, owner), (e: any) => e.statusCode === 410);
    await manager.close();
    const fresh = new SendOperations(options);
    try { assert.throws(() => fresh.start(op.id, owner, image), (e: any) => e.statusCode === 410); assert.equal(calls, 1); }
    finally { await fresh.close(); }
  } finally { await manager.close(); }
});

test('cancelling during an unresponsive login refresh releases the worker', async t => {
  let refreshStarted = false;
  const manager = new SendOperations({ ...config, refreshWebSession: () => { refreshStarted = true; return new Promise(() => {}); },
    send: async input => { input.phase('begin'); throw transient({ eresult: 21 }); } });
  t.after(() => manager.close());
  const op = manager.prepare(owner, peer, 'Image', () => true); manager.start(op.id, owner, image);
  await until(() => refreshStarted); manager.cancel(op.id, owner);
  await manager.close(); assert.ok(true);
});

test('explicit replacements link the unknown parent and duplicate creation returns the same new task', async t => {
  let calls = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: async input => {
    calls++; input.phase('commit'); throw transient({ uncertain: true });
  } }); t.after(() => manager.close());
  const parent = manager.prepare(owner, peer, 'Image', () => true); manager.start(parent.id, owner, image);
  await until(() => manager.get(parent.id, owner).state === 'unknown');
  const one = manager.prepare(owner, peer, 'Copy', () => true, parent.id);
  const two = manager.prepare(owner, peer, 'Copy', () => true, parent.id);
  assert.equal(one.id, two.id); assert.equal(one.previousOperationId, parent.id);
  assert.equal(manager.get(parent.id, owner).replacementId, one.id);
  manager.start(one.id, owner, image); manager.start(two.id, owner, image);
  await until(() => manager.get(one.id, owner).state === 'unknown'); assert.equal(calls, 2);
});

test('cancelled transport retains its byte reservation until the real callback drains', async t => {
  let drain: () => void = () => {};
  let calls = 0;
  const manager = new SendOperations({ ...config, maxBytes: 20, refreshWebSession: async () => {}, send: input => {
    if (++calls > 1) return Promise.resolve(sent);
    input.phase('upload');
    input.transport(new Promise<void>(resolve => { drain = resolve; }));
    return new Promise((_resolve, reject) => input.signal.addEventListener('abort', () => reject(transient()), { once: true }));
  } }); t.after(async () => { drain(); await manager.close(); });
  const one = manager.prepare(owner, peer, 'One', () => true); manager.start(one.id, owner, image);
  await until(() => calls === 1); manager.cancel(one.id, owner);
  const two = manager.prepare(owner, peer, 'Two', () => true);
  assert.throws(() => manager.start(two.id, owner, image), (e: any) => e.statusCode === 429);
  assert.throws(() => manager.image(one.id, owner), (e: any) => e.statusCode === 410);
  drain(); await delay(10); manager.start(two.id, owner, image);
  await until(() => manager.get(two.id, owner).state === 'sent'); assert.equal(calls, 2);
});

test('client IDs are validated and bound to owner, peer, name and previous operation without replacing authorization', async t => {
  let online = false, calls = 0;
  const manager = new SendOperations({ ...config, maxTasks: 1, refreshWebSession: async () => {},
    send: async () => { calls++; return sent; } });
  t.after(() => manager.close());
  const id = 'a'.repeat(32);
  for (const invalid of ['', 'A'.repeat(32), 'g'.repeat(32), 'a'.repeat(31), 'a'.repeat(33), null, 12]) {
    assert.throws(() => manager.prepare(owner, peer, 'Image', () => true, undefined, invalid as string), (e: any) => e.statusCode === 400);
  }
  assert.throws(() => manager.prepare(owner, peer, 'Image', () => true, '', id), (e: any) => e.statusCode === 400);
  const first = manager.prepare(owner, peer, 'Image', () => online, undefined, id);
  assert.equal(first.id, id);
  assert.deepEqual(manager.prepare(owner, peer, 'Image', () => true, undefined, id), first, 'replay does not consume another task slot');
  for (const other of [{ ...owner, userId: 2 }, { ...owner, sessionId: 'other' }, { ...owner, account: '76561198000000003' }]) {
    assert.throws(() => manager.prepare(other, peer, 'Image', () => true, undefined, id), (e: any) => e.statusCode === 403);
  }
  assert.throws(() => manager.prepare(owner, owner.account, 'Image', () => true, undefined, id), (e: any) => e.statusCode === 409);
  assert.throws(() => manager.prepare(owner, peer, 'Changed', () => true, undefined, id), (e: any) => e.statusCode === 409);
  assert.throws(() => manager.prepare(owner, peer, 'Image', () => true, 'b'.repeat(32), id), (e: any) => e.statusCode === 409);
  assert.throws(() => manager.prepare(owner, peer, 'Image', () => true, undefined, 'b'.repeat(32)), (e: any) => e.statusCode === 429);
  manager.start(id, owner, image);
  await until(() => manager.get(id, owner).state === 'waiting_connection');
  assert.equal(calls, 0, 'duplicate prepare cannot substitute its authorize callback');
  online = true;
  await until(() => manager.get(id, owner).state === 'sent');
  assert.equal(manager.prepare(owner, peer, 'Image', () => true, undefined, id).state, 'sent');
  assert.equal(manager.start(id, owner, image).state, 'sent');
  assert.equal(calls, 1);
});

test('client replacement IDs cannot alias another task or silently reuse a different replacement', async t => {
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: async input => {
    input.phase('commit'); throw transient({ uncertain: true });
  } });
  t.after(() => manager.close());
  const parent = manager.prepare(owner, peer, 'Parent', () => true);
  const unrelated = manager.prepare(owner, peer, 'Copy', () => true, undefined, 'a'.repeat(32));
  assert.throws(() => manager.prepare(owner, peer, 'Copy', () => true, parent.id, 'b'.repeat(32)), (e: any) => e.statusCode === 409);
  manager.start(parent.id, owner, image);
  await until(() => manager.get(parent.id, owner).state === 'unknown');
  assert.throws(() => manager.prepare(owner, peer, 'Copy', () => true, parent.id, unrelated.id), (e: any) => e.statusCode === 409);
  assert.equal(manager.get(parent.id, owner).replacementId, undefined);
  assert.throws(() => manager.prepare(owner, owner.account, 'Copy', () => true, parent.id, 'b'.repeat(32)), (e: any) => e.statusCode === 409);
  assert.throws(() => manager.prepare({ ...owner, sessionId: 'other' }, peer, 'Copy', () => true, parent.id, 'b'.repeat(32)), (e: any) => e.statusCode === 403);
  assert.throws(() => manager.prepare(owner, peer, 'Copy', () => true, 'f'.repeat(32), 'b'.repeat(32)), (e: any) => e.statusCode === 410);
  const replacement = manager.prepare(owner, peer, 'Copy', () => true, parent.id, 'b'.repeat(32));
  assert.equal(manager.prepare(owner, peer, 'Copy', () => true, parent.id, replacement.id).id, replacement.id);
  assert.throws(() => manager.prepare(owner, peer, 'Copy', () => true, parent.id, 'c'.repeat(32)), (e: any) => e.statusCode === 409);
  assert.throws(() => manager.prepare(owner, peer, 'Copy', () => true, undefined, replacement.id), (e: any) => e.statusCode === 409);
  assert.equal(manager.get(parent.id, owner).replacementId, replacement.id);
  assert.equal(manager.prepare(owner, peer, 'Copy', () => true, parent.id).id, replacement.id, 'legacy two-stage replacement remains compatible');
});

test('replacement replay survives a late parent acknowledgement and parent result expiration', async t => {
  let finish!: (item: HistoryItem) => void;
  const manager = new SendOperations({ ...config, resultMs: 15, refreshWebSession: async () => {}, send: input => {
    input.phase('commit'); return new Promise(resolve => { finish = resolve; });
  } });
  t.after(() => manager.close());
  const parent = manager.prepare(owner, peer, 'Parent', () => true);
  manager.start(parent.id, owner, image);
  await until(() => Boolean(finish));
  assert.equal(manager.cancel(parent.id, owner).state, 'unknown');
  const replacement = manager.prepare(owner, peer, 'Copy', () => true, parent.id, 'a'.repeat(32));
  finish(sent);
  await until(() => manager.get(parent.id, owner).state === 'sent');
  assert.equal(manager.prepare(owner, peer, 'Copy', () => true, parent.id, replacement.id).id, replacement.id);
  assert.throws(() => manager.prepare(owner, peer, 'Copy', () => true, parent.id, 'b'.repeat(32)), (e: any) => e.statusCode === 409);
  await delay(30);
  assert.throws(() => manager.get(parent.id, owner), (e: any) => e.statusCode === 410);
  assert.equal(manager.prepare(owner, peer, 'Copy', () => true, parent.id, replacement.id).id, replacement.id);
});

test('a late image loader cannot start a reused client ID after its original operation expires', async t => {
  let finish!: (buffer: Buffer) => void, calls = 0;
  const manager = new SendOperations({ ...config, preparedMs: 20, refreshWebSession: async () => {},
    send: async () => { calls++; return sent; } });
  t.after(() => manager.close());
  const id = 'a'.repeat(32);
  manager.prepare(owner, peer, 'Original', () => true, undefined, id);
  const pending = manager.loadAndStart(id, owner, () => new Promise(resolve => { finish = resolve; }));
  const rejected = assert.rejects(pending, (e: any) => e.statusCode === 410);
  await delay(30);
  assert.throws(() => manager.get(id, owner), (e: any) => e.statusCode === 410);
  manager.prepare(owner, owner.account, 'New', () => true, undefined, id);
  finish(image); await rejected;
  const view = manager.get(id, owner);
  assert.equal(view.state, 'prepared');
  assert.equal(view.peerId, owner.account);
  assert.equal(view.hasImage, false);
  assert.equal(calls, 0);
});

test('legacy replacement lookup cannot follow an expired child ID into an unrelated task', async t => {
  const manager = new SendOperations({ ...config, preparedMs: 20, refreshWebSession: async () => {}, send: async input => {
    input.phase('commit'); throw transient({ uncertain: true });
  } });
  t.after(() => manager.close());
  const parent = manager.prepare(owner, peer, 'Parent', () => true);
  manager.start(parent.id, owner, image);
  await until(() => manager.get(parent.id, owner).state === 'unknown');
  const child = manager.prepare(owner, peer, 'Copy', () => true, parent.id, 'a'.repeat(32));
  await delay(30);
  assert.throws(() => manager.get(child.id, owner), (e: any) => e.statusCode === 410);
  assert.throws(() => manager.prepare(owner, peer, 'Copy', () => true, parent.id, child.id), (e: any) => e.statusCode === 410,
    'expired replacement is not automatically recreated');
  manager.prepare(owner, owner.account, 'Unrelated', () => true, undefined, child.id);
  assert.throws(() => manager.prepare(owner, peer, 'Copy', () => true, parent.id), (e: any) => e.statusCode === 409);
  assert.equal(manager.get(child.id, owner).state, 'prepared');
});

const batch = (manager: SendOperations, names = ['One', 'Two'], authorize = () => true) =>
  manager.prepareBatch(owner, peer, names, authorize, manager.instanceId).operations;

test('batch preparation validates the whole request and reserves global and per-user quotas atomically', async t => {
  const manager = new SendOperations({ ...config, maxTasks: 3, refreshWebSession: async () => {}, send: async () => sent });
  const other = new SendOperations({ ...config, refreshWebSession: async () => {}, send: async () => sent });
  t.after(async () => { await manager.close(); await other.close(); });
  assert.match(manager.instanceId, /^[a-f0-9]{32}$/); assert.notEqual(manager.instanceId, other.instanceId);
  assert.throws(() => manager.prepareBatch(owner, peer, ['One'], () => true, other.instanceId), (e: any) => e.statusCode === 409);
  for (const names of [[], Array(11).fill('x'), ['One', null], ['One', , 'Three'], 'One']) {
    assert.throws(() => batch(manager, names as string[]), (e: any) => e.statusCode === 400);
  }
  assert.throws(() => batch(manager, ['One', 'Two', 'Three', 'Four']), (e: any) => e.statusCode === 429);
  const ops = batch(manager, ['One', 'Two', 'Three']);
  assert.deepEqual(ops.map(op => op.name), ['One', 'Two', 'Three']);
  assert.equal(new Set(ops.map(op => op.id)).size, 3);
  for (const [index, op] of ops.entries()) {
    assert.match(op.id, /^[a-f0-9]{32}$/); assert.equal(op.batchId, ops[0].batchId);
    assert.equal(op.batchIndex, index); assert.equal(op.batchSize, 3); assert.equal(op.state, 'prepared');
  }
  for (let i = 0; i < 9; i++) other.prepare(owner, peer, 'Existing', () => true);
  assert.throws(() => batch(other), (e: any) => e.statusCode === 429);
  assert.equal(batch(other, ['Last']).length, 1, 'failed two-member reservation did not consume the last slot');
});

test('reverse activation sends in batch order and dependency changes emit newer follower views', async t => {
  const calls: string[] = [], updates: SendOperationView[] = [], finishes: Array<(item: HistoryItem) => void> = [];
  const manager = new SendOperations({ ...config, onChange: (_owner, op) => updates.push(op), refreshWebSession: async () => {},
    send: input => { calls.push(input.operationId); return new Promise(resolve => finishes.push(resolve)); } });
  t.after(async () => { for (const finish of finishes) finish(sent); await manager.close(); });
  const [one, two, three] = batch(manager, ['One', 'Two', 'Three']);
  manager.start(three.id, owner, image); manager.start(two.id, owner, image);
  await delay(20); assert.deepEqual(calls, []);
  assert.equal(manager.get(three.id, owner).waitingForOperationId, one.id);
  const version = manager.get(two.id, owner).version;
  manager.start(one.id, owner, image);
  await until(() => calls.length === 1); await delay(20); assert.deepEqual(calls, [one.id]);
  finishes[0](sent); await until(() => calls.length === 2);
  assert.deepEqual(calls, [one.id, two.id]);
  assert.ok(updates.some(op => op.id === two.id && op.version > version && op.waitingForOperationId === undefined));
  assert.ok(updates.some(op => op.id === three.id && op.waitingForOperationId === two.id));
  finishes[1](sent); await until(() => calls.length === 3); finishes[2](sent);
  await until(() => manager.get(three.id, owner).state === 'sent');
  const stable = manager.get(three.id, owner).version; await delay(20);
  assert.equal(manager.get(three.id, owner).version, stable, 'idle ticks do not recursively touch followers');
});

test('cancelled middle member cannot hide an earlier unknown from the third member', async t => {
  const calls: string[] = [];
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: async input => {
    calls.push(input.operationId); input.phase('commit'); throw transient({ uncertain: true });
  } }); t.after(() => manager.close());
  const [one, two, three] = batch(manager, ['One', 'Two', 'Three']);
  manager.start(one.id, owner, image); manager.cancel(two.id, owner); manager.start(three.id, owner, image);
  await until(() => manager.get(one.id, owner).state === 'unknown');
  manager.cancel(one.id, owner); await delay(20);
  assert.deepEqual(calls, [one.id]); assert.equal(manager.get(three.id, owner).waitingForOperationId, one.id);
  assert.equal(manager.get(three.id, owner).deadline, 0);
});

test('a failed predecessor blocks until its explicit retry is confirmed', async t => {
  const calls: string[] = [];
  const manager = new SendOperations({ ...config, maxAttempts: 1, refreshWebSession: async () => {}, send: async input => {
    calls.push(input.operationId); if (calls.length === 1) throw transient(); return sent;
  } }); t.after(() => manager.close());
  const [one, two] = batch(manager); manager.start(two.id, owner, image); manager.start(one.id, owner, image);
  await until(() => manager.get(one.id, owner).state === 'failed'); await delay(20);
  assert.deepEqual(calls, [one.id]); assert.equal(manager.get(two.id, owner).waitingForOperationId, one.id);
  manager.retry(one.id, owner, manager.get(one.id, owner).version);
  await until(() => manager.get(two.id, owner).state === 'sent'); assert.deepEqual(calls, [one.id, one.id, two.id]);
});

test('cancelling a batch commit blocks followers until a late confirmation', async t => {
  let finish: ((item: HistoryItem) => void) | undefined;
  const calls: string[] = [];
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: input => {
    calls.push(input.operationId); input.phase('commit');
    return calls.length === 1 ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(sent);
  } }); t.after(async () => { finish?.(sent); await manager.close(); });
  const [one, two] = batch(manager); manager.start(one.id, owner, image); manager.start(two.id, owner, image);
  await until(() => Boolean(finish)); assert.equal(manager.cancel(one.id, owner).state, 'unknown');
  await delay(20); assert.deepEqual(calls, [one.id]);
  finish!(sent); await until(() => manager.get(two.id, owner).state === 'sent'); assert.deepEqual(calls, [one.id, two.id]);
});

test('precommit cancellation waits for both worker exit and actual transport drain', async t => {
  let drain = () => {}, reject = (_error: Error) => {};
  const calls: string[] = [], updates: SendOperationView[] = [];
  const manager = new SendOperations({ ...config, onChange: (_owner, op) => updates.push(op), refreshWebSession: async () => {}, send: input => {
    calls.push(input.operationId);
    if (calls.length > 1) return Promise.resolve(sent);
    input.phase('upload'); input.transport(new Promise<void>(resolve => { drain = resolve; }));
    return new Promise((_resolve, fail) => { reject = fail; });
  } }); t.after(async () => { reject(transient()); drain(); await manager.close(); });
  const [one, two] = batch(manager); manager.start(one.id, owner, image); manager.start(two.id, owner, image);
  await until(() => calls.length === 1); manager.cancel(one.id, owner);
  await delay(10); assert.deepEqual(calls, [one.id]);
  reject(transient()); await delay(10); assert.deepEqual(calls, [one.id]);
  assert.equal(manager.get(two.id, owner).waitingForOperationId, one.id);
  drain(); await until(() => manager.get(two.id, owner).state === 'sent');
  assert.ok(updates.some(op => op.id === two.id && op.waitingForOperationId === undefined));
});

test('transport drain alone cannot release a cancelled member while its worker is running', async t => {
  let drain = () => {}, reject = (_error: Error) => {};
  let calls = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: input => {
    if (++calls > 1) return Promise.resolve(sent);
    input.transport(new Promise<void>(resolve => { drain = resolve; }));
    return new Promise((_resolve, fail) => { reject = fail; });
  } }); t.after(async () => { reject(transient()); drain(); await manager.close(); });
  const [one, two] = batch(manager); manager.start(one.id, owner, image); manager.start(two.id, owner, image);
  await until(() => calls === 1); manager.cancel(one.id, owner); drain(); await delay(20);
  assert.equal(calls, 1); reject(transient()); await until(() => manager.get(two.id, owner).state === 'sent');
});

test('dependency wait spends no window or account slot and distinct batches run concurrently', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const calls: string[] = [], finishes: Array<(item: HistoryItem) => void> = [];
  const manager = new SendOperations({ ...config, windowMs: 100, refreshWebSession: async () => {}, send: input => {
    calls.push(input.operationId); return new Promise(resolve => finishes.push(resolve));
  } }); t.after(async () => { for (const finish of finishes) finish(sent); await manager.close(); });
  const [one, two] = batch(manager), [three, four] = batch(manager);
  manager.start(two.id, owner, image); manager.start(four.id, owner, image);
  t.mock.timers.tick(1000); await delay(20);
  for (const op of [two, four]) { assert.equal(manager.get(op.id, owner).deadline, 0); assert.equal(manager.get(op.id, owner).attempts, 0); }
  manager.start(one.id, owner, image); manager.start(three.id, owner, image);
  await until(() => calls.length === 2); assert.deepEqual(calls, [one.id, three.id]);
  finishes[0](sent); finishes[1](sent); await until(() => calls.length === 4);
  assert.equal(manager.get(two.id, owner).deadline, Date.now() + 100);
  finishes[2](sent); finishes[3](sent); await until(() => manager.get(four.id, owner).state === 'sent');
});

test('batch dependencies pin confirmed objects through individual result GC, then release metadata', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const manager = new SendOperations({ ...config, preparedMs: 10, resultMs: 10, refreshWebSession: async () => {}, send: async () => sent });
  t.after(() => manager.close());
  const [one, two] = batch(manager); manager.start(one.id, owner, image);
  await until(() => manager.get(one.id, owner).state === 'sent'); t.mock.timers.tick(100);
  assert.equal(manager.get(one.id, owner).state, 'sent'); assert.equal(manager.get(two.id, owner).state, 'prepared');
  manager.start(two.id, owner, image); await until(() => manager.get(two.id, owner).state === 'sent');
  t.mock.timers.tick(100);
  for (const op of [one, two]) assert.throws(() => manager.get(op.id, owner), (e: any) => e.statusCode === 410);
  assert.equal((manager as any).batches.size, 0);
});

test('missing and ABA-replaced predecessors fail closed even when the new same-ID task is sent', async t => {
  const calls: string[] = [];
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: async input => { calls.push(input.operationId); return sent; } });
  t.after(() => manager.close());
  const [one, two] = batch(manager); manager.start(two.id, owner, image);
  // Fault-inject collection/reuse: normal cleanup must pin this object, and the gate must also defend its identity.
  (manager as any).operations.delete(one.id);
  await delay(20); assert.deepEqual(calls, []);
  manager.prepare(owner, peer, 'Replacement', () => true, undefined, one.id); manager.start(one.id, owner, image);
  await until(() => manager.get(one.id, owner).state === 'sent'); await delay(20);
  assert.deepEqual(calls, [one.id]); assert.equal(manager.get(two.id, owner).waitingForOperationId, one.id);
});

test('generic prepare cannot replace batch metadata or its authorization callback', async t => {
  let online = false, calls = 0;
  const manager = new SendOperations({ ...config, refreshWebSession: async () => {}, send: async () => { calls++; return sent; } });
  t.after(() => manager.close());
  const [one, two] = batch(manager, ['One', 'Two'], () => online);
  for (const name of ['One', 'Changed']) assert.throws(() => manager.prepare(owner, peer, name, () => true, undefined, one.id), (e: any) => e.statusCode === 409);
  manager.start(two.id, owner, image); manager.start(one.id, owner, image);
  await until(() => manager.get(one.id, owner).state === 'waiting_connection'); assert.equal(calls, 0);
  assert.equal(manager.get(two.id, owner).batchIndex, 1); online = true;
  await until(() => manager.get(two.id, owner).state === 'sent');
});

test('default thirty-minute expiry terminates the whole batch, frees bytes and eventually collects IDs', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let calls = 0;
  const manager = new SendOperations({ ...config, maxBytes: image.length, resultMs: 10, refreshWebSession: async () => {}, send: async () => { calls++; return sent; } });
  t.after(() => manager.close());
  const [one, two] = batch(manager); manager.start(two.id, owner, image);
  t.mock.timers.tick(30 * 60 * 1000 - 1); assert.equal(manager.get(two.id, owner).state, 'queued');
  t.mock.timers.tick(1);
  for (const op of [one, two]) {
    const view = manager.get(op.id, owner); assert.equal(view.state, 'failed'); assert.equal(view.retryable, false); assert.equal(view.hasImage, false);
    assert.throws(() => manager.retry(op.id, owner, view.version), (e: any) => e.statusCode === 409);
    assert.equal(manager.cancel(op.id, owner).state, 'failed');
  }
  assert.throws(() => manager.start(one.id, owner, image), (e: any) => e.statusCode === 409);
  assert.equal(calls, 0);
  const fresh = batch(manager, ['Fresh'])[0]; manager.start(fresh.id, owner, image);
  await until(() => manager.get(fresh.id, owner).state === 'sent'); assert.equal(calls, 1);
  t.mock.timers.tick(11);
  for (const op of [one, two]) assert.throws(() => manager.start(op.id, owner, image), (e: any) => e.statusCode === 410);
  assert.equal((manager as any).batches.size, 0);
});

test('batch expiry preserves commit uncertainty, stops followers and drains precommit resources', async t => {
  for (const phase of ['commit', 'upload', 'unknown'] as const) await t.test(phase, async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    let finish = (_item: HistoryItem) => {}, reject = (_error: Error) => {}, drain = () => {}, calls = 0;
    const manager = new SendOperations({ ...config, batchMs: 100, resultMs: 10, refreshWebSession: async () => {}, send: input => {
      calls++; input.phase(phase === 'unknown' ? 'commit' : phase);
      if (phase === 'unknown') return Promise.reject(transient({ uncertain: true }));
      input.transport(new Promise<void>(resolve => { drain = resolve; }));
      return new Promise((resolve, fail) => { finish = resolve; reject = fail; });
    } }); t.after(async () => { reject(transient()); drain(); await manager.close(); });
    const [one, two] = batch(manager); manager.start(one.id, owner, image); manager.start(two.id, owner, image);
    await until(() => calls === 1);
    if (phase === 'unknown') await until(() => manager.get(one.id, owner).state === 'unknown');
    t.mock.timers.tick(100);
    assert.equal(manager.get(one.id, owner).state, phase === 'upload' ? 'failed' : 'unknown');
    assert.equal(manager.get(two.id, owner).state, 'failed'); assert.equal(manager.get(two.id, owner).retryable, false);
    if (phase === 'commit') finish(sent); else reject(transient());
    drain(); await delay(20); assert.equal(calls, 1, 'late completion cannot restart the expired batch');
    assert.equal(manager.get(two.id, owner).state, 'failed');
    if (phase === 'upload') assert.equal(manager.get(one.id, owner).state, 'failed', 'aborted worker must not turn expiry into a passable cancellation');
    t.mock.timers.tick(11);
    assert.throws(() => manager.get(two.id, owner), (e: any) => e.statusCode === 410);
  });
});

test('shutdown cleans expired IDs before cancelling retained batch members', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const manager = new SendOperations({ ...config, preparedMs: 10, refreshWebSession: async () => {}, send: async () => sent });
  t.after(() => manager.close());
  manager.prepare(owner, peer, 'Expired single', () => true); batch(manager);
  t.mock.timers.tick(11);
  await manager.close();
  assert.equal((manager as any).operations.size, 0); assert.equal((manager as any).batches.size, 0);
});
