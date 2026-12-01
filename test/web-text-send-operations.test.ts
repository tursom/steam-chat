import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';

const account = '76561198000000001', peer = '76561198000000002';
const source = readFileSync(resolve(__dirname, '../../web/app.ts'), 'utf8');
const script = ts.transpileModule(source.slice(0, source.indexOf('\nbootstrap().catch')), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
}).outputText;

class Node {
  children: Node[] = [];
  dataset: Record<string, string> = {};
  textContent = ''; value = ''; disabled = false; hidden = false;
  listeners = new Map<string, () => void>();
  classList = { toggle() {}, add() {}, remove() {} };
  append(...nodes: Node[]) { this.children.push(...nodes); }
  prepend(...nodes: Node[]) { this.children.unshift(...nodes); }
  replaceChildren(...nodes: Node[]) { this.children = nodes; }
  remove() {}
  querySelector(): null { return null; }
  querySelectorAll(): Node[] { return []; }
  setAttribute() {}
  addEventListener(name: string, listener: () => void) { this.listeners.set(name, listener); }
  removeEventListener() {}
}
type Request = { path: string; body: any; method: string; metadata: string[];
  resolve: (value: unknown) => void; reject: (error: unknown) => void; respond: (status: number, value: unknown) => void };

function harness(storage = new Map<string, string>()) {
  const requests: Request[] = [], timers = new Map<number, { delay: number; interval: boolean; callback: () => unknown }>();
  const sockets: Socket[] = [];
  class Socket extends Node {
    static OPEN = 1;
    readyState = 1;
    constructor(_url: string) { super(); sockets.push(this); }
    close() { this.readyState = 3; }
    send() {}
    message(operation: unknown) { (this.listeners.get('message') as any)?.({ data: JSON.stringify({ type: 'text_send_operation', operation }) }); }
  }
  let timerId = 0, now = Date.now(), images = 0;
  const input = new Node(), app = new Node();
  const sandbox = {
    document: { querySelector: (selector: string) => selector === '#app' ? app : selector === '#messageInput' ? input : null,
      querySelectorAll: (): Node[] => [], createElement: () => new Node(), addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
    window: { addEventListener() {} }, location: { protocol: 'http:', host: 'test' },
    localStorage: { getItem: (): string | null => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) },
    crypto: webcrypto, AbortController, Headers, URL, URLSearchParams, console, WebSocket: Socket,
    Date: class Clock extends Date { static now() { return now; } },
    setTimeout: (callback: () => unknown, delay: number) => { timers.set(++timerId, { callback, delay, interval: false }); return timerId; },
    setInterval: (callback: () => unknown, delay: number) => { timers.set(++timerId, { callback, delay, interval: true }); return timerId; },
    clearTimeout: (id: number) => timers.delete(id), clearInterval: (id: number) => timers.delete(id),
    fetch: (path: string, options: RequestInit = {}) => new Promise((resolve, reject) => {
      const respond = (status: number, value: unknown) => resolve({ ok: status < 400, status, headers: new Headers(), json: async () => value });
      requests.push({ path, body: options.body ? JSON.parse(String(options.body)) : undefined, method: options.method || 'GET',
        metadata: [...storage.values()], respond, resolve: value => respond(200, value), reject });
      options.signal?.addEventListener('abort', () => reject(new Error('Request aborted')));
    }),
    imageSent: () => images++, __test: undefined as any
  };
  runInNewContext(`${script}
    refreshOutgoing = () => {}; resizeComposerInput = () => {}; renderHistory = () => {}; updateHistoryControls = () => {};
    setupRealtimeResume = () => {}; setupAppInstallation = () => {}; renderShell = () => {};
    state.me = {id: 1, sessionVersion: 2}; state.permissions = ['chat.use']; state.activeId = '${peer}'; state.chatPanel = 'thread';
    state.steam = {...defaultSteamStatus, status:'online', steamId:'${account}', accessAllowed:true,
      steamGrant:{level:'full',scope:'all'}}; state.textSendOperations = true;
    sendFiles = () => { imageSent(); return true; };
    globalThis.__test = {state, sendText, sendOutgoingText, retryOutgoingText, resendOutgoingText, checkOutgoingText,
      queryTextOperation, applyTextOperation, restoreTextOperations, textOperationKey, bootstrap, runTextBatch, nextTextBatchEntry,
      canRetryTextOperation, appendTextOutgoingActions, beginOutgoing, sendComposer, invalidateChat, ensureWebSocket, updateSteamStatus,
      outgoing: () => [...outgoingMessages.values()], generation: () => textContextGeneration,
      switchPeer: id => {state.activeId = id; resetHistory();},
      addImage: () => imageDrafts.set(1, {id:1, context:chatContext(),peerId:state.activeId,file:{type:'image/png'}})};`, sandbox);
  return { api: sandbox.__test, storage, requests, timers, input, sockets, images: () => images, advance: (ms: number) => { now += ms; },
    fire(delay: number, interval = false) {
      const found = [...timers].find(([, timer]) => timer.delay === delay && timer.interval === interval);
      assert.ok(found, `missing ${delay}ms timer`);
      if (!interval) timers.delete(found[0]);
      now += delay;
      return found[1].callback();
    } };
}

async function until(predicate: () => boolean) {
  for (let index = 0; index < 100 && !predicate(); index++) await Promise.resolve();
  assert.ok(predicate(), 'expected async progress');
}
function view(entry: any, state = 'sent', extra: Record<string, unknown> = {}) {
  return { ...entry.textOperation, originalText: entry.retryText ?? 'raw [text]', state, version: 1, retryable: state === 'failed', ...extra };
}
async function longText(h: ReturnType<typeof harness>) {
  const parts = ['a'.repeat(4000), 'b'.repeat(4000)];
  const sending = h.api.sendText(parts.join(''));
  assert.equal(h.requests[0].path, '/api/messages/split');
  h.requests[0].resolve({ parts, maxBytes: 6340, steamAccountId: account });
  await until(() => h.requests.length === 2);
  return { sending, parts, entry: h.api.outgoing()[0], batch: h.api.outgoing()[0].textBatch };
}

test('lost POST reply queries its saved identity and GET sent resolves true without another POST', async () => {
  const h = harness(); h.input.value = 'raw [text]';
  const sending = h.api.sendText();
  const entry = h.api.outgoing()[0], post = h.requests[0];
  assert.equal(post.path, '/api/text-send-operations');
  assert.match(post.body.operationId, /^[a-f0-9]{32}$/);
  assert.equal(post.body.msg, 'raw [text]');
  const metadata = JSON.parse(post.metadata[0]);
  assert.deepEqual(Object.keys(metadata[0]).sort(), ['createdAt', 'operationId', 'peerId', 'thread']);
  assert.equal(metadata[0].operationId, post.body.operationId);
  assert.ok(!post.metadata[0].includes('raw'));
  post.respond(502, { error: 'lost reply' });
  await until(() => h.requests.length === 2);
  assert.equal(h.requests[1].path, `/api/text-send-operations/${post.body.operationId}`);
  assert.equal(h.requests[1].method, 'GET');
  h.requests[1].resolve(view(entry, 'sent', { item: { ...entry.item, steamAccountId: account, eventId: 'a'.repeat(32) } }));
  assert.equal(await sending, true);
  assert.equal(entry.state, 'sent');
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 1);
  assert.equal(h.storage.get(h.api.textOperationKey()), '[]');
});

test('lost POST followed by queued GET remains in the same wait until a later GET sent', async () => {
  const h = harness(); const sending = h.api.sendText('one'); const entry = h.api.outgoing()[0];
  h.requests[0].reject(new Error('network'));
  await until(() => h.requests.length === 2);
  h.requests[1].resolve(view(entry, 'queued'));
  await until(() => [...h.timers.values()].some(timer => !timer.interval && timer.delay === 1000));
  h.fire(1000);
  await until(() => h.requests.length === 3);
  h.requests[2].resolve(view(entry, 'sent', { version: 3 }));
  assert.equal(await sending, true);
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 1);
});

test('sent without an eventId retains metadata and polls only GET through errors until canonical identity arrives', async () => {
  const h = harness(); const sending = h.api.sendText('early acknowledgement'), entry = h.api.outgoing()[0];
  const id = entry.textOperation.id;
  const item = { id: peer, steamAccountId: account, echo: true, type: 'message',
    message: 'early acknowledgement', sentAt: entry.item.sentAt };
  h.requests[0].resolve(view(entry, 'queued'));
  await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
  h.fire(1000); await until(() => h.requests.length === 2);
  h.requests[1].resolve(view(entry, 'sent', { version: 3, item }));
  assert.equal(await sending, true); assert.equal(entry.state, 'sent'); assert.equal(entry.eventId, undefined);
  const retained = () => JSON.parse(h.storage.get(h.api.textOperationKey()) || '[]').map((row: any) => row.operationId);
  assert.deepEqual(retained(), [id], 'an early SDK acknowledgement must survive refresh until history has an identity');
  h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === 3);
  assert.equal(h.requests[2].method, 'GET'); h.requests[2].respond(503, { error: 'temporary read failure' });
  await until(() => !entry.textQuery);
  assert.equal(entry.state, 'sent', 'GET errors cannot revoke an acknowledged send'); assert.deepEqual(retained(), [id]);
  h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === 4);
  h.requests[3].resolve(view(entry, 'sent', { version: 3, item }));
  await until(() => !entry.textQuery); assert.equal(entry.state, 'sent'); assert.deepEqual(retained(), [id]);
  h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === 5);
  const eventId = 'c'.repeat(32);
  h.requests[4].resolve(view(entry, 'sent', { version: 4, item: { ...item, eventId } }));
  await until(() => !entry.textQuery);
  assert.equal(entry.eventId, eventId); assert.equal(h.api.outgoing().length, 0); assert.deepEqual(retained(), []);
  h.advance(15000); h.fire(1000, true); await Promise.resolve();
  assert.equal(h.requests.length, 5, 'canonical sent stops polling');
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 1);
  assert.ok(h.requests.slice(1).every(request => request.method === 'GET' && request.path === `/api/text-send-operations/${id}`));
});

test('refresh restores an early sent identity by GET and keeps polling until the canonical eventId clears metadata', async () => {
  const h = harness(); const sending = h.api.sendText('refresh early acknowledgement'), entry = h.api.outgoing()[0];
  const item = { id: peer, steamAccountId: account, echo: true, type: 'message',
    message: 'refresh early acknowledgement', sentAt: entry.item.sentAt };
  h.requests[0].resolve(view(entry, 'sent', { version: 3, item })); assert.equal(await sending, true);
  const restored = harness(new Map(h.storage)); restored.api.restoreTextOperations();
  assert.equal(restored.requests.length, 1); assert.equal(restored.requests[0].method, 'GET');
  assert.equal(restored.requests[0].path, `/api/text-send-operations/${entry.textOperation.id}`);
  const recovered = restored.api.outgoing()[0];
  restored.requests[0].resolve(view(entry, 'sent', { version: 3, item }));
  await until(() => recovered.state === 'sent' && !recovered.textQuery);
  assert.equal(JSON.parse(restored.storage.get(restored.api.textOperationKey())!)[0].operationId, entry.textOperation.id);
  restored.advance(15000); restored.fire(1000, true); await until(() => restored.requests.length === 2);
  restored.requests[1].resolve(view(entry, 'sent', { version: 4, item: { ...item, eventId: 'd'.repeat(32) } }));
  await until(() => !recovered.textQuery);
  assert.equal(restored.api.outgoing().length, 0); assert.equal(restored.storage.get(restored.api.textOperationKey()), '[]');
  assert.ok(restored.requests.every(request => request.method === 'GET'));
});

test('refresh preserves observed sent through missing, read errors and readonly unknown until canonical recovery', async () => {
  for (const status of [404, 503]) {
    const h = harness(); const sending = h.api.sendText('confirmed before refresh'), entry = h.api.outgoing()[0];
    const item = { id: peer, steamAccountId: account, echo: true, type: 'message',
      message: 'confirmed before refresh', sentAt: entry.item.sentAt };
    h.requests[0].resolve(view(entry, 'sent', { version: 3, item }));
    assert.equal(await sending, true);
    const saved = h.storage.get(h.api.textOperationKey())!;
    assert.equal(JSON.parse(saved)[0].confirmedSent, true);
    assert.ok(!saved.includes('confirmed before refresh'), 'the success marker contains no text');
    const restored = harness(new Map(h.storage)); restored.api.restoreTextOperations();
    const recovered = restored.api.outgoing()[0];
    assert.equal(recovered.state, 'sent', 'refresh retains the acknowledgement before any GET reply');
    assert.equal(recovered.textOperation.state, 'sent');
    restored.requests[0].respond(status, { error: 'temporarily unreadable original result' });
    await until(() => !recovered.textQuery);
    assert.equal(recovered.state, 'sent'); assert.notEqual(recovered.textOperationMissing, true);
    restored.advance(5000); restored.fire(1000, true); await until(() => restored.requests.length === 2);
    restored.requests[1].resolve(view(entry, 'unknown', { version: 1, recovered: true }));
    await until(() => !recovered.textQuery);
    assert.equal(recovered.state, 'sent', 'an intent-only recovery cannot revoke this tab\'s observed Ack');
    assert.equal(JSON.parse(restored.storage.get(restored.api.textOperationKey())!)[0].confirmedSent, true);
    restored.advance(5000); restored.fire(1000, true); await until(() => restored.requests.length === 3);
    restored.requests[2].resolve(view(entry, 'sent', { version: 4, item: { ...item, eventId: 'f'.repeat(32) } }));
    await until(() => !recovered.textQuery);
    assert.equal(restored.api.outgoing().length, 0);
    assert.equal(restored.storage.get(restored.api.textOperationKey()), '[]');
    assert.ok(restored.requests.every(request => request.method === 'GET'));
  }
});

test('GET failure ends a batch wait; background sent updates its row without submitting the suffix', async () => {
  const h = harness(); const { sending, entry, batch } = await longText(h);
  h.requests[1].reject(new Error('lost POST'));
  await until(() => h.requests.length === 3);
  h.requests[2].respond(503, { error: 'GET unavailable' });
  assert.equal(await sending, false);
  h.input.value = 'a newer draft';
  const checking = h.api.queryTextOperation(entry, true);
  h.requests[3].resolve(view(entry)); await checking;
  assert.equal(entry.state, 'sent'); assert.equal(batch.paused, true);
  assert.equal(h.requests.filter(request => request.path === '/api/text-send-operations').length, 1);
  assert.equal(batch.entries[1].textQueued, true);
  assert.equal(h.input.value, 'a newer draft');
  const resumed = h.api.runTextBatch(batch);
  await until(() => [...h.timers.values()].some(timer => !timer.interval && timer.delay === 1000));
  h.fire(1000); await until(() => h.requests.length === 5);
  assert.equal(h.requests[4].body.msg, 'b'.repeat(4000));
  assert.notEqual(h.requests[4].body.operationId, entry.textOperation.id);
  h.requests[4].resolve(view(batch.entries[1]));
  assert.equal(await resumed, true);
});

test('GET failure followed by background success cannot send a composer image', async () => {
  const h = harness(); h.input.value = 'caption'; h.api.addImage();
  const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
  h.requests[0].reject(new Error('lost POST')); await until(() => h.requests.length === 2);
  h.requests[1].reject(new Error('lost GET')); await sending;
  assert.equal(h.images(), 0);
  h.api.applyTextOperation(entry, view(entry));
  assert.equal(entry.state, 'sent'); assert.equal(h.images(), 0);
});

test('lower-version recovered unknown revokes a previously retryable failed task and sent never downgrades', async () => {
  const h = harness(); const sending = h.api.sendText('original'); const entry = h.api.outgoing()[0];
  h.requests[0].resolve(view(entry, 'failed', { version: 9 })); assert.equal(await sending, false);
  assert.equal(h.api.canRetryTextOperation(entry), true);
  assert.equal(h.api.applyTextOperation(entry, view(entry, 'unknown', { recovered: true, version: 1, retryable: true })), true);
  assert.equal(entry.state, 'unknown'); assert.equal(entry.textOperation.retryable, false);
  assert.equal(await h.api.retryOutgoingText(entry), false);
  assert.equal(h.api.applyTextOperation(entry, view(entry, 'failed', { version: 10 })), false);
  h.api.applyTextOperation(entry, view(entry, 'sent', { recovered: true }));
  assert.equal(entry.state, 'sent');
  h.api.applyTextOperation(entry, view(entry, 'unknown', { recovered: true, version: 100 }));
  assert.equal(entry.state, 'sent');
});

test('refresh restores only submitted IDs through GET and provides a check action before originalText arrives', async () => {
  const h = harness(); const { sending, entry } = await longText(h);
  h.requests[1].reject(new Error('lost POST')); await until(() => h.requests.length === 3);
  h.requests[2].reject(new Error('offline')); assert.equal(await sending, false);
  const restored = harness(h.storage); restored.api.restoreTextOperations();
  assert.equal(restored.api.outgoing().length, 1, 'unsubmitted suffix stays only in the previous page');
  const recovered = restored.api.outgoing()[0];
  assert.equal(recovered.retryText, undefined); assert.equal(recovered.state, 'unknown');
  assert.equal(recovered.item.message, '[文字发送状态待核对]');
  const actions = new Node(); restored.api.appendTextOutgoingActions(actions, recovered);
  const check = actions.children.find(node => node.textContent === '检查发送结果');
  assert.ok(check); assert.equal(check.disabled, false);
  assert.equal(restored.requests[0].method, 'GET');
  assert.equal(restored.requests[0].path, `/api/text-send-operations/${entry.textOperation.id}`);
  restored.requests[0].resolve(view(entry, 'unknown', { recovered: true }));
  await until(() => recovered.retryText !== undefined);
  assert.equal(recovered.retryText, 'a'.repeat(4000));
  assert.equal(restored.requests.filter(request => request.method === 'POST').length, 0);
});

test('switching away and back invalidates the caller even if peer and account are again identical', async () => {
  const h = harness(); const { sending, entry, batch } = await longText(h);
  h.api.switchPeer('76561198000000003'); h.api.switchPeer(peer);
  h.requests[1].resolve(view(entry));
  assert.equal(await sending, false); assert.equal(entry.state, 'sent');
  assert.equal(batch.entries[1].textQueued, true);
  assert.equal(h.requests.length, 2);
});

test('thread changes during split and pacing cannot revive the original batch chain', async () => {
  const preparing = harness(); const pending = preparing.api.sendText('x'.repeat(8000));
  preparing.api.switchPeer('76561198000000003'); preparing.api.switchPeer(peer);
  preparing.requests[0].resolve({ parts: ['x'.repeat(4000), 'x'.repeat(4000)], maxBytes: 6340, steamAccountId: account });
  assert.equal(await pending, false); assert.equal(preparing.requests.length, 1);
  const h = harness(); const { sending, entry } = await longText(h);
  h.requests[1].resolve(view(entry));
  await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
  h.api.switchPeer('76561198000000003'); h.api.switchPeer(peer); h.fire(1000);
  assert.equal(await sending, false); assert.equal(h.requests.length, 2);
});

test('failed accepted tasks retry with expectedVersion; unaccepted tasks require a manual same-ID POST', async () => {
  for (const accepted of [true, false]) {
    const h = harness(); const sending = h.api.sendText('raw'); const entry = h.api.outgoing()[0];
    if (accepted) h.requests[0].resolve(view(entry, 'failed', { version: 7 }));
    else h.requests[0].respond(503, { error: 'not admitted', uncertain: false });
    assert.equal(await sending, false); assert.equal(h.requests.length, 1);
    const retry = h.api.retryOutgoingText(entry);
    assert.equal(h.requests[1].path, accepted ? `/api/text-send-operations/${entry.textOperation.id}/retry` : '/api/text-send-operations');
    assert.equal(accepted ? h.requests[1].body.expectedVersion : h.requests[1].body.operationId, accepted ? 7 : h.requests[0].body.operationId);
    h.requests[1].resolve(view(entry, 'sent', { version: 8 }));
    assert.equal(await retry, true);
  }
});

test('an unknown task is never retried and an explicit replacement links to its known parent', async () => {
  const h = harness(); const sending = h.api.sendText('raw'); const entry = h.api.outgoing()[0];
  h.requests[0].resolve(view(entry, 'unknown')); assert.equal(await sending, false);
  assert.equal(await h.api.retryOutgoingText(entry), false);
  const resend = h.api.resendOutgoingText(entry), replacement = h.api.outgoing()[1];
  assert.notEqual(h.requests[1].body.operationId, h.requests[0].body.operationId);
  assert.equal(h.requests[1].body.previousOperationId, entry.textOperation.id);
  const winner = 'f'.repeat(32);
  h.requests[1].respond(409, { error: 'replacement already exists', replacementId: winner, uncertain: false });
  await until(() => h.requests.length === 3);
  assert.equal(h.requests[2].path, `/api/text-send-operations/${winner}`);
  h.requests[2].resolve(view(replacement)); assert.equal(await resend, true);
  assert.equal(await h.api.resendOutgoingText(entry), false);
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 2);
});

test('lost accepted POST and GET 503 leave a version-zero unknown linked to its parent when adopting a CAS winner', async () => {
  const h = harness(); const sending = h.api.sendText('unobserved accepted parent'), entry = h.api.outgoing()[0];
  const parent = entry.textOperation.id;
  h.requests[0].reject(new Error('accepted POST reply lost')); await until(() => h.requests.length === 2);
  h.requests[1].respond(503, { error: 'GET unavailable' }); assert.equal(await sending, false);
  assert.equal(entry.state, 'unknown'); assert.equal(entry.textOperation.version, 0); assert.equal(entry.textOperationMissing, false);
  const resend = h.api.resendOutgoingText(entry), replacement = h.api.outgoing()[1];
  assert.equal(h.requests[2].body.previousOperationId, parent, 'version zero does not prove that the accepted parent is missing');
  const loser = h.requests[2].body.operationId, winner = 'e'.repeat(32);
  assert.notEqual(loser, parent);
  h.requests[2].respond(409, { error: 'replacement already exists', replacementId: winner, uncertain: false });
  await until(() => h.requests.length === 4);
  assert.equal(h.requests[3].method, 'GET'); assert.equal(h.requests[3].path, `/api/text-send-operations/${winner}`);
  h.requests[3].resolve(view(replacement, 'unknown', { id: winner, version: 3 })); assert.equal(await resend, false);
  assert.equal(replacement.textOperation.id, winner); assert.equal(entry.textOperation.replacementId, winner);
  const metadata = h.storage.get(h.api.textOperationKey())!;
  assert.ok(metadata.includes(winner)); assert.ok(!metadata.includes(loser));
  assert.equal(await h.api.resendOutgoingText(entry), false);
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 2, 'CAS adoption cannot submit an unlinked third operation');
});

test('410 stays unknown with a manual check, while 403 is not treated as missing', async () => {
  for (const status of [410, 403]) {
    const h = harness(); const sending = h.api.sendText('raw'); const entry = h.api.outgoing()[0];
    h.requests[0].resolve(view(entry, 'unknown')); assert.equal(await sending, false);
    const check = h.api.checkOutgoingText(entry); h.requests[1].respond(status, { error: 'unavailable' }); await check;
    assert.equal(entry.state, 'unknown'); assert.equal(entry.textOperationMissing, status === 410);
    const recheck = h.api.checkOutgoingText(entry); assert.equal(h.requests[2].method, 'GET');
    h.requests[2].resolve(view(entry)); await recheck;
    assert.equal(entry.state, 'sent'); assert.equal(h.requests.length, 3);
  }
});

test('receipts reject foreign IDs, peers, accounts and original text, including late errors after sent', async () => {
  const h = harness(); const sending = h.api.sendText('raw'); const entry = h.api.outgoing()[0];
  for (const change of [{ id: 'e'.repeat(32) }, { peerId: 'another' }, { steamAccountId: 'another' },
    { originalText: 'display text' }, { item: { id: peer, echo: true, steamAccountId: 'another' } }]) {
    assert.equal(h.api.applyTextOperation(entry, view(entry, 'sent', change)), false);
    assert.equal(entry.state, 'sending');
  }
  h.api.applyTextOperation(entry, view(entry));
  h.requests[0].respond(502, { error: 'late failure' });
  assert.equal(await sending, true); assert.equal(entry.state, 'sent'); assert.equal(h.requests.length, 1);
});

test('metadata is scoped to owner/session/account and removing another owner clears its stored identity', async () => {
  const h = harness(); const sending = h.api.sendText('raw');
  const originalKey = h.api.textOperationKey();
  h.api.state.me = { id: 2, sessionVersion: 2 };
  h.api.invalidateChat();
  h.requests[0].reject(new Error('owner changed')); assert.equal(await sending, false);
  assert.equal(h.storage.get(originalKey), '[]');
  const stranger = harness(h.storage); stranger.api.state.me = { id: 3, sessionVersion: 2 }; stranger.api.restoreTextOperations();
  assert.equal(stranger.requests.length, 0);
});

test('a fresh legacy config retains /message and manual checking, while advertised errors never fallback', async () => {
  const old = harness(); old.api.state.textSendOperations = false;
  const sending = old.api.sendText('legacy'), entry = old.api.outgoing()[0];
  assert.equal(old.requests[0].path, '/api/config'); old.requests[0].resolve({ wsPath: '/ws' });
  await until(() => old.requests.length === 2);
  assert.equal(old.requests[1].path, '/message'); old.requests[1].respond(502, { error: 'lost' });
  assert.equal(await sending, false);
  const checking = old.api.checkOutgoingText(entry);
  assert.equal(old.requests[2].path, '/api/messages/check'); old.requests[2].resolve({ items: [] }); await checking;
  for (const status of [404, 503]) {
    const h = harness(); const task = h.api.sendText('new');
    h.requests[0].respond(status, { error: 'unavailable' }); await until(() => h.requests.length === 2);
    h.requests[1].respond(410, { error: 'missing' }); assert.equal(await task, false);
    assert.ok(h.requests.every(request => request.path !== '/message'));
  }
});

test('bootstrap only enables the text capability after authenticated config explicitly advertises it', async () => {
  for (const supported of [true, false]) {
    const h = harness(); h.api.state.textSendOperations = undefined;
    const booting = h.api.bootstrap();
    h.requests[0].resolve({ user: { id: 1, sessionVersion: 2 }, permissions: ['chat.use'], steam: h.api.state.steam,
      config: supported ? { textSendOperations: true } : {} });
    await booting;
    assert.equal(h.api.state.textSendOperations, supported ? true : undefined, 'omitted partial capabilities remain unknown');
  }
});

test('a failed capability request cannot downgrade a new send to the legacy endpoint', async () => {
  const h = harness(); h.api.state.textSendOperations = undefined;
  const booting = h.api.bootstrap();
  h.requests[0].resolve({ user: { id: 1, sessionVersion: 2 }, permissions: ['chat.use'], steam: h.api.state.steam });
  await until(() => h.requests.some(request => request.path === '/api/config'));
  h.requests.find(request => request.path === '/api/config')!.respond(503, { error: 'configuration unavailable' });
  await booting;
  assert.equal(h.api.state.textSendOperations, undefined);
  const before = h.requests.length;
  const sending = h.api.sendText('retained original');
  assert.equal(h.requests[before].path, '/api/config');
  h.requests[before].respond(503, { error: 'configuration still unavailable' });
  assert.equal(await sending, false);
  assert.equal(h.requests.length, before + 1);
  assert.equal(h.requests.some(request => request.path === '/message'), false);
  assert.equal(h.api.outgoing()[0].retryText, 'retained original');
  assert.equal(h.api.outgoing()[0].state, 'failed');
  assert.match(h.api.outgoing()[0].error, /发送能力/);
});

test('millisecond createdAt from the server remains recoverable after refresh', async () => {
  const h = harness(); const sending = h.api.sendText('raw'), entry = h.api.outgoing()[0];
  h.requests[0].resolve(view(entry, 'unknown', { createdAt: Date.now() })); assert.equal(await sending, false);
  const restored = harness(h.storage); restored.api.restoreTextOperations();
  assert.equal(restored.requests.length, 1); assert.equal(restored.requests[0].method, 'GET');
  restored.requests[0].resolve(view(entry, 'sent', { recovered: true }));
  await until(() => restored.api.outgoing()[0].state === 'sent');
});

test('WS task receipts settle the active wait without any history check or extra GET', async () => {
  const h = harness(); h.api.ensureWebSocket();
  const sending = h.api.sendText('raw'), entry = h.api.outgoing()[0];
  h.requests[0].resolve(view(entry, 'queued'));
  await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
  h.sockets[0].message(view(entry, 'sent', { version: 3 }));
  h.fire(1000); assert.equal(await sending, true);
  assert.equal(h.requests.length, 1);
});

test('periodic GET and WS success after a failed wait only update the bubble, never restart the batch', async () => {
  const h = harness(); h.api.ensureWebSocket(); const { sending, entry, batch } = await longText(h);
  h.requests[1].resolve(view(entry, 'unknown')); assert.equal(await sending, false);
  h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === 3);
  h.requests[2].resolve(view(entry, 'sending', { version: 2 }));
  await until(() => entry.state === 'sending');
  h.sockets[0].message(view(entry, 'sent', { version: 3 }));
  assert.equal(entry.state, 'sent'); assert.equal(batch.paused, true); assert.equal(batch.entries[1].textQueued, true);
  assert.equal(h.requests.filter(request => request.path === '/api/text-send-operations').length, 1);
});

test('an HTTP rejection arriving after a WS acceptance cannot turn a known task into version-zero retry', async () => {
  const h = harness(); h.api.ensureWebSocket(); const sending = h.api.sendText('raw'), entry = h.api.outgoing()[0];
  h.sockets[0].message(view(entry, 'unknown', { version: 3 }));
  h.requests[0].respond(503, { error: 'late proxy response', uncertain: false });
  await until(() => h.requests.length === 2);
  h.requests[1].resolve(view(entry, 'unknown', { version: 3 }));
  assert.equal(await sending, false); assert.equal(entry.state, 'unknown'); assert.equal(entry.textPostRejected, false);
  assert.equal(await h.api.retryOutgoingText(entry), false);
});

test('the 30 second user wait expires without submitting again and later success stays asynchronous', async () => {
  const h = harness(); const sending = h.api.sendText('raw'), entry = h.api.outgoing()[0];
  h.requests[0].resolve(view(entry, 'queued'));
  await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
  h.advance(30000); h.fire(1000);
  assert.equal(await sending, false); assert.equal(entry.state, 'unknown'); assert.equal(h.requests.length, 1);
  h.api.applyTextOperation(entry, view(entry, 'sent', { version: 3 }));
  assert.equal(entry.state, 'sent'); assert.equal(h.requests.length, 1);
});

test('switching accounts away and back restores only a paused chain, never the old caller permission to continue', async () => {
  const h = harness(); const { sending, entry, batch } = await longText(h);
  const original = { ...h.api.state.steam };
  h.api.updateSteamStatus({ ...original, steamId: '76561198000000004' });
  assert.equal(h.api.outgoing().length, 0);
  h.api.updateSteamStatus(original);
  await until(() => h.requests.length === 3);
  assert.equal(h.requests[2].method, 'GET');
  assert.equal(h.requests[2].path, `/api/text-send-operations/${entry.textOperation.id}`);
  h.requests[2].resolve(view(entry));
  assert.equal(await sending, false);
  await until(() => entry.state === 'sent');
  assert.equal(batch.paused, true); assert.equal(batch.entries[1].textQueued, true);
  assert.equal(h.requests.filter(request => request.path === '/api/text-send-operations').length, 1);
});

test('an unknown receipt permanently pauses the current wait even if sent arrives before its POST completes', async () => {
  const h = harness(); h.api.ensureWebSocket(); const { sending, entry, batch } = await longText(h);
  h.sockets[0].message(view(entry, 'unknown', { version: 3 }));
  h.sockets[0].message(view(entry, 'sent', { version: 4 }));
  h.requests[1].resolve(view(entry, 'queued'));
  assert.equal(await sending, false); assert.equal(entry.state, 'sent'); assert.equal(batch.paused, true);
  assert.equal(batch.entries[1].textQueued, true); assert.equal(h.requests.length, 2);
});
