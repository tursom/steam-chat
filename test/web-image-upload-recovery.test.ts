import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';

const account = '76561198000000001', peer = '76561198000000002';
const payload = { img: 'data:image/png;base64,PRIVATE_IMAGE_BYTES' };
const source = readFileSync(resolve(__dirname, '../../web/app.ts'), 'utf8');
const script = ts.transpileModule(source.slice(0, source.indexOf('\nbootstrap().catch')), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
}).outputText;

class Element {
  children: Element[] = [];
  dataset: Record<string, string> = {};
  textContent = ''; value = ''; disabled = false; hidden = false;
  classList = { toggle() {}, add() {}, remove() {} };
  append(...nodes: Element[]) { this.children.push(...nodes); }
  prepend(...nodes: Element[]) { this.children.unshift(...nodes); }
  replaceChildren(...nodes: Element[]) { this.children = nodes; }
  remove() {}
  querySelector(): null { return null; }
  querySelectorAll(): Element[] { return []; }
  setAttribute() {}
  addEventListener() {}
  removeEventListener() {}
}
type Request = { path: string; method: string; body: any; metadata: string[]; aborted: boolean;
  respond: (status: number, value: unknown) => void; reject: () => void; progress?: (percent: number) => void };

function harness(options: { capability?: boolean; storage?: Map<string, string>; storageFails?: boolean; deferUploadCompletion?: boolean } = {}) {
  const storage = options.storage || new Map<string, string>(), requests: Request[] = [];
  const timers = new Map<number, { delay: number; dueAt: number; interval: boolean; callback: () => unknown }>();
  let timerId = 0, now = Date.now(), storageFails = options.storageFails || false;
  const metadata = () => [...storage.values()];
  // Exercise api -> uploadRequest -> XMLHttpRequest, including real signal
  // wiring and the separation between upload completion and an HTTP reply.
  class Xhr {
    upload: { onprogress?: (event: any) => void; onload?: () => void } = {};
    onload?: () => void; onerror?: () => void; ontimeout?: () => void; onabort?: () => void;
    status = 0; responseText = ''; timeout = 0; withCredentials = false;
    private method = ''; private path = ''; private request?: Request;
    open(method: string, path: string) { this.method = method; this.path = path; }
    setRequestHeader() {}
    getResponseHeader(): string | null { return null; }
    send(body: string) {
      const request: Request = { path: this.path, method: this.method, body: JSON.parse(body), metadata: metadata(), aborted: false,
        respond: (status, value) => { if (request.aborted) return; this.status = status; this.responseText = JSON.stringify(value); this.onload?.(); },
        reject: () => this.onerror?.(),
        progress: percent => { this.upload.onprogress?.({ lengthComputable: true, loaded: percent, total: 100 });
          if (percent === 100) this.upload.onload?.(); } };
      this.request = request; requests.push(request);
      if (!options.deferUploadCompletion) this.upload.onload?.();
    }
    abort() { if (this.request) this.request.aborted = true; this.onabort?.(); }
  }
  const app = new Element();
  const sandbox = {
    document: { querySelector: (selector: string) => selector === '#app' ? app : null,
      querySelectorAll: (): Element[] => [], createElement: () => new Element(), addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
    window: { addEventListener() {} }, location: { protocol: 'http:', host: 'test' },
    localStorage: { getItem: (): string | null => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { if (storageFails) throw new Error('storage disabled'); storage.set(key, value); },
      removeItem: (key: string) => storage.delete(key) },
    crypto: webcrypto, AbortController, Headers, URL, URLSearchParams, console, XMLHttpRequest: Xhr, WebSocket: { OPEN: 1 },
    Date: class Clock extends Date { static now() { return now; } },
    setTimeout: (callback: () => unknown, delay: number) => { timers.set(++timerId, { callback, delay, dueAt: now + delay, interval: false }); return timerId; },
    setInterval: (callback: () => unknown, delay: number) => { timers.set(++timerId, { callback, delay, dueAt: now + delay, interval: true }); return timerId; },
    clearTimeout: (id: number) => timers.delete(id), clearInterval: (id: number) => timers.delete(id),
    fetch: (path: string, init: RequestInit = {}) => new Promise((resolve, reject) => {
      const request: Request = { path, method: init.method || 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined,
        metadata: metadata(), aborted: false,
        respond: (status, value) => resolve({ ok: status < 400, status, headers: new Headers(), json: async () => value }),
        reject: () => reject(new Error('temporary network failure')) };
      requests.push(request);
      init.signal?.addEventListener('abort', () => { request.aborted = true; reject(new Error('aborted')); });
    }),
    __test: undefined as any
  };
  runInNewContext(`${script}
    refreshOutgoing = () => {}; renderHistory = () => {}; updateHistoryControls = () => {};
    setupRealtimeResume = () => {}; setupAppInstallation = () => {}; renderShell = () => {};
    state.me = {id:1, sessionVersion:2}; state.permissions = ['chat.use']; state.activeId = '${peer}'; state.chatPanel = 'thread';
    state.steam = {...defaultSteamStatus, status:'online', steamId:'${account}', accessAllowed:true, steamGrant:{level:'full',scope:'all'}};
    state.sendOperations = true; state.imageOperationUpload = true; state.imageUploadRecovery = ${options.capability !== false};
    globalThis.__test = {state, uploadImageOperation, queryImageOperation, applyImageOperation, imageOperationAction, dismissImageOperation,
      restoreImageOperations, bootstrap, imageOperationKey, appendImageOperationActions,
      label: entry => imageOperationLabel(entry.operation, entry.uploadRejection, entry.uploadRecovery),
      outgoing: () => [...outgoingMessages.values()], remove: entry => outgoingMessages.delete(entry.localId),
      switchPeer: id => {state.activeId = id; resetHistory();}, invalidateChat, updateSteamStatus,
      start: payload => { const entry = beginOutgoing(state.activeId, payload.img || payload.url, 'image');
        const transfer = createImageTransfer('original.png', 'uploading');
        return {entry, transfer, sending: uploadImageOperation(entry, payload, transfer, 'a'.repeat(32))}; }};`, sandbox);
  return { api: sandbox.__test, storage, requests, timers, enableStorage: () => { storageFails = false; },
    advance: (ms: number) => { now += ms; },
    async elapse(ms: number) {
      const target = now + ms;
      for (;;) {
        const next = [...timers].filter(([, timer]) => timer.dueAt <= target).sort((a, b) => a[1].dueAt - b[1].dueAt)[0];
        if (!next) break;
        now = next[1].dueAt;
        if (next[1].interval) next[1].dueAt += next[1].delay;
        else timers.delete(next[0]);
        await next[1].callback();
      }
      now = target;
    },
    fire(delay: number, interval = false) {
      const found = [...timers].find(([, timer]) => timer.delay === delay && timer.interval === interval);
      assert.ok(found, `missing ${delay}ms ${interval ? 'interval' : 'timeout'}`);
      if (!interval) timers.delete(found[0]);
      now += delay; return found[1].callback();
    } };
}

async function until(predicate: () => boolean) {
  for (let i = 0; i < 150 && !predicate(); i++) await Promise.resolve();
  assert.ok(predicate(), 'expected asynchronous progress');
}
const writes = (h: ReturnType<typeof harness>) => h.requests.filter(request => request.path.endsWith('/upload'));
function view(entry: any, state = 'sent', extra: Record<string, unknown> = {}) {
  return { ...entry.operation, state, version: Math.max(1, entry.operation.version), retryable: false,
    hasImage: state !== 'unknown', ...extra };
}
const missing = { code: 'image_operation_missing', safeToUpload: true };
async function losePost(h: ReturnType<typeof harness>, status = 502) {
  const started = h.api.start(payload);
  h.requests[0].respond(status, { error: 'old 502 must disappear' });
  await until(() => h.requests.length === 2);
  assert.equal(h.requests[1].method, 'GET');
  return started;
}

test('missing POST -> authoritative 410 -> automatic same-ID original-payload upload succeeds', async () => {
  const h = harness(), { entry, transfer, sending } = await losePost(h);
  const original = h.requests[0];
  assert.match(original.body.operationId, /^[a-f0-9]{32}$/);
  assert.equal(h.requests[1].path, `/api/send-operations/${original.body.operationId}`);
  assert.equal(entry.state, 'sending'); assert.match(h.api.label(entry), /自动恢复/);
  assert.equal(entry.error, undefined); assert.equal(transfer.error, undefined); assert.equal(transfer.stage, 'processing');
  h.requests[1].respond(410, missing);
  await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
  // Replaying uses the captured body even when a caller mutates its old object.
  entry.imagePayload.img = 'changed draft'; h.api.state.activeName = 'new display name';
  h.fire(1000); await until(() => writes(h).length === 2);
  assert.deepEqual(writes(h)[1].body, original.body);
  assert.equal(writes(h)[1].body.previousOperationId, 'a'.repeat(32));
  writes(h)[1].respond(200, view(entry)); await sending;
  assert.equal(entry.state, 'sent'); assert.equal(transfer.stage, 'sent');
  assert.equal(h.storage.get(h.api.imageOperationKey()), '[]');
});

test('POST stall timeout aborts XHR; GET may report missing before the original late request is registered', async () => {
  const h = harness(), { entry, sending } = h.api.start(payload);
  h.fire(30000); await until(() => h.requests.length === 2);
  assert.equal(h.requests[0].aborted, true);
  h.requests[1].respond(410, missing);
  await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
  h.fire(1000); await until(() => writes(h).length === 2);
  assert.deepEqual(writes(h)[1].body, writes(h)[0].body);
  // The delayed original and replay refer to one server operation. Its receipt
  // wins over both an old HTTP response and any late GET error.
  h.api.applyImageOperation(entry, view(entry, 'sent', { version: 4 }));
  writes(h)[0].respond(502, {}); writes(h)[1].respond(502, {}); await sending;
  assert.equal(entry.state, 'sent'); assert.equal(writes(h).length, 2);
});

test('healthy slow upload keeps making progress past 15 and 30 seconds without restarting its body', async () => {
  const h = harness({ deferUploadCompletion: true }), { entry, transfer, sending } = h.api.start(payload);
  const post = h.requests[0];
  for (const percent of [20, 40, 60, 80, 100]) {
    await h.elapse(8000);
    assert.equal(post.aborted, false, 'regular upload progress must keep the request alive');
    assert.equal(writes(h).length, 1);
    assert.equal(h.requests.length, 1, 'a healthy upload does not begin recovery GETs');
    post.progress!(percent);
  }
  post.respond(200, view(entry)); await sending;
  assert.equal(entry.state, 'sent'); assert.equal(transfer.stage, 'sent');
  assert.equal(post.aborted, false); assert.equal(writes(h).length, 1);
});

test('lost reply followed by queued/sending/sent is adopted using GET only', async () => {
  for (const active of ['queued', 'sending', 'sent']) {
    const h = harness(), { entry, transfer, sending } = h.api.start(payload);
    h.requests[0].reject(); await until(() => h.requests.length === 2);
    h.requests[1].respond(200, view(entry, active)); await sending;
    assert.equal(writes(h).length, 1); assert.equal(transfer.error, undefined);
    if (active !== 'sent') {
      h.advance(5000); h.fire(1000, true); await until(() => h.requests.length === 3);
      assert.equal(h.requests[2].method, 'GET');
      h.requests[2].respond(200, view(entry, 'sent', { version: 3 }));
      await until(() => entry.state === 'sent');
    }
    assert.equal(entry.state, 'sent'); assert.equal(writes(h).length, 1);
  }
});

test('prepared GET automatically replays the same singleton upload body', async () => {
  const h = harness(), { entry, sending } = await losePost(h);
  h.requests[1].respond(200, view(entry, 'prepared', { hasImage: false }));
  await until(() => entry.operation.state === 'prepared');
  h.fire(1000); await until(() => writes(h).length === 2);
  assert.deepEqual(writes(h)[0].body, writes(h)[1].body);
  writes(h)[1].respond(200, view(entry, 'sent', { version: 3 })); await sending;
  assert.equal(entry.state, 'sent');
});

test('GET 503, bare 404/410 and nonboolean safeToUpload never grant another POST', async () => {
  const h = harness(), { entry, transfer, sending } = await losePost(h);
  const responses: Array<[number, unknown]> = [[503, missing], [404, {}], [410, {}],
    [410, { code: 'image_operation_missing', safeToUpload: 'true' }],
    [410, { code: 'image_operation_missing', safeToUpload: false }], [410, { safeToUpload: true }]];
  for (let index = 0; index < responses.length; index++) {
    const [status, body] = responses[index]; h.requests[index + 1].respond(status, body);
    const delay = Math.min(8000, 1000 * 2 ** index);
    await until(() => [...h.timers.values()].some(timer => timer.delay === delay && !timer.interval));
    assert.equal(entry.state, 'sending'); assert.equal(entry.operationMissing, false);
    assert.equal(transfer.error, undefined); assert.match(h.api.label(entry), /自动恢复/);
    h.fire(delay); await until(() => h.requests.length === index + 3);
    assert.equal(h.requests[index + 2].method, 'GET'); assert.equal(writes(h).length, 1);
  }
  h.requests.at(-1)!.respond(200, view(entry)); await sending; assert.equal(entry.state, 'sent');
});

test('six total writes exhaust the budget but authoritative missing does not suppress background GET', async () => {
  const h = harness(), { entry, transfer, sending } = h.api.start(payload);
  for (let attempt = 1; attempt <= 6; attempt++) {
    const post = writes(h).at(-1)!; post.respond(502, { error: 'lost' });
    await until(() => h.requests.at(-1)?.method === 'GET');
    h.requests.at(-1)!.respond(410, missing);
    if (attempt < 6) {
      const delay = Math.min(8000, 1000 * 2 ** (attempt - 1));
      await until(() => [...h.timers.values()].some(timer => timer.delay === delay && !timer.interval));
      h.fire(delay); await until(() => writes(h).length === attempt + 1);
    }
  }
  await sending;
  assert.equal(entry.uploadRecovery.posts, 6); assert.equal(entry.state, 'unknown');
  assert.equal(entry.operationMissing, false); assert.equal(transfer.error, undefined);
  h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === 13);
  h.requests[12].respond(410, missing); await until(() => !entry.operationQueryBusy);
  h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === 14);
  h.requests[13].respond(200, view(entry, 'sent', { version: 4 })); await until(() => entry.state === 'sent');
  assert.equal(writes(h).length, 6);
  assert.ok(writes(h).every(request => request.body.operationId === writes(h)[0].body.operationId));
});

test('120 second write deadline keeps polling without spending another write', async () => {
  const h = harness(), { entry, sending } = await losePost(h);
  h.requests[1].respond(410, missing);
  await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
  h.advance(120000); h.fire(1000); await sending;
  assert.equal(writes(h).length, 1); assert.equal(entry.uploadRecovery.exhausted, true);
  h.fire(1000, true); await until(() => h.requests.length === 3);
  h.requests[2].respond(200, view(entry)); await until(() => entry.state === 'sent');
});

test('context generation, account, owner, permission, cancel and dismiss stop writes after a safe GET', async () => {
  const changes = [
    (h: ReturnType<typeof harness>, _entry: any) => { h.api.switchPeer('76561198000000003'); h.api.switchPeer(peer); },
    (h: ReturnType<typeof harness>, _entry: any) => { h.api.state.steam.steamId = '76561198000000004'; },
    (h: ReturnType<typeof harness>, _entry: any) => { h.api.state.me.sessionVersion++; },
    (h: ReturnType<typeof harness>, _entry: any) => { h.api.state.permissions = []; },
    (h: ReturnType<typeof harness>, _entry: any) => { h.api.state.steam.accessRevision = 'changed'; },
    (h: ReturnType<typeof harness>, entry: any) => { void h.api.imageOperationAction(entry, 'cancel'); },
    (h: ReturnType<typeof harness>, entry: any) => { void h.api.dismissImageOperation(entry); h.api.remove(entry); }
  ];
  for (const change of changes) {
    const h = harness(), { entry, sending } = await losePost(h);
    h.requests[1].respond(410, missing);
    await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
    change(h, entry); h.fire(1000); await sending;
    assert.equal(writes(h).length, 1); assert.equal(entry.operationBusy, false);
  }
});

test('active, sent or recovered unknown arriving during backoff blocks replay and sent never downgrades', async () => {
  for (const state of ['queued', 'sending', 'sent', 'unknown']) {
    const h = harness(), { entry, sending } = await losePost(h);
    h.requests[1].respond(410, missing);
    await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
    assert.equal(h.api.applyImageOperation(entry, view(entry, state, { recovered: state === 'unknown' })), true);
    h.fire(1000); await sending;
    assert.equal(entry.operation.state, state); assert.equal(writes(h).length, 1);
    if (state === 'sent') {
      assert.equal(h.api.applyImageOperation(entry, view(entry, 'unknown', { recovered: true })), false);
      const query = h.api.queryImageOperation(entry, true); h.requests.at(-1)!.respond(410, missing); await query;
      assert.equal(entry.state, 'sent'); assert.equal(entry.operationMissing, false);
    }
  }
});

test('lower-version recovered unknown is identity-bound, revokes retry, drops payload and cannot reopen', async () => {
  const h = harness(), { entry, sending } = h.api.start(payload);
  h.requests[0].respond(200, view(entry, 'failed', { version: 9, retryable: true })); await sending;
  const unknown = view(entry, 'unknown', { version: 1, recovered: true });
  for (const extra of [{ id: 'b'.repeat(32) }, { peerId: 'other' }, { steamAccountId: 'other' }]) {
    assert.equal(h.api.applyImageOperation(entry, { ...unknown, ...extra }), false);
    assert.equal(entry.operation.version, 9);
  }
  h.api.state.steam.steamId = '76561198000000004';
  assert.equal(h.api.applyImageOperation(entry, unknown), false);
  h.api.state.steam.steamId = account;
  assert.equal(h.api.applyImageOperation(entry, unknown), true);
  assert.equal(entry.state, 'unknown'); assert.equal(entry.operation.version, 1);
  assert.equal(entry.operation.retryable, false); assert.equal(entry.imagePayload, undefined);
  const before = h.requests.length;
  await h.api.imageOperationAction(entry, 'retry'); assert.equal(h.requests.length, before);
  const buttons = new Element(); h.api.appendImageOperationActions(buttons, entry);
  assert.ok(!buttons.children.some(button => /重试发送|继续发送|仍要发送/.test(button.textContent)));
  assert.equal(h.api.applyImageOperation(entry, view(entry, 'prepared', { recovered: false, version: 10 })), false);
  h.api.invalidateChat();
  assert.equal(h.api.applyImageOperation(entry, unknown), false);
});

test('metadata is saved before POST, contains no image payload, and refresh restores through GET only', async () => {
  const h = harness(), { entry, sending } = h.api.start(payload);
  const metadata = h.requests[0].metadata[0];
  assert.ok(metadata); assert.equal(JSON.parse(metadata)[0].operationId, h.requests[0].body.operationId);
  assert.deepEqual(Object.keys(JSON.parse(metadata)[0]).sort(), ['createdAt', 'operationId', 'peerId', 'thread']);
  assert.ok(!metadata.includes('PRIVATE_IMAGE_BYTES')); assert.ok(!metadata.includes('data:image'));
  const restored = harness({ storage: new Map(h.storage) }); restored.api.restoreImageOperations();
  assert.equal(restored.requests.length, 1); assert.equal(restored.requests[0].method, 'GET');
  restored.requests[0].respond(410, missing); await until(() => !restored.api.outgoing()[0].operationQueryBusy);
  restored.advance(5000); restored.fire(1000, true); await until(() => restored.requests.length === 2);
  assert.ok(restored.requests.every(request => request.method === 'GET'));
  h.requests[0].respond(200, view(entry)); await sending;
});

test('initial metadata failure prevents bytes leaving and offers an explicit manual retry', async () => {
  const h = harness({ storageFails: true }), { entry, transfer, sending } = h.api.start(payload);
  await sending; assert.equal(h.requests.length, 0); assert.equal(entry.state, 'failed');
  assert.equal(transfer.stage, 'failed'); assert.match(entry.error, /会话存储/);
  assert.equal(entry.operationCreatingFailed, true); assert.equal(entry.operation, undefined);
  const actions = new Element(); h.api.appendImageOperationActions(actions, entry);
  assert.ok(actions.children.some(button => button.textContent === '重试发送'));
  h.enableStorage(); const retry = h.api.uploadImageOperation(entry, payload, transfer);
  assert.equal(writes(h).length, 1); h.requests[0].respond(200, view(entry)); await retry;
  assert.equal(entry.state, 'sent');
});

test('server without recovery capability retains legacy unknown/missing behavior and never auto POSTs', async () => {
  const h = harness({ capability: false }), { entry, sending } = h.api.start(payload);
  h.requests[0].respond(502, { error: 'lost' }); await sending;
  await until(() => h.requests.length === 2); h.requests[1].respond(410, missing);
  await until(() => !entry.operationQueryBusy);
  assert.equal(entry.state, 'unknown'); assert.equal(entry.operationMissing, true);
  h.advance(15000); h.fire(1000, true); await Promise.resolve();
  assert.equal(writes(h).length, 1); assert.equal(h.requests.length, 2);
});

test('legacy upload still sends when session storage is unavailable and recovery capability is absent', async () => {
  const h = harness({ capability: false, storageFails: true }), { entry, sending } = h.api.start(payload);
  assert.equal(writes(h).length, 1);
  h.requests[0].respond(200, view(entry)); await sending;
  assert.equal(entry.state, 'sent');
});

test('bootstrap enables recovery only on an explicitly true authenticated capability', async () => {
  for (const capability of [true, false, undefined, 'true']) {
    const h = harness(); const booting = h.api.bootstrap();
    h.requests[0].respond(200, { user: { id: 1, sessionVersion: 2 }, permissions: ['chat.use'], steam: h.api.state.steam,
      config: { sendOperations: true, imageOperationUpload: true, imageUploadRecovery: capability } });
    await booting; assert.equal(h.api.state.imageUploadRecovery, capability === true);
  }
});

test('bootstrap config fallback synchronizes the capability and a failed config read defaults to false', async () => {
  for (const readable of [true, false]) {
    const h = harness(), booting = h.api.bootstrap();
    h.requests[0].respond(200, { user: { id: 1, sessionVersion: 2 }, permissions: ['chat.use'], steam: h.api.state.steam });
    await until(() => h.requests.length === 2);
    assert.equal(h.requests[1].path, '/api/config');
    h.requests[1].respond(readable ? 200 : 503, { sendOperations: true, imageUploadRecovery: true });
    await booting; assert.equal(h.api.state.imageUploadRecovery, readable);
  }
});
