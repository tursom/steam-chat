// Run after npm run build with Playwright and Chromium available.
// node test/browser/outgoing-messages.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(process.env.STEAM_CHAT_WEB_ROOT || path.join(__dirname, '../../dist/web'));
const peer = '76561198000000001';
const account = '76561198000000009';
const steam = { status: 'online', steamId: account, activeAccount: { id: 1, steamId: account }, accessAllowed: true,
  steamGrant: { level: 'full', scope: 'all', peerCount: 0, expiresAt: null } };
const friend = { id: peer, name: 'Outgoing regression', online: true };
const fixtures = {
  '/api/auth/me': { user: { id: 1, username: 'Preview', roleId: 'member' }, permissions: ['chat.use', 'self.password.change'], steam },
  '/api/steam/status': steam,
  '/api/config': { wsPath: '/ws' },
  '/api/history/status': {},
  '/api/conversations': { items: [friend] },
  '/api/friends': [friend], '/api/groups': [],
  '/api/emoticons': { emoticons: [], stickers: [] }
};

async function run() {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      let socket;
      let previewImage;
      const writes = [];
      const waitWrites = async count => {
        for (let i = 0; i < 100 && writes.length < count; i++) await page.waitForTimeout(20);
        assert.equal(writes.length, count, 'wait for config preflight and the actual send request');
      };
      const history = Array.from({ length: 30 }, (_, i) => ({ id: peer, eventId: `history-${i}`, type: 'message', message: `History ${i}` }));
      history[0] = { ...history[0], message: 'https://music.163.com/song?id=347230' };
      let playerLoads = 0;
      await page.route('https://music.163.com/outchain/player**', route => {
        playerLoads++;
        return route.fulfill({ contentType: 'text/html', body: '<script>window.playbackMarker = "initial";</script><p>Player fixture</p>' });
      });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.routeWebSocket(/.*/, connection => { socket = connection; });
      await page.addInitScript(() => localStorage.setItem('steam-chat.view', 'chat'));
      await page.route('http://steam-chat.test/**', async route => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === '/message' || pathname === '/image') {
          await new Promise(done => writes.push({ route, done, body: route.request().postDataJSON() }));
          return;
        }
        if (pathname === '/proxy/image' && previewImage) return route.fulfill({ body: previewImage, contentType: 'image/png' });
        if (pathname === '/api/history') return route.fulfill({ json: { items: history } });
        if (Object.hasOwn(fixtures, pathname)) return route.fulfill({ json: fixtures[pathname] });
        const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
        if (!file.startsWith(root + path.sep)) return route.fulfill({ status: 403 });
        try {
          const contentType = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'text/html';
          await route.fulfill({ body: await fs.readFile(file), contentType });
        } catch { await route.fulfill({ status: 404 }); }
      });
      await page.goto('http://steam-chat.test');
      await page.locator('.list-item').first().click();
      await page.waitForFunction(() => document.querySelectorAll('.msg-row').length === 30);
      await page.getByRole('button', { name: '♫ 播放网易云音乐' }).click();
      await page.waitForFunction(() => document.querySelector('.netease-player iframe'));
      const player = await page.locator('.netease-player iframe').elementHandle();
      const playerFrame = await player.contentFrame();
      await playerFrame.waitForFunction(() => window.playbackMarker === 'initial');
      await playerFrame.evaluate(() => window.playbackMarker = 'playing-42s');
      await page.locator('#messages').hover();
      await page.mouse.wheel(0, -800);
      await page.waitForTimeout(100);
      await page.locator('#messageInput').fill('Optimistic text');
      await page.locator('#sendButton').click();
      const row = page.locator('.msg-row').filter({ hasText: 'Optimistic text' });
      await row.waitFor({ timeout: 3000 });
      assert.match(await row.innerText(), /发送中/);
      await page.waitForTimeout(50);
      assert.ok(await page.locator('#messages').evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop < 2), 'sending text must scroll to the bottom');
      assert.equal(await page.locator('#messageInput').inputValue(), '');
      await page.waitForTimeout(50);
      assert.equal(writes.length, 1);
      await page.locator('#messageInput').fill('Queued without waiting');
      await page.locator('#sendButton').click();
      const queued = page.locator('.msg-row').filter({ hasText: 'Queued without waiting' });
      await queued.waitFor({ timeout: 3000 });
      assert.match(await queued.innerText(), /发送中/);
      await page.waitForTimeout(50);
      assert.equal(writes.length, 2);
      const item = { id: peer, eventId: 'confirmed-1', steamAccountId: account, name: 'Preview', type: 'message', echo: true, message: 'Optimistic text', sentAt: new Date().toISOString() };
      history.push(item);
      socket.send(JSON.stringify({ ...item, type: 'message' }));
      await page.locator('[data-event-id="confirmed-1"]').waitFor({ timeout: 3000 });
      assert.equal(await row.count(), 2, 'a realtime candidate stays separate from the pending HTTP attempt');
      assert.equal(await row.locator('.local-outgoing-state').count(), 1);
      assert.match(await row.locator('.local-outgoing-state').innerText(), /发送中/);
      assert.match(await queued.innerText(), /发送中/, 'the other pending send must retain its own state');
      await writes[0].route.fulfill({ json: { ok: true, item } });
      writes[0].done();
      await page.waitForTimeout(150);
      assert.equal(await row.count(), 1, 'response and WebSocket echo must not duplicate the local message');
      assert.doesNotMatch(await row.innerText(), /发送中/);
      assert.match(await queued.innerText(), /发送中/);
      const queuedItem = { ...item, eventId: 'confirmed-2', message: 'Queued without waiting' };
      history.push(queuedItem);
      await writes[1].route.fulfill({ json: { ok: true, item: queuedItem } });
      writes[1].done();
      await page.waitForTimeout(100);
      assert.equal(await queued.getAttribute('data-send-state'), 'sent');
      assert.equal(await queued.getAttribute('data-event-id'), 'confirmed-2');
      assert.doesNotMatch(await queued.innerText(), /发送中|发送失败|未确认/);

      await page.locator('#messageInput').fill('Rejected text');
      await page.locator('#sendButton').click();
      const failed = page.locator('.msg-row').filter({ hasText: 'Rejected text' });
      await failed.waitFor({ timeout: 3000 });
      await page.waitForTimeout(50);
      await writes[2].route.fulfill({ status: 400, json: { error: 'Rejected for regression test', uncertain: false } });
      writes[2].done();
      await page.waitForTimeout(100);
      assert.match(await failed.innerText(), /失败/);

      await page.locator('#messageInput').fill('Uncertain text');
      await page.locator('#sendButton').click();
      const uncertain = page.locator('.msg-row').filter({ hasText: 'Uncertain text' });
      await uncertain.waitFor({ timeout: 3000 });
      await page.waitForTimeout(50);
      await writes[3].route.abort('failed');
      writes[3].done();
      await page.waitForTimeout(100);
      assert.match(await uncertain.innerText(), /未确认/);
      assert.equal(writes.length, 4, 'uncertain sends must not retry automatically');
      const later = { ...item, eventId: 'later-message', echo: false, message: 'Later incoming message', sentAt: new Date().toISOString() };
      history.push(later);
      socket.send(JSON.stringify(later));
      await page.locator('[data-event-id="later-message"]').waitFor();
      const dataUrl = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 240; canvas.height = 160;
        const context = canvas.getContext('2d');
        context.fillStyle = '#d7ece5'; context.fillRect(0, 0, 240, 160);
        context.fillStyle = '#187c69'; context.fillRect(20, 20, 200, 120);
        return canvas.toDataURL('image/png');
      });
      previewImage = Buffer.from(dataUrl.split(',')[1], 'base64');
      await page.locator('#messages').hover();
      await page.mouse.wheel(0, -800);
      await page.waitForTimeout(100);
      await page.locator('input[type="file"]').setInputFiles({ name: 'pending.png', mimeType: 'image/png', buffer: previewImage });
      const preview = page.locator('.outgoing-image-preview');
      await preview.waitFor({ timeout: 3000 });
      await page.waitForFunction(() => document.querySelector('.outgoing-image-preview')?.naturalWidth === 240);
      assert.match(await page.locator('.msg-row').filter({ has: preview }).innerText(), /发送中/);
      await page.waitForTimeout(50);
      assert.equal(writes.length, 5);
      const order = await page.locator('#messages .msg-row').allTextContents();
      assert.ok(order.findIndex(text => text.includes('Uncertain text')) < order.findIndex(text => text.includes('Later incoming message')), 'uncertain attempt must stay before newer history after rerender');
      assert.match(await failed.innerText(), /Rejected for regression test/);
      await uncertain.getByRole('button', { name: '移除此提示' }).click();
      assert.equal(await uncertain.count(), 0);
      assert.equal(await page.locator('[data-event-id="later-message"]').count(), 1);
      assert.equal(writes.length, 5, 'dismiss does not resend');
      assert.ok(await page.locator('#messages').evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop < 2), 'sending images must scroll to the bottom');
      if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `steam-chat-outgoing-pending-${width}.png`) });
      const imageItem = { ...item, eventId: 'image-confirmed', type: 'image', message: 'https://images.example.test/confirmed.png' };
      history.push(imageItem);
      await writes[4].route.fulfill({ json: { ok: true, item: imageItem } });
      writes[4].done();
      await page.waitForTimeout(100);
      assert.equal(await preview.count(), 0);
      const confirmedImage = page.locator('[data-event-id="image-confirmed"]');
      assert.equal(await confirmedImage.getAttribute('data-send-state'), 'sent');
      assert.doesNotMatch(await confirmedImage.innerText(), /发送中|发送失败|未确认/);
      await page.waitForFunction(() => document.querySelector('[data-event-id="image-confirmed"] img')?.naturalWidth === 240);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `steam-chat-outgoing-${width}.png`) });
      assert.equal(playerLoads, 1, 'sending, confirmation and dismissal must not reload the player');
      assert.equal(await playerFrame.evaluate(() => window.playbackMarker), 'playing-42s');
      assert.equal(await player.evaluate(node => node.isConnected), true);
      for (const phase of ['begin', 'commit']) {
        const writeIndex = writes.length;
        await page.locator('input[type="file"]').setInputFiles({ name: `${phase}.png`, mimeType: 'image/png', buffer: previewImage });
        await page.waitForFunction(() => document.querySelector('.msg-row[data-send-state="sending"] .outgoing-image-preview'));
        const localId = await page.locator('.msg-row[data-send-state="sending"]').last().getAttribute('data-outgoing-id');
        const attempt = page.locator(`[data-outgoing-id="${localId}"]`);
        await page.waitForTimeout(50);
        assert.equal(writes.length, writeIndex + 1);
        await writes[writeIndex].route.fulfill({ status: 502, json: { error: `Steam ${phase} Timeout/16`,
          uncertain: phase === 'commit', imageUploadPhase: phase } });
        writes[writeIndex].done();
        await page.waitForFunction(({ localId, expected }) => document.querySelector(`[data-outgoing-id="${localId}"]`)?.dataset.sendState === expected,
          { localId, expected: phase === 'commit' ? 'unknown' : 'failed' });
        assert.match(await attempt.innerText(), phase === 'commit' ? /结果未确认/ : /发送失败/);
        await page.waitForTimeout(100); assert.equal(writes.length, writeIndex + 1, 'Client must not retry a server image result');
      }
      const identicalIndex = writes.length;
      for (let count = 0; count < 2; count++) {
        await page.locator('#messageInput').fill('Intentional identical text'); await page.locator('#sendButton').click();
      }
      await waitWrites(identicalIndex + 2);
      await page.waitForFunction(count => document.querySelectorAll('[data-outgoing-id]').length >= count, 2);
      const identicalRows = page.locator('.msg-row').filter({ hasText: 'Intentional identical text' });
      assert.equal(await identicalRows.count(), 2);
      const one = { ...item, eventId: 'identical-one', message: 'Intentional identical text', sentAt: new Date().toISOString() };
      const two = { ...one, eventId: 'identical-two', ordinal: 1 };
      socket.send(JSON.stringify(one)); socket.send(JSON.stringify(one));
      await page.locator('[data-event-id="identical-one"]').waitFor();
      assert.equal(await identicalRows.count(), 3, 'one repeated candidate must not consume either intentional send');
      assert.equal(await identicalRows.locator('.local-outgoing-state').count(), 2);
      socket.send(JSON.stringify(two)); await page.locator('[data-event-id="identical-two"]').waitFor();
      assert.equal(await identicalRows.count(), 4); assert.equal(await identicalRows.locator('.local-outgoing-state').count(), 2);
      for (const [offset, confirmed] of [[1, two], [0, one]]) {
        await writes[identicalIndex + offset].route.fulfill({ json: { ok: true, item: confirmed } }); writes[identicalIndex + offset].done();
      }
      await page.waitForFunction(() => ![...document.querySelectorAll('[data-outgoing-id]')].some(row => row.textContent.includes('Intentional identical text')));
      assert.equal(await identicalRows.count(), 2);
      const lostIndex = writes.length;
      await page.locator('#messageInput').fill('External candidate with lost HTTP'); await page.locator('#sendButton').click();
      await page.waitForFunction(() => document.querySelector('.msg-row[data-send-state="sending"]'));
      await waitWrites(lostIndex + 1);
      socket.send(JSON.stringify({ ...item, eventId: 'echo-lost-http', message: 'External candidate with lost HTTP', sentAt: new Date().toISOString() }));
      await page.locator('[data-event-id="echo-lost-http"]').waitFor();
      await writes[lostIndex].route.abort('failed'); writes[lostIndex].done();
      await page.waitForTimeout(100);
      const delivered = page.locator('.msg-row').filter({ hasText: 'External candidate with lost HTTP' });
      const lostAttempt = delivered.locator('xpath=self::*[@data-outgoing-id]');
      assert.equal(await delivered.count(), 2);
      assert.equal(await lostAttempt.getAttribute('data-send-state'), 'unknown');
      assert.match(await lostAttempt.innerText(), /找到相同内容.*无法确认.*核对记录/);
      assert.equal(writes.length, lostIndex + 1, 'candidate evidence must never resend after a lost HTTP reply');
      await lostAttempt.getByRole('button', { name: '移除此提示' }).click();
      assert.equal(await delivered.count(), 1, 'manual dismissal removes only the prompt after reviewing the event');
      assert.equal(await page.locator('[data-event-id="echo-lost-http"]').count(), 1);
      assert.equal(writes.length, lostIndex + 1);
      assert.equal(await playerFrame.evaluate(() => window.playbackMarker), 'playing-42s');
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}px: immediate sends, candidate evidence, HTTP confirmation, manual dismissal, image certainty and no client retries`);
      await page.close();
    }
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
