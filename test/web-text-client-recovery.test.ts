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
class Element {
  value = ''; textContent = ''; hidden = false; disabled = false; dataset = {};
  children: Element[] = [];
  classList = { toggle() {}, add() {}, remove() {} };
  append(...nodes: Element[]) { this.children.push(...nodes); }
  prepend(...nodes: Element[]) { this.children.unshift(...nodes); }
  replaceChildren(...nodes: Element[]) { this.children = nodes; }
  addEventListener() {} removeEventListener() {} setAttribute() {} remove() {}
  querySelector(): null { return null; } querySelectorAll(): Element[] { return []; }
}
type Request = { path: string; method: string; body?: string; respond: (status: number, value: unknown) => void; reject: (error: Error) => void };
function harness(recovery = true) {
  let now = 100000, timerId = 0;
  const requests: Request[] = [], storage = new Map<string, string>();
  const timers = new Map<number, { callback: () => unknown; delay: number; interval: boolean }>();
  const input = new Element(), root = new Element();
  const sandbox = {
    document: { querySelector: (selector: string) => selector === '#app' ? root : selector === '#messageInput' ? input : null,
      querySelectorAll: (): Element[] => [], createElement: () => new Element(), addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
    window: { addEventListener() {} }, location: { protocol: 'https:', host: 'test' },
    localStorage: { getItem: (): string | null => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) },
    Date: class Clock extends Date { static now() { return now; } },
    crypto: webcrypto, URL, URLSearchParams, AbortController, Headers, console,
    setTimeout: (callback: () => unknown, delay: number) => { timers.set(++timerId, { callback, delay, interval: false }); return timerId; },
    setInterval: (callback: () => unknown, delay: number) => { timers.set(++timerId, { callback, delay, interval: true }); return timerId; },
    clearTimeout: (id: number) => timers.delete(id), clearInterval: (id: number) => timers.delete(id),
    fetch: (path: string, options: RequestInit = {}) => new Promise((resolve, reject) => {
      requests.push({ path, method: options.method || 'GET', body: options.body as string | undefined, reject,
        respond: (status, value) => resolve({ ok: status < 400, status, headers: new Headers(), json: async () => value }) });
      options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }), images: 0, __test: undefined as any
  };
  runInNewContext(`${script}
    refreshOutgoing = () => {}; resizeComposerInput = () => {}; renderHistory = () => {}; updateHistoryControls = () => {};
    setupRealtimeResume = () => {}; setupAppInstallation = () => {}; renderShell = () => {}; restoreChatCache = async () => {};
    updateChatLists = () => {}; updateChatAvailability = () => {}; refreshReactionBars = () => {}; refreshChatData = async () => {};
    const initiallyUnknown = state.textSendOperations === undefined && state.textSendRecovery === undefined;
    state.me = {id:1,sessionVersion:2}; state.permissions = ['chat.use']; state.activeId = '${peer}'; state.chatPanel = 'thread';
    state.steam = {...defaultSteamStatus,status:'online',steamId:'${account}',accessAllowed:true,steamGrant:{level:'full',scope:'all'}};
    state.textSendOperations = true; state.textSendRecovery = ${recovery};
    sendFiles = () => { globalThis.images++; return true; };
    globalThis.__test = {state, initiallyUnknown, sendText, sendOutgoingText, queryTextOperation, applyTextOperation,
      applyTextCapabilities, refreshMyAuthorization, bootstrap, runTextBatch, textOperationKey, canReplayTextOperation, sendComposer, resendOutgoingText,
      addImage: () => imageDrafts.set(1, {id:1,context:chatContext(),peerId:state.activeId,file:{type:'image/png'}}),
      outgoing: () => [...outgoingMessages.values()], invalidateGeneration: () => textContextGeneration++};`, sandbox);
  return { api: sandbox.__test, requests, timers, storage, input, images: () => sandbox.images,
    advance(ms: number) { now += ms; },
    fire(delay: number, interval = false) {
      const found = [...timers].find(([, timer]) => timer.delay === delay && timer.interval === interval);
      assert.ok(found, `missing ${delay}ms ${interval ? 'interval' : 'timeout'}`);
      if (!interval) timers.delete(found[0]);
      now += delay; return found[1].callback();
    } };
}
async function until(predicate: () => boolean) {
  for (let i = 0; i < 150 && !predicate(); i++) await Promise.resolve();
  assert.ok(predicate(), 'expected VM async progress');
}
async function pace(h: ReturnType<typeof harness>, delay = 1000) {
  await until(() => [...h.timers.values()].some(timer => timer.delay === delay && !timer.interval));
  h.fire(delay);
}
const missing = { error: 'verified miss', code: 'text_operation_missing', safeToSubmit: true };
function view(entry: any, state = 'sent', extra: Record<string, unknown> = {}) {
  return { ...entry.textOperation, originalText: entry.retryText, state, version: 1, retryable: false, ...extra };
}
async function lost(h: ReturnType<typeof harness>) {
  const sending = h.api.sendText('original [raw]'), entry = h.api.outgoing()[0];
  h.requests[0].respond(502, { error: 'proxy lost reply' });
  await until(() => h.requests.length === 2);
  return { sending, entry };
}

test('capabilities start unknown; partial auth cannot erase true and refresh authorization applies text caps', async () => {
  const h = harness(); assert.equal(h.api.initiallyUnknown, true);
  h.api.applyTextCapabilities({});
  assert.equal(h.api.state.textSendOperations, true); assert.equal(h.api.state.textSendRecovery, true);
  h.api.applyTextCapabilities({ wsPath: '/ws' });
  assert.equal(h.api.state.textSendRecovery, true);
  h.api.state.textSendRecovery = undefined; h.api.state.textSendOperations = undefined;
  const refreshing = h.api.refreshMyAuthorization();
  h.requests[0].respond(200, { user: h.api.state.me, permissions: ['chat.use'], steam: h.api.state.steam,
    config: { textSendOperations: true, textSendRecovery: true } });
  await refreshing;
  assert.equal(h.api.state.textSendOperations, true); assert.equal(h.api.state.textSendRecovery, true);
  const booting = h.api.bootstrap();
  h.requests[1].respond(200, { user: h.api.state.me, permissions: ['chat.use'], steam: h.api.state.steam, config: {} });
  await booting;
  assert.equal(h.api.state.textSendOperations, true); assert.equal(h.api.state.textSendRecovery, true);
});

test('every legacy send consumes a fresh authoritative config and upgrades immediately to text operations', async () => {
  const h = harness(); h.api.state.textSendOperations = undefined; h.api.state.textSendRecovery = undefined;
  const first = h.api.sendText('first');
  assert.equal(h.requests[0].path, '/api/config'); h.requests[0].respond(200, { wsPath: '/ws' });
  await until(() => h.requests.length === 2); assert.equal(h.requests[1].path, '/message');
  h.requests[1].respond(200, { ok: true }); assert.equal(await first, true);
  const second = h.api.sendText('second'); assert.equal(h.requests[2].path, '/api/config');
  h.requests[2].respond(200, { wsPath: '/ws', textSendOperations: true, textSendRecovery: true });
  await until(() => h.requests.length === 4); assert.equal(h.requests[3].path, '/api/text-send-operations');
  h.requests[3].respond(200, view(h.api.outgoing().at(-1))); assert.equal(await second, true);
  assert.equal(h.requests.filter(r => r.path === '/message').length, 1);
});

test('failed or malformed authoritative config blocks fallback and keeps original text', async () => {
  for (const payload of [null, {}, [], { wsPath: '/ws', textSendOperations: 'false' }]) {
    const h = harness(); h.api.state.textSendOperations = undefined; h.api.state.textSendRecovery = undefined;
    const sending = h.api.sendText('keep me');
    h.requests[0].respond(payload === null ? 503 : 200, payload);
    assert.equal(await sending, false); assert.equal(h.requests.length, 1);
    assert.equal(h.api.outgoing()[0].retryText, 'keep me');
  }
  const h = harness();
  assert.equal(h.api.applyTextCapabilities({ wsPath: '/ws', textSendOperations: false, textSendRecovery: false }, true), true);
  assert.equal(h.api.state.textSendOperations, false);
});

test('verified missing replays the original body and ID, persists only metadata, and pauses automatic continuation', async () => {
  const h = harness(), { sending, entry } = await lost(h);
  h.requests[1].respond(410, missing);
  await until(() => !!entry.textMissingAuthority); await pace(h);
  await until(() => h.requests.length === 3);
  assert.equal(h.requests[2].body, h.requests[0].body); assert.equal(h.requests[2].path, '/api/text-send-operations');
  assert.equal(entry.textRecovery.recovering, true); assert.equal(entry.error, undefined);
  assert.ok([...h.storage.values()].every(value => !value.includes('original')));
  h.requests[2].respond(200, view(entry));
  assert.equal(await sending, false); assert.equal(entry.state, 'sent'); assert.equal(entry.textWaitPaused, true);
  assert.equal(h.requests.filter(r => r.method === 'POST').length, 2);
  assert.ok(!h.requests.some(r => r.path.endsWith('/retry')));
});

test('lost reply with an existing sent operation only GETs the original ID', async () => {
  const h = harness(), { sending, entry } = await lost(h);
  assert.equal(h.requests[1].path, `/api/text-send-operations/${entry.textOperation.id}`);
  h.requests[1].respond(200, view(entry));
  assert.equal(await sending, false); assert.equal(entry.state, 'sent'); assert.equal(h.requests.length, 2);
});

test('GET 503 only polls; a later exact verified miss can authorize a replay', async () => {
  const h = harness(), { sending, entry } = await lost(h);
  h.requests[1].respond(503, { ...missing, error: 'ledger unreadable' });
  await until(() => !entry.textQuery); await pace(h);
  await until(() => h.requests.length === 3); assert.equal(h.requests[2].method, 'GET');
  h.requests[2].respond(410, missing); await until(() => !!entry.textMissingAuthority); await pace(h);
  await until(() => h.requests.length === 4); assert.equal(h.requests[3].body, h.requests[0].body);
  h.requests[3].respond(200, view(entry)); await sending; assert.equal(entry.state, 'sent');
});

test('410 alone, wrong code, nonboolean authority and 404 never authorize POST', async () => {
  for (const [status, payload] of [[410, {}], [410, { ...missing, code: 'other' }], [410, { ...missing, safeToSubmit: 'true' }], [404, missing]] as const) {
    const h = harness(), { sending, entry } = await lost(h);
    h.requests[1].respond(status, payload); await until(() => !entry.textQuery);
    assert.equal(entry.textMissingAuthority, undefined); await pace(h);
    await until(() => h.requests.length === 3); assert.equal(h.requests[2].method, 'GET');
    h.requests[2].respond(200, view(entry)); await sending;
    assert.equal(h.requests.filter(r => r.method === 'POST').length, 1);
  }
});

test('a second GET error consumes an earlier missing receipt instead of reusing its authority', async () => {
  const h = harness(), { sending, entry } = await lost(h);
  h.requests[1].respond(410, missing); await until(() => !!entry.textMissingAuthority && !entry.textQuery);
  const checking = h.api.queryTextOperation(entry, true);
  h.requests[2].respond(503, { error: 'read error' }); await checking;
  await pace(h); await until(() => h.requests.length === 4);
  assert.equal(h.requests[3].method, 'GET'); h.requests[3].respond(200, view(entry)); await sending;
  assert.equal(h.requests.filter(r => r.method === 'POST').length, 1);
});

test('live and recovered unknown permanently stop replay but background missing/sent remain readable', async () => {
  for (const recovered of [false, true]) {
    const h = harness(), { sending, entry } = await lost(h);
    h.requests[1].respond(200, view(entry, 'unknown', { recovered })); await sending;
    assert.equal(entry.textRecovery.stopped, true);
    for (let i = 0; i < 2; i++) {
      h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === 3 + i);
      h.requests[2 + i].respond(410, missing); await until(() => !entry.textQuery);
      assert.equal(entry.textOperationMissing, false);
    }
    h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === 5);
    h.requests[4].respond(200, view(entry, 'sent', { recovered })); await until(() => !entry.textQuery);
    assert.equal(entry.state, 'sent'); assert.equal(h.requests.filter(r => r.method === 'POST').length, 1);
  }
});

test('six writes and a 30 second foreground bound leave missing operations on read-only polling', async () => {
  const h = harness(), { sending, entry } = await lost(h);
  let get = 1;
  for (const delay of [1000, 2000, 4000, 8000, 8000]) {
    h.requests[get].respond(410, missing); await until(() => !!entry.textMissingAuthority);
    await pace(h, delay); await until(() => h.requests.length === get + 2);
    assert.equal(h.requests[get + 1].body, h.requests[0].body);
    h.requests[get + 1].reject(new Error('lost replay'));
    await until(() => h.requests.length === get + 3); get += 2;
  }
  assert.equal(entry.textRecovery.writes, 6);
  h.requests[get].respond(410, missing); await until(() => !entry.textQuery);
  h.advance(30000); await pace(h); assert.equal(await sending, false);
  assert.equal(entry.textRecovery.stopped, true);
  h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === get + 2);
  h.requests.at(-1)!.respond(410, missing); await until(() => !entry.textQuery);
  h.advance(15000); h.fire(1000, true); await until(() => h.requests.length === get + 3);
  h.requests.at(-1)!.respond(200, view(entry)); await until(() => !entry.textQuery);
  assert.equal(entry.state, 'sent'); assert.equal(h.requests.filter(r => r.method === 'POST').length, 6);
});

test('POST pacing rechecks session, owner, peer, account, raw text, generation, stop and deadline', async () => {
  const changes: Array<(h: ReturnType<typeof harness>, entry: any) => void> = [
    h => h.api.state.me.sessionVersion++, h => h.api.state.me.id++, h => { h.api.state.activeId = '76561198000000003'; },
    h => { h.api.state.steam.steamId = '76561198000000003'; }, (_h, entry) => { entry.retryText = 'changed'; },
    h => h.api.invalidateGeneration(), (_h, entry) => { entry.textRecovery.stopped = true; }, h => h.advance(30000)
  ];
  for (const change of changes) {
    const h = harness(), { sending, entry } = await lost(h);
    h.requests[1].respond(410, missing); await until(() => !!entry.textMissingAuthority);
    await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
    change(h, entry); h.fire(1000);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.equal(h.requests.filter(r => r.method === 'POST').length, 1);
    // A stop alone keeps read-only observation alive until the same deadline.
    if (h.requests.length > 2) h.requests.at(-1)!.respond(200, view(entry));
    await sending;
  }
});

test('paused long text cannot send suffix after recovery sent; manual continue remains available', async () => {
  const h = harness(), parts = ['a'.repeat(4000), 'b'.repeat(4000)];
  const sending = h.api.sendText(parts.join(''));
  h.requests[0].respond(200, { parts, maxBytes: 6340, steamAccountId: account });
  await until(() => h.requests.length === 2); const entry = h.api.outgoing()[0], batch = entry.textBatch;
  h.requests[1].reject(new Error('network')); await until(() => h.requests.length === 3);
  h.requests[2].respond(410, missing); await until(() => !!entry.textMissingAuthority); await pace(h);
  await until(() => h.requests.length === 4); h.requests[3].respond(200, view(entry));
  assert.equal(await sending, false); assert.equal(batch.paused, true); assert.equal(batch.entries[1].textQueued, true);
  const resumed = h.api.runTextBatch(batch);
  await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval)); h.fire(1000);
  await until(() => h.requests.length === 5); assert.equal(JSON.parse(h.requests[4].body!).msg, parts[1]);
  h.requests[4].respond(200, view(batch.entries[1])); assert.equal(await resumed, true);
});

test('old text capability without recovery keeps its original query-only behavior', async () => {
  const h = harness(false), { sending, entry } = await lost(h);
  h.requests[1].respond(410, missing); assert.equal(await sending, false);
  assert.equal(entry.textOperationMissing, true); assert.equal(h.requests.length, 2); assert.equal(entry.textRecovery, undefined);
});

test('recovered text sent never automatically sends the attached composer images', async () => {
  const h = harness(); h.input.value = 'caption'; h.api.addImage();
  const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
  h.requests[0].reject(new Error('lost reply')); await until(() => h.requests.length === 2);
  h.requests[1].respond(410, missing); await pace(h); await until(() => h.requests.length === 3);
  h.requests[2].respond(200, view(entry)); await sending;
  assert.equal(entry.state, 'sent'); assert.equal(h.images(), 0);
});

test('once queued is observed a later missing cannot enable automatic replay', async () => {
  const h = harness(), sending = h.api.sendText('queued'), entry = h.api.outgoing()[0];
  h.requests[0].respond(200, view(entry, 'queued')); await until(() => h.requests.length === 2);
  h.requests[1].respond(410, missing); await pace(h); await until(() => h.requests.length === 3);
  assert.equal(h.requests[2].method, 'GET'); h.requests[2].respond(200, view(entry)); await sending;
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 1);
});

test('user pause during missing pacing cancels writes while sent can still update the batch row', async () => {
  const h = harness(), parts = ['a'.repeat(4000), 'b'.repeat(4000)];
  const sending = h.api.sendText(parts.join(''));
  h.requests[0].respond(200, { parts, maxBytes: 6340, steamAccountId: account }); await until(() => h.requests.length === 2);
  const entry = h.api.outgoing()[0], batch = entry.textBatch;
  h.requests[1].reject(new Error('lost')); await until(() => h.requests.length === 3);
  h.requests[2].respond(410, missing);
  await until(() => [...h.timers.values()].some(timer => timer.delay === 1000 && !timer.interval));
  batch.paused = true; await pace(h); await until(() => h.requests.length === 4);
  assert.equal(h.requests[3].method, 'GET'); h.requests[3].respond(200, view(entry)); assert.equal(await sending, false);
  assert.equal(entry.state, 'sent'); assert.equal(batch.entries[1].textQueued, true);
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 2, 'split plus the original task only');
});

test('a replacement CAS winner is immediately adopted by GET and never automatically submitted again', async () => {
  const h = harness(), { sending, entry } = await lost(h);
  h.requests[1].respond(200, view(entry, 'unknown')); await sending;
  const replacing = h.api.resendOutgoingText(entry), replacement = h.api.outgoing().at(-1), winner = 'f'.repeat(32);
  assert.equal(JSON.parse(h.requests[2].body!).previousOperationId, entry.textOperation.id);
  h.requests[2].respond(409, { error: 'another tab won', replacementId: winner });
  await until(() => h.requests.length === 4);
  assert.equal(h.requests[3].path, `/api/text-send-operations/${winner}`); assert.equal(h.requests[3].method, 'GET');
  h.requests[3].respond(200, view(replacement)); await replacing;
  assert.equal(replacement.state, 'sent'); assert.equal(entry.textOperation.replacementId, winner);
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 2);
});

test('502 cannot be treated as definite rejection by an unrelated uncertain:false flag', async () => {
  const h = harness(), sending = h.api.sendText('proxy'), entry = h.api.outgoing()[0];
  h.requests[0].respond(502, { error: 'proxy failure', uncertain: false }); await until(() => h.requests.length === 2);
  assert.equal(h.requests[1].method, 'GET'); h.requests[1].respond(200, view(entry)); await sending;
  assert.equal(entry.state, 'sent');
});
