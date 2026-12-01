import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { fork, type ChildProcess } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';

// These tests replace only steamUser.chat, not authentication, HTTP handlers,
// the operation manager, or SQLite. Never contact a real Steam recipient.
const { createAuthStore } = require('../src/auth/store');
const { createSessionManager } = require('../src/auth/session');
const { createChatService } = require('../src/server/chat-service');
const SteamID = require('steamid');
const account = '76561198000000001', peer = '76561198000000002', other = '76561198000000003';
const endpoint = '/api/text-send-operations';
const operationId = () => randomBytes(16).toString('hex');
type Callback = (error: unknown, result?: unknown) => void;
type View = { id: string; kind: string; peerId: string; steamAccountId: string; originalText: string;
  state: string; version: number; createdAt: unknown; retryable: boolean; item?: any; error?: unknown;
  recovered?: boolean; previousOperationId?: string; replacementId?: string; code?: unknown; retryAt?: number; retryAfterMs?: number };
async function until(check: () => boolean | Promise<boolean>, message = 'condition', timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { if (await check()) return; await delay(10); }
  assert.fail(`Timed out waiting for ${message}`);
}
function ack(message = 'confirmed', ordinal = 7) {
  return { modified_message: message, server_timestamp: new Date(), ordinal };
}
type FixtureOptions = { dir?: string; storePath?: string; useDefaultStorePath?: boolean; corrupt?: boolean; operationOptions?: object;
  send?: (id: string, message: string, callback: Callback) => void;
  waiter?: () => Promise<unknown>; getSelfName?: () => Promise<string>; append?: (item: any) => unknown };
async function fixture(t: Pick<TestContext, 'after'>, options: FixtureOptions = {}) {
  const dir = options.dir || await mkdtemp(join(tmpdir(), 'text-operation-api-'));
  const storePath = options.storePath || join(dir, options.useDefaultStorePath ? 'text-send-operations.sqlite' : 'explicit-text-fixture.sqlite');
  await mkdir(dir, { recursive: true });
  if (options.corrupt) await writeFile(storePath, 'not a SQLite database');
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const admin = auth.getUserByUsername('admin') || auth.createInitialAdmin({ username: 'admin', password: 'password123' });
  const user = auth.getUserByUsername('writer') || auth.createUser({ username: 'writer', password: 'password123', role: 'user' }, admin.id);
  const active = auth.upsertSteamAccount({ steamId: account, setActive: true });
  const second = auth.upsertSteamAccount({ steamId: other });
  const grant = (level = 'chat', scope = 'all', peers: string[] = []) => auth.replaceUserSteamGrants(user.id,
    [{ steamAccountId: active.id, level, scope, peers, expiresAt: null }], admin.id);
  grant();
  const sessions = createSessionManager({ store: auth });
  const cookie = sessions.createSetCookie(user).split(';')[0], adminCookie = sessions.createSetCookie(admin).split(';')[0];
  const calls: Array<{ id: string; message: string; callback: Callback }> = [], saved: any[] = [], logs: unknown[][] = [];
  const pendingCallbacks = new Set<Callback>();
  let releaseWaiter!: () => void;
  const teardown = new Promise<void>(resolve => { releaseWaiter = resolve; });
  let online = true, service: any, base = '';
  const steamUser = Object.assign(new EventEmitter(), { steamID: new SteamID(account), myFriends: { [peer]: 1, [other]: 1 }, users: {},
    chat: { sendFriendMessage(id: string, message: string, callback: Callback) {
      const complete: Callback = (error, result) => { if (pendingCallbacks.delete(complete)) callback(error, result); };
      pendingCallbacks.add(complete); calls.push({ id, message, callback: complete });
      if (options.send) options.send(id, message, complete); else complete(null, ack(message));
    }, getFriendMessageHistory(_id: string, _options: unknown, callback: Callback) { callback(null, { messages: [] }); } } });
  const start = async (overrides: object = {}) => {
    service = createChatService({ authStore: auth, sessionManager: sessions, steamUser,
      textSendStorePath: options.useDefaultStorePath ? undefined : storePath,
      imageEmoteDir: join(dir, 'emotes'), inventoryCacheDir: join(dir, 'inventory'),
      config: { host: '127.0.0.1', port: 0, wsHeartbeatMs: 0 },
      waitForLogin: options.waiter ? () => Promise.race([options.waiter!(), teardown]) : undefined,
      getSelfName: options.getSelfName || (async () => 'Fixture self'),
      textSendOperationOptions: { tickMs: 3, windowMs: 3000, resultMs: 60_000, ...options.operationOptions },
      steamLoginService: { getStatus: () => ({ status: online ? 'online' : 'reconnecting', steamId: auth.getActiveSteamAccount(false)?.steamId }), ensureOnline() {} },
      historyStorage: { canSend: () => true, append(item: any) {
        if (options.append) return options.append(item);
        const result = { ...item, eventId: `text-event-${saved.length}` }; saved.push(result); return result;
      }, onMessage: () => () => {}, onStatus: () => () => {}, onDurable: () => () => {} },
      logger: { info(...args: unknown[]) { logs.push(args); }, warn(...args: unknown[]) { logs.push(args); }, error(...args: unknown[]) { logs.push(args); } }, ...overrides });
    service.start(); await once(service.server, 'listening');
    base = `http://127.0.0.1:${service.server.address().port}`;
  };
  t.after(async () => {
    releaseWaiter(); for (const callback of pendingCallbacks) callback(new Error('Fixture teardown'));
    await service?.stop(); auth.close(); if (!options.dir) await rm(dir, { recursive: true, force: true });
  });
  await start();
  const request = (path: string, body?: unknown, session = cookie) => fetch(base + path, { headers: {
    ...(session ? { Cookie: session } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000) });
  const body = (id = operationId(), extra: object = {}) => ({ operationId: id, id: peer, msg: 'private original text', steamAccountId: account, ...extra });
  const submit = (id: string, extra: object = {}, session = cookie) => request(endpoint, body(id, extra), session);
  const status = async (id: string, session = cookie): Promise<View> => {
    const response = await request(`${endpoint}/${id}`, undefined, session);
    assert.equal(response.status, 200); assert.match(response.headers.get('cache-control') || '', /no-store/);
    return response.json();
  };
  const waitState = async (id: string, state: string) => { await until(async () => (await status(id)).state === state, `${id} to be ${state}`); return status(id); };
  const restart = async () => { await service.stop(); await start(); };
  return { dir, storePath, auth, admin, user, active, second, sessions, cookie, adminCookie, grant, calls, saved, logs,
    request, submit, body, status, waitState, restart, start, stop: () => service.stop(), get base() { return base; },
    setOnline(value: boolean) { online = value; }, steamUser };
}

// Observe the actual exclusive connection: another SQLite connection cannot
// read an exclusively locked WAL. No manager/store method is replaced.
function observeLedger(t: TestContext, filename: string) {
  let connection: DatabaseSync;
  const prepare = DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype, 'prepare', function(this: DatabaseSync, sql: string) {
    if (this.location('main') === filename) connection = this;
    return prepare.call(this, sql);
  });
  return () => { assert.ok(connection, 'real ledger SQLite connection was opened'); return connection; };
}
function durableRow(source: string | DatabaseSync, id: string) {
  const db = typeof source === 'string' ? new DatabaseSync(source, { readOnly: true }) : source;
  try {
    assert.equal(db.isTransaction, false, 'Steam may only run after COMMIT');
    if (typeof source !== 'string') assert.equal(db.prepare('PRAGMA synchronous').get()!.synchronous, 2, 'intent commit must use FULL');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
    return tables.some(table => db.prepare(`SELECT * FROM "${String(table.name).replace(/"/g, '""')}"`).all()
      .some(row => Object.values(row).includes(id)));
  } finally { if (typeof source === 'string') db.close(); }
}

function registerTests() {
test('capability is advertised before login and legacy text entry remains compatible', async t => {
  const f = await fixture(t);
  const configResponse = await f.request('/api/config'); assert.equal(configResponse.status, 200);
  const config = await configResponse.json();
  assert.equal(config.textSendOperations, true);
  assert.equal(config.textSendRecovery, true);
  assert.equal(config.textRateLimitRecovery, true);
  assert.deepEqual((await (await f.request('/api/auth/me', undefined, '')).json()).config, config);
  const legacy = await f.request('/message', { id: peer, msg: 'legacy body', steamAccountId: account });
  assert.equal(legacy.status, 200); assert.equal((await legacy.json()).item.message, 'legacy body');
  assert.equal(f.calls.length, 1);
});

test('pending SDK returns 202 immediately after a committed intent, with an immutable private view', async t => {
  let finish!: Callback, ledger!: () => DatabaseSync;
  const f = await fixture(t, { send(_id, _message, callback) { assert.equal(durableRow(ledger(), id), true); finish = callback; } });
  ledger = observeLedger(t, f.storePath);
  const id = operationId(), started = Date.now();
  const response = await f.submit(id);
  assert.equal(response.status, 202); assert.ok(Date.now() - started < 1000, '202 must not wait for Steam acknowledgement');
  assert.match(response.headers.get('cache-control') || '', /no-store/);
  const view: View = await response.json();
  assert.deepEqual([view.id, view.kind, view.peerId, view.steamAccountId, view.originalText], [id, 'text', peer, account, 'private original text']);
  assert.ok(['queued', 'sending'].includes(view.state)); assert.equal(typeof view.version, 'number'); assert.ok(view.createdAt);
  await until(() => Boolean(finish)); assert.equal((await f.status(id)).state, 'sending');
  finish(null, ack('canonical text'));
  assert.equal((await f.waitState(id, 'sent')).item.message, 'canonical text');
  assert.equal(f.calls.length, 1); assert.equal(f.saved.length, 1);
  assert.doesNotMatch(JSON.stringify(f.logs), /private original text|canonical text/);
});

test('production text diagnostics retain allowlisted correlation fields in the message string', async t => {
  const f = await fixture(t), id = operationId();
  const response = await fetch(f.base + endpoint, { method: 'POST', headers: {
    Cookie: f.cookie, 'Content-Type': 'application/json', 'CF-Ray': 'abc123-fixture'
  }, body: JSON.stringify(f.body(id)) });
  assert.equal(response.status, 202);
  await f.waitState(id, 'sent');
  const requestLine = f.logs.map(args => args[0]).find(value => typeof value === 'string'
    && value.startsWith('Text send request finished ') && value.includes('abc123-fixture')) as string;
  assert.ok(requestLine, 'production logger must not depend on printing a second metadata argument');
  const request = JSON.parse(requestLine.slice('Text send request finished '.length));
  assert.equal(request.operationId, id); assert.equal(request.action, 'submit'); assert.equal(request.statusCode, 202);
  assert.equal(request.completed, true); assert.equal(request.cfRay, 'abc123-fixture');
  assert.equal(typeof request.elapsedMs, 'number');
  const changeLine = f.logs.map(args => args[0]).find(value => typeof value === 'string'
    && value.startsWith('Text send operation changed ') && value.includes('"state":"sent"')) as string;
  assert.equal(JSON.parse(changeLine.slice('Text send operation changed '.length)).operationId, id);
  assert.doesNotMatch(JSON.stringify(f.logs), /private original text|password123/);
  assert.equal(f.logs.some(args => String(args[0]).includes(f.cookie)), false);
});

test('omitted textSendStorePath places an independent SQLite ledger beside imageEmoteDir', async t => {
  const f = await fixture(t, { useDefaultStorePath: true }), id = operationId();
  assert.equal((await f.submit(id)).status, 202); await f.waitState(id, 'sent');
  assert.match((await readFile(join(f.dir, 'text-send-operations.sqlite'))).subarray(0, 16).toString(), /^SQLite format 3/);
  await f.restart(); assert.equal((await f.status(id)).state, 'sent'); assert.equal(f.calls.length, 1);
});

test('concurrent duplicate IDs execute once; raw text, peer, account, parent and session bindings conflict', async t => {
  const f = await fixture(t), id = operationId();
  const responses = await Promise.all(Array.from({ length: 8 }, () => f.submit(id)));
  for (const response of responses) { assert.equal(response.status, 202); assert.equal((await response.json()).id, id); }
  await f.waitState(id, 'sent');
  for (const extra of [{ msg: 'private original text ' }, { msg: 'changed' }, { id: other }, { steamAccountId: other }, { previousOperationId: operationId() }]) {
    assert.equal((await f.submit(id, extra)).status, 409);
  }
  for (const session of [f.adminCookie, f.sessions.createSetCookie(f.user).split(';')[0]]) {
    assert.equal((await f.submit(id, {}, session)).status, 403);
    assert.equal((await f.request(`${endpoint}/${id}`, undefined, session)).status, 403);
    assert.equal((await f.request(`${endpoint}/${id}/retry`, { expectedVersion: 1 }, session)).status, 403);
  }
  assert.equal((await f.submit(id)).status, 202); assert.equal((await f.status(id)).state, 'sent'); assert.equal(f.calls.length, 1);
});

test('concurrent different bindings have one winner and one 409', async t => {
  const f = await fixture(t), id = operationId();
  const responses = await Promise.all([f.submit(id, { msg: 'one' }), f.submit(id, { msg: 'two' })]);
  assert.deepEqual(responses.map(response => response.status).sort(), [202, 409]);
  const winner = await responses.find(response => response.status === 202)!.json();
  const sent = await f.waitState(id, 'sent'); assert.equal(sent.originalText, winner.originalText);
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].message, winner.originalText);
});

test('validation rejects invalid IDs, raw body types and inactive accounts without SDK calls', async t => {
  const f = await fixture(t);
  assert.equal((await f.submit(operationId(), {}, '')).status, 401);
  for (const operationId of [null, 1, '', 'A'.repeat(32), 'g'.repeat(32), 'a'.repeat(31), 'a'.repeat(33)]) {
    assert.equal((await f.request(endpoint, f.body('a'.repeat(32), { operationId }))).status, 400);
  }
  const invalid: object[] = [{ id: '42' }, { msg: null }, { msg: 123 }, { msg: '' }, { msg: '  ' }, { steamAccountId: null }, { previousOperationId: '' }];
  for (const extra of invalid) {
    assert.equal((await f.submit(operationId(), extra)).status, 400);
  }
  assert.equal((await f.submit(operationId(), { steamAccountId: other })).status, 409); assert.equal(f.calls.length, 0);
});

test('lost POST response through a real 502 proxy is resolved with GET, without replay', async t => {
  const f = await fixture(t), id = operationId(); let posts = 0;
  const proxy = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const upstream = await fetch(f.base + req.url, { method: req.method, headers: { Cookie: f.cookie, 'Content-Type': 'application/json' },
      ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}) });
    if (req.method === 'POST') { posts++; assert.equal(upstream.status, 202); await upstream.arrayBuffer(); res.writeHead(502); res.end('Bad Gateway'); }
    else { res.writeHead(upstream.status, { 'Content-Type': 'application/json' }); res.end(Buffer.from(await upstream.arrayBuffer())); }
  });
  t.after(() => new Promise<void>(resolve => proxy.close(() => resolve()))); proxy.listen(0, '127.0.0.1'); await once(proxy, 'listening');
  const base = `http://127.0.0.1:${(proxy.address() as any).port}`;
  assert.equal((await fetch(base + endpoint, { method: 'POST', body: JSON.stringify(f.body(id)) })).status, 502);
  await f.waitState(id, 'sent'); const sent = await (await fetch(`${base}${endpoint}/${id}`)).json();
  assert.equal(sent.state, 'sent'); assert.equal(posts, 1); assert.equal(f.calls.length, 1);
});

test('corrupt SQLite fails closed with 503 on reads and writes, never invoking Steam', async t => {
  const f = await fixture(t, { corrupt: true }), id = operationId();
  assert.equal((await f.submit(id)).status, 503);
  assert.equal((await f.request(`${endpoint}/${id}`)).status, 503);
  assert.equal((await f.request(`${endpoint}/${id}/retry`, { expectedVersion: 1 })).status, 503);
  assert.equal(f.calls.length, 0);
});

test('real SQLite read-only write failure prevents intent registration and any SDK call', async t => {
  const f = await fixture(t), id = operationId();
  const ledger = observeLedger(t, f.storePath);
  // Ensure lazy initialization has completed without registering an operation.
  await f.request(`${endpoint}/${id}`);
  const db = ledger(); db.exec('PRAGMA query_only=ON');
  try { assert.equal((await f.submit(id)).status, 503); assert.equal(f.calls.length, 0); }
  finally { db.exec('PRAGMA query_only=OFF'); }
  assert.equal(durableRow(db, id), false);
});

test('intent COMMIT/fsync failure rolls back the real transaction, returns 503 and never submits to SDK', async t => {
  const f = await fixture(t), id = operationId(), ledger = observeLedger(t, f.storePath);
  await f.request(`${endpoint}/${id}`); const db = ledger();
  const exec = DatabaseSync.prototype.exec;
  let rejectedCommit = false;
  t.mock.method(DatabaseSync.prototype, 'exec', function(this: DatabaseSync, sql: string) {
    if (this === db && sql.trim().toUpperCase() === 'COMMIT' && !rejectedCommit) {
      rejectedCommit = true;
      throw Object.assign(new Error('Injected SQLite fsync failure'), { code: 'SQLITE_IOERR_FSYNC' });
    }
    return exec.call(this, sql);
  });
  assert.equal((await f.submit(id)).status, 503); assert.equal(rejectedCommit, true);
  assert.equal(durableRow(db, id), false); assert.equal(f.calls.length, 0);
  await f.restart(); assert.equal((await f.request(`${endpoint}/${id}`)).status, 410); assert.equal(f.calls.length, 0);
});

test('live ledger corruption returns 503 on GET, duplicate POST, retry and replacement without another send', async t => {
  const f = await fixture(t, { send(_id, _text, callback) { callback(new Error('SDK transport lost')); } });
  const id = operationId(), ledger = observeLedger(t, f.storePath);
  assert.equal((await f.submit(id)).status, 202); const unknown = await f.waitState(id, 'unknown');
  ledger().exec('DROP TABLE text_send_successes');
  assert.equal((await f.request(`${endpoint}/${id}`)).status, 503);
  assert.equal((await f.submit(id)).status, 503);
  assert.equal((await f.request(`${endpoint}/${id}/retry`, { expectedVersion: unknown.version })).status, 503);
  assert.equal((await f.submit(operationId(), { previousOperationId: id })).status, 503);
  assert.equal(f.calls.length, 1);
});

test('success receipt IO failure stays sent in memory and cannot trigger an SDK retry', async t => {
  let finish!: Callback;
  const f = await fixture(t, { send(_id, _text, callback) { finish = callback; } }), id = operationId();
  const ledger = observeLedger(t, f.storePath);
  assert.equal((await f.submit(id)).status, 202); await until(() => Boolean(finish));
  const db = ledger(); db.exec('PRAGMA query_only=ON');
  try { finish(null, ack()); await f.waitState(id, 'sent'); }
  finally { db.exec('PRAGMA query_only=OFF'); }
  const sent = await f.status(id); assert.equal(sent.retryable, false);
  assert.equal((await f.request(`${endpoint}/${id}/retry`, { expectedVersion: sent.version })).status, 409);
  assert.equal((await f.submit(id)).status, 202); assert.equal(f.calls.length, 1);
  await f.restart(); const recovered = await f.status(id);
  assert.equal(recovered.state, 'unknown'); assert.equal(recovered.recovered, true); assert.equal(f.calls.length, 1);
});

for (const outcome of ['intent', 'failed', 'success'] as const) test(`${outcome} restart restores a read-only receipt without executing`, async t => {
  const f = await fixture(t, { send(_id, text, callback) {
    callback(outcome === 'intent' ? new Error('SDK transport lost') : outcome === 'failed' ? Object.assign(new Error('Invalid parameter'), { eresult: 8 }) : null, ack(text));
  } }), id = operationId();
  assert.equal((await f.submit(id)).status, 202);
  await f.waitState(id, outcome === 'success' ? 'sent' : outcome === 'failed' ? 'failed' : 'unknown');
  assert.match((await readFile(f.storePath)).subarray(0, 16).toString(), /^SQLite format 3/);
  await f.restart(); const recovered = await f.status(id);
  assert.equal(recovered.state, outcome === 'success' ? 'sent' : 'unknown'); assert.equal(recovered.recovered, true); assert.equal(recovered.retryable, false);
  assert.equal((await f.submit(id)).status, 202);
  assert.equal((await f.request(`${endpoint}/${id}/retry`, { expectedVersion: recovered.version })).status, 409);
  await delay(30); assert.equal(f.calls.length, 1);
});

test('clearly not-sent failure permits one version-CAS manual retry and no automatic retry', async t => {
  let attempts = 0;
  const f = await fixture(t, { send(_id, text, callback) { callback(++attempts === 1 ? Object.assign(new Error('Rejected'), { eresult: 8 }) : null, ack(text)); } });
  const id = operationId(); assert.equal((await f.submit(id)).status, 202);
  const failed = await f.waitState(id, 'failed'); assert.equal(failed.retryable, true);
  await delay(50); assert.equal(attempts, 1);
  for (const expectedVersion of [undefined, null, '1']) assert.equal((await f.request(`${endpoint}/${id}/retry`, { expectedVersion })).status, 400);
  assert.equal((await f.request(`${endpoint}/${id}/retry`, { expectedVersion: failed.version + 100 })).status, 409);
  const replies = await Promise.all([1, 2].map(() => f.request(`${endpoint}/${id}/retry`, { expectedVersion: failed.version })));
  assert.deepEqual(replies.map(response => response.status).sort(), [202, 409]);
  const sent = await f.waitState(id, 'sent'); assert.ok(sent.version > failed.version); assert.equal(attempts, 2); assert.equal(f.saved.length, 1);
});

test('code 84 sets a shared account cooldown for new tasks, manual retry and legacy text', async t => {
  const f = await fixture(t, { send(_id, _text, callback) { callback(Object.assign(new Error('RateLimitExceeded'), { eresult: 84 })); } });
  const id = operationId(); assert.equal((await f.submit(id)).status, 202);
  const failed = await f.waitState(id, 'failed');
  assert.equal(failed.code, 'steam_rate_limited'); assert.ok(failed.retryAt! > Date.now() + 25_000); assert.ok(failed.retryAfterMs! > 0);
  const retry = await f.request(`${endpoint}/${id}/retry`, { expectedVersion: failed.version }); assert.equal(retry.status, 429);
  const legacy = await f.request('/message', { id: other, msg: 'cooldown', steamAccountId: account });
  assert.equal(legacy.status, 429); assert.equal((await legacy.json()).retryAt, failed.retryAt);
  const second = operationId(), response = await f.submit(second, { id: other });
  assert.ok([202, 429].includes(response.status));
  if (response.status === 202) { const next = await f.waitState(second, 'failed'); assert.equal(next.retryAt, failed.retryAt); }
  await delay(40); assert.equal(f.calls.length, 1);
});

test('text accepts chat grant, sticker/effect require full, and offline receipt GET remains available', async t => {
  const f = await fixture(t), id = operationId();
  f.grant('read'); assert.equal((await f.submit(id)).status, 403);
  f.grant('chat', 'some', [other]); assert.equal((await f.submit(id)).status, 403);
  f.grant('chat', 'some', [peer]); assert.equal((await f.submit(id)).status, 202); await f.waitState(id, 'sent');
  for (const msg of ['/sticker 1', ' /ROOMeffect 1', 'prefix [sticker type="1"]', '[roomeffect type="1"]']) {
    const response = await f.submit(operationId(), { msg }); assert.equal(response.status, 403); assert.equal((await response.json()).required, 'full');
  }
  f.setOnline(false); assert.equal((await f.status(id)).state, 'sent'); assert.equal((await f.submit(operationId())).status, 503);
  f.setOnline(true); f.grant('full'); assert.equal((await f.submit(operationId(), { msg: '/sticker 1' })).status, 202);
  await until(() => f.calls.length === 2); assert.equal(f.calls[1].message, '/sticker 1');
});

for (const change of ['grant', 'peer', 'account', 'session', 'permission'] as const) test(`rechecks ${change} after login await before calling SDK`, async t => {
  let release!: () => void, entered = false;
  const f = await fixture(t, { waiter: () => { entered = true; return new Promise<void>(resolve => { release = resolve; }); } });
  const id = operationId(); assert.equal((await f.submit(id)).status, 202); await until(() => entered);
  if (change === 'grant') f.auth.replaceUserSteamGrants(f.user.id, [], f.admin.id);
  if (change === 'peer') f.grant('chat', 'some', [other]);
  if (change === 'account') f.auth.setActiveSteamAccount(f.second.id);
  if (change === 'session') f.sessions.revokeUserSessions(f.user.id, f.admin.id);
  if (change === 'permission') f.auth.setPermissionOverrides(f.user.id, [{ permission: 'chat.use', effect: 'revoke' }], f.admin.id);
  release(); await delay(60); assert.equal(f.calls.length, 0);
  assert.equal((await f.request(`${endpoint}/${id}`)).status, change === 'session' ? 401 : 403);
});

for (const change of ['grant', 'peer', 'account', 'session'] as const) test(`accepted SDK success survives ${change} revocation, remains bound to original owner`, async t => {
  let finish!: Callback;
  const f = await fixture(t, { send(_id, _text, callback) { finish = callback; } }), id = operationId();
  assert.equal((await f.submit(id)).status, 202); await until(() => Boolean(finish));
  if (change === 'grant') f.auth.replaceUserSteamGrants(f.user.id, [], f.admin.id);
  if (change === 'peer') f.grant('chat', 'some', [other]);
  if (change === 'account') f.auth.setActiveSteamAccount(f.second.id);
  if (change === 'session') f.sessions.revokeUserSessions(f.user.id, f.admin.id);
  finish(null, ack('private canonical'));
  await delay(60);
  const denied = await f.request(`${endpoint}/${id}`); assert.equal(denied.status, change === 'session' ? 401 : 403);
  assert.doesNotMatch(await denied.text(), /private original text|private canonical/);
  assert.equal((await f.request(`${endpoint}/${id}`, undefined, f.adminCookie)).status, 403);
  f.grant(); f.auth.setActiveSteamAccount(f.active.id);
  // A revoked session cannot be replaced by a fresh cookie to claim its task.
  if (change === 'session') {
    const fresh = f.sessions.createSetCookie(f.user).split(';')[0];
    assert.equal((await f.request(`${endpoint}/${id}`, undefined, fresh)).status, 403);
  } else { assert.equal((await f.waitState(id, 'sent')).originalText, 'private original text'); }
  await f.restart();
  if (change !== 'session') { const recovered = await f.status(id); assert.equal(recovered.state, 'sent'); assert.equal(recovered.recovered, true); }
  assert.equal(f.calls.length, 1);
});

test('SDK acknowledgement becomes sent before metadata; history failure cannot erase it', async t => {
  let release!: (name: string) => void, historyCalls = 0;
  const f = await fixture(t, { getSelfName: () => new Promise<string>(resolve => { release = resolve; }),
    append() { historyCalls++; throw new Error('history storage failure'); } });
  const id = operationId(); assert.equal((await f.submit(id)).status, 202);
  await f.waitState(id, 'sent'); assert.equal(historyCalls, 0);
  release('Metadata after ACK'); await until(() => historyCalls === 1);
  assert.equal((await f.status(id)).state, 'sent'); assert.equal(f.calls.length, 1);
  await f.restart(); assert.equal((await f.status(id)).state, 'sent'); assert.equal(f.calls.length, 1);
});

test('GET keeps raw original separate from Steam canonical text, including after restart', async t => {
  const original = ':Khappy: https://example.test/a', canonical = '[emoticon]Khappy[/emoticon] [url=https://example.test/a]https://example.test/a[/url]';
  const f = await fixture(t, { send(_id, _text, callback) { callback(null, ack(canonical)); } }), id = operationId();
  assert.equal((await f.submit(id, { msg: original })).status, 202);
  let sent = await f.waitState(id, 'sent'); await until(async () => Boolean((await f.status(id)).item)); sent = await f.status(id);
  assert.equal(sent.originalText, original); assert.equal(sent.item.message, canonical);
  assert.equal((await f.submit(id, { msg: canonical })).status, 409);
  await f.restart(); sent = await f.status(id); assert.equal(sent.originalText, original); assert.equal(sent.item.message, canonical);
  assert.equal(f.calls.length, 1);
});

test('an empty or malformed SDK result cannot become a confirmed task receipt', async t => {
  for (const result of [undefined, {}, { ...ack(), server_timestamp: 'not a Date' }, { ...ack(), ordinal: null }]) {
    await t.test(String(result === undefined ? 'undefined' : JSON.stringify(result)), async t => {
      const f = await fixture(t, { send(_id, _text, callback) { callback(null, result); } });
      const id = operationId(); assert.equal((await f.submit(id)).status, 202);
      const unknown = await f.waitState(id, 'unknown');
      assert.equal(unknown.item, undefined); assert.equal(f.saved.length, 0);
      assert.equal((await f.submit(id)).status, 202); assert.equal(f.calls.length, 1);
      await f.restart();
      const recovered = await f.status(id);
      assert.equal(recovered.state, 'unknown'); assert.equal(recovered.recovered, true);
      assert.equal(f.calls.length, 1);
    });
  }
});

test('unknown retry is forbidden; different replacement IDs CAS one child and sent parents reject replacement', async t => {
  const f = await fixture(t, { send(_id, _text, callback) { callback(new Error('SDK transport lost')); } });
  const parent = operationId(); assert.equal((await f.submit(parent)).status, 202);
  const unknown = await f.waitState(parent, 'unknown');
  assert.equal((await f.request(`${endpoint}/${parent}/retry`, { expectedVersion: unknown.version })).status, 409);
  const ids = [operationId(), operationId()];
  const replies = await Promise.all(ids.map(id => f.submit(id, { previousOperationId: parent })));
  assert.deepEqual(replies.map(response => response.status).sort(), [202, 409]);
  const child = ids[replies.findIndex(response => response.status === 202)]; await f.waitState(child, 'unknown');
  const conflict = await replies.find(response => response.status === 409)!.json();
  assert.equal(conflict.replacementId, child, 'the losing page can query the actual winner instead of a missing ID');
  assert.equal((await f.request(`${endpoint}/${child}`)).status, 200);
  assert.equal((await f.status(parent)).replacementId, child); assert.equal((await f.status(child)).previousOperationId, parent);
  assert.equal((await f.submit(child, { previousOperationId: parent })).status, 202);
  assert.equal((await f.submit(child)).status, 409); assert.equal(f.calls.length, 2);
  await f.restart(); assert.equal((await f.status(parent)).replacementId, child);
  const recoveredConflict = await f.submit(operationId(), { previousOperationId: parent });
  assert.equal(recoveredConflict.status, 409); assert.equal((await recoveredConflict.json()).replacementId, child);
  assert.equal(f.calls.length, 2);
  const success = await fixture(t), sentParent = operationId(); await success.submit(sentParent); await success.waitState(sentParent, 'sent');
  assert.equal((await success.submit(operationId(), { previousOperationId: sentParent })).status, 409); assert.equal(success.calls.length, 1);
});

test('only one live service may execute a SQLite path; closing releases it for recovery', async t => {
  const f = await fixture(t), id = operationId(); await f.submit(id); await f.waitState(id, 'sent');
  let second: any, rejected = false, sends = 0;
  try {
    second = createChatService({ textSendStorePath: f.storePath, authStore: f.auth, sessionManager: f.sessions,
      imageEmoteDir: join(f.dir, 'other-emotes'), config: { host: '127.0.0.1', port: 0 },
      steamUser: { chat: { sendFriendMessage() { sends++; } } }, logger: { info() {}, warn() {}, error() {} } });
    second.start(); await once(second.server, 'listening');
    const response = await fetch(`http://127.0.0.1:${second.server.address().port}${endpoint}`, { method: 'POST',
      headers: { Cookie: f.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(f.body(operationId())) });
    assert.equal(response.status, 503); rejected = true;
  } catch (error) { assert.match(String(error), /lock|already|exclusive|in use|owner/i); rejected = true; }
  finally { await second?.stop(); }
  assert.equal(rejected, true); assert.equal(sends, 0); await f.restart(); assert.equal((await f.status(id)).state, 'sent');
});

for (const outcome of ['intent', 'success'] as const) test(`SIGKILL ${outcome}: fresh process accepts original cookie GET without sending`, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'text-operation-kill-')), children: ChildProcess[] = [];
  t.after(async () => { for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await Promise.all(children.map(child => child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : once(child, 'exit'))); await rm(dir, { recursive: true, force: true }); });
  const launch = async (mode: string): Promise<any> => {
    const child = fork(__filename, [], { env: { ...process.env, TEXT_OPERATION_CRASH_CHILD: mode, TEXT_OPERATION_CRASH_DIR: dir, STEAM_CHAT_DISABLE_AUTOSTART: '1' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    children.push(child); let output = ''; child.stderr?.on('data', data => { output += data; });
    return new Promise((resolve, reject) => { const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`Crash fixture startup timed out: ${output}`)); }, 10000);
      child.once('error', error => { clearTimeout(timer); reject(error); }); child.once('exit', code => { clearTimeout(timer); reject(new Error(`Crash fixture exited ${code}: ${output}`)); });
      child.once('message', message => { clearTimeout(timer); resolve({ child, ...(message as object) }); }); });
  };
  const first = await launch(outcome), id = operationId();
  const response = await fetch(first.base + endpoint, { method: 'POST', headers: { Cookie: first.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ operationId: id, id: peer, msg: 'survives kill', steamAccountId: account }) });
  assert.equal(response.status, 202);
  if (outcome === 'success') await until(async () => (await (await fetch(`${first.base}${endpoint}/${id}`, { headers: { Cookie: first.cookie } })).json()).state === 'sent');
  else await until(async () => (await (await fetch(`${first.base}${endpoint}/${id}`, { headers: { Cookie: first.cookie } })).json()).state === 'sending');
  const exited = once(first.child, 'exit'); first.child.kill('SIGKILL'); await exited;
  const next = await launch('recover');
  const get = await fetch(`${next.base}${endpoint}/${id}`, { headers: { Cookie: first.cookie } }); assert.equal(get.status, 200);
  const recovered = await get.json(); assert.equal(recovered.state, outcome === 'success' ? 'sent' : 'unknown'); assert.equal(recovered.recovered, true);
  assert.equal(recovered.originalText, 'survives kill');
  const stats = await fetch(`${next.base}/__fixture/calls`); assert.equal((await stats.json()).calls, 0);
});
}

async function crashChild() {
  const callbacks: Array<() => unknown> = [], mode = process.env.TEXT_OPERATION_CRASH_CHILD;
  const f = await fixture({ after(callback: any) { callbacks.push(callback); } } as Pick<TestContext, 'after'>, {
    dir: resolve(process.env.TEXT_OPERATION_CRASH_DIR!), send(_id, text, callback) { if (mode === 'success') callback(null, ack(text)); }
  });
  // A test-only HTTP observer outside the application records actual SDK calls.
  // The app server remains responsible for every /api request.
  const observer = createServer(async (req, res) => {
    if (req.url === '/__fixture/calls') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ calls: f.calls.length })); return; }
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const response = await fetch(f.base + req.url, { method: req.method, headers: { Cookie: req.headers.cookie || '', 'Content-Type': 'application/json' },
      ...(req.method === 'GET' ? {} : { body: Buffer.concat(chunks) }) });
    res.writeHead(response.status, { 'Content-Type': 'application/json' }); res.end(Buffer.from(await response.arrayBuffer()));
  });
  observer.listen(0, '127.0.0.1'); await once(observer, 'listening');
  process.send!({ base: `http://127.0.0.1:${(observer.address() as any).port}`, cookie: f.cookie });
}
if (process.env.TEXT_OPERATION_CRASH_CHILD) crashChild().catch(error => { console.error(error); process.exit(1); });
else registerTests();
