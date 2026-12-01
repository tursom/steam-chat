// Build first. Isolated A/B/C deployments using the real generated worker.
// NODE_PATH=/root/dev/claude-web/node_modules node test/browser/pwa-upgrade.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const { buildWeb } = require('../../scripts/build-web.cjs');

const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const project = path.resolve(__dirname, '../..');
const marker = '/__steam_chat_shell_complete__';

function deployment(root, label) {
  fs.writeFileSync(path.join(root, 'web/index.html'), `<!doctype html><html><head>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <link rel="manifest" href="/manifest.webmanifest"><link rel="stylesheet" href="/style.css">
    <script defer src="/console.js"></script><script defer src="/app.js"></script>
    </head><body><p id="shell">${label}</p><textarea id="draft" aria-label="Draft"></textarea></body></html>`);
  fs.writeFileSync(path.join(root, 'web/style.css'), `/* ${label} */ body { margin: 16px; } textarea { max-width: 90%; }`);
  fs.writeFileSync(path.join(root, 'dist/web/console.js'), `window.consoleBuild = ${JSON.stringify(label)};`);
  fs.writeFileSync(path.join(root, 'dist/web/app.js'), `
    window.appBuild = ${JSON.stringify(label)};
    window.bootToken = crypto.randomUUID();
    window.shellMessages = [];
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data?.type === 'steam-chat-shell-ready') window.shellMessages.push(event.data);
    });
    window.registrationReady = navigator.serviceWorker.getRegistration()
      .then(existing => existing || navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }))
      .then(() => navigator.serviceWorker.ready);
    window.requestShellInfo = async () => (await window.registrationReady).active.postMessage({
      type: 'steam-chat-shell-info', appUrl: '/evil.js?v=page', shellId: 'page supplied'
    });
  `);
  const build = buildWeb(root);
  const bytes = new Map();
  for (const entry of [...build.resources, { url: '/sw.js' }]) {
    const name = entry.url.split('?')[0];
    bytes.set(name, fs.readFileSync(path.join(root, 'dist/web', name)));
  }
  return {
    build, bytes,
    descriptor: {
      type: 'steam-chat-shell-ready',
      shellId: build.resources.find(entry => entry.url === '/index.html').hash,
      appUrl: build.resources.find(entry => entry.url.startsWith('/app.js?')).url
    }
  };
}

async function fetchBytes(page, url) {
  return page.evaluate(async url => {
    try {
      const response = await fetch(url);
      return { ok: response.ok, text: await response.text() };
    } catch { return { ok: false }; }
  }, url);
}

// Wait for actual lifecycle state, not a timeout that might precede installation.
async function update(page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const previous = registration.active;
    let observed;
    const found = () => { observed = registration.installing; };
    registration.addEventListener('updatefound', found);
    try {
      await registration.update();
      const worker = observed || registration.installing;
      if (!worker) throw new Error('Expected a changed worker');
      await new Promise(resolve => {
        const done = () => {
          if (worker.state === 'activated' || worker.state === 'redundant') {
            worker.removeEventListener('statechange', done);
            resolve();
          }
        };
        worker.addEventListener('statechange', done);
        done();
      });
      return { state: worker.state, previousRetained: registration.active === previous, waiting: !!registration.waiting };
    } finally { registration.removeEventListener('updatefound', found); }
  });
}

(async () => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'steam-pwa-upgrade-'));
  let browser;
  let server;
  try {
    for (const name of ['sw.js', 'manifest.webmanifest', 'icons', 'third-party']) {
      fs.cpSync(path.join(project, 'web', name), path.join(root, 'web', name), { recursive: true });
    }
    fs.mkdirSync(path.join(root, 'web/sounds'), { recursive: true });
    fs.mkdirSync(path.join(root, 'dist/web'), { recursive: true });
    fs.mkdirSync(path.join(root, 'node_modules/artplayer/dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules/artplayer/dist/artplayer.mjs'), 'export default {};');
    const A = deployment(root, 'A');
    const B = deployment(root, 'B');
    const C = deployment(root, 'C');
    let served = A;
    let failure = '';
    const requests = [];
    server = createServer((request, response) => {
      const url = new URL(request.url, 'http://fixture');
      const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
      requests.push(url.pathname + url.search);
      response.setHeader('Cache-Control', 'no-store');
      const type = pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.css') ? 'text/css'
        : pathname.endsWith('.html') ? 'text/html' : pathname.endsWith('.webmanifest') ? 'application/manifest+json'
        : pathname.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
      response.setHeader('Content-Type', type);
      if (pathname.startsWith('/api/') || pathname.startsWith('/private/')) {
        response.end('private network response');
      } else if (failure === 'partial' && pathname === '/manifest.webmanifest') {
        response.writeHead(503); response.end('partial deployment');
      } else if (failure === 'hash' && pathname === '/app.js') {
        response.end('/* mismatched deployment bytes */');
      } else if (served.bytes.has(pathname)) {
        response.end(served.bytes.get(pathname));
      } else { response.writeHead(404); response.end('missing'); }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ args: ['--no-sandbox'] });
    for (const width of [1440, 390]) {
      served = A; failure = '';
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const errors = [];
      context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
      try {
        const first = await context.newPage();
        await first.goto(base);
        await first.evaluate(() => window.registrationReady);
        assert.equal(await first.evaluate(() => navigator.serviceWorker.controller), null, 'fresh worker must not claim the initial document');
        await first.reload();
        await first.waitForFunction(() => navigator.serviceWorker.controller && window.appBuild === 'A');
        const second = await context.newPage();
        await second.goto(base);
        await second.waitForFunction(() => navigator.serviceWorker.controller && window.appBuild === 'A');
        const pages = [first, second];
        const tokens = [];
        let navigations = 0;
        for (const [index, page] of pages.entries()) {
          await page.locator('#draft').fill(`A draft ${index}`);
          tokens.push(await page.evaluate(() => window.bootToken));
          page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
        }
        assert.equal(await first.evaluate(async () => (await caches.keys()).length), 1, 'fresh install uses one cache');
        // Publishing B alone leaves the fixed A navigation intact until updatecheck.
        served = B;
        const beforeCheck = await context.newPage();
        await beforeCheck.goto(base);
        await beforeCheck.waitForFunction(() => window.appBuild === 'A');
        assert.equal(await beforeCheck.locator('#shell').textContent(), 'A');
        const shellA = await first.evaluate(async () => (await fetch('/')).text());
        assert.match(shellA, /id="shell">B/, 'non-navigation requests bypass the shell cache');
        await beforeCheck.close();
        // The currently deployed pre-migration worker cached exact A assets but
        // has no complete marker. B must retain those assets for already open A.
        await first.evaluate(async ({ cacheName, marker }) => {
          await (await caches.open(cacheName)).delete(marker);
        }, { cacheName: `steam-chat-shell-${A.build.version}`, marker });
        assert.deepEqual(await update(first), { state: 'activated', previousRetained: false, waiting: false });
        for (const [index, page] of pages.entries()) {
          await page.waitForFunction(shellId => window.shellMessages.some(message => message.shellId === shellId), B.descriptor.shellId);
          const state = await page.evaluate(() => ({
            app: window.appBuild, console: window.consoleBuild, token: window.bootToken,
            draft: document.querySelector('#draft').value,
            message: window.shellMessages.findLast(message => message.type === 'steam-chat-shell-ready')
          }));
          assert.deepEqual(state, { app: 'A', console: 'A', token: tokens[index], draft: `A draft ${index}`, message: B.descriptor });
          await page.evaluate(() => window.requestShellInfo());
          await page.waitForFunction(() => window.shellMessages.length >= 2);
          assert.deepEqual(await page.evaluate(() => window.shellMessages.at(-1)), B.descriptor);
        }
        assert.equal(navigations, 0, 'activation must not reload or navigate old tabs');
        for (const entry of A.build.resources.filter(entry => /^\/(app\.js|console\.js|style\.css)\?/.test(entry.url))) {
          const response = await fetchBytes(first, entry.url);
          assert.equal(response.ok, true);
          assert.equal(hash(response.text), entry.hash, `old exact asset ${entry.url}`);
          assert.notEqual(hash(response.text), hash(B.bytes.get(entry.url.split('?')[0])));
        }
        const next = await context.newPage();
        await next.goto(base);
        await next.waitForFunction(() => window.appBuild === 'B');
        assert.equal(await next.locator('#shell').textContent(), 'B');
        assert.equal(await next.evaluate(() => window.consoleBuild), 'B');
        assert.equal(await next.locator('script[src^="/app.js"]').getAttribute('src'), B.descriptor.appUrl);
        const stylesheet = B.build.resources.find(entry => entry.url.startsWith('/style.css?'));
        assert.equal(await next.locator('link[rel="stylesheet"]').getAttribute('href'), stylesheet.url);
        assert.equal(hash((await fetchBytes(next, stylesheet.url)).text), stylesheet.hash);
        // Same C worker can be retried after an install failure.
        served = C;
        for (failure of ['partial', 'hash']) {
          assert.deepEqual(await update(first), { state: 'redundant', previousRetained: true, waiting: false });
          const names = await first.evaluate(() => caches.keys());
          assert.deepEqual(names.sort(), [A, B].map(build => `steam-chat-shell-${build.build.version}`).sort());
          await next.reload();
          await next.waitForFunction(() => window.appBuild === 'B');
        }
        failure = '';
        for (const url of ['/api/session', '/private/avatar', '/?token=private', '/app.js?v=0000000000000000&private=1']) {
          const count = requests.filter(request => request === url).length;
          await fetchBytes(first, url);
          assert.ok(requests.filter(request => request === url).length > count, `bypass ${url}`);
        }
        const unknown = await fetchBytes(first, '/app.js?v=0000000000000000');
        assert.equal(unknown.ok, false, 'never serve current network bytes under an old hash');
        const cacheState = await first.evaluate(async () => {
          const names = await caches.keys();
          return Promise.all(names.map(async name => ({ name,
            urls: (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname + new URL(request.url).search)
          })));
        });
        for (const cache of cacheState) {
          const expected = [A, B].find(build => cache.name === `steam-chat-shell-${build.build.version}`);
          assert.ok(expected);
          assert.deepEqual(cache.urls.sort(), [...expected.build.resources.map(entry => entry.url),
            ...(expected === A ? [] : [marker])].sort());
        }
        await context.setOffline(true);
        await next.reload();
        await next.waitForFunction(() => window.appBuild === 'B');
        assert.equal(await next.locator('#shell').textContent(), 'B');
        const oldApp = A.descriptor.appUrl;
        assert.equal(hash((await fetchBytes(first, oldApp)).text), oldApp.split('=')[1]);
        assert.equal((await fetchBytes(first, '/api/session')).ok, false);
        assert.equal(navigations, 0);
        for (const [index, page] of pages.entries()) {
          assert.equal(await page.locator('#draft').inputValue(), `A draft ${index}`);
          assert.equal(await page.evaluate(() => window.bootToken), tokens[index]);
        }
        assert.deepEqual(errors, []);
        console.log(`PASS ${width}px: two live A tabs, B activates without reload/claim, BUILD descriptor, old exact hashes, coherent B navigation, partial/hash C rejected, offline shell, private bypass`);
      } finally { await context.close(); }
    }
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
