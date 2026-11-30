import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const { createAuthStore } = require('../src/auth/store');
const { createSessionManager } = require('../src/auth/session');
const { createChatService } = require('../src/server/chat-service');
const { normalizeHistoryItem } = require('../src/storage/chat-log');
const SteamCommunity = require('steamcommunity');
const account = '76561198000000001', peer = '76561198000000002';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const newId = () => randomBytes(16).toString('hex');
type Reply = (error: unknown, response?: unknown, body?: unknown) => void;

async function until(check: () => Promise<boolean> | boolean, label: string) {
  for (let n = 0; n < 500; n++) { if (await check()) return; await delay(10); }
  assert.fail(`Timed out: ${label}`);
}

// Real auth/session/HTTP and installed SteamCommunity SDK. Only the SDK's
// network request boundary is replaced; no send-operation or receipt is mocked.
async function fixture(t: TestContext, config: { resultMs?: number; defaultDir?: boolean; historyFailure?: 'legacy' | 'storage' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'send-receipt-http-'));
  const receiptDir = join(dir, config.defaultDir ? 'send-receipts-v1' : 'explicit-receipts');
  if (config.historyFailure === 'legacy') await writeFile(join(dir, 'blocked-log-directory'), 'not a directory');
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const admin = auth.createInitialAdmin({ username: 'admin', password: 'password123' });
  const user = auth.createUser({ username: 'reader', password: 'password123', role: 'user' }, admin.id);
  const active = auth.upsertSteamAccount({ steamId: account, setActive: true });
  const second = auth.upsertSteamAccount({ steamId: '76561198000000003' });
  auth.replaceUserSteamAccounts(user.id, [active.id, second.id], admin.id);
  let sessions = createSessionManager({ store: auth });
  const cookie = sessions.createSetCookie(user).split(';')[0];
  const adminCookie = sessions.createSetCookie(admin).split(';')[0];
  const calls: string[] = [], saved: any[] = [], warnings: unknown[][] = [];
  let online = true, mode = 'success', held: (() => void) | undefined;
  const community = new SteamCommunity(); community.getSessionID = () => 'fixture';
  community.request = (options: { uri: string }, reply: Reply) => {
    const phase = options.uri.includes('beginfileupload') ? 'begin' : options.uri.includes('commitfileupload') ? 'commit' : 'upload';
    calls.push(phase);
    if (phase === 'begin') return reply(null, { statusCode: 200, headers: {} }, { success: 1, hmac: 'fixture', timestamp: 1,
      result: { ugcid: '1', url_host: 'upload.invalid', url_path: '/private', request_headers: [], use_https: true } });
    if (phase === 'upload') return reply(null, { statusCode: 200, headers: {} }, '');
    if (mode === 'unknown') return reply(null, { statusCode: 200, headers: {} }, { success: 16 });
    const complete = () => reply(null, { statusCode: 200, headers: {} }, { success: 1, result: { success: 1,
      details: { url: `https://images.steamusercontent.com/ugc/123/${'a'.repeat(40)}/` } } });
    if (mode === 'hold') { held = complete; return; }
    complete();
  };
  let service: ReturnType<typeof createChatService> | undefined, base = '', port = 0;
  async function start() {
    service = createChatService({ authStore: auth, sessionManager: sessions, steamCommunity: community,
      imageEmoteDir: join(dir, 'emotes'), ...(config.defaultDir ? {} : { sendReceiptDir: receiptDir }),
      chatConfig: { host: '127.0.0.1', port },
      steamLoginService: { getStatus: () => ({ status: online ? 'online' : 'reconnecting', steamId: auth.getActiveSteamAccount(false)?.steamId }), ensureOnline() {} },
      sendOperationOptions: { tickMs: 3, maxAttempts: 1, resultMs: config.resultMs ?? 60000 },
      logPath: join(dir, 'blocked-log-directory', 'chat.jsonl'),
      historyStorage: config.historyFailure === 'legacy' ? undefined : { canSend: () => true, append(item: object) {
        if (config.historyFailure === 'storage') throw new Error('History storage failed after confirmation');
        const result = { ...normalizeHistoryItem(item), eventId: `receipt-history-${saved.length}` }; saved.push(result); return result; },
        onMessage: () => () => {}, onStatus: () => () => {}, onDurable: () => () => {} },
      logger: { info() {}, warn(...args: unknown[]) { warnings.push(args); }, error() {} } });
    service.start(); await once(service.server, 'listening');
    port = service.server.address().port; base = `http://127.0.0.1:${port}`;
  }
  const request = (path: string, body?: unknown, session = cookie) => fetch(base + path, {
    headers: { Connection: 'close', ...(session ? { Cookie: session } : {}) }, ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) });
  const upload = (id: string, extra: object = {}, session = cookie) => request('/api/send-operations/upload', {
    operationId: id, kind: 'image', id: peer, steamAccountId: account, name: 'photo.png', img: png.toString('base64'), ...extra
  }, session);
  const get = (id: string, session = cookie) => request(`/api/send-operations/${id}`, undefined, session);
  const status = async (id: string) => { const response = await get(id); assert.equal(response.status, 200); return response.json(); };
  async function sent(id = newId()) {
    assert.equal((await upload(id)).status, 202);
    await until(async () => (await status(id)).state === 'sent', 'SDK success and persisted receipt');
    return status(id);
  }
  t.after(async () => {
    held?.(); await service?.stop(); auth.close(); await rm(dir, { recursive: true, force: true });
  });
  await start();
  return { dir, receiptDir, auth, user, admin, active, second, cookie, adminCookie, calls, saved, warnings,
    request, upload, get, status, sent, sessions: () => sessions,
    restart: async () => { const previous = service; await previous!.stop(); service = undefined; sessions = createSessionManager({ store: auth }); await start(); assert.notEqual(service, previous); },
    setOnline: (value: boolean) => { online = value; }, setMode: (value: string) => { mode = value; },
    held: () => Boolean(held), release: () => { assert.ok(held); const complete = held; held = undefined; complete(); } };
}

async function receiptFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => entry.isDirectory() ? receiptFiles(join(dir, entry.name)) : [join(dir, entry.name)]))).flat();
}

function assertRecovered(view: any, original: any) {
  assert.equal(view.state, 'sent'); assert.equal(view.recovered, true);
  assert.equal(view.id, original.id); assert.equal(view.peerId, peer); assert.equal(view.steamAccountId, account);
  assert.deepEqual(view.item, original.item); assert.equal(view.hasImage, false); assert.equal(view.retryable, false);
}

test('new service on the same port recovers the exact result with the original persisted session', async t => {
  const f = await fixture(t), original = await f.sent();
  assert.ok((await receiptFiles(f.receiptDir)).length > 0);
  await f.restart();
  const response = await f.get(original.id);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  assertRecovered(await response.json(), original);
  for (const action of ['start', 'retry', 'expedite', 'cancel']) {
    assert.equal((await f.request(`/api/send-operations/${original.id}/${action}`, { img: png.toString('base64'), expectedVersion: original.version })).status, 410, action);
  }
  assert.equal((await f.request(`/api/send-operations/${original.id}/image`)).status, 410);
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']); assert.equal(f.saved.length, 1);
});

test('short result retention GC still recovers from the default sibling receipt directory', async t => {
  const f = await fixture(t, { resultMs: 15, defaultDir: true }), original = await f.sent();
  await until(async () => (await f.status(original.id)).recovered === true, 'live operation GC');
  assertRecovered(await f.status(original.id), original);
  await f.restart(); assertRecovered(await f.status(original.id), original);
  assert.equal(f.calls.filter(phase => phase === 'commit').length, 1);
});

test('unknown intent stays readonly after restart even when the same image succeeded elsewhere', async t => {
  const f = await fixture(t), successful = await f.sent(), unknown = newId();
  f.setMode('unknown'); assert.equal((await f.upload(unknown)).status, 202);
  await until(async () => (await f.status(unknown)).state === 'unknown', 'unconfirmed commit');
  await f.restart();
  assertRecovered(await f.status(successful.id), successful);
  const recovered = await f.status(unknown);
  assert.equal(recovered.state, 'unknown'); assert.equal(recovered.recovered, true);
  assert.equal(recovered.retryable, false); assert.equal(recovered.item, undefined);
  for (const action of ['start', 'retry']) assert.equal((await f.request(`/api/send-operations/${unknown}/${action}`, {
    img: png.toString('base64'), expectedVersion: 1 })).status, 410);
  assert.equal((await f.upload(unknown)).status, 202, 'same ID reads the durable intent without sending');
  await delay(30); assert.equal((await f.status(unknown)).state, 'unknown');
  assert.equal(f.calls.filter(phase => phase === 'commit').length, 2); assert.equal(f.saved.length, 1);
});

test('history persistence failures preserve the confirmed send and its receipt without inventing an event ID', async t => {
  for (const historyFailure of ['legacy', 'storage'] as const) await t.test(historyFailure, async t => {
    const f = await fixture(t, { historyFailure });
    const original = await f.sent();
    assert.equal(original.state, 'sent'); assert.equal(original.item.eventId, undefined);
    assert.equal(original.item.persistence.jsonl, 'failed');
    await f.restart();
    const recovered = await f.status(original.id);
    assert.equal(recovered.state, 'sent'); assert.equal(recovered.recovered, true);
    assert.equal(recovered.item.eventId, undefined); assert.equal(recovered.item.message, original.item.message);
    assert.equal((await f.upload(original.id)).status, 202);
    assert.deepEqual(f.calls, ['begin', 'upload', 'commit']); assert.equal(f.saved.length, 0);
  });
});

test('offline GET and identical upload return the receipt without a Steam request', async t => {
  const f = await fixture(t), original = await f.sent(); await f.restart(); f.setOnline(false);
  assertRecovered(await f.status(original.id), original);
  const responses = await Promise.all([f.upload(original.id), f.upload(original.id), f.upload(original.id)]);
  for (const response of responses) { assert.equal(response.status, 202); assertRecovered(await response.json(), original); }
  assert.equal((await f.upload(newId())).status, 503);
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']); assert.equal(f.saved.length, 1);
});

test('receipt replay rejects changed digest, name, peer, account and predecessor metadata', async t => {
  const f = await fixture(t), original = await f.sent(); await f.restart();
  for (const extra of [
    { img: Buffer.concat([png, Buffer.from('different bytes')]).toString('base64') },
    { name: 'renamed.png' }, { id: account }, { steamAccountId: f.second.steamId }, { previousOperationId: newId() }
  ]) assert.equal((await f.upload(original.id, extra)).status, 409, JSON.stringify(extra));
  assert.equal((await f.upload(original.id)).status, 202);
  assert.equal(f.calls.filter(phase => phase === 'commit').length, 1);
});

test('receipts enforce owner, session, current account, grant level and peer scope after recreation', async t => {
  const f = await fixture(t), original = await f.sent(); await f.restart();
  assert.equal((await f.get(original.id, '')).status, 401);
  const otherSession = f.sessions().createSetCookie(f.user).split(';')[0];
  for (const cookie of [f.adminCookie, otherSession]) {
    assert.equal((await f.get(original.id, cookie)).status, 403);
    assert.equal((await f.upload(original.id, {}, cookie)).status, 403);
  }
  f.auth.setActiveSteamAccount(f.second.id);
  assert.equal((await f.get(original.id)).status, 403);
  f.auth.setActiveSteamAccount(f.active.id);
  for (const [level, scope, peers] of [['read', 'all', []], ['full', 'some', [account]]] as const) {
    f.auth.replaceUserSteamGrants(f.user.id, [{ steamAccountId: f.active.id, level, scope, peers: [...peers], expiresAt: null }], f.admin.id);
    assert.equal((await f.get(original.id)).status, 403);
    assert.equal((await f.upload(original.id)).status, 403);
  }
  f.auth.replaceUserSteamAccounts(f.user.id, [], f.admin.id);
  assert.equal((await f.get(original.id)).status, 403);
  f.auth.replaceUserSteamAccounts(f.user.id, [f.active.id], f.admin.id);
  assertRecovered(await f.status(original.id), original);
  f.sessions().revokeUserSessions(f.user.id, f.admin.id);
  assert.equal((await f.get(original.id)).status, 401);
  assert.equal(f.calls.filter(phase => phase === 'commit').length, 1);
});

test('receipt reads revalidate current authorization after asynchronous disk reads', async t => {
  for (const change of ['peer', 'grant', 'session', 'account']) await t.test(change, async t => {
    const f = await fixture(t), original = await f.sent(); await f.restart();
    const fs = require('node:fs/promises'), nativeOpen = fs.open;
    let entered = false, release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const mock = t.mock.method(fs, 'open', async (...args: any[]) => {
      const handle = await nativeOpen(...args);
      if (String(args[0]).startsWith(f.receiptDir) && String(args[0]).endsWith('.json')) {
        const nativeRead = handle.read.bind(handle);
        handle.read = async (...readArgs: any[]) => { const result = await nativeRead(...readArgs); entered = true; await gate; return result; };
      }
      return handle;
    });
    try {
      const pending = f.get(original.id);
      await until(() => entered, 'receipt disk read');
      if (change === 'peer') f.auth.replaceUserSteamGrants(f.user.id, [{ steamAccountId: f.active.id, level: 'full', scope: 'some', peers: [account], expiresAt: null }], f.admin.id);
      else if (change === 'grant') f.auth.replaceUserSteamAccounts(f.user.id, [], f.admin.id);
      else if (change === 'session') f.sessions().revokeUserSessions(f.user.id, f.admin.id);
      else f.auth.setActiveSteamAccount(f.second.id);
      release(); assert.equal((await pending).status, change === 'session' ? 401 : change === 'account' ? 409 : 403);
    } finally { release(); mock.mock.restore(); }
    assert.equal(f.calls.filter(phase => phase === 'commit').length, 1);
  });
});

test('batch receipts preserve membership and cannot be replayed through legacy upload', async t => {
  const f = await fixture(t), config = await (await f.request('/api/config')).json();
  const response = await f.request('/api/send-operations/batch', { kind: 'image', id: peer, steamAccountId: account,
    instanceId: config.imageBatchEpoch, names: ['photo.png', 'photo.png'] });
  assert.equal(response.status, 201); const batch = await response.json();
  const originals = [];
  for (const operation of batch.operations) {
    assert.equal((await f.request(`/api/send-operations/${operation.id}/start`, { img: png.toString('base64') })).status, 202);
    await until(async () => (await f.status(operation.id)).state === 'sent', 'batch member receipt');
    originals.push(await f.status(operation.id));
  }
  await f.restart();
  for (const [index, original] of originals.entries()) {
    const recovered = await f.status(original.id); assertRecovered(recovered, original);
    assert.equal(recovered.batchId, batch.batchId); assert.equal(recovered.batchIndex, index); assert.equal(recovered.batchSize, 2);
    assert.equal((await f.upload(original.id)).status, 409);
    assert.equal((await f.upload(original.id, { batchId: newId(), batchIndex: index, batchSize: 2 })).status, 409);
  }
  assert.equal(f.calls.filter(phase => phase === 'commit').length, 2); assert.equal(f.saved.length, 2);
});

test('corrupt receipt reads fail closed with 503 and never reserve or resend the same ID', async t => {
  const f = await fixture(t), original = await f.sent(); await f.restart();
  const files = await receiptFiles(f.receiptDir); assert.ok(files.length);
  const backup = await Promise.all(files.map(file => readFile(file)));
  for (const file of files) await writeFile(file, '{broken receipt');
  assert.equal((await f.get(original.id)).status, 503);
  assert.equal((await f.upload(original.id)).status, 503);
  assert.equal((await f.get(original.id)).status, 503);
  for (const [index, file] of files.entries()) await writeFile(file, backup[index]);
  assertRecovered(await f.status(original.id), original);
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']); assert.equal(f.saved.length, 1);
});

test('receipt write failure warns but keeps SDK success sent without Steam retry', async t => {
  const f = await fixture(t, { resultMs: 60 }); f.setMode('hold');
  const id = newId(); assert.equal((await f.upload(id)).status, 202);
  await until(f.held, 'held Steam acknowledgement');
  // A file in place of the directory fails even when the test runs as root.
  await rm(f.receiptDir, { recursive: true, force: true }); await writeFile(f.receiptDir, 'not a directory');
  f.release(); await until(async () => (await f.status(id)).state === 'sent', 'success despite receipt write failure');
  assert.equal(f.saved.length, 1);
  await delay(90);
  assert.equal((await f.status(id)).state, 'sent', 'unpersisted success cannot be collected in this process');
  assert.equal((await f.upload(id)).status, 503);
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
  await rm(f.receiptDir); await mkdir(f.receiptDir);
  await f.restart();
  assert.equal((await f.status(id)).state, 'unknown');
  assert.equal((await f.status(id)).recovered, true);
  assert.equal((await f.upload(id)).status, 202, 'missing success proof must never reopen this intent');
  assert.equal((await f.request(`/api/send-operations/${id}/retry`, { expectedVersion: 1 })).status, 410);
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
  assert.ok(f.warnings.length, 'receipt persistence failure must use logger.warn while keeping the confirmed send sent');
});

test('SIGKILL and a fresh Node process recover the same session result without another SDK request', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'send-receipt-process-'));
  // Inline worker keeps this regression self-contained in the two owned files.
  // A real process exit discards all manager/store/module state, including caches.
  const worker = `
    const { once } = require('node:events');
    const { join } = require('node:path');
    const { appendFileSync } = require('node:fs');
    const { createAuthStore } = require(${JSON.stringify(require.resolve('../src/auth/store'))});
    const { createSessionManager } = require(${JSON.stringify(require.resolve('../src/auth/session'))});
    const { createChatService } = require(${JSON.stringify(require.resolve('../src/server/chat-service'))});
    const { normalizeHistoryItem } = require(${JSON.stringify(require.resolve('../src/storage/chat-log'))});
    const SteamCommunity = require(${JSON.stringify(require.resolve('steamcommunity'))});
    (async () => {
      const dir = process.argv[1];
      const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
      const user = auth.getUserByUsername('process-test') || auth.createInitialAdmin({ username: 'process-test', password: 'password123' });
      auth.upsertSteamAccount({ steamId: '${account}', setActive: true });
      const sessions = createSessionManager({ store: auth });
      const community = new SteamCommunity(); community.getSessionID = () => 'fixture';
      community.request = (options, reply) => {
        const phase = options.uri.includes('beginfileupload') ? 'begin' : options.uri.includes('commitfileupload') ? 'commit' : 'upload';
        appendFileSync(join(dir, 'sdk-calls'), phase + '\\n');
        reply(null, { statusCode: 200, headers: {} }, phase === 'begin'
          ? { success: 1, hmac: 'fixture', timestamp: 1, result: { ugcid: '1', url_host: 'upload.invalid', url_path: '/private', request_headers: [], use_https: true } }
          : phase === 'commit' ? { success: 1, result: { success: 1, details: { url: 'https://images.steamusercontent.com/process.png' } } } : '');
      };
      const service = createChatService({ authStore: auth, sessionManager: sessions, steamCommunity: community,
        imageEmoteDir: join(dir, 'emotes'), sendReceiptDir: join(dir, 'receipts'),
        chatConfig: { host: '127.0.0.1', port: Number(process.argv[2]) },
        steamLoginService: { getStatus: () => ({ status: 'online', steamId: '${account}' }), ensureOnline() {} },
        sendOperationOptions: { tickMs: 3, maxAttempts: 1 },
        historyStorage: { canSend: () => true, append: item => ({ ...normalizeHistoryItem(item), eventId: 'process-history' }),
          onMessage: () => () => {}, onStatus: () => () => {}, onDurable: () => () => {} },
        logger: { info() {}, warn() {}, error() {} } });
      service.start(); await once(service.server, 'listening');
      process.send({ port: service.server.address().port, cookie: sessions.createSetCookie(user).split(';')[0] });
    })().catch(error => { console.error(error); process.exit(1); });
  `;
  const children: ReturnType<typeof spawn>[] = [];
  t.after(async () => {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
    }
    await rm(dir, { recursive: true, force: true });
  });
  async function start(port = 0): Promise<{ child: ReturnType<typeof spawn>; port: number; cookie: string }> {
    const child = spawn(process.execPath, ['-e', worker, dir, String(port)], {
      env: { ...process.env, STEAM_CHAT_DISABLE_AUTOSTART: '1' }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    children.push(child); let stderr = ''; child.stderr!.on('data', chunk => { stderr += chunk; });
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Worker startup timed out: ${stderr}`)), 10000);
      child.once('message', (ready: any) => { clearTimeout(timeout); resolve({ child, ...ready }); });
      child.once('error', error => { clearTimeout(timeout); reject(error); });
      child.once('exit', () => { clearTimeout(timeout); reject(new Error(`Worker exited before ready: ${stderr}`)); });
    });
  }
  const first = await start(), id = newId(), base = `http://127.0.0.1:${first.port}`;
  const request = (body?: unknown) => fetch(base + (body ? '/api/send-operations/upload' : `/api/send-operations/${id}`), {
    headers: { Cookie: first.cookie, Connection: 'close' }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  const body = { operationId: id, kind: 'image', id: peer, steamAccountId: account, name: 'photo.png', img: png.toString('base64') };
  assert.equal((await request(body)).status, 202);
  let original: any;
  await until(async () => { original = await (await request()).json(); return original.state === 'sent'; }, 'child persisted receipt');
  const exited = once(first.child, 'exit'); first.child.kill('SIGKILL'); await exited;
  const second = await start(first.port); assert.notEqual(second.child.pid, first.child.pid);
  const recovered = await request(); assert.equal(recovered.status, 200); assertRecovered(await recovered.json(), original);
  const replay = await request(body); assert.equal(replay.status, 202); assertRecovered(await replay.json(), original);
  assert.deepEqual((await readFile(join(dir, 'sdk-calls'), 'utf8')).trim().split('\n'), ['begin', 'upload', 'commit']);
});
