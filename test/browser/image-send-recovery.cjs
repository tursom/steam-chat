// Build first; NODE_PATH=<Playwright installation>/node_modules node this file.
// Real auth, sessions, HTTP, history, WS and installed SteamCommunity SDK.
// Steam's low-level request boundary is fake; no real contacts are accessed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const SteamCommunity = require('steamcommunity');
const { createAuthStore } = require('../../dist/src/auth/store');
const { createSessionManager } = require('../../dist/src/auth/session');
const { createHistoryStorage } = require('../../dist/src/storage/history-storage');
const { createChatService } = require('../../dist/src/server/chat-service');
const account = '76561198000000009', peer = '76561198000000001';
const quiet = { info() {}, warn() {}, error() {} };
async function until(check, label) {
  for (let n = 0; n < 1000; n++) { if (await check()) return; await delay(10); }
  assert.fail(`Timed out: ${label}`);
}

async function run(browser, width, manual) {
  const dir = await mkdtemp(join(tmpdir(), 'image-receipt-browser-'));
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const user = auth.createInitialAdmin({ username: 'recovery-test', password: 'password123' });
  auth.upsertSteamAccount({ steamId: account, setActive: true });
  let sessions = createSessionManager({ store: auth });
  const storage = createHistoryStorage({ dbPath: join(dir, 'db'), logPath: join(dir, 'chat.jsonl'), logger: quiet });
  const community = new SteamCommunity(); community.getSessionID = () => 'fixture';
  let mode = 'hold', held, commits = 0, acknowledgements = 0;
  community.request = (options, reply) => {
    if (options.uri.includes('beginfileupload')) return reply(null, { statusCode: 200, headers: {} }, {
      success: 1, hmac: 'fixture', timestamp: 1,
      result: { ugcid: '1', url_host: 'upload.invalid', url_path: '/image', request_headers: [], use_https: true }
    });
    if (options.method === 'PUT') return reply(null, { statusCode: 200, headers: {} }, '');
    assert.ok(options.uri.includes('commitfileupload')); commits++;
    if (mode === 'unknown') return reply(null, { statusCode: 200, headers: {} }, { success: 16 });
    const complete = () => {
      acknowledgements++;
      reply(null, { statusCode: 200, headers: {} }, { success: 1, result: { success: 1,
        details: { url: `https://images.steamusercontent.com/ugc/123/${'a'.repeat(40)}/` } } });
    };
    if (mode === 'hold') { held = complete; return; } complete();
  };
  let service, base, port = 0;
  async function start() {
    service = createChatService({ authStore: auth, sessionManager: sessions, historyStorage: storage, steamCommunity: community,
      imageEmoteDir: join(dir, 'emotes'), sendReceiptDir: join(dir, 'receipts'),
      chatConfig: { host: '127.0.0.1', port }, logger: quiet,
      steamLoginService: { getStatus: () => ({ status: 'online', steamId: account }), ensureOnline() {} },
      getEmoticons: async () => ({}), sendOperationOptions: { tickMs: 5, maxAttempts: 1 } });
    service.start(); await once(service.server, 'listening');
    port = service.server.address().port; base = `http://127.0.0.1:${port}`;
  }
  async function restart() {
    const previous = service; await previous.stop(); service = undefined;
    sessions = createSessionManager({ store: auth }); await start(); assert.notEqual(service, previous);
  }
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  try {
    await until(() => storage.canSend(), 'history ready');
    storage.append({ steamAccountId: account, id: peer, name: 'Receipt recovery', eventId: '1'.repeat(32),
      message: 'Receipt recovery fixture', sentAt: '2026-01-01T00:00:00Z' });
    await until(() => storage.status().rocksdb.durable >= 1, 'history durable'); await start();
    const cookie = sessions.createSetCookie(user).split(';')[0], separator = cookie.indexOf('=');
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: base }]);
    const page = await context.newPage(), errors = [], uploads = [], gets = [], recoveredGets = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (request.method() === 'POST' && path === '/api/send-operations/upload') uploads.push(request.postDataJSON().operationId);
      if (request.method() === 'GET' && /^\/api\/send-operations\/[a-f0-9]{32}$/.test(path)) gets.push(path.split('/').pop());
      assert.notEqual(path, '/image', 'recovery must not invoke legacy sending');
    });
    page.on('response', async response => {
      if (/\/api\/send-operations\/[a-f0-9]{32}$/.test(new URL(response.url()).pathname) && response.status() === 200) {
        try { const view = await response.json(); if (view.recovered) recoveredGets.push(view); } catch { /* navigation */ }
      }
    });
    await page.addInitScript(peer => {
      localStorage.setItem('steam-chat.view', 'chat'); localStorage.setItem('steam-chat.target', peer);
      // Hide only send_operation hints. History keeps arriving so recovery must
      // clean up the outgoing row even when its result is already rendered.
      const NativeSocket = window.WebSocket;
      window.WebSocket = class extends NativeSocket {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', event => {
            try { if (JSON.parse(event.data).type === 'send_operation') event.stopImmediatePropagation(); } catch { /* other frames */ }
          });
        }
      };
    }, peer);
    await page.goto(base); await page.locator('.list-item').first().click();
    const image = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 24; canvas.height = 16;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#73bda5'; ctx.fillRect(0, 0, 24, 16);
      return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    await page.route('**/proxy/image?**', route => route.fulfill({ body: image, contentType: 'image/png' }));
    const row = id => page.locator(`[data-operation-id="${id}"]`);
    const metadataKey = `steam-chat.send-operations.${user.id}.${account}`;
    const metadata = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key) || '[]'), metadataKey);
    const getOperation = async id => {
      const response = await context.request.get(`${base}/api/send-operations/${id}`);
      assert.equal(response.status(), 200); return response.json();
    };
    const send = () => page.locator('input[type="file"]').setInputFiles({ name: 'same-photo.png', mimeType: 'image/png', buffer: image });
    let hideSuccess = true, missing = false, hiddenSuccesses = 0;
    const operationRoute = /\/api\/send-operations\/[a-f0-9]{32}$/;
    const hideResult = async route => {
      if (route.request().method() !== 'GET') return route.continue();
      if (missing) return route.fulfill({ status: 410, json: { error: '原发送状态已失效，请检查聊天记录。' } });
      const response = await route.fetch();
      if (hideSuccess && response.status() === 200) {
        const view = await response.json();
        if (view.state === 'sent') {
          hiddenSuccesses++;
          return route.fulfill({ status: 200, json: { ...view, state: 'unknown', recovered: false,
            version: 1000000 + hiddenSuccesses, item: undefined, error: '发送结果未确认，请检查聊天记录。' } });
        }
      }
      return route.fulfill({ response });
    };
    await page.route(operationRoute, hideResult);
    await send(); await until(() => uploads.length === 1 && held, 'held original commit');
    const id = uploads[0];
    await row(id).getByRole('button', { name: '停止等待', exact: true }).waitFor();
    await row(id).getByRole('button', { name: '停止等待', exact: true }).click();
    await row(id).getByRole('button', { name: '检查发送结果', exact: true }).waitFor();
    held(); held = undefined;
    await until(async () => (await getOperation(id)).state === 'sent', 'real ack and durable receipt');
    await row(id).getByRole('button', { name: '检查发送结果', exact: true }).click();
    await until(() => hiddenSuccesses > 0, 'old page receives high-version unknown instead of success');
    await until(async () => (await metadata()).some(value => value.operationId === id), 'unknown metadata persisted');
    const original = await getOperation(id); assert.ok(original.item.eventId);
    await page.locator(`#messages [data-event-id="${original.item.eventId}"]`).waitFor();
    assert.equal(await row(id).count(), 1, 'history image alone must not confirm an operation');
    assert.equal(commits, 1); assert.equal(acknowledgements, 1);

    await restart();
    if (!manual) { hideSuccess = false; await page.unroute(operationRoute, hideResult); }
    await page.reload();
    await page.locator(`#messages [data-event-id="${original.item.eventId}"]`).waitFor();
    if (manual) {
      await row(id).getByRole('button', { name: '检查发送结果', exact: true }).waitFor();
      missing = true;
      let before = gets.filter(value => value === id).length;
      await row(id).getByRole('button', { name: '检查发送结果', exact: true }).click();
      await row(id).getByText('暂时无法查询发送结果，连接恢复后会继续核对。', { exact: true }).waitFor();
      assert.ok(gets.filter(value => value === id).length > before, 'manual check must GET');
      before = gets.filter(value => value === id).length;
      await page.unroute(operationRoute, hideResult);
      await row(id).getByRole('button', { name: '检查发送结果', exact: true }).click();
      await row(id).waitFor({ state: 'detached' });
      assert.ok(gets.filter(value => value === id).length > before, 'missing must remain manually queryable');
    } else await row(id).waitFor({ state: 'detached' });
    await until(async () => !(await metadata()).some(value => value.operationId === id), 'receipt deletes sessionStorage metadata');
    await until(() => recoveredGets.some(view => view.id === id && view.state === 'sent'), 'browser receives recovered receipt');
    assert.equal(await page.locator(`#messages [data-event-id="${original.item.eventId}"]`).count(), 1);
    assert.equal(uploads.length, 1); assert.equal(commits, 1); assert.equal(acknowledgements, 1);
    if (manual) assert.ok(recoveredGets.find(view => view.id === id).version < 1000000, 'receipt must bypass the old unknown version');

    // Same bytes, same name and same peer are not evidence for a different ID.
    mode = 'unknown'; await send(); await until(() => uploads.length === 2, 'second same-image operation');
    const unknownId = uploads[1]; assert.notEqual(unknownId, id);
    await until(async () => (await getOperation(unknownId)).state === 'unknown', 'second commit remains unconfirmed');
    await row(unknownId).getByRole('button', { name: '检查发送结果', exact: true }).waitFor();
    await restart(); await page.reload();
    await row(unknownId).getByText('原图片任务已登记，发送结果尚未确认，请稍后检查。', { exact: true }).waitFor();
    assert.equal(await row(unknownId).getAttribute('data-send-state'), 'unknown');
    await page.locator(`#messages [data-event-id="${original.item.eventId}"]`).waitFor();
    const before = gets.filter(value => value === unknownId).length;
    await row(unknownId).getByRole('button', { name: '检查发送结果', exact: true }).click();
    await until(() => gets.filter(value => value === unknownId).length > before, 'missing unknown is checked again');
    assert.equal(await row(unknownId).count(), 1);
    assert.deepEqual((await metadata()).map(value => value.operationId), [unknownId]);
    assert.equal(uploads.length, 2); assert.equal(commits, 2); assert.equal(acknowledgements, 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px ${manual ? 'manual 410 then receipt' : 'automatic reload receipt'}: same-port service restart, existing history, metadata cleanup, no duplicate Steam commit, same-image unknown retained`);
  } finally {
    held?.(); await context.close(); await service?.stop(); await storage.close(); auth.close();
    await rm(dir, { recursive: true, force: true });
  }
}

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try { for (const width of [1440, 390]) for (const manual of [false, true]) await run(browser, width, manual); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
