// npm run build
// NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/text-rate-recovery.cjs
// Built app, real HTTP/session auth, SQLite ledger, durable history and WS.
// Only Steam SDK outcomes, transport loss and the cooldown timing policy are
// controlled. No operation/SQL result or frontend function is stubbed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { EventEmitter, once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const { createAuthStore } = require('../../dist/src/auth/store');
const { createSessionManager } = require('../../dist/src/auth/session');
const { createHistoryStorage } = require('../../dist/src/storage/history-storage');
const { createChatService } = require('../../dist/src/server/chat-service');
const { SendOperations } = require('../../dist/src/server/send-operations');
const { splitTextMessage } = require('../../dist/src/server/text-message-limit');
const SteamID = require('steamid');
const account = '76561198000000009', peer = '76561198000000001', other = '76561198000000002';
const endpoint = '/api/text-send-operations';
const quiet = { info() {}, warn() {}, error() {} };
const original = 'Private immutable rate recovery :Khappy: [raw] 中文\nsecond  line';
const longText = '第一段：' + '甲'.repeat(1300) + '\n第二段：' + '乙'.repeat(1300) + '\n第三段：' + '😀'.repeat(1000);
const budgetText = longText + '\n必须保持排队的后续段落：' + '尾'.repeat(2400);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

async function until(check, label = 'condition', timeoutMs = 18000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { if (await check()) return; await delay(20); }
  assert.fail(`Timed out waiting for ${label}`);
}

async function fixture(browser, width, name, options, run) {
  const dir = await mkdtemp(join(tmpdir(), 'text-rate-recovery-browser-'));
  const storePath = join(dir, 'text-send-operations.sqlite');
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const user = auth.createInitialAdmin({ username: 'rate-recovery-test', password: 'password123' });
  auth.upsertSteamAccount({ steamId: account, setActive: true });
  const sessions = createSessionManager({ store: auth });
  const cookie = sessions.createSetCookie(user).split(';')[0];
  const storage = createHistoryStorage({ dbPath: join(dir, 'history'), logPath: join(dir, 'chat.jsonl'), logger: quiet });
  const network = { posts: [], retries: [], gets: [], legacy: [], configs: [], errors: [],
    loseRetry: false, lostRetries: 0, breakReads: false, readFaults: 0, receipts: false,
    delayQueuedReply: false, delayedQueuedReplies: 0 };
  const sdk = { calls: [], images: [], events: [], policy: () => 'hold' };
  const steamUser = Object.assign(new EventEmitter(), { steamID: new SteamID(account), myFriends: { [peer]: 1, [other]: 1 }, users: {},
    chat: { sendFriendMessage(id, message, callback) {
      const attempt = sdk.calls.filter(call => call.message === message).length + 1;
      const call = { id, message, attempt, at: Date.now(), finished: false,
        finish(outcome = 'sent') {
          assert.equal(call.finished, false, 'SDK callback resolves once'); call.finished = true;
          sdk.events.push({ kind: outcome, message, at: Date.now() });
          if (outcome === 'sent') callback(null, { modified_message: message, server_timestamp: new Date(), ordinal: sdk.calls.length });
          else callback(outcome === 'unknown' ? new Error('Fixture acknowledgement lost')
            : Object.assign(new Error(outcome === 'rate' ? 'RateLimitExceeded' : 'Explicit rejection'), { eresult: outcome === 'rate' ? 84 : 8 }));
        } };
      sdk.calls.push(call); const outcome = sdk.policy(call); if (outcome !== 'hold') call.finish(outcome);
    }, getFriendMessageHistory(_id, _options, callback) { callback(null, { messages: [] }); } } });
  let service, context, page, base, ledger;
  const originalPrepare = DatabaseSync.prototype.prepare, originalRateLimited = SendOperations.prototype.rateLimited;
  DatabaseSync.prototype.prepare = function(sql) {
    if (this.location('main') === storePath) ledger = this;
    return originalPrepare.call(this, sql);
  };
  const rateEvents = [];
  SendOperations.prototype.rateLimited = function(id, milliseconds) {
    // Test-time policy: translate only the real method's synchronous clock
    // origin to reduce its 30s minimum to 1.2s. The original max/expiry/map
    // algorithm runs and every server/browser barrier uses real elapsed time.
    const now = Date.now, shifted = now() - 30000 + (options.cooldownMs || 1200);
    let deadline; Date.now = () => shifted;
    try { deadline = originalRateLimited.call(this, id, milliseconds); }
    finally { Date.now = now; }
    rateEvents.push({ account: id, deadline, at: Date.now() }); return deadline;
  };
  try {
    await until(() => storage.canSend(), 'real history readiness');
    storage.append({ steamAccountId: account, id: peer, name: 'Rate recovery fixture', eventId: '1'.repeat(32),
      message: 'Local fixture conversation', sentAt: '2026-01-01T00:00:00Z' });
    storage.append({ steamAccountId: account, id: other, name: 'Other fixture conversation', eventId: '2'.repeat(32),
      message: 'Another local conversation', sentAt: '2025-12-31T00:00:00Z' });
    await until(() => storage.status().rocksdb.durable >= 2, 'durable fixture conversations');
    service = createChatService({ authStore: auth, sessionManager: sessions, historyStorage: storage, steamUser,
      textSendStorePath: storePath, imageEmoteDir: join(dir, 'emotes'), inventoryCacheDir: join(dir, 'inventory'),
      config: { host: '127.0.0.1', port: 0, wsHeartbeatMs: 0 }, logger: quiet,
      getSelfName: async () => 'Fixture self', getUserInfo: async id => ({ player_name: id === peer ? 'Rate recovery fixture' : 'Fixture self' }),
      getEmoticons: async () => ({ emoticons: [], stickers: [] }),
      steamCommunity: { sendImageToUser(_id, _image, callback) {
        sdk.images.push({ at: Date.now() }); sdk.events.push({ kind: 'image', at: Date.now() });
        callback(null, 'https://images.steamusercontent.com/fixture.png');
      } },
      steamLoginService: { getStatus: () => ({ status: 'online', steamId: account }), ensureOnline() {} },
      textSendOperationOptions: { tickMs: 5, windowMs: 60000, resultMs: 60000 } });
    service.start(); await once(service.server, 'listening'); base = `http://127.0.0.1:${service.server.address().port}`;
    context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      // Resolve fixture preview pixels locally, including the app's image
      // proxy, so rendering an SDK Ack never downloads from real Steam.
      if (url.origin === base && url.pathname === '/proxy/image') return route.fulfill({ contentType: 'image/png', body: png });
      return url.origin === base ? route.continue() : route.abort('blockedbyclient');
    });
    const separator = cookie.indexOf('=');
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: base }]);
    page = await context.newPage(); page.setDefaultTimeout(15000); const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    // Keep real authenticated WS/history traffic. Most cases suppress text
    // receipts to require HTTP evidence. Ambiguity cases open this transport
    // after observing 503 to test genuine late background receipts separately
    // from the race between an initial HTTP response and earlier WS hints.
    await page.routeWebSocket(/\/ws(?:\?|$)/, socket => {
      const upstream = socket.connectToServer();
      upstream.onMessage(data => {
        let payload; try { payload = JSON.parse(String(data)); } catch { /* forward non-JSON */ }
        if (network.receipts || payload?.type !== 'text_send_operation') socket.send(data);
      });
      socket.onMessage(data => upstream.send(data));
    });
    await page.route(/\/api\/(?:config|auth\/me)$/, async route => {
      const response = await route.fetch(), json = await response.json();
      const config = new URL(route.request().url()).pathname === '/api/config' ? json : json.config;
      assert.equal(config.textSendOperations, true); assert.equal(config.textSendRecovery, true);
      assert.equal(config.textRateLimitRecovery, true, 'build the parent rate-recovery implementation first');
      network.configs.push({ ...config });
      if (options.capability === false) config.textRateLimitRecovery = false;
      await route.fulfill({ response, json });
    });
    await page.route(/\/api\/text-send-operations(?:\/[a-f0-9]{32}(?:\/retry)?)?$/, async route => {
      try {
        const request = route.request(), path = new URL(request.url()).pathname;
        const isRetry = request.method() === 'POST' && path.endsWith('/retry');
        const record = { path, at: Date.now(), body: request.method() === 'POST' ? request.postDataJSON() : undefined };
        if (request.method() === 'POST') (isRetry ? network.retries : network.posts).push(record);
        if (request.method() === 'GET' && network.breakReads) {
          assert.ok(ledger, 'observe the real SQLite connection'); ledger.exec('DROP TABLE text_send_successes'); network.breakReads = false;
        }
        const response = await route.fetch();
        const view = await response.json(); record.status = response.status(); record.view = view;
        if (network.delayQueuedReply && request.method() === 'POST' && !isRetry && view.state === 'queued') {
          // Deliver a real failed WS observation before the older original
          // queued HTTP response, rather than relying on incidental ordering.
          await page.waitForFunction(({ id, version }) => {
            const entry = [...outgoingMessages.values()].find(value => value.textOperation?.id === id);
            return entry?.textOperation?.state === 'failed' && entry.textOperation.version > version;
          }, { id: view.id, version: view.version });
          network.delayedQueuedReplies++;
        }
        if (request.method() === 'GET') { network.gets.push(record); if (response.status() === 503) network.readFaults++; }
        if (isRetry && network.loseRetry) {
          network.loseRetry = false; network.lostRetries++;
          assert.equal(response.status(), 202, '503 must hide a genuinely accepted CAS');
          return route.fulfill({ status: 503, contentType: 'text/plain', body: 'Fixture accepted reply lost' });
        }
        return route.fulfill({ response, json: view });
      } catch (error) {
        network.errors.push(String(error)); await route.abort('failed').catch(() => {});
      }
    });
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/message' && request.method() === 'POST') network.legacy.push(request.postData());
    });
    await page.addInitScript(peer => {
      localStorage.setItem('steam-chat.view', 'chat'); localStorage.setItem('steam-chat.target', peer);
    }, peer);
    const open = async () => {
      await page.goto(base);
      await page.waitForFunction(() => {
        if (document.querySelector('#messageInput')?.getClientRects().length) return true;
        const item = document.querySelector('.list-item');
        if (!item?.getClientRects().length) return false; item.click(); return true;
      });
      await page.locator('#messageInput').waitFor();
    };
    const row = id => page.locator(`[data-operation-id="${id}"][data-outgoing-id]`);
    const send = async (text = original) => {
      const count = network.posts.length;
      await page.locator('#messageInput').fill(text); await page.locator('#sendButton').click();
      await until(() => network.posts.length > count, 'original HTTP submission'); return network.posts[count].body.operationId;
    };
    const status = async id => {
      const response = await fetch(`${base}${endpoint}/${id}`, { headers: { Cookie: cookie } });
      assert.equal(response.status, 200); return response.json();
    };
    const serverState = async (id, expected) => {
      await until(async () => (await status(id)).state === expected, `real server ${expected}`); return status(id);
    };
    const settled = async id => {
      await serverState(id, 'sent');
      await page.waitForFunction(id => {
        const row = document.querySelector(`[data-operation-id="${id}"][data-outgoing-id]`);
        return !row || row.dataset.sendState === 'sent';
      }, id);
    };
    const processing = async id => {
      await until(async () => /秒后自动重试/.test(await row(id).innerText()), 'visible automatic recovery countdown');
      assert.equal(await row(id).getAttribute('data-send-state'), 'sending', 'cooling is a processing state');
      assert.match(await row(id).innerText(), /\d+秒后自动重试.*[0-3]\/3/);
      await row(id).getByRole('button', { name: /停止自动重试|暂停后续发送/ }).waitFor();
    };
    const metadata = async id => {
      const entries = await page.evaluate(() => Object.entries(sessionStorage));
      assert.doesNotMatch(JSON.stringify(entries), /Private immutable rate recovery|originalText|retryText|"msg"|"message"|甲|乙|😀|尾/);
      const rows = entries.filter(([key]) => key.startsWith('steam-chat.text-send-operations.')).flatMap(([, value]) => JSON.parse(value));
      assert.equal(rows.filter(row => row.operationId === id).length, 1, 'persist the original identity once');
      for (const row of rows) assert.ok(Object.keys(row).every(key => ['operationId', 'peerId', 'createdAt', 'thread', 'confirmedSent'].includes(key)));
    };
    const pasteImage = async () => page.locator('#messageInput').evaluate((input, bytes) => {
      const data = new DataTransfer(); data.items.add(new File([new Uint8Array(bytes)], 'after-text.png', { type: 'image/png' }));
      input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    }, [...png]);
    const check = async id => {
      await row(id).getByRole('button', { name: '检查发送结果', exact: true }).click();
    };
    await open();
    const request = (path, body) => fetch(base + path, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    await run({ page, network, sdk, rateEvents, row, send, status, serverState, settled, processing, metadata, pasteImage, check, open, request });
    assert.deepEqual(pageErrors, []); assert.deepEqual(network.errors, []); assert.equal(network.legacy.length, 0);
    // All automatic writes must use an eligible observation of the SAME ID
    // and version. A new version may be retried; an old version never is.
    const versions = new Set();
    for (const retry of network.retries) {
      assert.deepEqual(Object.keys(retry.body), ['expectedVersion']); assert.ok(Number.isSafeInteger(retry.body.expectedVersion));
      assert.ok(retry.body.expectedVersion > 0);
      const id = retry.path.split('/').at(-2), key = `${id}:${retry.body.expectedVersion}`;
      assert.equal(versions.has(key), false, 'never blindly repeat a version'); versions.add(key);
      const failed = [...network.posts, ...network.gets].find(read => read.view?.id === id
        && read.view.version === retry.body.expectedVersion && read.view.state === 'failed');
      assert.ok(failed, 'CAS uses an actually observed failed version');
      assert.equal(failed.view.retryable, true); assert.notEqual(failed.view.recovered, true);
      assert.equal(failed.view.code, 'steam_rate_limited');
      assert.ok(network.posts.some(post => post.body.operationId === id), 'no replacement retry identity');
      assert.ok(retry.at >= failed.view.retryAt, 'HTTP retry cannot precede the absolute account deadline');
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal overflow');
    console.log(`PASS ${width}px ${name}: posts=${network.posts.length} retries=${network.retries.length} sdk=${sdk.calls.length} images=${sdk.images.length}`);
  } catch (error) {
    console.error(`FAIL ${width}px ${name}: ${JSON.stringify({
      posts: network.posts.map(post => [post.body.operationId, post.status, post.view?.state]),
      retries: network.retries.map(retry => [retry.path, retry.body.expectedVersion, retry.status]),
      gets: network.gets.map(get => [get.view.id, get.status, get.view.state, get.view.version]),
      sdk: sdk.calls.map(call => [call.attempt, call.finished]), errors: network.errors })}`);
    throw error;
  } finally {
    await context?.close();
    for (const call of sdk.calls) if (!call.finished) call.finish('unknown');
    await service?.stop(); await storage.close(); auth.close();
    DatabaseSync.prototype.prepare = originalPrepare; SendOperations.prototype.rateLimited = originalRateLimited;
    await rm(dir, { recursive: true, force: true });
  }
}

const cases = [];
cases.push(['real rate-failure WS overtakes queued HTTP without disabling automatic retry', {}, async f => {
  f.network.receipts = true; f.network.delayQueuedReply = true;
  f.sdk.policy = call => call.attempt === 1 ? 'rate' : 'sent';
  const id = await f.send();
  await f.processing(id); await f.settled(id);
  assert.equal(f.network.delayedQueuedReplies, 1);
  assert.equal(f.network.posts.length, 1); assert.equal(f.network.retries.length, 1);
  assert.equal(f.sdk.calls.length, 2); assert.equal(f.sdk.calls[1].message, f.sdk.calls[0].message);
}]);
cases.push(['single rate84 waits, retries original CAS once, and retains body-free identity', {}, async f => {
  const id = await f.send(); await until(() => f.sdk.calls.length === 1, 'first SDK boundary'); await f.metadata(id);
  f.sdk.policy = () => 'sent'; f.sdk.calls[0].finish('rate'); await f.processing(id);
  await f.page.locator('#messageInput').fill('Unrelated newer draft');
  await f.settled(id);
  assert.equal(f.network.posts.length, 1); assert.equal(f.network.retries.length, 1);
  assert.equal(f.network.retries[0].path, `${endpoint}/${id}/retry`);
  assert.deepEqual(f.sdk.calls.map(call => call.message), [original, original]);
  assert.ok(f.sdk.calls[1].at >= f.rateEvents[0].deadline, 'SDK also waits for cooling');
  assert.equal(await f.page.locator('#messageInput').inputValue(), 'Unrelated newer draft');
}]);

cases.push(['long text preserves sent prefix, retries segment two, then releases suffix and image in order', {}, async f => {
  const parts = splitTextMessage(longText); assert.equal(parts.length, 3);
  f.sdk.policy = call => call.message === parts[1] ? 'hold' : 'sent'; await f.pasteImage(); await f.send(longText);
  await until(() => f.network.posts.length === 2 && f.sdk.calls.length === 2, 'confirmed prefix and current segment');
  const id = f.network.posts[1].body.operationId;
  f.sdk.policy = () => 'sent'; f.sdk.calls[1].finish('rate'); await f.processing(id); await f.metadata(id);
  await until(() => f.sdk.images.length === 1, 'image released after healthy text recovery');
  await f.settled(f.network.posts.at(-1).body.operationId);
  assert.deepEqual(f.network.posts.map(post => post.body.msg), parts);
  assert.deepEqual(f.sdk.calls.map(call => call.message), [parts[0], parts[1], parts[1], parts[2]]);
  assert.equal(f.network.retries.length, 1); assert.equal(f.network.retries[0].path, `${endpoint}/${id}/retry`);
  assert.deepEqual(f.sdk.events.map(event => event.kind), ['sent', 'rate', 'sent', 'sent', 'image']);
  assert.ok(f.network.posts[2].at >= f.sdk.events[2].at + 950, 'suffix keeps confirmed-send spacing');
}]);

cases.push(['GET adopts a newer shared cooldown without changing the failed version or restarting its delay', { cooldownMs: 2500 }, async f => {
  const id = await f.send(); await until(() => f.sdk.calls.length === 1, 'original SDK call');
  const secondId = randomBytes(16).toString('hex');
  const response = await f.request(endpoint, { operationId: secondId, id: other, msg: 'Other account task', steamAccountId: account });
  assert.equal(response.status, 202); await until(() => f.sdk.calls.length === 2, 'other task already inside SDK');
  f.sdk.calls[0].finish('rate'); await f.processing(id);
  const failed = await f.status(id); await delay(200); f.sdk.calls[1].finish('rate');
  const extension = await f.serverState(secondId, 'failed'); assert.ok(extension.retryAt > failed.retryAt);
  f.sdk.policy = () => 'sent'; await f.settled(id);
  assert.equal(f.network.posts.length, 1); assert.equal(f.network.retries.length, 1);
  assert.ok(f.network.retries[0].at >= extension.retryAt);
  const observations = f.network.gets.filter(get => get.view.id === id && get.view.state === 'failed');
  assert.ok(observations.some(get => get.view.retryAt === failed.retryAt));
  assert.ok(observations.some(get => get.view.retryAt === extension.retryAt));
  assert.ok(observations.every(get => get.view.version === failed.version), 'projection never consumes a CAS version');
  assert.ok(f.network.retries[0].at < extension.retryAt + 3000, 'refreshes converge instead of restarting a relative wait');
  assert.deepEqual(f.sdk.calls.map(call => call.message), [original, 'Other account task', original]);
}]);

cases.push(['three retry writes are shared across failed segments (2+1), never reset for the next segment', {}, async f => {
  const parts = splitTextMessage(budgetText); assert.ok(parts.length >= 4);
  f.sdk.policy = call => call.message === parts[1] && call.attempt < 3 || call.message === parts[2] ? 'rate' : 'sent';
  await f.pasteImage(); await f.send(budgetText);
  await until(() => f.network.retries.length >= 3 && f.sdk.calls.length >= 6, '2+1 shared retry budget');
  const current = f.network.posts[2].body.operationId;
  await until(async () => await f.row(current).getAttribute('data-send-state') === 'failed'
    && !(await f.row(current).innerText()).includes('秒后自动重试'), 'global retry budget stops processing');
  await delay(2400);
  assert.equal(f.network.retries.length, 3); assert.equal(f.network.posts.length, 3); assert.equal(f.sdk.images.length, 0);
  assert.deepEqual(f.sdk.calls.map(call => call.message), [parts[0], parts[1], parts[1], parts[1], parts[2], parts[2]]);
  assert.deepEqual(f.network.retries.map(retry => retry.path), [1, 1, 2].map(index => `${endpoint}/${f.network.posts[index].body.operationId}/retry`));
}]);

cases.push(['the original 180-second deadline survives confirmed segment boundaries', {}, async f => {
  // Only the caller budget clock jumps. Cooldown expiry is still real server
  // time; this case never fast-forwards a server cooldown with browser timers.
  await f.page.clock.install({ time: new Date() });
  const parts = splitTextMessage(budgetText), began = await f.page.evaluate(() => Date.now());
  f.sdk.policy = call => call.message === parts[1] ? 'hold' : call.message === parts[0] ? 'sent' : 'rate';
  await f.pasteImage(); await f.send(budgetText);
  await until(() => f.sdk.calls.length === 2, 'second segment SDK boundary');
  await f.page.clock.setSystemTime(new Date(began + 181000)); f.sdk.calls[1].finish('sent');
  await delay(4500);
  assert.equal(f.network.retries.length, 0, 'a new segment cannot grant a new 180-second deadline');
  assert.ok(f.network.posts.length <= 3); assert.equal(f.sdk.images.length, 0);
}]);

for (const stop of ['pause', 'reload']) cases.push([`${stop} while cooling revokes caller; startup/background reads never retry`, {}, async f => {
  const parts = splitTextMessage(longText); f.sdk.policy = call => call.message === parts[1] ? 'hold' : 'sent';
  await f.pasteImage(); await f.send(longText); await until(() => f.sdk.calls.length === 2, 'current segment SDK');
  const id = f.network.posts[1].body.operationId; f.sdk.calls[1].finish('rate'); await f.processing(id); await f.metadata(id);
  if (stop === 'pause') await f.row(id).getByRole('button', { name: '暂停后续发送', exact: true }).click();
  else await f.open();
  await delay(3000);
  assert.equal(f.network.retries.length, 0); assert.equal(f.network.posts.length, 2);
  assert.equal(f.sdk.calls.length, 2); assert.equal(f.sdk.images.length, 0);
  if (stop === 'reload') assert.ok(f.network.gets.some(get => get.view.id === id && get.view.state === 'failed'), 'restoration performs read-only GET');
}]);

cases.push(['switching peer while cooling permanently ends the original caller even after returning', {}, async f => {
  const parts = splitTextMessage(longText); f.sdk.policy = call => call.message === parts[1] ? 'hold' : 'sent';
  await f.pasteImage(); await f.send(longText); await until(() => f.sdk.calls.length === 2, 'second segment SDK');
  const id = f.network.posts[1].body.operationId; f.sdk.calls[1].finish('rate'); await f.processing(id);
  const switchPeer = async target => {
    const back = f.page.getByRole('button', { name: '返回会话列表', exact: true });
    if (await back.isVisible()) await back.click();
    await f.page.locator(`.list-item[data-peer-id="${target}"]`).click();
  };
  await switchPeer(other); await switchPeer(peer); await delay(3000);
  assert.equal(f.network.retries.length, 0); assert.equal(f.network.posts.length, 2);
  assert.equal(f.sdk.calls.length, 2); assert.equal(f.sdk.images.length, 0);
}]);

for (const outcome of ['unknown', 'rejected']) cases.push([`${outcome} SDK evidence never qualifies for automatic rate recovery`, {}, async f => {
  f.sdk.policy = () => outcome; await f.pasteImage(); const id = await f.send(longText);
  const expected = outcome === 'unknown' ? 'unknown' : 'failed'; await f.serverState(id, expected);
  await until(async () => await f.row(id).getAttribute('data-send-state') === expected, 'non-rate UI state');
  if (outcome === 'unknown') await f.check(id);
  await delay(1800); assert.equal(f.network.retries.length, 0); assert.equal(f.network.posts.length, 1);
  assert.equal(f.sdk.calls.length, 1); assert.equal(f.sdk.images.length, 0);
}]);

cases.push(['real SQLite read fault after SDK84 stops the caller before any CAS', {}, async f => {
  await f.pasteImage(); const id = await f.send(longText); await until(() => f.sdk.calls.length === 1, 'first SDK call');
  f.network.breakReads = true; f.sdk.calls[0].finish('rate');
  await until(() => f.network.readFaults > 0, 'real HTTP503 from damaged SQLite schema');
  await until(async () => await f.row(id).getAttribute('data-send-state') === 'unknown', 'read failure ends caller');
  await delay(2400); assert.equal(f.network.retries.length, 0); assert.equal(f.network.posts.length, 1);
  assert.equal(f.sdk.calls.length, 1); assert.equal(f.sdk.images.length, 0);
}]);

for (const late of ['sent', 'rate']) cases.push([`accepted retry reply 503 then ${late} cannot revive caller or release suffix/images`, {}, async f => {
  const parts = splitTextMessage(longText); f.sdk.policy = call => call.message === parts[0] ? 'sent' : 'hold';
  await f.pasteImage(); await f.send(longText); await until(() => f.sdk.calls.length === 2, 'second segment');
  const id = f.network.posts[1].body.operationId; f.network.loseRetry = true; f.sdk.calls[1].finish('rate');
  await until(() => f.network.lostRetries === 1 && f.sdk.calls.length === 3, 'real accepted CAS hidden by 503');
  await until(() => f.network.gets.some(get => get.view.id === id && get.view.version > 3 && get.view.state === 'sending'), 'read-only check after ambiguous CAS');
  f.network.receipts = true;
  f.sdk.calls[2].finish(late); await f.serverState(id, late === 'sent' ? 'sent' : 'failed');
  // Real background WS receipts update the UI without a user action. Even a
  // newer eligible failed version cannot grant permission after that 503.
  if (late === 'sent') await f.settled(id);
  else await until(async () => await f.row(id).getAttribute('data-send-state') === 'failed', 'fresh rate failure is visible');
  await delay(2600); assert.equal(f.network.retries.length, 1); assert.equal(f.network.posts.length, 2);
  assert.equal(f.sdk.calls.length, 3); assert.equal(f.sdk.images.length, 0);
}]);

cases.push(['capability false retains manual same-ID retry after cooldown without automatic startup recovery', { capability: false }, async f => {
  const id = await f.send(); await until(() => f.sdk.calls.length === 1, 'SDK boundary'); f.sdk.calls[0].finish('rate');
  await until(async () => await f.row(id).getAttribute('data-send-state') === 'failed', 'manual failure');
  assert.equal(await f.row(id).getByRole('button', { name: '停止自动重试', exact: true }).count(), 0);
  await delay(2500); assert.equal(f.network.retries.length, 0); await f.metadata(id);
  f.sdk.policy = () => 'sent';
  await f.row(id).getByRole('button', { name: '重试发送', exact: true }).click(); await f.settled(id);
  assert.equal(f.network.posts.length, 1); assert.equal(f.network.retries.length, 1); assert.equal(f.sdk.calls.length, 2);
}]);

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] }); let failures = 0, passed = 0;
  try {
    for (const width of [1440, 390]) for (const [name, options, scenario] of cases) {
      try { await fixture(browser, width, name, options, scenario); passed++; }
      catch (error) { failures++; console.error(error); }
    }
  } finally { await browser.close(); }
  console.log(`text-rate-recovery browser: ${passed} passed, ${failures} failed (1440px / 390px)`);
  assert.equal(failures, 0, `${failures} browser rate recovery regressions failed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
