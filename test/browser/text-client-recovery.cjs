// npm run build
// NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/text-client-recovery.cjs
// Built app + real local HTTP/auth/SQLite/history/WS. The network proxy drops
// selected requests/replies; only Steam's SDK boundary is fake. No real Steam.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { WebSocket, WebSocketServer } = require('ws');
const { createAuthStore } = require('../../dist/src/auth/store');
const { createSessionManager } = require('../../dist/src/auth/session');
const { createHistoryStorage } = require('../../dist/src/storage/history-storage');
const { createChatService } = require('../../dist/src/server/chat-service');
const { splitTextMessage } = require('../../dist/src/server/text-message-limit');
const SteamID = require('steamid');
const account = '76561198000000009', peer = '76561198000000001';
const endpoint = '/api/text-send-operations';
const quiet = { info() {}, warn() {}, error() {} };
const original = 'Private immutable original :Khappy: [raw] 中文\nsecond  line';
const longText = '第一段：' + '甲'.repeat(1300) + '\n第二段：' + '乙'.repeat(1300) + '\n第三段：' + '😀'.repeat(1000);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

async function until(check, label = 'condition', timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { if (await check()) return; await delay(20); }
  assert.fail(`Timed out waiting for ${label}`);
}

async function fixture(browser, width, name, options, run) {
  const dir = await mkdtemp(join(tmpdir(), 'text-client-recovery-browser-'));
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const user = auth.createInitialAdmin({ username: 'recovery-test', password: 'password123' });
  auth.upsertSteamAccount({ steamId: account, setActive: true });
  const sessions = createSessionManager({ store: auth });
  const storage = createHistoryStorage({ dbPath: join(dir, 'history'), logPath: join(dir, 'chat.jsonl'), logger: quiet });
  const sdk = { mode: 'hold', calls: [], pending: [], imageCalls: 0 };
  const steamUser = Object.assign(new EventEmitter(), { steamID: new SteamID(account), myFriends: { [peer]: 1 }, users: {},
    chat: { sendFriendMessage(id, message, callback) {
      sdk.calls.push({ id, message });
      const finish = error => callback(error || null, error ? undefined : {
        modified_message: message, server_timestamp: new Date(), ordinal: sdk.calls.length });
      if (sdk.mode === 'hold') sdk.pending.push(finish);
      else finish(sdk.mode === 'unknown' ? new Error('Fixture lost SDK acknowledgement') : undefined);
    }, getFriendMessageHistory(_id, _options, callback) { callback(null, { messages: [] }); } } });
  let service, upstreamBase, context, page;
  const network = { mode: '', dropped: 0, get503: false, getBarrier: false, pendingGets: new Set(),
    partialAuth: options.partialAuth || false, capability: options.capability ?? true,
    posts: [], gets: [], retries: [], legacy: [], configs: [], authConfigs: [], trace: [], errors: [], wsConnections: 0 };
  const release = error => { sdk.mode = 'success'; for (const finish of sdk.pending.splice(0)) finish(error); };
  const start = async () => {
    service = createChatService({ authStore: auth, sessionManager: sessions, historyStorage: storage, steamUser,
      textSendStorePath: join(dir, 'text-send-operations.sqlite'), imageEmoteDir: join(dir, 'emotes'), inventoryCacheDir: join(dir, 'inventory'),
      config: { host: '127.0.0.1', port: 0, wsHeartbeatMs: 0 }, logger: quiet,
      getUserInfo: async id => ({ player_name: id === peer ? 'Text recovery fixture' : 'Fixture self' }),
      getSelfName: async () => 'Fixture self', getEmoticons: async () => ({ emoticons: [], stickers: [] }),
      steamCommunity: { sendImageToUser(_id, _image, callback) {
        sdk.imageCalls++; callback(null, 'https://images.steamusercontent.com/fixture.png');
      } },
      steamLoginService: { getStatus: () => ({ status: 'online', steamId: account }), ensureOnline() {} },
      textSendOperationOptions: { tickMs: 5, windowMs: 60000, resultMs: 60000 } });
    service.start(); await once(service.server, 'listening');
    upstreamBase = `http://127.0.0.1:${service.server.address().port}`;
  };
  const releaseGets = () => {
    network.getBarrier = false;
    for (const resume of network.pendingGets) resume();
    network.pendingGets.clear();
  };
  const proxy = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://fixture').pathname;
      if (path === '/proxy/image') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png); return; }
      const chunks = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const bytes = Buffer.concat(chunks), post = req.method === 'POST' && path === endpoint;
      const get = req.method === 'GET' && new RegExp(`^${endpoint}/[a-f0-9]{32}$`).test(path);
      if (post) network.posts.push({ raw: bytes.toString(), body: JSON.parse(bytes), at: Date.now() });
      if (req.method === 'POST' && path.endsWith('/retry')) network.retries.push(bytes.toString());
      if (req.method === 'POST' && path === '/message') network.legacy.push(bytes.toString());
      const drop = post && network.mode && (network.mode === 'budget' || network.dropped === 0);
      if (drop) network.dropped++;
      if (drop && ['before-abort', 'before-502', 'budget'].includes(network.mode)) {
        network.trace.push(`POST:not-forwarded:${network.mode}`);
        if (network.mode === 'before-abort') {
          // Deliver an incomplete reply so Chromium does not transparently
          // retry a connection that closed before any response headers.
          res.writeHead(502, { 'Content-Type': 'application/json', 'Content-Length': '100' });
          res.write('{'); setImmediate(() => res.destroy()); return;
        }
        res.writeHead(502); res.end('Bad Gateway'); return;
      }
      if (get && network.getBarrier) await new Promise(resolve => { network.pendingGets.add(resolve); });
      if (get && network.get503) {
        const view = { error: 'Fixture temporary ledger read outage' };
        network.gets.push({ path, status: 503, view }); network.trace.push('GET:503');
        res.writeHead(503, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(view)); return;
      }
      const headers = { ...req.headers }; delete headers.host; delete headers.connection; delete headers['content-length'];
      const response = await fetch(upstreamBase + req.url, { method: req.method, headers,
        ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: bytes }), signal: AbortSignal.timeout(15000) });
      let result = Buffer.from(await response.arrayBuffer());
      if (['/api/config', '/api/auth/me'].includes(path)) {
        const json = JSON.parse(result), config = path === '/api/config' ? json : json.config;
        assert.equal(config.textSendOperations, true, 'build the recovery service before running');
        assert.equal(config.textSendRecovery, true, 'build the recovery service before running');
        if (!network.capability) { config.textSendOperations = false; config.textSendRecovery = false; }
        if (path === '/api/auth/me' && network.partialAuth) { delete config.textSendOperations; delete config.textSendRecovery; }
        (path === '/api/config' ? network.configs : network.authConfigs).push({ ...config });
        network.trace.push(`${path}:${String(config.textSendOperations)}`); result = Buffer.from(JSON.stringify(json));
      }
      if (get) {
        const view = JSON.parse(result); network.gets.push({ path, status: response.status, view });
        network.trace.push(`GET:${response.status}:${view.state || view.code}`);
      }
      if (post) network.trace.push(`POST:upstream:${response.status}`);
      if (drop) {
        assert.equal(response.status, 202, 'real service must accept before losing its reply');
        network.trace.push('POST:reply:502'); res.writeHead(502); res.end('Bad Gateway'); return;
      }
      const responseHeaders = {};
      response.headers.forEach((value, key) => {
        if (!['content-length', 'content-encoding', 'transfer-encoding', 'connection'].includes(key)) responseHeaders[key] = value;
      });
      res.writeHead(response.status, responseHeaders); res.end(result);
    } catch (error) {
      network.errors.push(String(error)); if (!res.headersSent) res.writeHead(500); res.end(String(error));
    }
  });
  // Pass real authenticated WS traffic, suppressing only operation receipts.
  // Thus a recovered result must come from HTTP rather than a helpful WS hint.
  const wss = new WebSocketServer({ noServer: true }), sockets = new Set();
  proxy.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, downstream => {
    network.wsConnections++;
    const upstream = new WebSocket(upstreamBase.replace('http:', 'ws:') + req.url, { headers: { Cookie: req.headers.cookie || '' } });
    sockets.add(downstream); sockets.add(upstream); const queued = [];
    downstream.on('message', (data, binary) => {
      if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary }); else queued.push([data, binary]);
    });
    upstream.on('open', () => { for (const [data, binary] of queued) upstream.send(data, { binary }); });
    upstream.on('message', (data, binary) => {
      let payload; try { payload = JSON.parse(String(data)); } catch { /* forward non-JSON */ }
      if (payload?.type !== 'text_send_operation' && downstream.readyState === WebSocket.OPEN) downstream.send(data, { binary });
    });
    upstream.on('error', () => downstream.close()); downstream.on('error', () => upstream.close());
    downstream.on('close', () => { sockets.delete(downstream); upstream.close(); });
    upstream.on('close', () => { sockets.delete(upstream); downstream.close(); });
  }));
  try {
    await until(() => storage.canSend(), 'history readiness');
    storage.append({ steamAccountId: account, id: peer, name: 'Text recovery fixture', eventId: '1'.repeat(32),
      message: 'Local fixture conversation', sentAt: '2026-01-01T00:00:00Z' });
    await until(() => storage.status().rocksdb.durable >= 1, 'durable fixture history');
    await start(); proxy.listen(0, '127.0.0.1'); await once(proxy, 'listening');
    const base = `http://127.0.0.1:${proxy.address().port}`;
    context = await browser.newContext({ viewport: { width, height: 900 } });
    // The proxy is the only fault injector. This route merely keeps browser
    // resources offline, including Steam avatars requested by the real app.
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort('blockedbyclient'));
    const cookie = sessions.createSetCookie(user).split(';')[0], separator = cookie.indexOf('=');
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: base }]);
    page = await context.newPage(); page.setDefaultTimeout(25000); const errors = [];
    page.on('pageerror', error => errors.push(error.message));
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
      await until(() => network.wsConnections > 0, 'authenticated WS');
    };
    const row = id => page.locator(`[data-operation-id="${id}"][data-outgoing-id]`);
    const send = async (text = original) => {
      await page.locator('#messageInput').fill(text); await page.locator('#sendButton').click();
      await until(() => network.posts.length > 0, 'original task POST');
      const id = network.posts[0].body.operationId; assert.match(id, /^[a-f0-9]{32}$/); return id;
    };
    const check = async id => { await row(id).getByRole('button', { name: '检查发送结果', exact: true }).click(); };
    const metadata = async id => {
      const allStorage = await page.evaluate(() => Object.entries(sessionStorage));
      assert.doesNotMatch(JSON.stringify(allStorage), /Private immutable original|Unrelated newer draft|甲|乙|😀/,
        'session storage must not retain private request or draft bodies');
      const entries = await page.evaluate(() => Object.entries(sessionStorage).filter(([key]) => key.startsWith('steam-chat.text-send-operations.')));
      assert.ok(entries.some(([, value]) => JSON.parse(value).some(entry => entry.operationId === id)), 'identity is recoverable');
      assert.doesNotMatch(JSON.stringify(entries), /Private immutable original|originalText|retryText|"msg"|"message"|甲|乙|😀/);
      for (const [, value] of entries) for (const entry of JSON.parse(value)) {
        assert.ok(Object.keys(entry).every(key => ['operationId', 'peerId', 'createdAt', 'thread', 'confirmedSent'].includes(key)));
      }
    };
    const settled = async id => {
      await until(() => network.gets.some(get => get.path.endsWith(id) && get.status === 200 && get.view.state === 'sent'), 'GET confirms sent', 35000);
      await page.waitForFunction(id => {
        const row = document.querySelector(`[data-operation-id="${id}"][data-outgoing-id]`);
        return !row || row.dataset.sendState === 'sent';
      }, id);
    };
    const immutable = (id, count) => {
      assert.equal(network.posts.length, count);
      assert.ok(network.posts.every(post => post.body.operationId === id));
      assert.equal(new Set(network.posts.map(post => post.raw)).size, 1, 'automatic replay must preserve the exact serialized original body');
      assert.deepEqual(network.posts[0].body, { operationId: id, id: peer, msg: original, steamAccountId: account });
    };
    await open();
    await run({ page, network, sdk, row, send, check, metadata, settled, immutable, release, releaseGets, open,
      restart: async () => { release(new Error('Fixture service restart')); await service.stop(); await start(); } });
    assert.deepEqual(errors, []); assert.deepEqual(network.errors, []);
    assert.equal(network.legacy.length, 0, 'capable or upgraded service must never receive /message');
    assert.equal(network.retries.length, 0, 'recovery does not call the manual retry endpoint');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal overflow');
    console.log(`PASS ${width}px ${name}: posts=${network.posts.length} gets=${network.gets.length} sdk=${sdk.calls.length}`);
  } catch (error) {
    console.error(`FAIL ${width}px ${name}: trace=${JSON.stringify(network.trace)} posts=${network.posts.length} sdk=${sdk.calls.length}`);
    throw error;
  } finally {
    releaseGets(); await context?.close(); for (const socket of sockets) socket.terminate();
    await new Promise(resolve => { proxy.close(resolve); proxy.closeAllConnections(); }); wss.close();
    release(new Error('Fixture teardown')); await service?.stop(); await storage.close(); auth.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const cases = [];
for (const mode of ['before-abort', 'before-502']) cases.push([
  `${mode}: automatic GET missing replays the original ID/body once`, {}, async f => {
    f.network.mode = mode; f.network.getBarrier = true;
    const id = await f.send();
    await until(() => f.network.pendingGets.size > 0, 'same-ID recovery GET before replay');
    assert.equal(f.network.posts.length, 1); assert.equal(f.sdk.calls.length, 0);
    await f.metadata(id);
    await f.page.locator('#messageInput').fill('Unrelated newer draft must survive recovery');
    f.releaseGets();
    await until(() => f.sdk.pending.length === 1, 'automatic same-ID replay admitted');
    const missing = f.network.gets.find(get => get.status === 410);
    assert.ok(missing); assert.equal(missing.path, `${endpoint}/${id}`);
    assert.equal(missing.view.code, 'text_operation_missing'); assert.equal(missing.view.safeToSubmit, true);
    f.immutable(id, 2); assert.deepEqual(f.sdk.calls, [{ id: peer, message: original }]);
    await until(() => f.network.trace.includes('POST:upstream:202'), 'proxy records accepted replay reply');
    assert.ok(f.network.trace.indexOf('GET:410:text_operation_missing') < f.network.trace.indexOf('POST:upstream:202'));
    assert.equal(await f.page.locator('#messageInput').inputValue(), 'Unrelated newer draft must survive recovery');
    f.release(); await f.settled(id); f.immutable(id, 2);
  }
]);

cases.push(['accepted POST reply 502: existing sending/sent stays read-only', {}, async f => {
  f.network.mode = 'after'; const id = await f.send();
  await until(() => f.network.gets.some(get => get.path.endsWith(id) && ['queued', 'sending'].includes(get.view.state)), 'GET observes registered intent');
  f.immutable(id, 1); assert.equal(f.sdk.calls.length, 1); await f.metadata(id);
  await delay(1200); f.immutable(id, 1);
  f.release(); await f.settled(id); await f.restart(); await f.open();
  await delay(1200); f.immutable(id, 1); assert.equal(f.sdk.calls.length, 1);
}]);

cases.push(['GET503 after pre-admission loss never grants writes before explicit SQL missing', {}, async f => {
  f.network.mode = 'before-502'; f.network.get503 = true;
  const id = await f.send();
  await until(() => f.network.gets.some(get => get.status === 503), 'transient read failure');
  await delay(1800); f.immutable(id, 1); assert.equal(f.sdk.calls.length, 0);
  assert.ok(f.network.gets.every(get => get.status === 503 && get.view.safeToSubmit === undefined));
  f.network.get503 = false;
  await until(() => f.network.gets.some(get => get.status === 410), 'automatic read reaches authoritative missing', 35000);
  await until(() => f.sdk.pending.length === 1, 'missing authorizes bounded original submission');
  f.immutable(id, 2); f.release(); await f.settled(id); assert.equal(f.sdk.calls.length, 1);
}]);

cases.push(['actual unknown receipt stops automatic writes through checks, refresh and restart', {}, async f => {
  f.sdk.mode = 'unknown'; f.network.mode = 'after'; const id = await f.send();
  await until(() => f.network.gets.some(get => get.view.state === 'unknown'), 'actual server unknown');
  await f.row(id).getByRole('button', { name: '检查发送结果', exact: true }).waitFor(); await f.metadata(id);
  await f.check(id); await delay(1200); f.immutable(id, 1);
  await f.restart(); await f.open();
  await until(() => f.network.gets.some(get => get.view.recovered === true && get.view.state === 'unknown'), 'restart read-only unknown');
  await f.row(id).getByRole('button', { name: '检查发送结果', exact: true }).waitFor(); await f.check(id);
  await delay(1500); f.immutable(id, 1); assert.equal(f.sdk.calls.length, 1);
  assert.equal(await f.row(id).getAttribute('data-send-state'), 'unknown');
}]);

cases.push(['partial auth config fetches authoritative capabilities before choosing the send path', { partialAuth: true }, async f => {
  assert.ok(f.network.authConfigs.some(config => !Object.hasOwn(config, 'textSendOperations') && !Object.hasOwn(config, 'textSendRecovery')));
  f.sdk.mode = 'success'; const id = await f.send(); await f.settled(id);
  assert.ok(f.network.configs.some(config => config.textSendOperations === true && config.textSendRecovery === true), 'app must fetch /api/config itself');
  assert.ok(f.network.trace.indexOf('/api/config:true') < f.network.trace.indexOf('POST:upstream:202'));
  f.immutable(id, 1); assert.equal(f.sdk.calls.length, 1);
}]);

cases.push(['capability refresh before legacy detects an upgraded service and creates a task', { capability: false }, async f => {
  assert.ok(f.network.authConfigs.some(config => config.textSendOperations === false));
  const configsBeforeSend = f.network.configs.length; f.network.capability = true; f.sdk.mode = 'success';
  const id = await f.send(); await f.settled(id);
  assert.ok(f.network.configs.length > configsBeforeSend, 'send must refresh capabilities before choosing legacy');
  assert.equal(f.network.configs.at(-1).textSendRecovery, true);
  assert.ok(f.network.trace.indexOf('/api/config:true') < f.network.trace.indexOf('POST:upstream:202'));
  f.immutable(id, 1); assert.equal(f.sdk.calls.length, 1);
}]);

cases.push(['interrupted multi-segment batch: background sent recovery never releases suffix or image', {}, async f => {
  const parts = splitTextMessage(longText); assert.equal(parts.length, 3);
  f.network.mode = 'after'; f.network.get503 = true;
  await f.page.locator('#messageInput').evaluate((input, bytes) => {
    const data = new DataTransfer(); data.items.add(new File([new Uint8Array(bytes)], 'must-stay-queued.png', { type: 'image/png' }));
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  }, [...png]);
  const id = await f.send(longText);
  await until(() => f.network.gets.some(get => get.status === 503), 'interrupted receipt check');
  await until(async () => await f.row(id).getAttribute('data-send-state') === 'unknown'
    && !(await f.row(id).locator('.message-send-state').innerText()).includes('正在恢复'), 'interrupted batch pauses after bounded recovery', 40000);
  assert.equal(f.network.posts[0].body.msg, parts[0]); await f.metadata(id);
  assert.equal(f.network.posts.length, 1); assert.equal(f.sdk.imageCalls, 0);
  f.release(); f.network.get503 = false;
  await f.settled(id); await delay(1800);
  assert.equal(f.network.posts.length, 1, 'background sent must not auto-submit suffix');
  assert.equal(f.sdk.calls.length, 1); assert.equal(f.sdk.imageCalls, 0);
  await f.page.getByRole('button', { name: '继续发送后续段落', exact: true }).waitFor();
}]);

cases.push(['repeated authoritative missing has a finite same-ID replay budget', {}, async f => {
  f.network.mode = 'budget'; const id = await f.send();
  await until(() => f.network.posts.length >= 2, 'first permitted same-ID replay');
  await until(async () => await f.row(id).getAttribute('data-send-state') === 'unknown'
    && !(await f.row(id).locator('.message-send-state').innerText()).includes('正在恢复'), 'automatic submission budget ends', 40000);
  const count = f.network.posts.length; assert.ok(count >= 2 && count <= 6, `bounded POST count, observed ${count}`);
  await delay(2200); f.immutable(id, count); assert.equal(f.sdk.calls.length, 0);
  assert.ok(f.network.gets.some(get => get.view.code === 'text_operation_missing' && get.view.safeToSubmit === true));
  await f.open(); await delay(1800); f.immutable(id, count);
  assert.equal(f.sdk.calls.length, 0, 'identity-only session metadata cannot reconstruct a request body');
}]);

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  let failures = 0;
  try {
    for (const width of [1440, 390]) for (const [name, options, scenario] of cases) {
      try { await fixture(browser, width, name, options, scenario); }
      catch (error) { failures++; console.error(error); }
    }
  } finally { await browser.close(); }
  assert.equal(failures, 0, `${failures} browser recovery regressions failed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
