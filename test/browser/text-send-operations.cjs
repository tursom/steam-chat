// npm run build
// NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/text-send-operations.cjs
// Real local service, sessions, SQLite ledger, history storage and built app.
// Only Steam's SDK boundary and selected HTTP/WS replies are fault-injected.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createAuthStore } = require('../../dist/src/auth/store');
const { createSessionManager } = require('../../dist/src/auth/session');
const { createHistoryStorage } = require('../../dist/src/storage/history-storage');
const { createChatService } = require('../../dist/src/server/chat-service');
const { splitTextMessage } = require('../../dist/src/server/text-message-limit');
const SteamID = require('steamid');
const account = '76561198000000009', peer = '76561198000000001';
const endpoint = '/api/text-send-operations';
const quiet = { info() {}, warn() {}, error() {} };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const longText = '第一段：' + '甲'.repeat(1300) + '\n第二段：' + '乙'.repeat(1300) + '\n第三段：' + '😀'.repeat(1000);
async function until(check, message = 'condition', timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await check()) return; await delay(10); }
  assert.fail(`Timed out waiting for ${message}`);
}

async function fixture(browser, width, run) {
  const dir = await mkdtemp(join(tmpdir(), 'text-operation-browser-'));
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const user = auth.createInitialAdmin({ username: 'text-test', password: 'password123' });
  auth.upsertSteamAccount({ steamId: account, setActive: true });
  const sessions = createSessionManager({ store: auth });
  const storage = createHistoryStorage({ dbPath: join(dir, 'history'), logPath: join(dir, 'chat.jsonl'), logger: quiet });
  const sdk = { mode: 'success', calls: [], imageCalls: 0, pending: [], selfMetadataDelayMs: 0 };
  const steamUser = Object.assign(new EventEmitter(), { steamID: new SteamID(account), myFriends: { [peer]: 1 }, users: {},
    chat: { sendFriendMessage(id, message, callback) {
      sdk.calls.push({ id, message, at: Date.now() });
      const finish = () => callback(null, { modified_message: message, server_timestamp: new Date(), ordinal: sdk.calls.length });
      if (sdk.mode === 'hold') sdk.pending.push({ callback, finish });
      else if (sdk.mode === 'unknown') callback(new Error('Fixture lost SDK acknowledgement'));
      else if (sdk.mode === 'failed') callback(Object.assign(new Error('Fixture explicit rejection'), { eresult: 8 }));
      else finish();
    }, getFriendMessageHistory(_id, _options, callback) { callback(null, { messages: [] }); } } });
  let service, base, port = 0;
  const start = async () => {
    service = createChatService({ authStore: auth, sessionManager: sessions, historyStorage: storage, steamUser,
      textSendStorePath: join(dir, 'text-send-operations.sqlite'), imageEmoteDir: join(dir, 'emotes'), inventoryCacheDir: join(dir, 'inventory'),
      config: { host: '127.0.0.1', port, wsHeartbeatMs: 0 }, logger: quiet,
      getUserInfo: async id => ({ player_name: id === peer ? 'Reliable text fixture' : 'Fixture self' }),
      getSelfName: async () => { if (sdk.selfMetadataDelayMs) await delay(sdk.selfMetadataDelayMs); return 'Fixture self'; },
      getEmoticons: async () => ({ emoticons: [], stickers: [] }),
      steamCommunity: { sendImageToUser(_id, _image, callback) { sdk.imageCalls++; callback(null, 'https://images.steamusercontent.com/fixture.png'); } },
      steamLoginService: { getStatus: () => ({ status: 'online', steamId: account }), ensureOnline() {} },
      textSendOperationOptions: { tickMs: 5, windowMs: 10000, resultMs: 60000 } });
    service.start(); await once(service.server, 'listening'); port = service.server.address().port;
    base = `http://127.0.0.1:${port}`;
  };
  let context;
  try {
    await until(() => storage.canSend(), 'history readiness');
    storage.append({ steamAccountId: account, id: peer, name: 'Reliable text fixture', eventId: '1'.repeat(32),
      message: 'Local fixture conversation', sentAt: '2026-01-01T00:00:00Z' });
    await until(() => storage.status().rocksdb.durable >= 1, 'fixture conversation');
    await start();
    context = await browser.newContext({ viewport: { width, height: 900 } });
    const cookie = sessions.createSetCookie(user).split(';')[0], separator = cookie.indexOf('=');
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: base }]);
    const page = await context.newPage(), errors = [], posts = [], gets = [], receipts = [], retries = [], legacy = [];
    const network = { losePost: '', loseGets: false, getFaultStatus: 0, postFaults: 0, getFaults: 0 };
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const pathname = new URL(request.url()).pathname;
      if (pathname === endpoint && request.method() === 'POST') posts.push({ body: request.postDataJSON(), at: Date.now() });
      if (pathname.startsWith(endpoint + '/') && request.method() === 'GET') gets.push(pathname);
      if (pathname.endsWith('/retry') && pathname.startsWith(endpoint)) retries.push(request.postDataJSON());
      if (pathname === '/message' && request.method() === 'POST') legacy.push(request.postData());
    });
    page.on('response', response => {
      if (response.request().method() === 'GET' && response.status() === 200
        && new URL(response.url()).pathname.startsWith(endpoint + '/')) {
        response.json().then(view => receipts.push(view), () => {});
      }
    });
    // Preserve real WS setup, authentication, history and other events. Drop
    // only task receipts so the lost-HTTP tests must actually reconcile by GET.
    await page.routeWebSocket(/\/ws(?:\?|$)/, socket => {
      const upstream = socket.connectToServer();
      upstream.onMessage(data => {
        let payload; try { payload = JSON.parse(String(data)); } catch { /* forward non-JSON */ }
        if (payload?.type !== 'text_send_operation') socket.send(data);
      });
      socket.onMessage(data => upstream.send(data));
    });
    await page.route(/\/api\/text-send-operations(?:\/[a-f0-9]{32}(?:\/retry)?)?$/, async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      if (pathname === endpoint && request.method() === 'POST' && network.losePost) {
        const fault = network.losePost; network.losePost = ''; network.postFaults++;
        const response = await route.fetch(); assert.equal(response.status(), 202, 'the real server must accept before losing the reply');
        if (fault === 'abort') return route.abort('failed');
        return route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' });
      }
      if (request.method() === 'GET' && network.loseGets) {
        network.getFaults++;
        if (network.getFaultStatus) return route.fulfill({ status: network.getFaultStatus,
          contentType: 'application/json', body: JSON.stringify({ error: 'Fixture GET unavailable' }) });
        return route.abort('failed');
      }
      return route.continue();
    });
    await page.addInitScript(peer => { localStorage.setItem('steam-chat.view', 'chat'); localStorage.setItem('steam-chat.target', peer); }, peer);
    const row = id => page.locator(`[data-operation-id="${id}"][data-outgoing-id]`);
    const open = async () => {
      await page.goto(base);
      // On mobile, restoration can open the thread and hide the list while
      // Playwright is waiting for a list click to become stable.
      await page.waitForFunction(() => {
        const input = document.querySelector('#messageInput');
        if (input?.getClientRects().length) return true;
        const conversation = document.querySelector('.list-item');
        if (!conversation?.getClientRects().length) return false;
        conversation.click(); return true;
      });
      await page.locator('#messageInput').waitFor();
      const capability = await page.evaluate(async () => (await (await fetch('/api/config')).json()).textSendOperations);
      assert.equal(capability, true, 'build the new service and web app before running this suite');
    };
    const send = async text => { await page.locator('#messageInput').fill(text); await page.locator('#sendButton').click(); };
    const status = async id => {
      // The browser's request event precedes server-side intent registration.
      let response;
      await until(async () => {
        response = await fetch(`${base}${endpoint}/${id}`, { headers: { Cookie: cookie } });
        if (response.status === 410) { await response.arrayBuffer(); return false; }
        return true;
      }, 'HTTP intent registration');
      assert.equal(response.status, 200); return response.json();
    };
    const sent = async id => {
      await until(async () => (await status(id)).state === 'sent', 'server sent');
      await page.waitForFunction(id => {
        const row = document.querySelector(`[data-operation-id="${id}"][data-outgoing-id]`);
        return !row || row.dataset.sendState === 'sent';
      }, id);
    };
    const check = async id => { await row(id).getByRole('button', { name: '检查发送结果', exact: true }).click(); };
    const restart = async () => {
      for (const pending of sdk.pending.splice(0)) pending.callback(new Error('Fixture disconnect before restart'));
      await service.stop(); await start();
    };
    await open();
    await run({ page, sdk, network, posts, gets, receipts, retries, legacy, row, send, status, sent, check, restart, open });
    assert.deepEqual(errors, []); assert.equal(legacy.length, 0, 'capable app must not fall back to /message');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal overflow');
  } finally {
    await context?.close();
    for (const pending of sdk.pending.splice(0)) pending.callback(new Error('Fixture teardown'));
    await service?.stop(); await storage.close(); auth.close(); await rm(dir, { recursive: true, force: true });
  }
}

const scenarios = [];
for (const fault of ['abort', '502']) scenarios.push([`accepted POST reply ${fault}: GET settles one SDK send`, async f => {
  f.network.losePost = fault;
  await f.send(`Private response-loss text ${fault}`); await until(() => f.posts.length === 1);
  const id = f.posts[0].body.operationId; assert.match(id, /^[a-f0-9]{32}$/);
  await f.sent(id); assert.ok(f.gets.some(path => path.endsWith(id)), 'success must have GET evidence');
  assert.equal(f.network.postFaults, 1); assert.equal(f.posts.length, 1); assert.equal(f.sdk.calls.length, 1);
  assert.equal(f.sdk.calls[0].message, f.posts[0].body.msg); assert.equal(f.retries.length, 0);
}]);

scenarios.push(['lost GET stops long-text suffix and images; recovering sent requires explicit continuation', async f => {
  const parts = splitTextMessage(longText); assert.equal(parts.length, 3);
  f.sdk.mode = 'hold'; f.network.losePost = '502'; f.network.loseGets = true;
  await f.page.locator('#messageInput').evaluate((input, bytes) => {
    const data = new DataTransfer(); data.items.add(new File([new Uint8Array(bytes)], 'must-stay-queued.png', { type: 'image/png' }));
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  }, [...png]);
  await f.send(longText); await until(() => f.posts.length === 1 && f.sdk.pending.length === 1);
  const id = f.posts[0].body.operationId;
  await until(async () => await f.row(id).getAttribute('data-send-state') === 'unknown', 'unknown after lost GET');
  assert.ok(f.network.getFaults > 0); assert.equal(f.posts[0].body.msg, parts[0]);
  await f.page.waitForTimeout(1200); assert.equal(f.posts.length, 1); assert.equal(f.sdk.imageCalls, 0);
  f.sdk.mode = 'success'; f.sdk.pending.shift().finish();
  await until(async () => (await f.status(id)).state === 'sent');
  f.network.loseGets = false; await f.check(id); await f.sent(id);
  await f.page.waitForTimeout(1300); assert.equal(f.posts.length, 1, 'background/manual GET success must not resume the suffix');
  assert.equal(f.sdk.calls.length, 1); assert.equal(f.sdk.imageCalls, 0);
  await f.page.getByRole('button', { name: '继续发送后续段落', exact: true }).click();
  await until(() => f.posts.length === 3, 'explicitly continued text suffix');
  await f.sent(f.posts[2].body.operationId);
  assert.deepEqual(f.posts.map(post => post.body.msg), parts); assert.equal(f.sdk.calls.length, 3); assert.equal(f.sdk.imageCalls, 0);
  assert.ok(f.posts[2].at - f.posts[1].at >= 950, 'continued segments retain one-second spacing');
}]);

scenarios.push(['normal long text waits for explicit sent, then spaces subsequent segments by one second', async f => {
  const parts = splitTextMessage(longText); f.sdk.mode = 'hold';
  await f.send(longText); await until(() => f.sdk.pending.length === 1 && f.posts.length === 1);
  await f.page.waitForTimeout(1200); assert.equal(f.posts.length, 1, '202 acceptance cannot release a segment');
  const acknowledged = Date.now(); f.sdk.mode = 'success'; f.sdk.pending.shift().finish();
  await until(() => f.posts.length === parts.length, 'remaining normal segments');
  await f.sent(f.posts.at(-1).body.operationId);
  assert.deepEqual(f.posts.map(post => post.body.msg), parts); assert.equal(f.sdk.calls.length, parts.length);
  assert.ok(f.posts[1].at - acknowledged >= 950, 'first continuation waits one second after confirmed sent');
  assert.ok(f.posts[2].at - f.posts[1].at >= 950); assert.equal(new Set(f.posts.map(post => post.body.operationId)).size, 3);
}]);

scenarios.push(['refresh stores identity metadata without text and recovers durable sent after service restart', async f => {
  const secret = 'sessionStorage must never contain this private original';
  f.network.losePost = 'abort'; f.network.loseGets = true;
  await f.send(secret); await until(() => f.posts.length === 1);
  const id = f.posts[0].body.operationId;
  await until(async () => await f.row(id).getAttribute('data-send-state') === 'unknown');
  const metadata = await f.page.evaluate(() => Object.entries(sessionStorage).filter(([key]) => key.startsWith('steam-chat.text-send-operations.')));
  assert.equal(metadata.length, 1); assert.doesNotMatch(JSON.stringify(metadata), /private original|originalText|retryText|"msg"|"message"/);
  const entries = JSON.parse(metadata[0][1]); assert.ok(entries.some(entry => entry.operationId === id && entry.peerId === peer));
  for (const entry of entries) assert.ok(Object.keys(entry).every(key => ['operationId', 'peerId', 'createdAt', 'thread'].includes(key)));
  await f.page.reload(); await f.row(id).getByRole('button', { name: '检查发送结果', exact: true }).waitFor();
  assert.equal(f.posts.length, 1); assert.equal(f.sdk.calls.length, 1);
  await f.restart(); f.network.loseGets = false; await f.open();
  await until(async () => (await f.status(id)).recovered === true);
  await f.sent(id); assert.equal((await f.status(id)).state, 'sent');
  const retained = await f.page.evaluate(id => Object.entries(sessionStorage).filter(([key]) => key.startsWith('steam-chat.text-send-operations.')).some(([, value]) => value.includes(id)), id);
  assert.equal(retained, false, 'recovered sent removes the unknown identity hint');
  assert.equal(f.posts.length, 1); assert.equal(f.sdk.calls.length, 1); assert.equal(f.retries.length, 0);
}]);

scenarios.push(['intent-only restart is read-only unknown; refresh and repeated checks never resend', async f => {
  f.sdk.mode = 'unknown'; await f.send('Intent-only original, never replay me'); await until(() => f.posts.length === 1);
  const id = f.posts[0].body.operationId;
  await until(async () => await f.row(id).getAttribute('data-send-state') === 'unknown');
  await f.restart(); await f.open();
  await f.row(id).getByRole('button', { name: '检查发送结果', exact: true }).waitFor();
  const recovered = await f.status(id); assert.equal(recovered.state, 'unknown'); assert.equal(recovered.recovered, true); assert.equal(recovered.retryable, false);
  for (let n = 0; n < 2; n++) { await f.check(id); await until(async () => await f.row(id).getByRole('button', { name: '检查发送结果', exact: true }).isEnabled()); }
  await f.page.reload(); await f.row(id).getByRole('button', { name: '检查发送结果', exact: true }).waitFor();
  await f.page.waitForTimeout(1200);
  assert.equal(await f.row(id).getAttribute('data-send-state'), 'unknown'); assert.equal(await f.row(id).getByRole('button', { name: '重试发送', exact: true }).count(), 0);
  assert.equal(f.posts.length, 1); assert.equal(f.sdk.calls.length, 1); assert.equal(f.retries.length, 0);
}]);

scenarios.push(['replacement CAS loser adopts the actual winner and never creates an unlinked third send', async f => {
  f.sdk.mode = 'unknown'; await f.send('One explicitly requested replacement');
  await until(() => f.posts.length === 1);
  const parent = f.posts[0].body.operationId;
  await until(async () => (await f.status(parent)).state === 'unknown');
  await f.row(parent).getByRole('button', { name: '仍要发送一份', exact: true }).waitFor();
  const winner = 'e'.repeat(32);
  let loser, conflicted = false;
  await f.page.route('**/api/text-send-operations', async route => {
    const body = route.request().postDataJSON();
    if (body.previousOperationId !== parent) return route.fallback();
    loser = body.operationId;
    // Another client with the same original session wins before this request.
    const other = await f.page.request.post(route.request().url(), { data: { ...body, operationId: winner } });
    assert.equal(other.status(), 202);
    const conflict = await route.fetch();
    assert.equal(conflict.status(), 409); assert.equal((await conflict.json()).replacementId, winner);
    conflicted = true; await route.fulfill({ response: conflict });
  });
  await f.row(parent).getByRole('button', { name: '仍要发送一份', exact: true }).click();
  await until(() => conflicted, 'real replacement conflict');
  await f.row(winner).getByRole('button', { name: '检查发送结果', exact: true }).waitFor();
  assert.equal(await f.row(loser).count(), 0);
  assert.equal((await f.status(parent)).replacementId, winner);
  await f.check(winner);
  assert.equal(f.posts.length, 2); assert.equal(f.sdk.calls.length, 2);
  const metadata = await f.page.evaluate(() => Object.keys(sessionStorage)
    .filter(key => key.startsWith('steam-chat.text-send-operations.')).map(key => sessionStorage.getItem(key)).join(''));
  assert.ok(metadata.includes(winner)); assert.ok(!metadata.includes(loser));
}]);

scenarios.push(['version-zero unknown after lost POST and GET 503 adopts an external CAS winner without a third SDK send', async f => {
  f.sdk.mode = 'unknown'; f.network.losePost = 'abort'; f.network.loseGets = true; f.network.getFaultStatus = 503;
  await f.send('Accepted parent with no observed server version'); await until(() => f.posts.length === 1);
  const parent = f.posts[0].body.operationId;
  await f.row(parent).getByRole('button', { name: '仍要发送一份', exact: true }).waitFor();
  assert.equal(f.network.postFaults, 1); assert.ok(f.network.getFaults > 0);
  assert.equal(f.receipts.length, 0, 'the page has never learned a positive parent version');
  assert.equal((await f.status(parent)).state, 'unknown');
  const winner = 'd'.repeat(32);
  const other = await f.page.request.post(new URL(endpoint, f.page.url()).href, {
    data: { ...f.posts[0].body, operationId: winner, previousOperationId: parent }
  });
  assert.equal(other.status(), 202);
  await until(async () => (await f.status(winner)).state === 'unknown', 'external replacement completed its SDK call');
  assert.equal((await f.status(parent)).replacementId, winner); assert.equal(f.sdk.calls.length, 2);
  let conflict;
  await f.page.route('**/api/text-send-operations', async route => {
    const response = await route.fetch();
    conflict = { status: response.status(), body: await response.json() };
    await route.fulfill({ response });
  });
  // New recovery keeps the original invocation busy while GET remains 503.
  // Keep that fault in place until its bounded recovery ends, so the page still
  // has version zero when the user explicitly requests the CAS replacement.
  await until(() => f.row(parent).getByRole('button', { name: '仍要发送一份', exact: true }).isEnabled(),
    'bounded automatic recovery releases the manual action', 35000);
  f.network.loseGets = false;
  await f.row(parent).getByRole('button', { name: '仍要发送一份', exact: true }).click();
  await until(() => f.posts.length === 2 && conflict, 'page replacement CAS response');
  assert.equal(f.posts[1].body.previousOperationId, parent, 'an unobserved accepted parent must still be linked');
  assert.equal(conflict.status, 409); assert.equal(conflict.body.replacementId, winner);
  const loser = f.posts[1].body.operationId;
  await f.row(winner).getByRole('button', { name: '检查发送结果', exact: true }).waitFor();
  assert.equal(await f.row(loser).count(), 0);
  assert.ok(f.gets.some(path => path === `${endpoint}/${winner}`));
  const metadata = await f.page.evaluate(() => Object.entries(sessionStorage)
    .filter(([key]) => key.startsWith('steam-chat.text-send-operations.')).map(([, value]) => value).join(''));
  assert.ok(metadata.includes(winner)); assert.ok(!metadata.includes(loser));
  assert.equal(f.posts.length, 2); assert.equal(f.sdk.calls.length, 2); assert.equal(f.retries.length, 0);
}]);

scenarios.push(['early GET sent without eventId keeps polling until canonical history replaces the temporary bubble', async f => {
  f.sdk.selfMetadataDelayMs = 2500;
  await f.send('Early SDK acknowledgement awaiting canonical history'); await until(() => f.posts.length === 1);
  const id = f.posts[0].body.operationId;
  await until(() => f.receipts.some(view => view.id === id && view.state === 'sent' && !view.item?.eventId), 'early GET sent without eventId');
  await until(async () => await f.row(id).getAttribute('data-send-state') === 'sent', 'temporary acknowledged bubble');
  const retained = () => f.page.evaluate(id => Object.entries(sessionStorage)
    .filter(([key]) => key.startsWith('steam-chat.text-send-operations.')).some(([, value]) => value.includes(id)), id);
  assert.equal(await retained(), true, 'sent without canonical identity remains recoverable');
  await until(() => f.receipts.some(view => view.id === id && view.state === 'sent' && view.item?.eventId), 'later canonical GET', 20000);
  const canonical = f.receipts.find(view => view.id === id && view.state === 'sent' && view.item?.eventId);
  await f.page.locator(`#messages [data-event-id="${canonical.item.eventId}"]`).waitFor();
  await until(async () => await f.row(id).count() === 0, 'temporary sent bubble removed');
  assert.equal(await retained(), false);
  assert.equal(await f.page.locator(`#messages [data-event-id="${canonical.item.eventId}"]`).count(), 1);
  assert.equal(await f.page.locator('#messages .msg').filter({ hasText: f.posts[0].body.msg }).count(), 1, 'one canonical message remains');
  assert.ok(f.gets.filter(path => path === `${endpoint}/${id}`).length >= 2);
  assert.equal(f.posts.length, 1); assert.equal(f.sdk.calls.length, 1); assert.equal(f.retries.length, 0);
}]);

scenarios.push(['explicit not-sent retry double click uses one expectedVersion CAS and preserves the original', async f => {
  f.sdk.mode = 'failed'; await f.send('Immutable manual retry original'); await until(() => f.posts.length === 1);
  const id = f.posts[0].body.operationId;
  await f.row(id).getByRole('button', { name: '重试发送', exact: true }).waitFor();
  const failed = await f.status(id); assert.equal(failed.state, 'failed'); assert.equal(failed.retryable, true);
  await f.page.locator('#messageInput').fill('Unrelated newer draft'); f.sdk.mode = 'success';
  await f.row(id).getByRole('button', { name: '重试发送', exact: true }).evaluate(button => { button.click(); button.click(); });
  await f.sent(id); assert.deepEqual(f.retries, [{ expectedVersion: failed.version }]);
  assert.equal(f.posts.length, 1); assert.equal(f.sdk.calls.length, 2); assert.equal(f.sdk.calls[1].message, f.sdk.calls[0].message);
  assert.equal(await f.page.locator('#messageInput').inputValue(), 'Unrelated newer draft');
}]);

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const width of [1440, 390]) for (const [name, scenario] of scenarios) {
      await fixture(browser, width, scenario); console.log(`PASS ${width}px: ${name}`);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
