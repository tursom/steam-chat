import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

// Real sessions, HTTP, SQLite intents/receipts and durable history. Steam's
// SDK is fake. The optional timing policy below still calls the real account
// manager method; no operation, authorization or SQL result is substituted.
const { createAuthStore } = require('../src/auth/store');
const { createSessionManager } = require('../src/auth/session');
const { createHistoryStorage } = require('../src/storage/history-storage');
const { createChatService } = require('../src/server/chat-service');
const { SendOperations } = require('../src/server/send-operations');
const SteamID = require('steamid');
const account = '76561198000000009', peer = '76561198000000001', other = '76561198000000002';
const endpoint = '/api/text-send-operations';
const quiet = { info() {}, warn() {}, error() {} };
const operationId = () => randomBytes(16).toString('hex');
const raw = 'Private rate recovery :Khappy: [raw] 中文\nsecond  line';
type Callback = (error: unknown, result?: unknown) => void;

async function until(check: () => boolean | Promise<boolean>, label: string, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { if (await check()) return; await delay(10); }
  assert.fail(`Timed out waiting for ${label}`);
}

function shortCooldown(t: TestContext, durationMs: number) {
  const original = SendOperations.prototype.rateLimited;
  t.mock.method(SendOperations.prototype, 'rateLimited', function(this: any, id: string, milliseconds?: number) {
    // rateLimited enforces a 30s minimum. Translate ONLY its synchronous clock
    // origin so it writes an actual short absolute deadline into its real map.
    // All HTTP reads, expiry checks and SDK barriers use the unmodified clock.
    const now = Date.now;
    const shifted = now() - 30000 + durationMs;
    Date.now = () => shifted;
    try { return original.call(this, id, milliseconds); }
    finally { Date.now = now; }
  });
}

async function fixture(t: TestContext, durationMs?: number) {
  if (durationMs !== undefined) shortCooldown(t, durationMs);
  const dir = await mkdtemp(join(tmpdir(), 'text-rate-recovery-api-'));
  const storePath = join(dir, 'text-send-operations.sqlite');
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const admin = auth.createInitialAdmin({ username: 'admin', password: 'password123' });
  const user = auth.createUser({ username: 'writer', password: 'password123', role: 'user' }, admin.id);
  const active = auth.upsertSteamAccount({ steamId: account, setActive: true });
  auth.replaceUserSteamGrants(user.id, [{ steamAccountId: active.id, level: 'full', scope: 'all', peers: [], expiresAt: null }], admin.id);
  const sessions = createSessionManager({ store: auth });
  const cookie = sessions.createSetCookie(user).split(';')[0];
  const storage = createHistoryStorage({ dbPath: join(dir, 'history'), logPath: join(dir, 'chat.jsonl'), logger: quiet });
  const sdk = { calls: [] as Array<{ id: string; message: string; callback: Callback }>, images: [] as Callback[] };
  const steamUser = Object.assign(new EventEmitter(), { steamID: new SteamID(account), myFriends: { [peer]: 1, [other]: 1 }, users: {},
    chat: { sendFriendMessage(id: string, message: string, callback: Callback) { sdk.calls.push({ id, message, callback }); },
      getFriendMessageHistory(_id: string, _options: unknown, callback: Callback) { callback(null, { messages: [] }); } } });
  let service: any, base = '', gate: Promise<void> | undefined, releaseGate: (() => void) | undefined;
  let waitEntered = 0, ledger: DatabaseSync | undefined;
  const prepare = DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype, 'prepare', function(this: DatabaseSync, sql: string) {
    if (this.location('main') === storePath) ledger = this;
    return prepare.call(this, sql);
  });
  const start = async () => {
    service = createChatService({ authStore: auth, sessionManager: sessions, historyStorage: storage, steamUser,
      steamCommunity: { sendImageToUser(_id: string, _image: unknown, callback: Callback) { sdk.images.push(callback); } },
      textSendStorePath: storePath, imageEmoteDir: join(dir, 'emotes'), inventoryCacheDir: join(dir, 'inventory'),
      config: { host: '127.0.0.1', port: 0, wsHeartbeatMs: 0 }, logger: quiet,
      waitForLogin: async () => { waitEntered++; await gate; },
      getSelfName: async () => 'Rate recovery fixture', getUserInfo: async () => ({ player_name: 'Rate recovery fixture' }),
      getEmoticons: async () => ({ emoticons: [] as unknown[], stickers: [] as unknown[] }),
      steamLoginService: { getStatus: () => ({ status: 'online', steamId: account }), ensureOnline() {} },
      textSendOperationOptions: { tickMs: 5, windowMs: 10000, resultMs: 60000 } });
    service.start(); await once(service.server, 'listening');
    base = `http://127.0.0.1:${service.server.address().port}`;
  };
  t.after(async () => {
    releaseGate?.();
    for (const call of sdk.calls) call.callback(new Error('Fixture teardown'));
    for (const callback of sdk.images) callback(new Error('Fixture teardown'));
    await service?.stop(); await storage.close(); auth.close(); await rm(dir, { recursive: true, force: true });
  });
  await until(() => storage.canSend(), 'durable history readiness'); await start();
  const request = (path: string, body?: unknown, session = cookie) => fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST', headers: { ...(session ? { Cookie: session } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000) });
  const submit = (id: string, recipient = peer) => request(endpoint, { operationId: id, id: recipient, msg: raw, steamAccountId: account });
  const status = async (id: string) => {
    const response = await request(`${endpoint}/${id}`); assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') || '', /no-store/); return response.json();
  };
  const state = async (id: string, expected: string) => {
    await until(async () => (await status(id)).state === expected, `${id} ${expected}`); return status(id);
  };
  const fail84 = (index: number) => sdk.calls[index].callback(Object.assign(new Error('RateLimitExceeded'), { eresult: 84 }));
  const ack = (index: number) => sdk.calls[index].callback(null, { modified_message: sdk.calls[index].message,
    server_timestamp: new Date(), ordinal: index + 1 });
  const retry = (id: string, version: unknown) => request(`${endpoint}/${id}/retry`, { expectedVersion: version });
  return { dir, storePath, sdk, cookie, user, sessions, request, submit, status, state, retry, fail84, ack,
    ledger: () => { assert.ok(ledger); return ledger; },
    get waitEntered() { return waitEntered; },
    holdLogin() { gate = new Promise<void>(resolve => { releaseGate = resolve; }); },
    releaseLogin() { releaseGate?.(); gate = undefined; },
    restart: async () => { await service.stop(); await start(); } };
}

function metadata(view: any, before: number, after = Date.now()) {
  assert.equal(view.code, 'steam_rate_limited');
  for (const key of ['retryAt', 'retryAfterMs', 'serverNow']) assert.ok(Number.isSafeInteger(view[key]), `${key} is a safe integer`);
  assert.ok(view.serverNow >= before && view.serverNow <= after, 'serverNow belongs to this HTTP observation');
  assert.equal(view.retryAfterMs, Math.max(0, view.retryAt - view.serverNow), 'remaining time uses the absolute deadline');
}

test('text rate recovery capability is explicit in public config and authenticated/anonymous bootstrap', async t => {
  const f = await fixture(t);
  const configResponse = await f.request('/api/config'); assert.equal(configResponse.status, 200);
  const config = await configResponse.json();
  assert.equal(config.textSendOperations, true); assert.equal(config.textSendRecovery, true);
  assert.equal(config.textRateLimitRecovery, true);
  for (const session of ['', f.cookie]) {
    const response = await f.request('/api/auth/me', undefined, session); assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).config, config);
  }
  assert.equal(f.sdk.calls.length, 0);
});

test('real SDK 84 exposes fresh absolute metadata; early CAS is certain 429 without claiming the version', async t => {
  const f = await fixture(t), id = operationId();
  assert.equal((await f.submit(id)).status, 202); await until(() => f.sdk.calls.length === 1, 'SDK request'); f.fail84(0);
  const before = Date.now(), failed = await f.state(id, 'failed'); metadata(failed, before);
  assert.equal(failed.retryable, true); assert.notEqual(failed.recovered, true);
  assert.ok(failed.retryAt >= before + 29000, 'default policy remains at least thirty seconds');
  for (let attempt = 0; attempt < 3; attempt++) {
    await delay(15); const began = Date.now(), response = await f.retry(id, failed.version);
    assert.equal(response.status, 429); const error = await response.json();
    assert.equal(error.uncertain, false); metadata(error, began);
    assert.equal(error.retryAt, failed.retryAt);
    const current = await f.status(id); assert.equal(current.state, 'failed'); assert.equal(current.version, failed.version);
  }
  assert.equal(f.sdk.calls.length, 1);
  assert.match((await readFile(f.storePath)).subarray(0, 16).toString(), /^SQLite format 3/);
});

test('repeated GET converges on one absolute deadline and zero remaining time after expiry, without version changes', async t => {
  const f = await fixture(t, 500), id = operationId();
  await f.submit(id); await until(() => f.sdk.calls.length === 1, 'SDK request'); f.fail84(0);
  const failed = await f.state(id, 'failed'); let previous = Infinity;
  for (let observation = 0; observation < 4; observation++) {
    const began = Date.now(), view = await f.status(id); metadata(view, began);
    assert.equal(view.version, failed.version); assert.equal(view.retryAt, failed.retryAt);
    assert.ok(view.retryAfterMs <= previous); previous = view.retryAfterMs; await delay(40);
  }
  await delay(Math.max(0, failed.retryAt - Date.now()) + 20);
  for (let observation = 0; observation < 3; observation++) {
    const began = Date.now(), view = await f.status(id); metadata(view, began);
    assert.equal(view.retryAt, failed.retryAt); assert.equal(view.retryAfterMs, 0); assert.equal(view.version, failed.version);
  }
  assert.equal(f.sdk.calls.length, 1);
});

test('another in-flight task extends shared account cooling in the first failed view and rejects CAS before claiming', async t => {
  const f = await fixture(t, 800), first = operationId(), second = operationId();
  await f.submit(first); await f.submit(second, other); await until(() => f.sdk.calls.length === 2, 'two independent SDK calls');
  f.fail84(0); const stored = await f.state(first, 'failed'); await delay(100);
  f.fail84(1); const extended = await f.state(second, 'failed'); assert.ok(extended.retryAt > stored.retryAt);
  const began = Date.now(), refreshed = await f.status(first); metadata(refreshed, began);
  assert.equal(refreshed.retryAt, extended.retryAt); assert.equal(refreshed.version, stored.version);
  await delay(Math.max(0, stored.retryAt - Date.now()) + 5);
  const retryBegan = Date.now(), response = await f.retry(first, stored.version); assert.equal(response.status, 429);
  const error = await response.json(); metadata(error, retryBegan); assert.equal(error.uncertain, false);
  assert.equal(error.retryAt, extended.retryAt); assert.equal((await f.status(first)).version, stored.version);
  assert.equal(f.sdk.calls.length, 2);
});

test('expired cooldown permits exactly one concurrent version-CAS winner; stale versions cannot execute again', async t => {
  const f = await fixture(t, 120), id = operationId();
  await f.submit(id); await until(() => f.sdk.calls.length === 1, 'original SDK request'); f.fail84(0);
  const failed = await f.state(id, 'failed'); await delay(Math.max(0, failed.retryAt - Date.now()) + 10);
  for (const version of [0, -1, null, '3', 1.5, Number.MAX_SAFE_INTEGER + 1]) assert.equal((await f.retry(id, version)).status, 400);
  assert.equal((await f.retry(id, failed.version + 100)).status, 409);
  const responses = await Promise.all(Array.from({ length: 4 }, () => f.retry(id, failed.version)));
  assert.deepEqual(responses.map(response => response.status).sort(), [202, 409, 409, 409]);
  const accepted = await responses.find(response => response.status === 202)!.json();
  assert.equal(accepted.id, id); assert.equal(accepted.version, failed.version + 1);
  await until(() => f.sdk.calls.length === 2, 'one retry SDK call'); f.ack(1);
  const sent = await f.state(id, 'sent'); assert.ok(sent.version > accepted.version); assert.equal(sent.originalText, raw);
  assert.equal(sent.item.message, raw); assert.equal((await f.retry(id, failed.version)).status, 409);
  assert.deepEqual(f.sdk.calls.map(call => [call.id, call.message]), [[peer, raw], [peer, raw]]);
});

test('an account extension after accepted CAS is checked at the final SDK barrier and costs no SDK call', async t => {
  const f = await fixture(t, 180), first = operationId(), second = operationId();
  await f.submit(first); await f.submit(second, other); await until(() => f.sdk.calls.length === 2, 'two admitted SDK requests');
  f.fail84(0); const failed = await f.state(first, 'failed'); await delay(Math.max(0, failed.retryAt - Date.now()) + 10);
  const entered = f.waitEntered; f.holdLogin();
  const response = await f.retry(first, failed.version); assert.equal(response.status, 202);
  const accepted = await response.json(); assert.equal(accepted.version, failed.version + 1);
  await until(() => f.waitEntered > entered, 'retry executor inside login barrier');
  f.fail84(1); const extension = await f.state(second, 'failed'); f.releaseLogin();
  const rejected = await f.state(first, 'failed'); assert.equal(rejected.code, 'steam_rate_limited');
  assert.equal(rejected.retryAt, extension.retryAt); assert.ok(rejected.version > accepted.version);
  assert.equal(f.sdk.calls.length, 2, 'the accepted HTTP retry consumed a version, not another Steam call');
  assert.equal((await f.retry(first, accepted.version)).status, 409);
});

test('an image SDK rate event extends the same account deadline observed by a failed text task', async t => {
  const f = await fixture(t, 800), id = operationId();
  // Start the image before the text rate event so it really reaches its SDK.
  const prepared = await f.request('/api/send-operations', { kind: 'image', id: peer, steamAccountId: account });
  assert.equal(prepared.status, 201); const imageTask = await prepared.json();
  const started = await f.request(`/api/send-operations/${imageTask.id}/start`, {
    img: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' });
  assert.equal(started.status, 202);
  await until(() => f.sdk.images.length === 1, 'image SDK boundary');
  await f.submit(id); await until(() => f.sdk.calls.length === 1, 'text SDK boundary'); f.fail84(0);
  const failed = await f.state(id, 'failed'); await delay(40);
  f.sdk.images[0](Object.assign(new Error('RateLimitExceeded'), { eresult: 84, uncertain: false }));
  let image: any;
  await until(async () => {
    const response = await f.request(`/api/send-operations/${imageTask.id}`); assert.equal(response.status, 200);
    image = await response.json(); return image.cooldownUntil > failed.retryAt;
  }, 'shared image account cooldown');
  const current = await f.status(id); assert.equal(current.retryAt, image.cooldownUntil); assert.equal(current.version, failed.version);
  await f.request(`/api/send-operations/${imageTask.id}/cancel`, {});
  assert.equal(f.sdk.calls.length, 1);
});

test('unknown, recovered failure, wrong session and real SQLite read faults never authorize a retry', async t => {
  const f = await fixture(t, 100), id = operationId();
  await f.submit(id); await until(() => f.sdk.calls.length === 1, 'SDK boundary');
  f.sdk.calls[0].callback(new Error('Fixture acknowledgement lost'));
  const unknown = await f.state(id, 'unknown'); assert.equal(unknown.retryable, false);
  assert.equal((await f.retry(id, unknown.version)).status, 409);
  const session = f.sessions.createSetCookie(f.user).split(';')[0];
  assert.equal((await f.request(`${endpoint}/${id}/retry`, { expectedVersion: unknown.version }, session)).status, 403);
  const failedId = operationId(); await f.submit(failedId); await until(() => f.sdk.calls.length === 2, 'second SDK boundary'); f.fail84(1);
  await f.state(failedId, 'failed'); await f.restart();
  const recovered = await f.status(failedId); assert.equal(recovered.recovered, true); assert.equal(recovered.state, 'unknown');
  assert.equal(recovered.retryable, false); assert.equal((await f.retry(failedId, recovered.version)).status, 409);
  f.ledger().exec('DROP TABLE text_send_successes');
  for (const path of [`${endpoint}/${failedId}`, `${endpoint}/${failedId}/retry`]) {
    const response = await f.request(path, path.endsWith('/retry') ? { expectedVersion: recovered.version } : undefined);
    assert.equal(response.status, 503); const error = await response.json(); assert.notEqual(error.safeToSubmit, true);
  }
  assert.equal(f.sdk.calls.length, 2);
});
