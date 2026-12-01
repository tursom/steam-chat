import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

// Real HTTP/auth, SQLite operation ledger and durable history. Only Steam's
// SDK boundary is fake; no route, manager or store result is stubbed.
const { createAuthStore } = require('../src/auth/store');
const { createSessionManager } = require('../src/auth/session');
const { createHistoryStorage } = require('../src/storage/history-storage');
const { createChatService } = require('../src/server/chat-service');
const SteamID = require('steamid');
const account = '76561198000000009', peer = '76561198000000001', other = '76561198000000002';
const endpoint = '/api/text-send-operations';
const quiet = { info() {}, warn() {}, error() {} };
const operationId = () => randomBytes(16).toString('hex');
type Callback = (error: unknown, result?: unknown) => void;

async function until(check: () => boolean | Promise<boolean>, label: string, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { if (await check()) return; await delay(10); }
  assert.fail(`Timed out waiting for ${label}`);
}

async function fixture(t: TestContext, options: { corrupt?: boolean; mode?: 'success' | 'hold' | 'unknown' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'text-client-recovery-api-'));
  const storePath = join(dir, 'text-send-operations.sqlite');
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const admin = auth.createInitialAdmin({ username: 'admin', password: 'password123' });
  const user = auth.createUser({ username: 'writer', password: 'password123', role: 'user' }, admin.id);
  const active = auth.upsertSteamAccount({ steamId: account, setActive: true });
  const second = auth.upsertSteamAccount({ steamId: other });
  const grant = (level = 'chat', scope = 'all', peers: string[] = []) => auth.replaceUserSteamGrants(user.id,
    [{ steamAccountId: active.id, level, scope, peers, expiresAt: null }], admin.id);
  grant();
  const sessions = createSessionManager({ store: auth });
  const cookie = sessions.createSetCookie(user).split(';')[0];
  const adminCookie = sessions.createSetCookie(admin).split(';')[0];
  const storage = createHistoryStorage({ dbPath: join(dir, 'history'), logPath: join(dir, 'chat.jsonl'), logger: quiet });
  const sdk = { mode: options.mode || 'success', calls: [] as Array<{ id: string; message: string }>, pending: [] as Callback[] };
  const steamUser = Object.assign(new EventEmitter(), { steamID: new SteamID(account), myFriends: { [peer]: 1, [other]: 1 }, users: {},
    chat: { sendFriendMessage(id: string, message: string, callback: Callback) {
      sdk.calls.push({ id, message });
      if (sdk.mode === 'hold') sdk.pending.push(callback);
      else if (sdk.mode === 'unknown') callback(new Error('Fixture lost SDK acknowledgement'));
      else callback(null, { modified_message: message, server_timestamp: new Date(), ordinal: sdk.calls.length });
    }, getFriendMessageHistory(_id: string, _options: unknown, callback: Callback) { callback(null, { messages: [] }); } } });
  let service: any, base = '';
  const start = async () => {
    service = createChatService({ authStore: auth, sessionManager: sessions, historyStorage: storage, steamUser,
      textSendStorePath: storePath, imageEmoteDir: join(dir, 'emotes'), inventoryCacheDir: join(dir, 'inventory'),
      config: { host: '127.0.0.1', port: 0, wsHeartbeatMs: 0 }, logger: quiet,
      getSelfName: async () => 'Recovery fixture', getUserInfo: async () => ({ player_name: 'Recovery fixture' }),
      getEmoticons: async () => ({ emoticons: [] as unknown[], stickers: [] as unknown[] }),
      steamLoginService: { getStatus: () => ({ status: 'online', steamId: auth.getActiveSteamAccount(false)?.steamId }), ensureOnline() {} },
      textSendOperationOptions: { tickMs: 5, windowMs: 10000, resultMs: 60000 } });
    service.start(); await once(service.server, 'listening');
    base = `http://127.0.0.1:${service.server.address().port}`;
  };
  const release = () => { for (const callback of sdk.pending.splice(0)) callback(new Error('Fixture interrupted SDK acknowledgement')); };
  t.after(async () => {
    release(); await service?.stop(); await storage.close(); auth.close(); await rm(dir, { recursive: true, force: true });
  });
  await until(() => storage.canSend(), 'real history readiness');
  if (options.corrupt) await writeFile(storePath, 'not a SQLite database');
  await start();
  const request = (path: string, body?: unknown, session = cookie, method = body === undefined ? 'GET' : 'POST') => fetch(base + path, {
    method, headers: { ...(session ? { Cookie: session } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000) });
  const body = (id = operationId(), extra: object = {}) => ({ operationId: id, id: peer,
    msg: 'Immutable private original :Khappy: [raw] 中文\nsecond line', steamAccountId: account, ...extra });
  const submit = (id: string, extra: object = {}, session = cookie) => request(endpoint, body(id, extra), session);
  const status = async (id: string) => {
    const response = await request(`${endpoint}/${id}`); assert.equal(response.status, 200);
    const view = await response.json(); noAuthority(view); return view;
  };
  const state = async (id: string, expected: string) => {
    await until(async () => (await status(id)).state === expected, `operation ${expected}`); return status(id);
  };
  return { dir, storePath, auth, admin, user, active, second, grant, sessions, cookie, adminCookie, sdk,
    request, body, submit, status, state, release,
    restart: async () => { release(); await service.stop(); await start(); } };
}

function noAuthority(view: any) {
  assert.equal(Object.hasOwn(view, 'safeToSubmit'), false, 'only an authoritative GET miss may carry submission authority');
  assert.notEqual(view.code, 'text_operation_missing');
}
async function missing(response: Response) {
  assert.equal(response.status, 410);
  assert.match(response.headers.get('cache-control') || '', /no-store/);
  const view = await response.json();
  assert.equal(view.code, 'text_operation_missing'); assert.equal(view.safeToSubmit, true);
  assert.equal(view.operation, undefined); return view;
}
async function denied(response: Response, expected: number) {
  assert.equal(response.status, expected); const view = await response.json(); noAuthority(view); return view;
}

// Observe (without replacing SQL execution) the exclusive SQLite connection.
// Faults below are actual schema/data damage, rather than mocked read outcomes.
function observeLedger(t: TestContext, filename: string) {
  let connection: DatabaseSync | undefined;
  const prepare = DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype, 'prepare', function(this: DatabaseSync, sql: string) {
    if (this.location('main') === filename) connection = this;
    return prepare.call(this, sql);
  });
  return () => { assert.ok(connection, 'real ledger connection observed'); return connection; };
}

test('recovery capability is advertised in config and auth bootstrap, including before login', async t => {
  const f = await fixture(t);
  const response = await f.request('/api/config'); assert.equal(response.status, 200);
  const config = await response.json(); assert.equal(config.textSendOperations, true); assert.equal(config.textSendRecovery, true);
  for (const cookie of ['', f.cookie]) {
    const me = await f.request('/api/auth/me', undefined, cookie); assert.equal(me.status, 200);
    assert.deepEqual((await me.json()).config, config);
  }
  assert.equal(f.sdk.calls.length, 0);
});

test('only a successful SQL miss grants safeToSubmit; repeated live/restart misses execute nothing', async t => {
  const f = await fixture(t), id = operationId();
  for (let attempt = 0; attempt < 2; attempt++) await missing(await f.request(`${endpoint}/${id}`));
  assert.match((await readFile(f.storePath)).subarray(0, 16).toString(), /^SQLite format 3/);
  await f.restart(); await missing(await f.request(`${endpoint}/${id}`));
  assert.equal(f.sdk.calls.length, 0);
});

test('authoritative missing followed by concurrent same-ID original submissions executes SDK once and preserves raw binding', async t => {
  const f = await fixture(t, { mode: 'hold' }), id = operationId(), original = f.body(id);
  await missing(await f.request(`${endpoint}/${id}`));
  const responses = await Promise.all(Array.from({ length: 4 }, () => f.request(endpoint, original)));
  for (const response of responses) {
    assert.equal(response.status, 202); const view = await response.json(); noAuthority(view);
    assert.equal(view.id, id); assert.equal(view.originalText, original.msg);
  }
  await until(() => f.sdk.pending.length === 1, 'one SDK execution');
  const live = await f.status(id); assert.ok(['queued', 'sending'].includes(live.state));
  for (const extra of [{ msg: original.msg + ' ' }, { msg: original.msg.replace('\n', '\r\n') }, { id: other },
    { steamAccountId: other }, { previousOperationId: operationId() }]) {
    await denied(await f.submit(id, extra), 409);
  }
  assert.deepEqual(f.sdk.calls, [{ id: peer, message: original.msg }]);
  f.sdk.pending.shift()!(null, { modified_message: 'Steam canonical text', server_timestamp: new Date(), ordinal: 1 });
  await f.state(id, 'sent');
  await until(async () => Boolean((await f.status(id)).item?.eventId), 'durable canonical history');
  assert.equal((await f.submit(id)).status, 202);
  await f.restart(); const recovered = await f.status(id);
  assert.equal(recovered.state, 'sent'); assert.equal(recovered.recovered, true);
  assert.equal(recovered.originalText, original.msg); assert.equal(recovered.item.message, 'Steam canonical text');
  assert.equal((await f.submit(id)).status, 202); assert.equal(f.sdk.calls.length, 1);
});

test('live and restart intent-only unknown are read-only evidence, never missing or executable again', async t => {
  const f = await fixture(t, { mode: 'unknown' }), id = operationId();
  assert.equal((await f.submit(id)).status, 202); await f.state(id, 'unknown');
  for (const restart of [false, true]) {
    if (restart) await f.restart();
    const view = await f.status(id); assert.equal(view.state, 'unknown'); assert.equal(view.retryable, false);
    if (restart) assert.equal(view.recovered, true);
    assert.equal((await f.submit(id)).status, 202);
    await denied(await f.request(`${endpoint}/${id}/retry`, { expectedVersion: view.version }), 409);
    assert.equal((await f.status(id)).originalText, f.body(id).msg);
  }
  assert.equal(f.sdk.calls.length, 1);
});

for (const change of ['session', 'admin', 'peer', 'account', 'grant', 'permission'] as const) {
  test(`authorization ${change} denial carries no missing/replay authority or private body`, async t => {
    const f = await fixture(t, { mode: 'unknown' }), id = operationId();
    assert.equal((await f.submit(id)).status, 202); await f.state(id, 'unknown');
    let cookie = f.cookie;
    if (change === 'session') cookie = f.sessions.createSetCookie(f.user).split(';')[0];
    if (change === 'admin') cookie = f.adminCookie;
    if (change === 'peer') f.grant('chat', 'some', [other]);
    if (change === 'account') f.auth.setActiveSteamAccount(f.second.id);
    if (change === 'grant') f.grant('read');
    if (change === 'permission') f.auth.setPermissionOverrides(f.user.id, [{ permission: 'chat.use', effect: 'revoke' }], f.admin.id);
    const view = await denied(await f.request(`${endpoint}/${id}`, undefined, cookie), 403);
    assert.doesNotMatch(JSON.stringify(view), /Immutable private original|Steam canonical/);
    if (change === 'grant' || change === 'permission') await denied(await f.request(`${endpoint}/${operationId()}`), 403);
    assert.equal(f.sdk.calls.length, 1);
  });
}

test('unauthenticated/invalid requests and non-GET missing errors never grant submission authority', async t => {
  const f = await fixture(t), id = operationId();
  await denied(await f.request(`${endpoint}/${id}`, undefined, ''), 401);
  await denied(await f.request(`${endpoint}/invalid`), 404);
  await t.test('missing manual retry carries no write authority', async () => {
    await denied(await f.request(`${endpoint}/${id}/retry`, { expectedVersion: 1 }), 410);
  });
  await t.test('missing replacement parent carries no write authority', async () => {
    await denied(await f.submit(operationId(), { previousOperationId: id }), 410);
  });
  assert.equal(f.sdk.calls.length, 0);
});

test('corrupt on-disk SQLite startup returns 503 without safeToSubmit for absent identities', async t => {
  const f = await fixture(t, { corrupt: true }), id = operationId();
  await denied(await f.request(`${endpoint}/${id}`), 503);
  await denied(await f.submit(id), 503);
  await f.restart(); await denied(await f.request(`${endpoint}/${id}`), 503);
  assert.equal(f.sdk.calls.length, 0);
});

test('actual SQLite read failure cannot turn either existing intent or apparent absence into safeToSubmit', async t => {
  const f = await fixture(t, { mode: 'unknown' }), id = operationId(), ledger = observeLedger(t, f.storePath);
  assert.equal((await f.submit(id)).status, 202); await f.state(id, 'unknown');
  ledger().exec('DROP TABLE text_send_successes');
  for (const query of [id, operationId()]) await denied(await f.request(`${endpoint}/${query}`), 503);
  await denied(await f.submit(id), 503); assert.equal(f.sdk.calls.length, 1);
  await f.restart();
  for (const query of [id, operationId()]) await denied(await f.request(`${endpoint}/${query}`), 503);
  assert.equal(f.sdk.calls.length, 1);
});

test('a SQL row with corrupt immutable digest is a 503, never an authoritative missing record', async t => {
  const f = await fixture(t, { mode: 'unknown' }), id = operationId(), ledger = observeLedger(t, f.storePath);
  assert.equal((await f.submit(id)).status, 202); await f.state(id, 'unknown');
  ledger().prepare('UPDATE text_send_intents SET digest=? WHERE id=?').run('0'.repeat(64), id);
  await denied(await f.request(`${endpoint}/${id}`), 503);
  await f.restart(); await denied(await f.request(`${endpoint}/${id}`), 503);
  assert.equal(f.sdk.calls.length, 1);
});
