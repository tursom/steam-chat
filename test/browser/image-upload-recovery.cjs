// npm run build
// NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-upload-recovery.cjs
// Real auth, HTTP proxy, WS, SQLite intents, durable history and built UI.
// Only the installed SteamCommunity SDK's underlying request is fake.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createServer } = require('node:http');
const { WebSocket, WebSocketServer } = require('ws');
const { setTimeout: delay } = require('node:timers/promises');
const SteamCommunity = require('steamcommunity');
const { createAuthStore } = require('../../dist/src/auth/store');
const { createSessionManager } = require('../../dist/src/auth/session');
const { createHistoryStorage } = require('../../dist/src/storage/history-storage');
const { createChatService } = require('../../dist/src/server/chat-service');
const account = '76561198000000009', peer = '76561198000000001';
const endpoint = '/api/send-operations', uploadPath = endpoint + '/upload';
const quiet = { info() {}, warn() {}, error() {} };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
async function until(check, label = 'condition', timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await check()) return; await delay(20); }
  assert.fail(`Timed out waiting for ${label}`);
}

async function fixture(browser, width, scenario, run) {
  const dir = await mkdtemp(join(tmpdir(), 'image-upload-browser-'));
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const user = auth.createInitialAdmin({ username: 'image-test', password: 'password123' });
  auth.upsertSteamAccount({ steamId: account, setActive: true });
  const sessions = createSessionManager({ store: auth });
  const storage = createHistoryStorage({ dbPath: join(dir, 'history'), logPath: join(dir, 'chat.jsonl'), logger: quiet });
  const sdk = { calls: [], pending: [], hold: true, bytes: png };
  const community = new SteamCommunity(); community.getSessionID = () => 'fixture';
  community.request = (options, reply) => {
    const phase = options.uri.includes('beginfileupload') ? 'begin' : options.uri.includes('commitfileupload') ? 'commit' : 'upload';
    sdk.calls.push(phase);
    if (phase === 'begin') return reply(null, { statusCode: 200, headers: {} }, { success: 1, hmac: 'fixture', timestamp: 1,
      result: { ugcid: '1', url_host: 'upload.invalid', url_path: '/private', request_headers: [], use_https: true } });
    if (phase === 'upload') { assert.deepEqual(options.body, sdk.bytes); return reply(null, { statusCode: 200, headers: {} }, ''); }
    const complete = error => reply(error || null, { statusCode: 200, headers: {} }, { success: 1, result: { success: 1,
      details: { url: 'https://images.steamusercontent.com/ugc/123/1111111111111111111111111111111111111111/' } } });
    if (sdk.hold) sdk.pending.push(complete); else complete();
  };
  let service, upstreamBase, context, page;
  const network = { mode: '', dropped: 0, get503: 0, getBarrier: false, pendingGet: null, capability: true,
    posts: [], gets: [], trace: [], errors: [], wsConnections: 0, historyEvents: 0 };
  const start = async () => {
    service = createChatService({ authStore: auth, sessionManager: sessions, historyStorage: storage, steamCommunity: community,
      imageEmoteDir: join(dir, 'emotes'), inventoryCacheDir: join(dir, 'inventory'),
      config: { host: '127.0.0.1', port: 0, wsHeartbeatMs: 0 }, logger: quiet,
      getUserInfo: async () => ({ player_name: 'Image recovery fixture' }), getSelfName: async () => 'Fixture self',
      getEmoticons: async () => ({ emoticons: [], stickers: [] }),
      steamLoginService: { getStatus: () => ({ status: 'online', steamId: account }), ensureOnline() {} },
      sendOperationOptions: { tickMs: 5, windowMs: 60000, resultMs: 60000 } });
    service.start(); await once(service.server, 'listening'); upstreamBase = `http://127.0.0.1:${service.server.address().port}`;
  };
  const proxy = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://fixture').pathname;
      // Image resources are independent of operation certainty. Keep this
      // fixture entirely offline, including browser image loads.
      if (path === '/proxy/image') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png); return; }
      const chunks = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const bytes = Buffer.concat(chunks), post = path === uploadPath && req.method === 'POST';
      if (post) network.posts.push(bytes.toString());
      const drop = post && (network.mode === 'budget' || network.dropped === 0 && ['before', 'after', 'abort', 'prepared'].includes(network.mode));
      if (drop) network.dropped++;
      if (drop && ['before', 'budget'].includes(network.mode)) {
        network.trace.push('POST:not-forwarded:502'); res.writeHead(502); res.end('Bad Gateway'); return;
      }
      if (drop && network.mode === 'prepared') {
        // A real current-process prepared reservation, using the original ID
        // and full metadata. Invalid bytes fail before any intent/SDK call.
        const body = JSON.parse(bytes); body.img = 'not an image';
        const prepared = await fetch(upstreamBase + uploadPath, { method: 'POST', headers: { Cookie: req.headers.cookie || '' }, body: JSON.stringify(body) });
        assert.equal(prepared.status, 400); await prepared.arrayBuffer();
        network.trace.push('POST:prepared:502'); res.writeHead(502); res.end('Bad Gateway'); return;
      }
      const get = req.method === 'GET' && /^\/api\/send-operations\/[a-f0-9]{32}$/.test(path);
      if (get && network.getBarrier) {
        await new Promise(resolve => { network.pendingGet = resolve; }); network.pendingGet = null;
      }
      if (get && network.get503 > 0) {
        network.get503--; network.gets.push({ path, status: 503 }); network.trace.push('GET:503');
        res.writeHead(503, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Temporary ledger read failure' })); return;
      }
      const headers = { ...req.headers }; delete headers.host; delete headers.connection; delete headers['content-length'];
      const response = await fetch(upstreamBase + req.url, { method: req.method, headers,
        ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: bytes }), signal: AbortSignal.timeout(15000) });
      let result = Buffer.from(await response.arrayBuffer());
      if (!network.capability && ['/api/config', '/api/auth/me'].includes(path)) {
        const json = JSON.parse(result); if (json.config) json.config.imageUploadRecovery = false; else json.imageUploadRecovery = false;
        result = Buffer.from(JSON.stringify(json));
      }
      if (get) { const view = JSON.parse(result); network.gets.push({ path, status: response.status, view }); network.trace.push(`GET:${response.status}:${view.state || view.code}`); }
      if (post) network.trace.push(`POST:upstream:${response.status}`);
      if (drop) {
        assert.equal(response.status, 202, 'real server accepts before proxy drops response');
        if (network.mode === 'abort') { res.destroy(); return; }
        res.writeHead(502); res.end('Bad Gateway'); return;
      }
      const responseHeaders = {}; response.headers.forEach((value, key) => {
        if (!['content-length', 'content-encoding', 'transfer-encoding', 'connection'].includes(key)) responseHeaders[key] = value;
      });
      res.writeHead(response.status, responseHeaders); res.end(result);
    } catch (error) {
      network.errors.push(String(error)); if (!res.headersSent) res.writeHead(500); res.end(String(error));
    }
  });
  // Real authenticated WS passes through the same proxy. Suppress only image
  // operation hints so HTTP recovery cannot accidentally pass on a WS receipt.
  const wss = new WebSocketServer({ noServer: true }), sockets = new Set();
  proxy.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, downstream => {
    network.wsConnections++; const upstream = new WebSocket(upstreamBase.replace('http:', 'ws:') + req.url,
      { headers: { Cookie: req.headers.cookie || '' } });
    sockets.add(downstream); sockets.add(upstream); const queued = [];
    downstream.on('message', data => { if (upstream.readyState === WebSocket.OPEN) upstream.send(data); else queued.push(data); });
    upstream.on('open', () => { for (const data of queued) upstream.send(data); });
    upstream.on('message', (data, binary) => {
      let payload; try { payload = JSON.parse(String(data)); } catch { /* transparent forwarding */ }
      if (payload?.type === 'send_operation') return;
      if (payload?.type === 'message' || payload?.type === 'history') network.historyEvents++;
      if (downstream.readyState === WebSocket.OPEN) downstream.send(data, { binary });
    });
    upstream.on('error', () => downstream.close()); downstream.on('error', () => upstream.close());
    downstream.on('close', () => { sockets.delete(downstream); upstream.close(); });
    upstream.on('close', () => { sockets.delete(upstream); downstream.close(); });
  }));
  try {
    await until(() => storage.canSend(), 'history ready');
    storage.append({ steamAccountId: account, id: peer, name: 'Image recovery fixture', eventId: '1'.repeat(32),
      message: 'Local fixture conversation', sentAt: '2026-01-01T00:00:00Z' });
    await until(() => storage.status().rocksdb.durable >= 1, 'fixture history durable');
    await start(); proxy.listen(0, '127.0.0.1'); await once(proxy, 'listening');
    const base = `http://127.0.0.1:${proxy.address().port}`;
    context = await browser.newContext({ viewport: { width, height: 900 } });
    // Any accidental external browser request fails the test and is aborted.
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort('blockedbyclient'));
    const cookie = sessions.createSetCookie(user).split(';')[0], separator = cookie.indexOf('=');
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: base }]);
    page = await context.newPage(); page.setDefaultTimeout(25000); const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(peer => {
      localStorage.setItem('steam-chat.view', 'chat'); localStorage.setItem('steam-chat.target', peer);
      window.imageRecoveryStages = [];
      new MutationObserver(() => {
        for (const node of document.querySelectorAll('.image-transfer')) {
          const entry = `${node.dataset.transferId}:${node.dataset.stage}`;
          if (window.imageRecoveryStages.at(-1) !== entry) window.imageRecoveryStages.push(entry);
        }
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-stage'] });
    }, peer);
    const open = async () => {
      await page.goto(base);
      await page.waitForFunction(() => {
        if (document.querySelector('#messageInput')?.getClientRects().length) return true;
        const item = document.querySelector('.list-item'); if (!item?.getClientRects().length) return false; item.click(); return true;
      });
      await page.locator('#messageInput').waitFor();
      const config = await page.evaluate(async () => (await (await fetch('/api/config')).json()));
      assert.equal(config.imageUploadRecovery, network.capability, 'build new service/app before running');
      await until(() => network.wsConnections > 0, 'real WS connection');
    };
    await open();
    const row = id => page.locator(`[data-operation-id="${id}"][data-outgoing-id]`);
    const send = async (bytes = png) => {
      sdk.bytes = bytes;
      await page.locator('input[type="file"]').setInputFiles({ name: 'original.png', mimeType: 'image/png', buffer: bytes });
      await until(() => network.posts.length > 0, 'first upload', 60000); return JSON.parse(network.posts[0]).operationId;
    };
    const release = error => { sdk.hold = false; for (const complete of sdk.pending.splice(0)) complete(error); };
    const processing = async () => {
      await page.locator('.image-transfer[data-stage="processing"]').waitFor();
      assert.doesNotMatch(await page.locator('#messages').innerText(), /结果未确认|状态已失效|原图已过期|Bad Gateway|unknown/i);
      assert.equal(await page.locator('.image-transfer[data-stage="unknown"]').count(), 0);
    };
    const canonical = async id => {
      await until(() => network.gets.some(get => get.view?.state === 'sent'), 'GET confirms sent', 35000);
      await page.waitForFunction(() => document.querySelectorAll('#messages .msg-row[data-event-id]').length === 2);
      await row(id).waitFor({ state: 'detached' });
      await page.waitForFunction(() => window.imageRecoveryStages.some(stage => stage.endsWith(':sent')));
      assert.equal(await page.locator('#messages .msg-row[data-event-id]').count(), 2);
      assert.equal(await page.locator('#messages [data-outgoing-id]').count(), 0);
      assert.doesNotMatch(await page.locator('#messages').innerText(), /结果未确认|状态已失效|原图已过期|Bad Gateway|unknown/i);
      assert.deepEqual(sdk.calls, ['begin', 'upload', 'commit']);
      assert.equal(new Set(network.posts).size, 1, 'all automatic posts preserve the exact original ID and serialized payload');
      const metadata = await page.evaluate(() => sessionStorage.getItem('steam-chat.send-operations.1.76561198000000009'));
      assert.doesNotMatch(metadata || '', /base64|data:image|iVBOR|original\.png/);
    };
    const restart = async () => { release(new Error('Fixture lost commit acknowledgement')); await service.stop(); sdk.hold = true; await start(); };
    await run({ page, network, sdk, send, row, release, processing, canonical, restart, open });
    assert.deepEqual(errors, []); assert.deepEqual(network.errors, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal overflow');
    console.log(`PASS ${width}px ${scenario}: posts=${network.posts.length} gets=${network.gets.length} commits=${sdk.calls.filter(p => p === 'commit').length} trace=${JSON.stringify(network.trace)}`);
  } catch (error) {
    console.error(`FAIL ${width}px ${scenario}: trace=${JSON.stringify(network.trace)} posts=${network.posts.length} sdk=${JSON.stringify(sdk.calls)}`);
    throw error;
  } finally {
    network.getBarrier = false; network.pendingGet?.();
    await context?.close(); for (const socket of sockets) socket.terminate();
    await new Promise(resolve => { proxy.close(resolve); proxy.closeAllConnections(); }); wss.close();
    for (const complete of sdk.pending.splice(0)) complete(new Error('Fixture teardown'));
    await service?.stop(); await storage.close(); auth.close(); await rm(dir, { recursive: true, force: true });
  }
}

const cases = [
  ['healthy large PNG on a slow uplink finishes without aborting or repeating its request body', async f => {
    const bytes = Buffer.from(await f.page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1152;
      const context = canvas.getContext('2d'), image = context.createImageData(1152, 1152);
      for (let offset = 0; offset < image.data.length; offset += 65536) crypto.getRandomValues(image.data.subarray(offset, offset + 65536));
      context.putImageData(image, 0, 0); return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    assert.ok(bytes.length > 3 * 1024 * 1024 && bytes.length < 7 * 1024 * 1024);
    const cdp = await f.page.context().newCDPSession(f.page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0,
      downloadThroughput: 20 * 1024 * 1024, uploadThroughput: 256 * 1024, connectionType: 'wifi' });
    const began = Date.now();
    const id = await f.send(bytes);
    assert.ok(Date.now() - began > 15000, 'the real request body must cross the old 15 second cutoff');
    await until(() => f.sdk.pending.length > 0, 'large PNG reaches SDK');
    assert.equal(f.network.posts.length, 1, 'healthy progress must not restart the body');
    assert.ok(f.network.gets.every(get => get.status === 200), 'normal post-admission polling must never observe a failed upload');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    f.release(); await f.canonical(id); await cdp.detach();
  }],
  ['POST never arrived: 502 -> authoritative GET410 -> same-ID automatic success', async f => {
    f.network.mode = 'before'; const id = await f.send();
    await until(() => f.sdk.pending.length > 0, 'automatic replay reaches SDK'); await f.processing();
    assert.equal(f.network.posts.length, 2);
    const missing = f.network.gets.find(get => get.status === 410); assert.ok(missing);
    assert.equal(missing.view.code, 'image_operation_missing'); assert.equal(missing.view.safeToUpload, true);
    assert.deepEqual(f.network.trace.slice(0, 2), ['POST:not-forwarded:502', 'GET:410:image_operation_missing']);
    f.release(); await f.canonical(id);
  }],
  ['accepted POST reply lost: GET queued/sending/sent never reposts', async f => {
    f.network.mode = 'after'; const id = await f.send();
    await until(() => f.network.gets.some(get => ['queued', 'sending'].includes(get.view?.state)), 'GET observes live send');
    await f.processing(); assert.equal(f.network.posts.length, 1); assert.equal(f.network.trace[0], 'POST:upstream:202');
    f.release(); await f.canonical(id); assert.equal(f.network.posts.length, 1);
  }],
  ['accepted POST reply lost: temporary GET503 continues read-only to success', async f => {
    f.network.mode = 'after'; f.network.get503 = 2; const id = await f.send();
    await until(() => f.network.gets.filter(get => get.status === 503).length === 2, 'both transient GET errors');
    await f.processing(); assert.equal(f.network.posts.length, 1);
    await until(() => f.network.gets.some(get => get.status === 200), 'GET recovers');
    f.release(); await f.canonical(id); assert.equal(f.network.posts.length, 1);
  }],
  ['GET live prepared automatically uploads original payload with same ID', async f => {
    f.network.mode = 'prepared'; const id = await f.send();
    await until(() => f.sdk.pending.length > 0, 'prepared replay reaches SDK');
    assert.ok(f.network.gets.some(get => get.view?.state === 'prepared')); assert.equal(f.network.posts.length, 2);
    f.release(); await f.canonical(id);
  }],
  ['restart recovered unknown version1 overrides higher live version without repost', async f => {
    f.network.mode = 'after'; const id = await f.send();
    await until(() => f.network.gets.some(get => get.view?.state === 'sending' && get.view.version > 1), 'higher live version');
    await f.restart();
    await until(() => f.network.gets.some(get => get.view?.recovered && get.view.state === 'unknown' && get.view.version === 1), 'readonly recovered version1', 35000);
    await f.page.waitForFunction(id => document.querySelector(`[data-operation-id="${id}"]`)?.dataset.sendState === 'unknown', id);
    assert.equal(f.network.posts.length, 1); assert.deepEqual(f.sdk.calls, ['begin', 'upload', 'commit']);
    assert.equal(await f.row(id).getByRole('button', { name: '仍要发送一份', exact: true }).count(), 0);
  }],
  ['capability disabled never automatically reposts authoritative missing', async f => {
    f.network.capability = false; await f.open(); f.network.mode = 'before'; await f.send();
    await until(() => f.network.gets.some(get => get.status === 410), 'legacy GET missing');
    await delay(2200); assert.equal(f.network.posts.length, 1); assert.deepEqual(f.sdk.calls, []);
  }],
  ['cancel during pending recovery GET stops later automatic writes', async f => {
    f.network.mode = 'before'; f.network.getBarrier = true; const id = await f.send();
    await until(() => Boolean(f.network.pendingGet), 'GET pending before replay'); await f.processing();
    await f.row(id).getByRole('button', { name: '停止重试', exact: true }).click();
    f.network.getBarrier = false; f.network.pendingGet(); await delay(2200);
    assert.equal(f.network.posts.length, 1); assert.deepEqual(f.sdk.calls, []);
  }],
  ['navigation during pending recovery GET stops later automatic writes', async f => {
    f.network.mode = 'before'; f.network.getBarrier = true; await f.send();
    await until(() => Boolean(f.network.pendingGet), 'GET pending before navigation');
    await f.page.reload(); f.network.getBarrier = false; f.network.pendingGet?.(); await delay(2200);
    assert.equal(f.network.posts.length, 1); assert.deepEqual(f.sdk.calls, []);
  }],
  ['bounded automatic writes leave a read-only poller after repeated loss', async f => {
    f.network.mode = 'budget'; await f.send();
    await until(() => f.network.posts.length >= 6, 'bounded write budget', 45000);
    await f.page.getByText('自动恢复已暂停，正在继续核对发送结果…', { exact: true }).first().waitFor();
    const posts = f.network.posts.length, gets = f.network.gets.length;
    await until(() => f.network.gets.length > gets, 'continued read-only polling', 22000);
    assert.equal(posts, 6); assert.equal(f.network.posts.length, posts); assert.equal(new Set(f.network.posts).size, 1); assert.deepEqual(f.sdk.calls, []);
  }]
];
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] }); let count = 0;
  const widths = process.env.IMAGE_RECOVERY_WIDTH ? [Number(process.env.IMAGE_RECOVERY_WIDTH)] : [1440, 390];
  const selected = cases.filter(([name]) => !process.env.IMAGE_RECOVERY_CASE || name.includes(process.env.IMAGE_RECOVERY_CASE));
  assert.ok(selected.length, 'case filter must select a scenario');
  try { for (const width of widths) for (const [name, run] of selected) {
    await fixture(browser, width, name, run); count++;
  } console.log(`PASS image-upload-recovery: ${count}/${selected.length * widths.length} browser scenarios (${widths.join('/')}), real HTTP/WS; no user retry clicks`); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
