import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SendReceipts } from '../src/server/send-receipts';
import type { SendOperationView } from '../src/server/send-operations';

const owner = { userId: 1, sessionId: 'private-raw-session', account: '76561198000000001' };
const peer = '76561198000000002';
const id = '12'.repeat(16);
const previous = '34'.repeat(16);
const image = Buffer.from('private-original-image-bytes');
const digest = createHash('sha256').update(image).digest('hex');
const status = (expected: number) => (error: any) => error?.statusCode === expected;
const noLoad = async (): Promise<Buffer> => assert.fail('Must not load image bytes');
function operation(extra: Partial<SendOperationView> = {}): SendOperationView {
  return { id, peerId: peer, name: 'photo.png', steamAccountId: owner.account, state: 'sent', version: 9,
    phase: 'commit', attempts: 1, totalAttempts: 2, maxAttempts: 6, nextRetryAt: 0, deadline: 2000,
    createdAt: 1000, expiresAt: 3000, retryable: false, hasImage: true, cooldownUntil: 0,
    item: { eventId: 'record-X', id: peer, steamAccountId: owner.account, type: 'image', echo: true,
      message: 'https://images.example.test/original.png', name: 'Sender', date: '2026-01-01', ordinal: 0,
      sentAt: '2026-01-01T00:00:00.000Z', steamMetadata: false }, ...extra };
}
async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'send-receipts-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'receipts');
  const filename = path.join(root, id.slice(0, 2), `${id}.json`);
  const store = new SendReceipts(root);
  return { parent, root, filename, store, shard: path.dirname(filename) };
}
async function disk(filename: string) { return JSON.parse(await fs.readFile(filename, 'utf8')); }

test('a new instance recovers an exact sent acknowledgement after expiry without persisting secrets', async t => {
  const f = await fixture(t);
  const view = operation();
  Object.assign(view, { error: 'private-raw-error', sessionId: owner.sessionId, cookie: 'private-cookie', buffer: image,
    unrecognized: { secret: 'private-unknown' }, recovered: true, waitingForOperationId: previous });
  Object.assign(view.item!, { error: 'private-item-error', persistence: { jsonl: 'private-diagnostic', rocksdb: 'private-error' },
    cookie: 'private-item-cookie', buffer: image, unknown: 'private-item-unknown' });
  await f.store.save(owner, view, digest);
  const bytes = await fs.readFile(f.filename, 'utf8');
  for (const secret of ['private-', '"buffer"', '"cookie"', '"error"', '"sessionId"', '"persistence"', '"recovered"', 'waitingForOperationId']) {
    assert.ok(!bytes.includes(secret), `Must not persist ${secret}`);
  }
  const record = await disk(f.filename);
  assert.equal(record.owner.sessionHash, createHash('sha256').update(owner.sessionId).digest('hex'));
  assert.equal(record.digest, digest);
  const recovered = await new SendReceipts(f.root).get(id, owner);
  assert.deepEqual(recovered, { ...operation(), hasImage: false, recovered: true });
  recovered!.item!.message = 'modified returned view';
  assert.equal((await f.store.get(id, owner))!.item!.message, operation().item!.message);
  for (const directory of [f.root, f.shard]) assert.equal((await fs.stat(directory)).mode & 0o777, 0o700);
  assert.equal((await fs.stat(f.filename)).mode & 0o777, 0o600);
  assert.deepEqual(await fs.readdir(f.root), [id.slice(0, 2)]);
  assert.deepEqual(await fs.readdir(f.shard), [`${id}.json`]);
});

test('a child process saves, exits, and a new reader recovers without in-memory state', async t => {
  const f = await fixture(t);
  const script = `const { SendReceipts } = require(process.argv[1]);
    const input = JSON.parse(process.argv[3]);
    new SendReceipts(process.argv[2]).save(input.owner, input.operation, input.digest)
      .catch(error => { console.error(error); process.exitCode = 1; });`;
  await promisify(execFile)(process.execPath, ['-e', script, require.resolve('../src/server/send-receipts'), f.root,
    JSON.stringify({ owner, operation: operation(), digest })]);
  assert.deepEqual(await new SendReceipts(f.root).get(id, owner), { ...operation(), hasImage: false, recovered: true });
});

test('user, original session and Steam account each isolate get, save and upload matching', async t => {
  const f = await fixture(t);
  await f.store.save(owner, operation(), digest);
  const original = await fs.readFile(f.filename);
  for (const other of [{ ...owner, userId: 2 }, { ...owner, sessionId: 'another-session' },
    { ...owner, account: '76561198000000003' }]) {
    await assert.rejects(f.store.get(id, other), status(403));
    await assert.rejects(f.store.matchUpload(id, other, { peerId: peer, name: 'photo.png' }, noLoad), status(403));
    await assert.rejects(f.store.save(other, operation({ steamAccountId: other.account,
      item: { ...operation().item!, steamAccountId: other.account } }), digest), status(403));
  }
  for (const other of [{ ...owner, userId: 0 }, { ...owner, sessionId: '' }, { ...owner, account: 'different-account' }]) {
    await assert.rejects(f.store.get(id, other), status(403));
  }
  assert.deepEqual(await fs.readFile(f.filename), original);
});

test('missing credentials never load bytes; malformed operation IDs cannot address paths', async t => {
  const f = await fixture(t);
  assert.equal(await f.store.get(id, owner), undefined);
  assert.equal(await f.store.matchUpload(id, owner, { peerId: peer, name: 'photo.png' }, noLoad), undefined);
  await assert.rejects(fs.stat(f.root), { code: 'ENOENT' });
  await f.store.save(owner, operation(), digest);
  const absent = 'ab'.repeat(16);
  assert.equal(await f.store.get(absent, owner), undefined);
  for (const invalid of ['../outside', '/tmp/outside', 'a'.repeat(31), 'a'.repeat(33), 'A'.repeat(32), `${id}/../x`, '']) {
    await assert.rejects(f.store.get(invalid, owner), status(400));
    await assert.rejects(f.store.matchUpload(invalid, owner, { peerId: peer, name: 'photo.png' }, noLoad), status(400));
    await assert.rejects(f.store.save(owner, operation({ id: invalid }), digest), status(400));
  }
});

test('an absent optional event ID is accepted; nonempty fixture event IDs are preserved exactly', async t => {
  const f = await fixture(t);
  const view = operation(); delete view.item!.eventId;
  await f.store.save(owner, view, digest);
  assert.equal((await f.store.get(id, owner))!.item!.eventId, undefined);
});

test('save accepts only a bounded, valid image success acknowledgement', async t => {
  const f = await fixture(t);
  const invalid: SendOperationView[] = [
    operation({ state: 'unknown' }), operation({ steamAccountId: peer }), operation({ version: NaN }),
    operation({ previousOperationId: '../escape' }), operation({ name: 'x'.repeat(241) }),
    operation({ batchId: previous }), operation({ batchIndex: 0, batchSize: 2 }),
    operation({ batchId: previous, batchIndex: 2, batchSize: 2 }),
    ...[{ echo: false }, { id: owner.account }, { steamAccountId: peer }, { type: 'text' }, { message: '' },
      { message: '   ' }, { message: 'x'.repeat(48 * 1024 + 1) }, { eventId: '' }, { eventId: 123 },
      { ordinal: -1 }, { date: null }].map(patch => operation({ item: { ...operation().item!, ...patch } as any })),
    operation({ item: { ...operation().item!, message: '图'.repeat(24 * 1024) } })
  ];
  for (const view of invalid) await assert.rejects(f.store.save(owner, view, digest), status(400));
  for (const invalidDigest of ['', 'a'.repeat(63), 'A'.repeat(64), 'z'.repeat(64)]) {
    await assert.rejects(f.store.save(owner, operation(), invalidDigest), status(400));
  }
  await assert.rejects(fs.stat(f.root), { code: 'ENOENT' });
});

test('malformed JSON, oversized records and every invalid stored binding fail closed', async t => {
  const f = await fixture(t);
  await f.store.save(owner, operation(), digest);
  const valid = await disk(f.filename);
  const mutations: Array<(record: any) => void> = [
    r => { r.version = 2; }, r => { r.owner.sessionHash = 'raw-session'; }, r => { delete r.owner.userId; },
    r => { r.digest = 'invalid'; }, r => { r.operation.id = previous; }, r => { r.operation.state = 'unknown'; },
    r => { r.operation.item.echo = false; }, r => { r.operation.item.id = owner.account; },
    r => { r.operation.item.steamAccountId = peer; }, r => { r.operation.item.type = 'text'; },
    r => { r.operation.item.message = ''; }, r => { r.operation.item.eventId = ''; },
    r => { r.operation.item.eventId = 7; }, r => { r.operation.hasImage = true; },
    r => { r.operation.retryable = true; }, r => { r.operation.batchId = previous; },
    r => { r.operation.error = 'raw error'; }, r => { r.operation.item.unknown = 'unknown'; },
    r => { r.owner.sessionId = 'raw session'; }, r => { r.unknown = 'unknown'; }
  ];
  const malformed = ['', '{', 'null', '[]', ' '.repeat(64 * 1024 + 1), ...mutations.map(mutate => {
    const record = structuredClone(valid); mutate(record); return JSON.stringify(record);
  })];
  for (const bytes of malformed) {
    await fs.writeFile(f.filename, bytes);
    await assert.rejects(f.store.get(id, owner), status(503));
    await assert.rejects(f.store.matchUpload(id, owner, { peerId: peer, name: 'photo.png' }, noLoad), status(503));
    await assert.rejects(f.store.save(owner, operation(), digest), status(503));
    assert.equal(await fs.readFile(f.filename, 'utf8'), bytes, 'Never overwrite a corrupt receipt');
  }
  const validBytes = Buffer.from(JSON.stringify(valid));
  const offset = validBytes.indexOf('record-X');
  validBytes[offset] = 0xff;
  await fs.writeFile(f.filename, validBytes);
  await assert.rejects(f.store.get(id, owner), status(503), 'Invalid UTF-8 must not be silently repaired');
});

test('directories in file positions and symlinked files or shards are read errors, including dangling links', async t => {
  const f = await fixture(t);
  await fs.mkdir(f.shard, { recursive: true });
  await fs.mkdir(f.filename);
  await assert.rejects(f.store.get(id, owner), status(503));
  await fs.rmdir(f.filename);
  await fs.symlink(path.join(f.parent, 'missing-target'), f.filename);
  await assert.rejects(f.store.get(id, owner), status(503));
  await assert.rejects(f.store.save(owner, operation(), digest), status(503));
  await fs.unlink(f.filename);
  await fs.rmdir(f.shard);
  await fs.symlink(f.parent, f.shard);
  await assert.rejects(f.store.get(id, owner), status(503));
  await assert.rejects(f.store.matchUpload(id, owner, { peerId: peer, name: 'photo.png' }, noLoad), status(503));
  await fs.unlink(f.shard);
  await fs.rmdir(f.root);
  await fs.symlink(f.parent, f.root);
  await assert.rejects(f.store.get(id, owner), status(503));
  await assert.rejects(f.store.save(owner, operation(), digest), status(503));
});

test('ENOTDIR and non-ENOENT read I/O errors cannot become a receipt miss', async t => {
  const f = await fixture(t);
  await fs.writeFile(f.root, 'not a directory');
  await assert.rejects(f.store.get(id, owner), status(503));
  await fs.unlink(f.root);
  await f.store.save(owner, operation(), digest);
  const open = fs.open;
  t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
    if (args[0] === f.filename) throw Object.assign(new Error('Injected read EIO'), { code: 'EIO' });
    return open(...args);
  });
  await assert.rejects(f.store.get(id, owner), status(503));
  await assert.rejects(f.store.matchUpload(id, owner, { peerId: peer, name: 'photo.png' }, noLoad), status(503));
});

test('identical saves are idempotent and changed digest, item or stable metadata conflict without replacement', async t => {
  const f = await fixture(t);
  await f.store.save(owner, operation(), digest);
  const original = await fs.readFile(f.filename);
  const inode = (await fs.stat(f.filename)).ino;
  await f.store.save(owner, operation(), digest);
  await f.store.save(owner, (await f.store.get(id, owner))!, digest);
  assert.equal((await fs.stat(f.filename)).ino, inode);
  await assert.rejects(f.store.save(owner, operation(), 'f'.repeat(64)), status(409));
  for (const other of [operation({ name: 'other.png' }), operation({ previousOperationId: previous }),
    operation({ item: { ...operation().item!, eventId: 'record-Y' } }), operation({ version: 10 })]) {
    await assert.rejects(f.store.save(owner, other, digest), status(409));
  }
  assert.deepEqual(await fs.readFile(f.filename), original);
  assert.deepEqual(await fs.readdir(f.shard), [`${id}.json`]);
});

test('parallel publishers of identical success converge without overwriting the final file', async t => {
  const f = await fixture(t);
  await Promise.all(Array.from({ length: 12 }, () => new SendReceipts(f.root).save(owner, operation(), digest)));
  assert.equal((await f.store.get(id, owner))!.item!.eventId, 'record-X');
  assert.deepEqual(await fs.readdir(f.shard), [`${id}.json`]);
});

test('concurrent conflicting publishers have one winner and an intact immutable acknowledgement', async t => {
  const f = await fixture(t);
  const contenders = Array.from({ length: 8 }, (_, n) => operation({ item: { ...operation().item!, eventId: `record-${n}` } }));
  const results = await Promise.allSettled(contenders.map(view => new SendReceipts(f.root).save(owner, view, digest)));
  const winners = results.flatMap((result, n) => result.status === 'fulfilled' ? [n] : []);
  assert.equal(winners.length, 1);
  for (const result of results) if (result.status === 'rejected') assert.ok(status(409)(result.reason));
  assert.equal((await f.store.get(id, owner))!.item!.eventId, contenders[winners[0]].item!.eventId);
  assert.deepEqual(await fs.readdir(f.shard), [`${id}.json`]);
});

test('batch and replacement metadata survive recovery; legacy upload cannot replay any batch member', async t => {
  const f = await fixture(t);
  const views = [operation({ batchId: previous, batchIndex: 0, batchSize: 2, previousOperationId: '56'.repeat(16) }),
    operation({ id: '78'.repeat(16), batchId: previous, batchIndex: 1, batchSize: 2, replacementId: '9a'.repeat(16) })];
  for (const view of views) {
    await f.store.save(owner, view, digest);
    assert.deepEqual(await new SendReceipts(f.root).get(view.id, owner), { ...view, hasImage: false, recovered: true });
    await assert.rejects(f.store.matchUpload(view.id, owner, { peerId: peer, name: view.name,
      previousOperationId: view.previousOperationId }, noLoad), status(409));
  }
});

test('upload matching checks peer, truncated name and original operation before loading and then hashes exact bytes', async t => {
  const f = await fixture(t);
  const name = 'n'.repeat(240);
  await f.store.save(owner, operation({ name, previousOperationId: previous }), digest);
  for (const binding of [{ peerId: owner.account, name, previousOperationId: previous },
    { peerId: peer, name: 'other', previousOperationId: previous }, { peerId: peer, name },
    { peerId: peer, name, previousOperationId: id }]) {
    await assert.rejects(f.store.matchUpload(id, owner, binding, noLoad), status(409));
  }
  let loads = 0;
  const binding = { peerId: peer, name: name + 'ignored suffix', previousOperationId: previous };
  const recovered = await f.store.matchUpload(id, owner, binding, async () => { loads++; return Buffer.from(image); });
  assert.deepEqual(recovered, await f.store.get(id, owner)); assert.equal(loads, 1);
  await assert.rejects(f.store.matchUpload(id, owner, binding, async () => Buffer.from('other image')), status(409));
  const failure = new Error('Request body failed');
  await assert.rejects(f.store.matchUpload(id, owner, binding, async () => { throw failure; }), error => error === failure);
});

test('file data is really fsynced before no-clobber publication; shard, root and parent are synced on every identical save', async t => {
  const f = await fixture(t);
  const events: string[] = [];
  const open = fs.open, link = fs.link;
  t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
    const handle = await open(...args);
    const sync = handle.sync.bind(handle);
    t.mock.method(handle, 'sync', async () => { await sync(); events.push(`sync:${args[0]}`); });
    return handle;
  });
  t.mock.method(fs, 'link', async (...args: Parameters<typeof fs.link>) => {
    assert.ok(events.some(event => event.startsWith(`sync:${f.shard}${path.sep}`) && event.endsWith('.tmp')));
    await link(...args); events.push('publish');
  });
  await f.store.save(owner, operation(), digest);
  assert.deepEqual(events.slice(-4), ['publish', ...[f.shard, f.root, f.parent].map(directory => `sync:${directory}`)]);
  events.length = 0;
  await f.store.save(owner, operation(), digest);
  assert.deepEqual(events, [f.shard, f.root, f.parent].map(directory => `sync:${directory}`));
});

test('a temporary write failure propagates and removes the partial temp without creating a final receipt', async t => {
  const f = await fixture(t);
  const open = fs.open;
  t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
    const handle = await open(...args);
    if (String(args[0]).endsWith('.tmp')) {
      const write = handle.writeFile.bind(handle);
      t.mock.method(handle, 'writeFile', async () => {
        await write('partial'); throw Object.assign(new Error('Injected temporary write ENOSPC'), { code: 'ENOSPC' });
      });
    }
    return handle;
  });
  await assert.rejects(f.store.save(owner, operation(), digest), status(503));
  assert.equal(await f.store.get(id, owner), undefined);
  assert.deepEqual(await fs.readdir(f.shard), []);
});

test('an injected publication failure cleans its fsynced temp and is not retried', async t => {
  const f = await fixture(t);
  let publications = 0;
  t.mock.method(fs, 'link', async () => {
    publications++; throw Object.assign(new Error('Injected publish EACCES'), { code: 'EACCES' });
  });
  await assert.rejects(f.store.save(owner, operation(), digest), status(503));
  assert.equal(publications, 1);
  assert.equal(await f.store.get(id, owner), undefined);
  assert.deepEqual(await fs.readdir(f.shard), []);
});

test('a real filesystem directory obstruction fails without leaving final or temporary files', async t => {
  const f = await fixture(t);
  await fs.mkdir(f.root);
  await fs.writeFile(f.shard, 'directory obstruction');
  await assert.rejects(f.store.save(owner, operation(), digest), status(503));
  assert.deepEqual(await fs.readdir(f.root), [id.slice(0, 2)]);
  assert.equal(await fs.readFile(f.shard, 'utf8'), 'directory obstruction');
  await assert.rejects(fs.open(f.filename, constants.O_RDONLY), { code: 'ENOTDIR' });
});
