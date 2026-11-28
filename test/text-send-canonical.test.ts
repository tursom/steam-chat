import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createHistoryStorage } from '../src/storage/history-storage';
const { createAuthStore } = require('../src/auth/store');
const { createSessionManager } = require('../src/auth/session');
const { createChatService } = require('../src/server/chat-service');
const SteamID = require('steamid');
const account = '76561198000000001', peer = '76561198000000002';
const rawText = 'https://example.test/confirmed-link';
const wrapper = `[url=${rawText}]${rawText}[/url]`;
const quiet = { info() {}, warn() {}, error() {} };
async function until(check: () => Promise<boolean> | boolean) {
  for (let n = 0; n < 500; n++) { if (await check()) return; await delay(10); }
  assert.fail('Timed out waiting for canonical text result');
}

test('SDK acknowledgement is enriched with the exact echo-first history event and survives restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'text-task-canonical-'));
  const auth = createAuthStore({ dbPath: join(directory, 'auth.sqlite') });
  const user = auth.createInitialAdmin({ username: 'canonical-test', password: 'password123' });
  auth.upsertSteamAccount({ steamId: account, setActive: true });
  const sessions = createSessionManager({ store: auth });
  const cookie = sessions.createSetCookie(user).split(';')[0];
  const storage = createHistoryStorage({ logPath: join(directory, 'chat.jsonl'), dbPath: join(directory, 'db'), logger: quiet });
  const at = new Date();
  let calls = 0;
  const steamUser = Object.assign(new EventEmitter(), { steamID: new SteamID(account), myFriends: { [peer]: 1 }, users: {}, chat: {
    async sendFriendMessage() { calls++; return { modified_message: rawText, server_timestamp: at, ordinal: 7 }; }
  } });
  let service: any, base = '';
  const start = async () => {
    service = createChatService({ authStore: auth, sessionManager: sessions, steamUser, historyStorage: storage,
      imageEmoteDir: join(directory, 'emotes'), config: { host: '127.0.0.1', port: 0, wsHeartbeatMs: 0 }, logger: quiet,
      getSelfName: async () => 'Current self',
      steamLoginService: { getStatus: () => ({ status: 'online', steamId: account }), ensureOnline() {} } });
    service.start(); await once(service.server, 'listening'); base = `http://127.0.0.1:${service.server.address().port}`;
  };
  t.after(async () => { await service?.stop(); await storage.close(); auth.close(); await rm(directory, { recursive: true, force: true }); });
  await until(() => storage.canSend());
  const canonical = await storage.append({ steamAccountId: account, id: peer, type: 'message', echo: true,
    message: wrapper, name: 'Original echo name', sentAt: at.toISOString(), ordinal: 7 });
  await until(() => storage.status().rocksdb.durable >= 1);
  await start();
  const request = (path: string, body?: unknown) => fetch(base + path, { headers: { Cookie: cookie, Connection: 'close' },
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) });
  const id = 'a'.repeat(32);
  assert.equal((await request('/api/text-send-operations', { operationId: id, id: peer, msg: rawText, steamAccountId: account })).status, 202);
  let view: any;
  await until(async () => {
    view = await (await request(`/api/text-send-operations/${id}`)).json();
    return view.state === 'sent' && view.item?.eventId === canonical.eventId;
  });
  const { persistence: _diagnostic, ...immutableCanonical } = canonical;
  assert.deepEqual(view.item, immutableCanonical);
  assert.equal(view.originalText, rawText);
  await service.stop(); await start();
  const recovered = await (await request(`/api/text-send-operations/${id}`)).json();
  assert.equal(recovered.recovered, true); assert.equal(recovered.state, 'sent');
  assert.deepEqual(recovered.item, immutableCanonical);
  assert.equal(recovered.originalText, rawText); assert.equal(calls, 1);
  const history = await storage.history({ steamAccountId: account, id: peer });
  assert.equal(history.items.length, 1); assert.equal(history.items[0].eventId, canonical.eventId);
});
