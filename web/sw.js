// Injected only into dist/web/sw.js by scripts/build-web.cjs.
const BUILD = null /* BUILD_MANIFEST */;
const CACHE_PREFIX = 'steam-chat-shell-';
const CACHE_NAME = CACHE_PREFIX + BUILD.version;
const COMPLETE = '/__steam_chat_shell_complete__';
const resources = new Map(BUILD.resources.map(entry => [entry.url, entry]));
const descriptor = {
  type: 'steam-chat-shell-ready',
  shellId: resources.get('/index.html').hash,
  appUrl: BUILD.resources.find(entry => entry.url.startsWith('/app.js?v=')).url
};

async function verify(response, entry) {
  if (!response) throw new Error(`Missing ${entry.url}`);
  if (!response.ok || response.redirected) throw new Error(`Cannot precache ${entry.url}`);
  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 16);
  if (hash !== entry.hash) throw new Error(`Build changed while fetching ${entry.url}`);
  return response;
}

async function fetchVerified(entry) {
  // Public build assets only; never send credentials or follow redirects to login pages.
  return verify(await fetch(new URL(entry.url, self.location.origin).href, {
    credentials: 'omit', cache: 'no-store', redirect: 'error'
  }), entry);
}

async function completeGroup(name, expected) {
  try {
    const cache = await caches.open(name);
    const marker = await cache.match(COMPLETE);
    if (!marker || !marker.ok) return null;
    const build = await marker.json();
    if (name !== CACHE_PREFIX + build.version || !Array.isArray(build.resources)) return null;
    if (expected && JSON.stringify(build) !== JSON.stringify(expected)) return null;
    const entries = new Map();
    for (const entry of build.resources) {
      if (!/^[a-f0-9]{16}$/.test(entry.hash) || entries.has(entry.url)) return null;
      if (!['/index.html', '/manifest.webmanifest'].includes(entry.url) &&
          !/^\/(app\.js|console\.js|style\.css)\?v=[a-f0-9]{16}$/.test(entry.url) &&
          !/^\/icons\/[^/?]+\.(svg|png|ico)$/.test(entry.url)) return null;
      if (entry.url.includes('?v=') && !entry.url.endsWith(`?v=${entry.hash}`)) return null;
      entries.set(entry.url, await verify(await cache.match(entry.url), entry));
    }
    if (!entries.has('/index.html') || !entries.has('/manifest.webmanifest')) return null;
    for (const file of ['app.js', 'console.js', 'style.css']) {
      if (build.resources.filter(entry => entry.url.startsWith(`/${file}?v=`)).length !== 1) return null;
    }
    return entries;
  } catch {
    return null; // A marker alone cannot make a partial or corrupt group usable.
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Verify the complete build before writing anything. A partial deployment leaves
    // the existing worker intact and a later browser update check can try again.
    const entries = Array.from(resources.values());
    const responses = await Promise.all(entries.map(fetchVerified));
    // A same-build install must never overwrite or delete an already complete group.
    if (!await completeGroup(CACHE_NAME, BUILD)) {
      await caches.delete(CACHE_NAME);
      const cache = await caches.open(CACHE_NAME);
      try {
        for (let index = 0; index < entries.length; index++) {
          await cache.put(entries[index].url, responses[index]);
        }
        await cache.put(COMPLETE, new Response(JSON.stringify(BUILD)));
      } catch (error) {
        await caches.delete(CACHE_NAME);
        throw error;
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    if (!await completeGroup(CACHE_NAME, BUILD)) throw new Error('Incomplete shell');
    // Keep old groups: open tabs can still request their exact hashed assets.
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) client.postMessage(descriptor);
  })());
  // No clients.claim: an already loaded, uncontrolled page may be another build.
});

self.addEventListener('message', event => {
  if (event.data?.type !== 'steam-chat-shell-info' || !event.source) return;
  event.waitUntil((async () => {
    if (await completeGroup(CACHE_NAME, BUILD)) event.source.postMessage(descriptor);
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const key = url.pathname + url.search;
  const isShell = key === '/' || key === '/index.html';
  if (isShell && request.mode !== 'navigate') return;
  const entry = resources.get(isShell ? '/index.html' : key);
  const oldHash = /^\/(app\.js|console\.js|style\.css)\?v=([a-f0-9]{16})$/.exec(key);
  if (!entry && !oldHash) return; // Private APIs, arbitrary queries and unknown URLs bypass.
  event.respondWith((async () => {
    if (entry) {
      // Cache-first fixed BUILD. Only a browser update check discovers a new worker.
      const group = await completeGroup(CACHE_NAME, BUILD);
      if (!group) throw new Error('Incomplete shell');
      return group.get(entry.url);
    }
    for (const name of await caches.keys()) {
      if (!name.startsWith(CACHE_PREFIX) || name === CACHE_NAME) continue;
      const group = await completeGroup(name);
      if (group?.has(key)) return group.get(key);
      // Pre-migration workers did not write a completion marker. Their cached
      // HTML cannot qualify as a complete shell, but an individual old asset
      // can still be authenticated against the exact hash requested by its tab.
      const cache = await caches.open(name);
      if (!await cache.match(COMPLETE)) {
        const cached = await cache.match(key);
        if (cached) {
          try { return await verify(cached, { url: key, hash: oldHash[2] }); }
          catch { /* A damaged old asset is never substituted for this hash. */ }
        }
      }
    }
    // A missing old hash may still exist on the server; never substitute new bytes
    // under the old URL, and do not grow the cache with unrecognized network assets.
    return fetchVerified({ url: key, hash: oldHash[2] });
  })());
});
