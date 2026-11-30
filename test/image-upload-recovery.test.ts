import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { fork, type ChildProcess } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

// Real auth, HTTP, manager and SQLite. Only the installed SteamCommunity SDK's
// underlying request boundary is fake; no request can reach a Steam contact.
const { createAuthStore } = require('../src/auth/store');
const { createSessionManager } = require('../src/auth/session');
const { createChatService } = require('../src/server/chat-service');
const { normalizeHistoryItem } = require('../src/storage/chat-log');
const SteamCommunity = require('steamcommunity');
const account = '76561198000000001', peer = '76561198000000002', other = '76561198000000003';
const endpoint = '/api/send-operations', uploadPath = endpoint + '/upload';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const operationId = () => randomBytes(16).toString('hex');
type Reply = (error: unknown, response?: unknown, body?: unknown) => void;
const success = (phase: string, reply: Reply) => reply(null, { statusCode: 200, headers: {} }, phase === 'begin'
  ? { success: 1, hmac: 'fixture', timestamp: 1, result: { ugcid: '1', url_host: 'upload.invalid', url_path: '/image', request_headers: [], use_https: true } }
  : phase === 'commit' ? { success: 1, result: { success: 1, details: { url: 'https://images.steamusercontent.com/recovery.png' } } } : '');
async function until(check: () => boolean | Promise<boolean>, label = 'condition', timeout = 6000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await check()) return; await delay(10); }
  assert.fail(`Timed out waiting for ${label}`);
}
type Options = { dir?: string; explicitPath?: boolean; corrupt?: boolean; operationOptions?: object;
  hook?: (phase: string, reply: Reply) => boolean };
async function fixture(t: Pick<TestContext, 'after'>, options: Options = {}) {
  const dir = options.dir || await mkdtemp(join(tmpdir(), 'image-upload-recovery-'));
  const intentPath = join(dir, options.explicitPath ? 'explicit-intents.sqlite' : 'image-send-intents.sqlite');
  if (options.corrupt) await writeFile(intentPath, 'not a SQLite database');
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const admin = auth.getUserByUsername('admin') || auth.createInitialAdmin({ username: 'admin', password: 'password123' });
  const user = auth.getUserByUsername('writer') || auth.createUser({ username: 'writer', password: 'password123', role: 'user' }, admin.id);
  const active = auth.upsertSteamAccount({ steamId: account, setActive: true });
  const second = auth.upsertSteamAccount({ steamId: other });
  const grant = (level = 'full', scope = 'all', peers: string[] = []) => auth.replaceUserSteamGrants(user.id,
    [{ steamAccountId: active.id, level, scope, peers, expiresAt: null }], admin.id);
  grant();
  const sessions = createSessionManager({ store: auth });
  const cookie = sessions.createSetCookie(user).split(';')[0], adminCookie = sessions.createSetCookie(admin).split(';')[0];
  const community = new SteamCommunity(); community.getSessionID = () => 'fixture';
  const calls: string[] = [], saved: any[] = [], pending = new Set<Reply>();
  community.request = (request: { uri: string }, callback: Reply) => {
    const phase = request.uri.includes('beginfileupload') ? 'begin' : request.uri.includes('commitfileupload') ? 'commit' : 'upload';
    const reply: Reply = (...args) => { if (pending.delete(reply)) callback(...args); };
    calls.push(phase); pending.add(reply);
    if (!options.hook?.(phase, reply)) success(phase, reply);
  };
  let service: any, base = '', online = true;
  const start = async () => {
    service = createChatService({ authStore: auth, sessionManager: sessions, steamCommunity: community,
      imageEmoteDir: join(dir, 'emotes'), ...(options.explicitPath ? { imageSendIntentPath: intentPath } : {}),
      chatConfig: { host: '127.0.0.1', port: 0, wsHeartbeatMs: 0 },
      getSelfName: async () => 'Fixture self',
      steamLoginService: { getStatus: () => ({ status: online ? 'online' : 'reconnecting', steamId: auth.getActiveSteamAccount(false)?.steamId }), ensureOnline() {} },
      sendOperationOptions: { tickMs: 3, windowMs: 3000, delaysMs: [10], random: () => 0.5, ...options.operationOptions },
      historyStorage: { canSend: () => true, append(item: any) { const result = { ...normalizeHistoryItem(item), eventId: `image-event-${saved.length}` }; saved.push(result); return result; },
        onMessage: () => () => {}, onStatus: () => () => {}, onDurable: () => () => {} },
      logger: { info() {}, warn() {}, error() {} } });
    service.start(); await once(service.server, 'listening'); base = `http://127.0.0.1:${service.server.address().port}`;
  };
  const drain = () => { for (const reply of pending) reply(new Error('Fixture disconnect')); };
  t.after(async () => { drain(); await service?.stop(); auth.close(); if (!options.dir) await rm(dir, { recursive: true, force: true }); });
  await start();
  const request = (path: string, body?: unknown, session = cookie) => fetch(base + path, {
    headers: { ...(session ? { Cookie: session } : {}), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000) });
  const body = (id: string, extra: object = {}) => ({ operationId: id, kind: 'image', id: peer, steamAccountId: account,
    name: 'original.png', img: png.toString('base64'), ...extra });
  const upload = (id: string, extra: object = {}, session = cookie) => request(uploadPath, body(id, extra), session);
  const status = async (id: string) => { const response = await request(`${endpoint}/${id}`); assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') || '', /no-store/); return response.json(); };
  const waitState = async (id: string, state: string) => { await until(async () => (await status(id)).state === state, state); return status(id); };
  const receiptPath = (id: string) => join(dir, 'send-receipts-v1', id.slice(0, 2), `${id}.json`);
  const waitReceipt = (id: string) => until(async () => { try { return JSON.parse(await readFile(receiptPath(id), 'utf8')).operation.state === 'sent'; } catch { return false; } }, 'durable success receipt');
  return { dir, intentPath, auth, admin, user, active, second, sessions, cookie, adminCookie, grant, calls, saved,
    request, body, upload, status, waitState, waitReceipt, receiptPath, get base() { return base; },
    restart: async () => { drain(); await service.stop(); await start(); }, setOnline: (value: boolean) => { online = value; } };
}

// Observe the connection actually used by the ledger, including lazy opens.
// Query it directly because an exclusive WAL intentionally rejects other readers.
function observeLedger(t: TestContext, filename: string) {
  let connection: DatabaseSync | undefined;
  const prepare = DatabaseSync.prototype.prepare, exec = DatabaseSync.prototype.exec;
  t.mock.method(DatabaseSync.prototype, 'prepare', function(this: DatabaseSync, sql: string) {
    if (this.location('main') === filename) connection = this;
    return prepare.call(this, sql);
  });
  t.mock.method(DatabaseSync.prototype, 'exec', function(this: DatabaseSync, sql: string) {
    if (this.location('main') === filename) connection = this;
    return exec.call(this, sql);
  });
  return () => { assert.ok(connection, 'the real intent SQLite connection was used'); return connection; };
}
function rows(db: DatabaseSync, id: string) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().flatMap(table =>
    db.prepare(`SELECT * FROM "${String(table.name).replace(/"/g, '""')}"`).all()).filter(row => Object.values(row).includes(id));
}
function readonlyUnknown(view: any) {
  assert.deepEqual({ recovered: view.recovered, state: view.state, hasImage: view.hasImage, retryable: view.retryable, version: view.version },
    { recovered: true, state: 'unknown', hasImage: false, retryable: false, version: 1 });
}

function registerTests() {
test('imageUploadRecovery capability is advertised before authentication', async t => {
  const f = await fixture(t), config = await (await f.request('/api/config')).json();
  assert.equal(config.imageUploadRecovery, true); assert.equal(config.imageOperationUpload, true);
  assert.deepEqual((await (await f.request('/api/auth/me', undefined, '')).json()).config, config);
});

test('only an authoritative absent intent returns structured 410 safeToUpload', async t => {
  const f = await fixture(t), id = operationId();
  const response = await f.request(`${endpoint}/${id}`); assert.equal(response.status, 410);
  assert.match(response.headers.get('cache-control') || '', /no-store/);
  const missing = await response.json(); assert.equal(missing.code, 'image_operation_missing'); assert.equal(missing.safeToUpload, true);
  assert.equal((await f.request(`${endpoint}/${id}`, undefined, '')).status, 401); assert.deepEqual(f.calls, []);
});

for (const entry of ['upload', 'start', 'batch'] as const) test(`${entry} commits FULL SQLite intent before queue and first SDK request`, async t => {
  let ledger!: () => DatabaseSync, id = '', checked = false, sessionId = '', batchId: string | undefined;
  const f = await fixture(t, { hook(phase) {
    if (phase === 'begin') { const db = ledger(); assert.equal(db.isTransaction, false);
      assert.equal(db.prepare('PRAGMA synchronous').get()!.synchronous, 2);
      assert.equal(db.prepare('PRAGMA locking_mode').get()!.locking_mode, 'exclusive');
      const stored = rows(db, id); assert.equal(stored.length, 1);
      const raw = JSON.stringify(stored); assert.ok(raw.includes(createHash('sha256').update(png).digest('hex')));
      assert.ok(raw.includes(createHash('sha256').update(sessionId).digest('hex')), 'session identity is hashed');
      assert.ok(!raw.includes(sessionId), 'raw session identity is never stored');
      if (batchId) assert.deepEqual([stored[0].batch_id, stored[0].batch_index, stored[0].batch_size], [batchId, 0, 1]);
      for (const value of [account, peer, 'original.png']) assert.ok(raw.includes(value), `intent binds ${value}`);
      assert.doesNotMatch(raw, /iVBORw0KGgo|fixture/); checked = true; }
    return false;
  } });
  ledger = observeLedger(t, f.intentPath);
  sessionId = f.sessions.getSession({ headers: { cookie: f.cookie } }).sessionId;
  if (entry === 'upload') id = operationId();
  else if (entry === 'start') id = (await (await f.request(endpoint, { kind: 'image', id: peer, name: 'original.png', steamAccountId: account })).json()).id;
  else {
    const config = await (await f.request('/api/config')).json();
    const response = await f.request(endpoint + '/batch', { kind: 'image', id: peer, names: ['original.png'], steamAccountId: account, instanceId: config.imageBatchEpoch });
    assert.equal(response.status, 201); const batch = await response.json(); id = batch.operations[0].id; batchId = batch.batchId;
  }
  const response = entry === 'upload' ? await f.upload(id) : await f.request(`${endpoint}/${id}/start`, { img: png.toString('base64') });
  assert.equal(response.status, 202);
  // The durable barrier must already exist when the HTTP admission returns.
  assert.equal(rows(ledger(), id).length, 1); await f.waitState(id, 'sent'); assert.equal(checked, true);
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']); assert.equal(f.saved.length, 1);
  assert.match((await readFile(f.intentPath)).subarray(0, 16).toString(), /^SQLite format 3/);
});

test('eight concurrent same-ID uploads execute the installed SDK exactly once', async t => {
  const f = await fixture(t), id = operationId();
  const responses = await Promise.all(Array.from({ length: 8 }, () => f.upload(id)));
  for (const response of responses) { assert.equal(response.status, 202); assert.equal((await response.json()).id, id); }
  await f.waitState(id, 'sent'); assert.equal((await f.upload(id)).status, 202);
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']); assert.equal(f.saved.length, 1);
});

test('concurrent different bytes sharing an ID have one winner and one binding conflict', async t => {
  const f = await fixture(t), id = operationId();
  const responses = await Promise.all([f.upload(id), f.upload(id, { img: Buffer.concat([png, Buffer.from('different')]).toString('base64') })]);
  assert.deepEqual(responses.map(response => response.status).sort(), [202, 409]); await f.waitState(id, 'sent');
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

for (const restart of [false, true]) test(`intent binding rejects changed image/peer/name/account/previous/session (${restart ? 'restart' : 'live'})`, async t => {
  const f = await fixture(t, { hook(phase, reply) { if (phase !== 'commit') return false;
    reply(null, { statusCode: 200, headers: {} }, { success: 16 }); return true; } });
  const id = operationId(); assert.equal((await f.upload(id)).status, 202); await f.waitState(id, 'unknown');
  if (restart) { await f.restart(); readonlyUnknown(await f.status(id)); }
  for (const extra of [{ img: Buffer.concat([png, Buffer.from('changed')]).toString('base64') }, { id: other },
    { name: 'renamed.png' }, { steamAccountId: other }, { previousOperationId: operationId() }]) {
    assert.equal((await f.upload(id, extra)).status, 409, JSON.stringify(extra));
  }
  for (const cookie of [f.adminCookie, f.sessions.createSetCookie(f.user).split(';')[0]]) {
    assert.equal((await f.upload(id, {}, cookie)).status, 403); assert.equal((await f.request(`${endpoint}/${id}`, undefined, cookie)).status, 403);
  }
  assert.equal((await f.upload(id)).status, 202); assert.equal((await f.status(id)).state, 'unknown');
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
  f.auth.setActiveSteamAccount(f.second.id);
  assert.equal((await f.upload(id, { steamAccountId: other }, f.adminCookie)).status, 403);
});

test('recovered intent still checks current full/account/peer grants and session revocation', async t => {
  const f = await fixture(t, { hook(phase, reply) { if (phase !== 'commit') return false; reply(new Error('lost commit reply')); return true; } });
  const id = operationId(); await f.upload(id); await f.waitState(id, 'unknown'); await f.restart();
  for (const revoke of [() => f.grant('chat'), () => f.grant('full', 'some', [other]), () => f.auth.replaceUserSteamGrants(f.user.id, [], f.admin.id)]) {
    revoke(); assert.equal((await f.request(`${endpoint}/${id}`)).status, 403); assert.equal((await f.upload(id)).status, 403); f.grant();
  }
  f.auth.revokeSession(f.sessions.getSession({ headers: { cookie: f.cookie } }).sessionId);
  assert.equal((await f.request(`${endpoint}/${id}`)).status, 401); assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

for (const outcome of ['unknown', 'failed'] as const) test(`${outcome} intent survives GC, old IDs never reopen or retry`, async t => {
  const f = await fixture(t, { operationOptions: { maxAttempts: 1, imageMs: 15, resultMs: 15 }, hook(phase, reply) {
    if (phase !== (outcome === 'unknown' ? 'commit' : 'begin')) return false;
    reply(null, { statusCode: 200, headers: {} }, { success: 16 }); return true;
  } });
  const id = operationId(); await f.upload(id); await f.waitState(id, outcome);
  await until(async () => (await f.status(id)).recovered === true, 'live GC to durable intent');
  const recovered = await f.status(id); readonlyUnknown(recovered);
  assert.equal((await f.upload(id)).status, 202);
  for (const action of ['start', 'retry', 'expedite']) assert.notEqual((await f.request(`${endpoint}/${id}/${action}`, { img: png.toString('base64'), expectedVersion: 1 })).status, 202);
  const count = f.calls.length; await f.restart(); readonlyUnknown(await f.status(id));
  assert.equal((await f.upload(id)).status, 202); await delay(30); assert.equal(f.calls.length, count);
});

test('success receipt wins over readonly intent after GC and restart, with no second SDK commit', async t => {
  const f = await fixture(t, { explicitPath: true, operationOptions: { resultMs: 20 } }), id = operationId();
  await f.upload(id); const sent = await f.waitState(id, 'sent'); await f.waitReceipt(id);
  await until(async () => (await f.status(id)).recovered === true, 'successful live GC');
  for (let n = 0; n < 2; n++) {
    await f.restart(); const recovered = await f.status(id);
    assert.equal(recovered.state, 'sent'); assert.equal(recovered.recovered, true); assert.deepEqual(recovered.item, sent.item);
    const duplicate = await f.upload(id); assert.equal(duplicate.status, 202); assert.equal((await duplicate.json()).state, 'sent');
  }
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

test('corrupt intent SQLite returns 503 on GET/upload and never calls the SDK', async t => {
  const f = await fixture(t, { corrupt: true }), id = operationId();
  for (const response of [await f.request(`${endpoint}/${id}`), await f.upload(id)]) {
    assert.equal(response.status, 503); assert.notEqual((await response.json()).safeToUpload, true);
  }
  assert.deepEqual(f.calls, []);
});

test('real SQLite query_only registration failure prevents queue/SDK, then same prepared ID can recover', async t => {
  const f = await fixture(t), ledger = observeLedger(t, f.intentPath), id = operationId();
  await f.request(`${endpoint}/${id}`); const db = ledger(); db.exec('PRAGMA query_only=ON');
  try { assert.equal((await f.upload(id)).status, 503); assert.deepEqual(f.calls, []); assert.equal(rows(db, id).length, 0); }
  finally { db.exec('PRAGMA query_only=OFF'); }
  assert.equal((await f.upload(id)).status, 202); await f.waitState(id, 'sent'); assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

test('SQLite COMMIT failure rolls back intent and never reaches queue/SDK', async t => {
  const f = await fixture(t), ledger = observeLedger(t, f.intentPath), id = operationId();
  await f.request(`${endpoint}/${id}`); const db = ledger(), exec = DatabaseSync.prototype.exec; let rejected = false;
  t.mock.method(DatabaseSync.prototype, 'exec', function(this: DatabaseSync, sql: string) {
    if (this === db && /^COMMIT\s*;?$/i.test(sql.trim()) && !rejected) { rejected = true; throw Object.assign(new Error('fixture fsync failure'), { code: 'SQLITE_IOERR_FSYNC' }); }
    return exec.call(this, sql);
  });
  assert.equal((await f.upload(id)).status, 503); assert.equal(rejected, true); assert.equal(rows(db, id).length, 0); assert.deepEqual(f.calls, []);
  await f.restart(); const response = await f.request(`${endpoint}/${id}`); assert.equal(response.status, 410); assert.equal((await response.json()).safeToUpload, true);
});

test('SQLite post-COMMIT acknowledgement loss leaves a readonly intent, not an execution permit', async t => {
  const f = await fixture(t), ledger = observeLedger(t, f.intentPath), id = operationId();
  await f.request(`${endpoint}/${id}`); const db = ledger(), exec = DatabaseSync.prototype.exec; let lost = false;
  t.mock.method(DatabaseSync.prototype, 'exec', function(this: DatabaseSync, sql: string) {
    const result = exec.call(this, sql);
    if (this === db && /^COMMIT\s*;?$/i.test(sql.trim()) && !lost) { lost = true; throw Object.assign(new Error('fixture lost commit acknowledgement'), { code: 'SQLITE_IOERR_FSYNC' }); }
    return result;
  });
  assert.equal((await f.upload(id)).status, 503); assert.equal(lost, true); assert.equal(rows(db, id).length, 1); assert.deepEqual(f.calls, []);
  await f.restart(); readonlyUnknown(await f.status(id)); assert.equal((await f.upload(id)).status, 202); await delay(30); assert.deepEqual(f.calls, []);
});

test('real intent read failure is 503 rather than structured missing or SDK replay', async t => {
  const f = await fixture(t), ledger = observeLedger(t, f.intentPath), id = operationId();
  await f.request(`${endpoint}/${id}`); const db = ledger();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  assert.ok(tables.length); for (const table of tables) db.exec(`DROP TABLE "${String(table.name).replace(/"/g, '""')}"`);
  const response = await f.request(`${endpoint}/${id}`); assert.equal(response.status, 503); assert.notEqual((await response.json()).safeToUpload, true);
  assert.equal((await f.upload(id)).status, 503); assert.deepEqual(f.calls, []);
});

test('success receipt read failure takes precedence over intent unknown', async t => {
  const f = await fixture(t), id = operationId(); await f.upload(id); await f.waitState(id, 'sent'); await f.waitReceipt(id);
  await f.restart(); await writeFile(f.receiptPath(id), '{broken');
  assert.equal((await f.request(`${endpoint}/${id}`)).status, 503); assert.equal((await f.upload(id)).status, 503);
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

test('valid success receipt takes precedence even when the intent ledger cannot be read', async t => {
  const f = await fixture(t), id = operationId(); await f.upload(id); await f.waitState(id, 'sent'); await f.waitReceipt(id);
  await f.restart(); const ledger = observeLedger(t, f.intentPath);
  await f.request(`${endpoint}/${operationId()}`); ledger().exec('DROP TABLE image_send_intents');
  const recovered = await f.status(id); assert.equal(recovered.state, 'sent'); assert.equal(recovered.recovered, true);
  const response = await f.upload(id); assert.equal(response.status, 202); assert.equal((await response.json()).state, 'sent');
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

test('receipt write failure pins acknowledged sent through GC; restart retains only readonly intent', async t => {
  let commit!: Reply;
  const f = await fixture(t, { operationOptions: { resultMs: 15 }, hook(phase, reply) {
    if (phase !== 'commit') return false; commit = reply; return true;
  } }), id = operationId();
  await f.upload(id); await until(() => Boolean(commit), 'pending SDK commit');
  const blocked = join(f.dir, 'send-receipts-v1'); await writeFile(blocked, 'not a directory');
  success('commit', commit); await f.waitState(id, 'sent');
  // Repair storage only after the failed receipt write has completed. This
  // makes a later downgrade prove GC lost live success, not a GET I/O error.
  await rm(blocked); await delay(70);
  const live = await f.status(id); assert.equal(live.state, 'sent'); assert.notEqual(live.recovered, true);
  assert.equal((await f.upload(id)).status, 202); assert.equal((await f.status(id)).state, 'sent');
  await f.restart(); readonlyUnknown(await f.status(id));
  assert.equal((await f.upload(id)).status, 202); await delay(30); assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

test('replacement intent permanently binds previousOperationId as well as original bytes', async t => {
  const f = await fixture(t, { hook(phase, reply) { if (phase !== 'commit') return false;
    reply(null, { statusCode: 200, headers: {} }, { success: 16 }); return true; } });
  const parent = operationId(), id = operationId(), ledger = observeLedger(t, f.intentPath);
  await f.upload(parent); await f.waitState(parent, 'unknown');
  assert.equal((await f.upload(id, { previousOperationId: parent })).status, 202); await f.waitState(id, 'unknown');
  assert.equal(rows(ledger(), id)[0].previous_operation_id, parent);
  await f.restart(); const recovered = await f.status(id); readonlyUnknown(recovered); assert.equal(recovered.previousOperationId, parent);
  assert.equal((await f.upload(id)).status, 409);
  assert.equal((await f.upload(id, { previousOperationId: parent })).status, 202); assert.equal(f.calls.filter(phase => phase === 'commit').length, 2);
});

for (const received of [false, true]) test(`real 502 proxy ${received ? 'loses reply after admission' : 'drops POST before admission'} resolves with same-ID GET protocol`, async t => {
  const f = await fixture(t), id = operationId(), trace: string[] = []; let dropped = false;
  const proxy = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const drop = req.method === 'POST' && !dropped; if (drop) dropped = true;
      if (drop && !received) { trace.push('POST:not-forwarded:502'); res.writeHead(502); res.end('Bad Gateway'); return; }
      const response = await fetch(f.base + req.url, { method: req.method, headers: { Cookie: f.cookie, 'Content-Type': 'application/json' },
        ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}) });
      const bytes = Buffer.from(await response.arrayBuffer()); trace.push(`${req.method}:upstream:${response.status}`);
      res.writeHead(drop ? 502 : response.status, { 'Content-Type': drop ? 'text/plain' : 'application/json' }); res.end(drop ? 'Bad Gateway' : bytes);
    } catch (error) { res.writeHead(500); res.end(String(error)); }
  });
  t.after(() => new Promise<void>(resolve => { proxy.close(() => resolve()); proxy.closeAllConnections(); }));
  proxy.listen(0, '127.0.0.1'); await once(proxy, 'listening'); const base = `http://127.0.0.1:${(proxy.address() as any).port}`;
  const post = () => fetch(base + uploadPath, { method: 'POST', body: JSON.stringify(f.body(id)) });
  assert.equal((await post()).status, 502);
  const get = await fetch(`${base}${endpoint}/${id}`);
  if (received) assert.equal(get.status, 200);
  else { assert.equal(get.status, 410); const missing = await get.json(); assert.equal(missing.code, 'image_operation_missing'); assert.equal(missing.safeToUpload, true); assert.equal((await post()).status, 202); }
  await f.waitState(id, 'sent'); assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
  assert.deepEqual(trace.slice(0, 2), received ? ['POST:upstream:202', 'GET:upstream:200'] : ['POST:not-forwarded:502', 'GET:upstream:410']);
});

test('real proxy GET410 overtakes delayed original POST; original and replay still commit once', async t => {
  const f = await fixture(t), id = operationId(); let release!: () => void, originalPending = false, posts = 0;
  const held = new Promise<void>(resolve => { release = resolve; });
  const proxy = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
      if (req.method === 'POST' && ++posts === 1) { originalPending = true; await held; }
      const response = await fetch(f.base + req.url, { method: req.method, headers: { Cookie: f.cookie, 'Content-Type': 'application/json' },
        ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}) });
      res.writeHead(response.status, { 'Content-Type': 'application/json' }); res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { res.writeHead(500); res.end(String(error)); }
  });
  t.after(() => new Promise<void>(resolve => { release(); proxy.close(() => resolve()); proxy.closeAllConnections(); }));
  proxy.listen(0, '127.0.0.1'); await once(proxy, 'listening'); const base = `http://127.0.0.1:${(proxy.address() as any).port}`;
  const post = () => fetch(base + uploadPath, { method: 'POST', body: JSON.stringify(f.body(id)) });
  const original = post(); await until(() => originalPending, 'original held before server');
  const get = await fetch(`${base}${endpoint}/${id}`); assert.equal(get.status, 410); assert.equal((await get.json()).safeToUpload, true);
  const replay = post(); release();
  for (const response of await Promise.all([original, replay])) assert.equal(response.status, 202);
  await f.waitState(id, 'sent'); assert.equal(posts, 2); assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

for (const outcome of ['intent', 'success']) test(`SIGKILL ${outcome}: fresh process GET and duplicate upload never execute again`, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'image-recovery-kill-')), children: ChildProcess[] = [];
  t.after(async () => { for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await Promise.all(children.map(child => child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : once(child, 'exit')));
    await rm(dir, { recursive: true, force: true }); });
  const launch = (mode: string): Promise<any> => {
    const child = fork(__filename, [], { env: { ...process.env, IMAGE_RECOVERY_CHILD: mode, IMAGE_RECOVERY_DIR: dir, STEAM_CHAT_DISABLE_AUTOSTART: '1' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    children.push(child); let output = ''; child.stderr?.on('data', data => { output += data; });
    return new Promise((resolve, reject) => { const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(output || 'child startup timed out')); }, 10000);
      child.once('error', error => { clearTimeout(timer); reject(error); }); child.once('exit', code => { clearTimeout(timer); reject(new Error(`child exited ${code}: ${output}`)); });
      child.once('message', message => { clearTimeout(timer); resolve({ child, ...(message as object) }); }); });
  };
  const first = await launch(outcome), id = operationId(), body = { operationId: id, kind: 'image', id: peer, steamAccountId: account, name: 'original.png', img: png.toString('base64') };
  const request = (base: string, path: string, payload?: object) => fetch(base + path, { headers: { Cookie: first.cookie, 'Content-Type': 'application/json' },
    ...(payload ? { method: 'POST', body: JSON.stringify(payload) } : {}) });
  assert.equal((await request(first.base, uploadPath, body)).status, 202);
  await until(async () => (await (await request(first.base, '/__fixture/stats')).json())[outcome === 'success' ? 'receipt' : 'begins'] > 0);
  const exited = once(first.child, 'exit'); first.child.kill('SIGKILL'); await exited;
  const next = await launch('recover'), response = await request(next.base, `${endpoint}/${id}`); assert.equal(response.status, 200);
  const view = await response.json(); if (outcome === 'intent') readonlyUnknown(view); else { assert.equal(view.state, 'sent'); assert.equal(view.recovered, true); }
  const duplicate = await request(next.base, uploadPath, body); assert.equal(duplicate.status, 202); assert.equal((await duplicate.json()).state, view.state);
  await delay(30); assert.equal((await (await request(next.base, '/__fixture/stats')).json()).begins, 0);
});
}

async function crashChild() {
  const mode = process.env.IMAGE_RECOVERY_CHILD;
  const f = await fixture({ after() {} } as Pick<TestContext, 'after'>, { dir: process.env.IMAGE_RECOVERY_DIR,
    hook(phase) { return mode !== 'success' && phase === 'begin'; } });
  const observer = createServer(async (req, res) => {
    try {
      if (req.url === '/__fixture/stats') { let receipt = 0;
        for (const item of f.saved) { // The ID is in the receipt tree, not the history row.
          if (item) receipt = 1;
        }
        // Wait for the actual durable publication, not merely the SDK callback.
        if (receipt) { const { readdir } = await import('node:fs/promises');
          try { const shards = await readdir(join(f.dir, 'send-receipts-v1')); receipt = 0;
            for (const shard of shards) receipt += (await readdir(join(f.dir, 'send-receipts-v1', shard))).filter(name => /^[a-f0-9]{32}\.json$/.test(name)).length;
          } catch { receipt = 0; } }
        res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ begins: f.calls.filter(phase => phase === 'begin').length, receipt })); return;
      }
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const response = await fetch(f.base + req.url, { method: req.method, headers: { Cookie: req.headers.cookie || '', 'Content-Type': 'application/json' },
        ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}) });
      res.writeHead(response.status, { 'Content-Type': 'application/json' }); res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { res.writeHead(500); res.end(String(error)); }
  });
  observer.listen(0, '127.0.0.1'); await once(observer, 'listening'); process.send!({ base: `http://127.0.0.1:${(observer.address() as any).port}`, cookie: f.cookie });
}
if (process.env.IMAGE_RECOVERY_CHILD) crashChild().catch(error => { console.error(error); process.exit(1); });
else registerTests();
