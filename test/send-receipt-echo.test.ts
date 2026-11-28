import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createHistoryStorage } from '../src/storage/history-storage';
import { steamEventKey } from '../src/storage/history-message';
const { createAuthStore } = require('../src/auth/store');
const { createSessionManager } = require('../src/auth/session');
const { createChatService } = require('../src/server/chat-service');
const SteamCommunity = require('steamcommunity');
const account = '76561198000000001', peer = '76561198000000002';
const image = `https://images.steamusercontent.com/ugc/123/${'a'.repeat(40)}/`;
const markup = `[img src=${image} thumbnail_src=${image}?imw=512][url=${image}]${image}[/url][/img]`;
const quiet = { info() {}, warn() {}, error() {} };
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
async function until(check: () => Promise<boolean> | boolean) {
  for (let n = 0; n < 500; n++) { if (await check()) return; await delay(10); }
  assert.fail('Timed out waiting for echoed image receipt');
}

test('an echo-first BBCode canonical history event remains the exact receipt result after service restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'receipt-echo-'));
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const user = auth.createInitialAdmin({ username: 'echo-test', password: 'password123' });
  auth.upsertSteamAccount({ steamId: account, setActive: true });
  const sessions = createSessionManager({ store: auth });
  const cookie = sessions.createSetCookie(user).split(';')[0];
  const storage = createHistoryStorage({ logPath: join(dir, 'chat.jsonl'), dbPath: join(dir, 'db'), logger: quiet });
  const community = new SteamCommunity(); community.getSessionID = () => 'fixture';
  let commits = 0;
  community.request = (options: any, reply: (...args: any[]) => void) => {
    if (options.uri.includes('beginfileupload')) return reply(null, { statusCode: 200, headers: {} }, {
      success: 1, hmac: 'fixture', timestamp: 1, result: { ugcid: '1', url_host: 'upload.invalid', url_path: '/image', request_headers: [], use_https: true }
    });
    if (options.method === 'PUT') return reply(null, { statusCode: 200, headers: {} }, '');
    commits++;
    const at = new Date();
    // Exercise the real canonicalization layer before the upload acknowledgement.
    void storage.appendSteamImage!({ steamAccountId: account, id: peer, type: 'message', echo: true,
      name: 'Sender', message: markup, ordinal: 1, sentAt: at.toISOString(), imageSendSource: 'echo',
      steamEventKey: steamEventKey(account, peer, true, markup, at, 1)
    }).then(() => reply(null, { statusCode: 200, headers: {} }, { success: 1, result: { success: 1, details: { url: image } } }),
      error => reply(error));
  };
  let service: any;
  let base = '';
  const start = async () => {
    service = createChatService({ authStore: auth, sessionManager: sessions, historyStorage: storage, steamCommunity: community,
      imageEmoteDir: join(dir, 'emotes'), chatConfig: { host: '127.0.0.1', port: 0 }, logger: quiet,
      steamLoginService: { getStatus: () => ({ status: 'online', steamId: account }), ensureOnline() {} },
      sendOperationOptions: { tickMs: 3 } });
    service.start(); await once(service.server, 'listening'); base = `http://127.0.0.1:${service.server.address().port}`;
  };
  t.after(async () => { await service?.stop(); await storage.close(); auth.close(); await rm(dir, { recursive: true, force: true }); });
  await until(() => storage.canSend()); await start();
  const request = (path: string, body?: unknown) => fetch(base + path, { headers: { Cookie: cookie, Connection: 'close' },
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) });
  const op = await (await request('/api/send-operations', { kind: 'image', id: peer, steamAccountId: account })).json();
  assert.equal((await request(`/api/send-operations/${op.id}/start`, { img: png })).status, 202);
  let original: any;
  await until(async () => { original = await (await request(`/api/send-operations/${op.id}`)).json(); return original.state === 'sent'; });
  assert.equal(original.item.type, 'message'); assert.equal(original.item.message, markup);
  await until(() => storage.status().rocksdb.durable >= 2);
  await service.stop(); await start();
  const response = await request(`/api/send-operations/${op.id}`);
  assert.equal(response.status, 200);
  const recovered = await response.json();
  assert.equal(recovered.recovered, true); assert.equal(recovered.state, 'sent');
  assert.equal(recovered.item.eventId, original.item.eventId); assert.equal(recovered.item.type, 'message');
  assert.equal(recovered.item.message, markup); assert.equal(commits, 1);
  const history = await storage.history({ steamAccountId: account, id: peer });
  assert.equal(history.items.length, 1); assert.equal(history.items[0].eventId, recovered.item.eventId);
});
