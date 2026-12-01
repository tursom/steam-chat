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
  children: Element[] = []; dataset: Record<string, string> = {};
  textContent = ''; value = ''; disabled = false; hidden = false; className = '';
  listeners = new Map<string, () => void>();
  classList = { toggle() {}, add() {}, remove() {} };
  append(...nodes: Element[]) { this.children.push(...nodes); }
  prepend(...nodes: Element[]) { this.children.unshift(...nodes); }
  replaceChildren(...nodes: Element[]) { this.children = nodes; }
  addEventListener(name: string, callback: () => void) { this.listeners.set(name, callback); }
  removeEventListener() {} setAttribute() {} remove() {}
  querySelector(): null { return null; } querySelectorAll(): Element[] { return []; }
}
type Request = { path: string; method: string; body: any; respond: (status: number, value: unknown) => void; reject: (error: Error) => void };
function harness(cap: boolean | undefined = true) {
  let now = 100000, timerId = 0;
  const requests: Request[] = [], storage = new Map<string, string>();
  const timers = new Map<number, { at: number; delay: number; callback: () => unknown; interval: boolean }>();
  const input = new Element(), root = new Element();
  const sandbox = {
    document: { querySelector: (s: string) => s === '#app' ? root : s === '#messageInput' ? input : null,
      querySelectorAll: (): Element[] => [], createElement: () => new Element(), addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
    window: { addEventListener() {} }, location: { protocol: 'https:', host: 'test' },
    localStorage: { getItem: (): null => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) },
    Date: class Clock extends Date { static now() { return now; } }, crypto: webcrypto,
    URL, URLSearchParams, AbortController, Headers, console,
    setTimeout: (callback: () => unknown, delay: number) => { timers.set(++timerId, { at: now + delay, callback, delay, interval: false }); return timerId; },
    setInterval: (callback: () => unknown, delay: number) => { timers.set(++timerId, { at: now + delay, callback, delay, interval: true }); return timerId; },
    clearTimeout: (id: number) => timers.delete(id), clearInterval: (id: number) => timers.delete(id),
    fetch: (path: string, options: RequestInit = {}) => new Promise((resolve, reject) => {
      requests.push({ path, method: options.method || 'GET', body: options.body ? JSON.parse(String(options.body)) : undefined,
        reject, respond: (status, value) => resolve({ ok: status < 400, status, headers: new Headers(), json: async () => value }) });
      options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }), images: 0, __test: undefined as any
  };
  runInNewContext(`${script}
    refreshOutgoing = () => {}; resizeComposerInput = () => {}; renderHistory = () => {}; updateHistoryControls = () => {};
    receiveHistoryMessage = () => {};
    const initiallyUnknown = state.textRateLimitRecovery === undefined;
    state.me = {id:1,sessionVersion:2}; state.permissions = ['chat.use']; state.activeId = '${peer}'; state.chatPanel = 'thread';
    state.steam = {...defaultSteamStatus,status:'online',steamId:'${account}',accessAllowed:true,steamGrant:{level:'full',scope:'all'}};
    state.textSendOperations = true; state.textSendRecovery = true; state.textRateLimitRecovery = ${cap};
    sendFiles = () => { globalThis.images++; return true; };
    globalThis.__test = {state, initiallyUnknown, sendText, sendComposer, runTextBatch, sendOutgoingText, retryOutgoingText,
      queryTextOperation, applyTextOperation, restoreTextOperations, textOperationKey, applyTextCapabilities, textRateLabel,
      appendTextOutgoingActions, updateTextOutgoingButton, steamRateLimitMetadata, textCooldownSeconds,
      addImage: () => imageDrafts.set(1,{id:1,context:chatContext(),peerId:state.activeId,file:{type:'image/png'},url:'blob:test'}),
      outgoing: () => [...outgoingMessages.values()], invalidateGeneration: () => textContextGeneration++,
      dismiss: entry => outgoingMessages.delete(entry.localId),
      extend: until => textAccountCooldowns.set('${account}',until)};`, sandbox);
  return { api: sandbox.__test, input, storage, requests, timers, now: () => now, images: () => sandbox.images,
    advance(ms: number) { now += ms; },
    tick() {
      const found = [...timers].filter(([, t]) => !t.interval).sort((a, b) => a[1].at - b[1].at)[0];
      assert.ok(found, 'expected foreground timer');
      timers.delete(found[0]); now = Math.max(now, found[1].at); found[1].callback();
    } };
}
type Harness = ReturnType<typeof harness>;
async function flush() { for (let i = 0; i < 100; i++) await Promise.resolve(); }
async function until(predicate: () => boolean) { await flush(); assert.ok(predicate(), 'expected async progress'); }
async function finish<T>(h: Harness, promise: Promise<T>): Promise<T> {
  let done = false;
  void promise.then(() => { done = true; });
  for (let i = 0; i < 10 && !done; i++) { await flush(); if (!done) h.tick(); }
  assert.ok(done, 'foreground invocation must settle');
  return promise;
}
async function next(h: Harness, count: number) {
  for (let i = 0; i < 250 && h.requests.length < count; i++) { await flush(); if (h.requests.length < count) h.tick(); }
  assert.equal(h.requests.length, count);
  return h.requests[count - 1];
}
function view(entry: any, state = 'sent', extra: Record<string, unknown> = {}) {
  return { ...entry.textOperation, originalText: entry.retryText, state, version: Math.max(1, entry.textOperation.version), retryable: false,
    code: undefined, retryAt: undefined, retryAfterMs: undefined, ...extra };
}
function rate(h: Harness, entry: any, version = 1, delay = 2000) {
  return view(entry, 'failed', { version, retryable: true, code: 'steam_rate_limited', retryAt: h.now() + delay, retryAfterMs: delay, serverNow: h.now() });
}
async function startBatch(h: Harness, count = 3) {
  const parts = Array.from({ length: count }, (_, i) => String.fromCharCode(97 + i).repeat(4000));
  const sending = h.api.sendText(parts.join(''));
  h.requests[0].respond(200, { parts, maxBytes: 6340, steamAccountId: account });
  await until(() => h.requests.length === 2);
  return { sending, batch: h.api.outgoing()[0].textBatch };
}
async function retry(h: Harness, entry: any, count: number) {
  const get = await next(h, count); assert.equal(get.method, 'GET');
  get.respond(200, { ...entry.textOperation, serverNow: h.now(), retryAfterMs: Math.max(0, (entry.textOperation.retryAt || 0) - h.now()) });
  await until(() => h.requests.length === count + 1);
  const post = h.requests[count]; assert.equal(post.path, `/api/text-send-operations/${entry.textOperation.id}/retry`);
  return post;
}

test('new capability starts unknown, partial omission preserves facts and authoritative absence is manual', () => {
  const h = harness(); assert.equal(h.api.initiallyUnknown, true);
  h.api.applyTextCapabilities({}); assert.equal(h.api.state.textRateLimitRecovery, true);
  h.api.applyTextCapabilities({ textRateLimitRecovery: false }); assert.equal(h.api.state.textRateLimitRecovery, false);
  h.api.applyTextCapabilities({ textRateLimitRecovery: true });
  assert.equal(h.api.applyTextCapabilities({ wsPath: '/ws' }, true), true);
  assert.equal(h.api.state.textRateLimitRecovery, false);
  assert.equal(h.api.applyTextCapabilities({ wsPath: '/ws', textRateLimitRecovery: 'true' }, true), false);
});

test('healthy rate cooldown uses the same ID and frozen version, then canonical sent permits composer images', async () => {
  const h = harness(); h.input.value = 'caption'; h.api.addImage();
  const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
  h.requests[0].respond(200, rate(h, entry, 2));
  await until(() => entry.textRateCaller?.waiting);
  assert.notEqual(entry.textWaitPaused, true); assert.equal(entry.textRecovery.stopped, true);
  assert.match(h.api.textRateLabel(entry), /Steam频率受限，2秒后自动重试.*0\/3/);
  const actions = new Element(); h.api.appendTextOutgoingActions(actions, entry);
  assert.equal(actions.children.length, 1); assert.match(actions.children[0].textContent, /停止自动重试/);
  const button = new Element(); button.dataset.textSendAction = 'retry'; h.api.updateTextOutgoingButton(button, entry);
  assert.equal(button.disabled, true); assert.equal(await h.api.retryOutgoingText(entry), false);
  const post = await retry(h, entry, 2); assert.deepEqual(post.body, { expectedVersion: 2 });
  // Mutating the view after dispatch cannot mutate the serialized CAS body.
  h.api.applyTextOperation(entry, rate(h, entry, 3)); assert.equal(post.body.expectedVersion, 2);
  post.respond(200, view(entry, 'sent', { version: 4, item: { ...entry.item, steamAccountId: account, eventId: 'a'.repeat(32) } }));
  await sending; assert.equal(entry.state, 'sent'); assert.equal(h.images(), 1); assert.equal(h.api.outgoing().length, 0);
  assert.equal(entry.textRateCaller.policy.retries, 1);
});

test('an active late Ack during cooldown continues suffix without a retry POST', async () => {
  const h = harness(), { sending, batch } = await startBatch(h, 2), entry = batch.entries[0];
  h.requests[1].respond(200, rate(h, entry)); await until(() => entry.textRateCaller?.waiting);
  h.api.applyTextOperation(entry, view(entry, 'sent', { version: 2,
    item: { ...entry.item, steamAccountId: account, eventId: 'b'.repeat(32) } }));
  // The observed account cooldown still gates the next original segment.
  const suffix = await next(h, 3); suffix.respond(200, view(batch.entries[1]));
  assert.ok(h.now() >= 102000);
  assert.equal(await sending, true); assert.equal(batch.ratePolicy.retries, 0);
  assert.equal(h.requests.filter(r => r.path.endsWith('/retry')).length, 0);
});

test('WS canonical sent before an older healthy HTTP response retains active continuation', async () => {
  for (const phase of ['initial', 'retry']) {
    const h = harness(); h.input.value = 'caption'; h.api.addImage();
    const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
    let post = h.requests[0];
    if (phase === 'retry') {
      post.respond(200, rate(h, entry)); post = await retry(h, entry, 2);
    }
    const older = view(entry, 'queued', { version: phase === 'retry' ? 2 : 1 });
    h.api.applyTextOperation(entry, view(entry, 'sent', { version: 4,
      item: { ...entry.item, steamAccountId: account, eventId: 'c'.repeat(32) } }));
    assert.equal(h.api.outgoing().length, 0);
    post.respond(200, older); await sending;
    assert.equal(entry.state, 'sent'); assert.equal(h.images(), 1);
  }
});

test('a newer WS rate failure overtaking queued HTTP replies retains the same caller budget', async () => {
  const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
  const initialQueued = view(entry, 'queued');
  h.api.applyTextOperation(entry, rate(h, entry, 2));
  h.requests[0].respond(200, initialQueued);
  const first = await retry(h, entry, 2); assert.equal(first.body.expectedVersion, 2);
  const retryQueued = view(entry, 'queued', { version: 3 });
  h.api.applyTextOperation(entry, rate(h, entry, 4)); first.respond(200, retryQueued);
  const second = await retry(h, entry, 4); assert.equal(second.body.expectedVersion, 4);
  second.respond(200, view(entry, 'sent', { version: 5 })); assert.equal(await sending, true);
  assert.equal(entry.textRateCaller.policy.retries, 2);
});

test('older failed WS and GET receipts cannot revoke a newer active rate failure', async () => {
  const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
  h.requests[0].respond(200, rate(h, entry, 3));
  await until(() => entry.textRateCaller?.waiting);
  assert.equal(h.api.applyTextOperation(entry, rate(h, entry, 2)), true);
  assert.equal(entry.textOperation.version, 3); assert.equal(entry.textRateCaller.policy.stopped, false);
  const get = await next(h, 2);
  get.respond(200, rate(h, entry, 2));
  await until(() => h.requests.length === 3);
  assert.equal(h.requests[2].path, `/api/text-send-operations/${entry.textOperation.id}/retry`);
  assert.equal(h.requests[2].body.expectedVersion, 3);
  h.requests[2].respond(200, view(entry, 'sent', { version: 4 }));
  assert.equal(await sending, true);
});

test('foreign WS receipts are ignored without granting or revoking the current retry', async () => {
  const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
  h.requests[0].respond(200, rate(h, entry, 3)); await until(() => entry.textRateCaller?.waiting);
  for (const foreign of [{ peerId: '76561198000000003' }, { steamAccountId: '76561198000000004' }]) {
    assert.equal(h.api.applyTextOperation(entry, { ...rate(h, entry, 4), ...foreign }), false);
    assert.equal(entry.textOperation.version, 3); assert.equal(entry.textRateCaller.policy.stopped, false);
  }
  const post = await retry(h, entry, 2);
  assert.equal(post.body.expectedVersion, 3);
  post.respond(200, view(entry, 'sent', { version: 4 })); assert.equal(await sending, true);
});

test('canonical WS sent during GET remains confirmed when the GET returns an older failure', async () => {
  const h = harness(); h.input.value = 'caption'; h.api.addImage();
  const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
  h.requests[0].respond(200, view(entry, 'queued', { version: 1 }));
  const get = await next(h, 2);
  h.api.applyTextOperation(entry, view(entry, 'sent', { version: 5,
    item: { ...entry.item, steamAccountId: account, eventId: 'e'.repeat(32) } }));
  assert.equal(h.api.outgoing().length, 0);
  get.respond(200, rate(h, entry, 3));
  await sending; assert.equal(h.images(), 1); assert.equal(entry.state, 'sent');
  assert.equal(h.requests.filter(request => request.path.endsWith('/retry')).length, 0);
});

test('three retries and one original deadline are shared across two rate-retried batch segments', async () => {
  const h = harness(), { sending, batch } = await startBatch(h, 4);
  h.requests[1].respond(200, view(batch.entries[0]));
  const second = await next(h, 3); assert.equal(second.body.msg, batch.entries[1].retryText);
  const entry = batch.entries[1], deadline = batch.ratePolicy.deadline;
  second.respond(200, rate(h, entry, 2));
  await until(() => entry.textRateCaller.waiting);
  h.api.applyTextOperation(batch.entries[0], view(batch.entries[0], 'queued'));
  assert.equal(batch.ratePolicy.stopped, false, 'a stale completed-prefix view cannot stop the active segment');
  (await retry(h, entry, 4)).respond(200, rate(h, entry, 4));
  (await retry(h, entry, 6)).respond(200, view(entry, 'sent', { version: 6 }));
  const third = await next(h, 8), suffix = batch.entries[2];
  third.respond(200, rate(h, suffix, 2));
  (await retry(h, suffix, 9)).respond(200, view(suffix, 'sent', { version: 4 }));
  const fourth = await next(h, 11); fourth.respond(200, view(batch.entries[3]));
  assert.equal(await sending, true); assert.equal(batch.ratePolicy.retries, 3);
  assert.equal(entry.textRateCaller.policy, suffix.textRateCaller.policy); assert.equal(batch.ratePolicy.deadline, deadline);
  assert.equal(h.requests.filter(r => r.path.endsWith('/retry')).length, 3);
  assert.equal(h.requests.filter(r => r.body?.msg === batch.entries[0].retryText).length, 1);
  assert.equal(h.requests.filter(r => r.path === '/api/text-send-operations').length, 4);
});

test('exhaustion on a later rate-retried segment stops suffix and exposes manual retry with a new policy', async () => {
  const h = harness(), { sending, batch } = await startBatch(h, 4);
  h.requests[1].respond(200, view(batch.entries[0]));
  (await next(h, 3)).respond(200, rate(h, batch.entries[1], 2));
  (await retry(h, batch.entries[1], 4)).respond(200, rate(h, batch.entries[1], 4));
  (await retry(h, batch.entries[1], 6)).respond(200, view(batch.entries[1], 'sent', { version: 6 }));
  const last = batch.entries[2]; (await next(h, 8)).respond(200, rate(h, last, 2));
  (await retry(h, last, 9)).respond(200, rate(h, last, 4));
  assert.equal(await sending, false); assert.equal(batch.ratePolicy.retries, 3);
  assert.equal(batch.entries[3].textQueued, true); assert.equal(batch.paused, true);
  const oldPolicy = batch.ratePolicy;
  const actions = new Element(); h.api.appendTextOutgoingActions(actions, last);
  assert.ok(actions.children.some(b => b.textContent.includes('后可重试')));
  h.advance(2000);
  const resumed = h.api.retryOutgoingText(last); await until(() => h.requests.length === 11);
  assert.notEqual(batch.ratePolicy, oldPolicy); assert.equal(batch.ratePolicy.retries, 0);
  h.requests[10].respond(200, view(last, 'sent', { version: 5 }));
  (await next(h, 12)).respond(200, view(batch.entries[3])); assert.equal(await resumed, true);
});

test('a later segment cannot reset the original 180 second deadline, including its equality boundary', async () => {
  const h = harness(), { sending, batch } = await startBatch(h);
  h.requests[1].respond(200, view(batch.entries[0]));
  (await next(h, 3)).respond(200, rate(h, batch.entries[1], 2));
  (await retry(h, batch.entries[1], 4)).respond(200, view(batch.entries[1], 'sent', { version: 4 }));
  const third = await next(h, 6), entry = batch.entries[2], deadline = batch.ratePolicy.deadline;
  third.respond(200, rate(h, entry, 2, 1000)); await flush();
  h.advance(deadline - h.now()); assert.equal(await finish(h, sending), false);
  assert.equal(batch.ratePolicy.deadline, deadline); assert.equal(batch.ratePolicy.retries, 1);
  assert.equal(h.requests.filter(r => r.path.endsWith('/retry')).length, 1);
});

test('expired absolute views never restart; relative-only GET/WS snapshots have one anchor per version', async () => {
  const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
  const relative = { ...rate(h, entry), retryAt: undefined };
  h.requests[0].respond(200, relative); await flush();
  h.advance(1000); h.api.applyTextOperation(entry, relative); assert.equal(h.api.textCooldownSeconds(), 1);
  h.advance(1000); h.api.applyTextOperation(entry, relative); assert.equal(h.api.textCooldownSeconds(), 0);
  const expired = { ...rate(h, entry), retryAt: h.now() - 1, retryAfterMs: 30000 };
  h.api.applyTextOperation(entry, expired); assert.equal(h.api.textCooldownSeconds(), 0);
  // Same-version authoritative extensions still delay the write.
  const extended = { ...expired, retryAt: h.now() + 5000, serverNow: h.now() };
  h.api.applyTextOperation(entry, extended); h.advance(1000); h.api.applyTextOperation(entry, extended);
  assert.equal(h.api.textCooldownSeconds(), 4);
  const post = await retry(h, entry, 2); assert.ok(h.now() >= extended.retryAt);
  post.respond(200, view(entry, 'sent', { version: 2 })); assert.equal(await sending, true);
});

test('metadata bounds use stable event anchors and preserve known expired absolute deadlines', () => {
  const h = harness(), entry = {}, code = 'steam_rate_limited';
  const huge = { id: 'one', version: 1, code, retryAt: Number.MAX_SAFE_INTEGER, retryAfterMs: 30000 };
  const first = h.api.steamRateLimitMetadata(huge, undefined, entry);
  assert.equal(first.retryAt, h.now() + 86400000);
  h.advance(1000); assert.equal(h.api.steamRateLimitMetadata(huge, undefined, entry).retryAt, first.retryAt);
  const expired = { id: 'two', version: 1, code, retryAt: h.now() - 1, retryAfterMs: 30000 };
  assert.equal(h.api.steamRateLimitMetadata(expired, undefined, entry).retryAfterMs, 0);
  assert.equal(h.api.steamRateLimitMetadata({ ...expired, retryAt: undefined }, undefined, entry).retryAfterMs, 0);
  // A different operation ID or version is a genuinely new relative event.
  assert.equal(h.api.steamRateLimitMetadata({ ...expired, id: 'three', retryAt: undefined }, undefined, entry).retryAfterMs, 30000);
  for (const invalid of [NaN, Infinity, -1, Number.MAX_VALUE, '30000']) {
    const result = h.api.steamRateLimitMetadata({ id: String(invalid), version: 2, code, retryAt: invalid, retryAfterMs: invalid }, undefined, entry);
    assert.equal(result.retryAfterMs, 30000);
  }
});

test('the final GET and shared account state can extend cooldown without a version change', async () => {
  const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
  h.requests[0].respond(200, rate(h, entry));
  const firstGet = await next(h, 2), extension = rate(h, entry, 1, 3000);
  firstGet.respond(200, extension); await flush(); assert.equal(h.requests.length, 2);
  h.api.extend(h.now() + 5000);
  const post = await retry(h, entry, 3); assert.ok(h.now() >= extension.retryAt + 2000);
  post.respond(200, view(entry, 'sent', { version: 2 })); assert.equal(await sending, true);
});

test('409 loser GET adopts sent, or a genuinely new failed version; never repeats the conflicted version', async () => {
  for (const outcome of ['sent', 'same', 'new']) {
    const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
    h.requests[0].respond(200, rate(h, entry));
    (await retry(h, entry, 2)).respond(409, { error: 'CAS lost' });
    await until(() => h.requests.length === 4); assert.equal(h.requests[3].method, 'GET');
    h.requests[3].respond(200, outcome === 'sent' ? view(entry, 'sent', { version: 3 }) : rate(h, entry, outcome === 'new' ? 3 : 1, 0));
    if (outcome !== 'sent') {
      await until(() => h.requests.length === 5); assert.equal(h.requests[4].method, 'GET');
      h.requests[4].respond(200, entry.textOperation);
      if (outcome === 'new') {
        await until(() => h.requests.length === 6); assert.deepEqual(h.requests[5].body, { expectedVersion: 3 });
        h.requests[5].respond(200, view(entry, 'sent', { version: 4 }));
      }
    }
    assert.equal(await sending, outcome !== 'same');
    assert.equal(h.requests.filter(r => r.path.endsWith('/retry')).length, outcome === 'new' ? 2 : 1);
  }
});

test('429 retry barrier adopts fresh cooldown and may retry the same unclaimed version within budget', async () => {
  const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
  h.requests[0].respond(200, rate(h, entry));
  const post = await retry(h, entry, 2), extended = rate(h, entry, 1, 3000);
  post.respond(429, { code: 'steam_rate_limited', operation: extended, retryAt: extended.retryAt, retryAfterMs: 3000, uncertain: false });
  await until(() => h.requests.length === 4); h.requests[3].respond(200, extended);
  const second = await retry(h, entry, 5); assert.ok(h.now() >= extended.retryAt);
  assert.equal(second.body.expectedVersion, 1); second.respond(200, view(entry, 'sent', { version: 2 }));
  assert.equal(await sending, true); assert.equal(entry.textRateCaller.policy.retries, 2);
});

test('a delayed text-operation HTTP rate response cannot revive an expired absolute cooldown', async () => {
  const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
  const expired = { ...rate(h, entry, 1, 0), retryAt: h.now() - 1, retryAfterMs: 30000 };
  h.requests[0].respond(429, { code: 'steam_rate_limited', uncertain: false, operation: expired,
    retryAt: expired.retryAt, retryAfterMs: 30000 });
  await until(() => h.requests.length === 2);
  assert.equal(h.api.textCooldownSeconds(), 0);
  h.requests[1].respond(200, expired); await until(() => h.requests.length === 3);
  h.requests[2].respond(200, view(entry, 'sent', { version: 2 })); assert.equal(await sending, true);
});

test('an invalid HTTP rate-error operation cannot retain permission or send composer images', async () => {
  const h = harness(); h.input.value = 'caption'; h.api.addImage();
  const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
  h.requests[0].respond(429, { code: 'steam_rate_limited', uncertain: false,
    operation: { ...rate(h, entry, 2), peerId: '76561198000000003' } });
  await sending;
  assert.equal(entry.textRateCaller.policy.stopped, true); assert.equal(h.images(), 0);
  assert.equal(h.requests.filter(request => request.path.endsWith('/retry')).length, 0);
});

test('retry 409 and 429 consume rejected HTTP operation and GET results permanently', async () => {
  for (const status of [409, 429]) for (const invalid of ['operation', 'GET']) {
    const h = harness(); h.input.value = 'caption'; h.api.addImage();
    const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
    h.requests[0].respond(200, rate(h, entry));
    const post = await retry(h, entry, 2);
    post.respond(status, { code: status === 429 ? 'steam_rate_limited' : 'conflict',
      ...(invalid === 'operation' ? { operation: { ...rate(h, entry, 2), peerId: '76561198000000003' } } : {}) });
    await until(() => h.requests.length === 4);
    h.requests[3].respond(200, { ...rate(h, entry, 3),
      ...(invalid === 'GET' ? { peerId: '76561198000000003' } : {}) });
    await finish(h, sending);
    assert.equal(entry.textRateCaller.policy.stopped, true, `${status} / ${invalid}`);
    h.api.applyTextOperation(entry, rate(h, entry, 4));
    h.api.applyTextOperation(entry, view(entry, 'sent', { version: 5 }));
    await flush(); assert.equal(h.images(), 0);
    assert.equal(h.requests.filter(request => request.path.endsWith('/retry')).length, 1);
  }
});

test('ambiguous CAS ends permission even if GET returns a new rate failure, then background sent only updates UI', async () => {
  for (const outcome of ['sent', 'failed']) {
    const h = harness(); h.input.value = 'caption'; h.api.addImage();
    const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
    h.requests[0].respond(200, rate(h, entry));
    (await retry(h, entry, 2)).respond(503, { error: 'accepted response lost' });
    await until(() => h.requests.length === 4);
    h.requests[3].respond(200, outcome === 'sent' ? view(entry, 'sent', { version: 4 }) : rate(h, entry, 4, 0));
    await sending; assert.equal(entry.textRateCaller.policy.stopped, true); assert.equal(h.images(), 0);
    if (outcome === 'failed') {
      const checking = h.api.queryTextOperation(entry, true); h.requests[4].respond(200, view(entry, 'sent', { version: 5 })); await checking;
    }
    assert.equal(entry.state, 'sent'); assert.equal(h.images(), 0);
    assert.equal(h.requests.filter(r => r.path.endsWith('/retry')).length, 1);
  }
});

test('every CAS revalidates raw/ID/owner/session/account/context/generation/pause/map and sticky interruption', async () => {
  const changes: Array<(h: Harness, entry: any) => void> = [
    (_h, e) => { e.retryText = 'changed'; }, (_h, e) => { e.textOperation.id = 'f'.repeat(32); },
    h => h.api.state.me.id++, h => h.api.state.me.sessionVersion++, h => { h.api.state.activeId = '76561198000000003'; },
    h => { h.api.state.steam.steamId = '76561198000000003'; }, h => h.api.invalidateGeneration(),
    (_h, e) => { e.context = 'changed'; }, (_h, e) => { e.textBatch = { paused: true }; },
    (h, e) => h.api.dismiss(e), (_h, e) => { e.textWaitPaused = true; },
    h => { h.api.state.steam.steamGrant.level = 'read'; }, h => h.advance(180000)
  ];
  for (const change of changes) {
    const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
    h.requests[0].respond(200, rate(h, entry));
    const get = await next(h, 2); change(h, entry); get.respond(200, rate(h, entry, 1, 0));
    assert.equal(await sending, false); assert.equal(h.requests.filter(r => r.path.endsWith('/retry')).length, 0);
    assert.equal(entry.textRateCaller.policy.stopped, true);
  }
});

test('single stop action pauses the whole batch; late sent does not submit suffix', async () => {
  const h = harness(), { sending, batch } = await startBatch(h), entry = batch.entries[0];
  h.requests[1].respond(200, rate(h, entry)); await until(() => entry.textRateCaller?.waiting);
  const actions = new Element(); h.api.appendTextOutgoingActions(actions, entry);
  const suffixActions = new Element(); h.api.appendTextOutgoingActions(suffixActions, batch.entries[1]);
  assert.equal(actions.children.length, 1); assert.equal(suffixActions.children.length, 0);
  actions.children[0].listeners.get('click')!();
  h.api.applyTextOperation(entry, view(entry, 'sent', { version: 2 }));
  assert.equal(await finish(h, sending), false); assert.equal(entry.state, 'sent'); assert.equal(batch.paused, true);
  assert.equal(h.requests.length, 2); assert.equal(batch.entries[1].textQueued, true);
});

test('read faults, unknown and other ineligible states stop; late sent cannot launch images', async () => {
  for (const fault of ['read', 'unknown', 'other', 'recovered', 'notRetryable']) {
    const h = harness(); h.input.value = 'caption'; h.api.addImage();
    const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
    h.requests[0].respond(200, rate(h, entry)); const get = await next(h, 2);
    if (fault === 'read') get.respond(503, { error: 'ledger read fault' });
    else get.respond(200, fault === 'unknown' || fault === 'recovered'
      ? view(entry, 'unknown', { version: 2, recovered: fault === 'recovered' })
      : { ...rate(h, entry, 2, 0), ...(fault === 'other' ? { code: 'queue_timeout' } : { retryable: false }) });
    await sending; assert.equal(entry.textRateCaller.policy.stopped, true);
    h.api.applyTextOperation(entry, view(entry, 'sent', { version: 3 }));
    assert.equal(entry.state, 'sent'); assert.equal(h.images(), 0); assert.equal(h.requests.filter(r => r.path.endsWith('/retry')).length, 0);
  }
});

test('zero/unsafe versions and recovered failed views cannot authorize automatic retry', async () => {
  for (const extra of [{ version: 0 }, { version: Number.MAX_SAFE_INTEGER + 1 }, { recovered: true }]) {
    const h = harness(), sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
    h.requests[0].respond(200, { ...rate(h, entry), ...extra });
    assert.equal(await sending, false); assert.equal(entry.textRateCaller.policy.stopped, true);
    assert.equal(h.requests.length, 1);
  }
});

test('an unknown receipt before an initial HTTP sent reply never revives automatic image continuation', async () => {
  const h = harness(); h.input.value = 'caption'; h.api.addImage();
  const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
  h.api.applyTextOperation(entry, view(entry, 'unknown', { version: 1 }));
  h.requests[0].respond(200, view(entry, 'sent', { version: 2 })); await sending;
  assert.equal(entry.state, 'sent'); assert.equal(entry.textWaitPaused, true);
  assert.equal(h.images(), 0); assert.equal(entry.textRateCaller.policy.stopped, true);
});

test('absent/false capability and restored GET/WS views never create automatic permission', async () => {
  for (const cap of [false, undefined]) {
    const h = harness(cap); h.api.state.textRateLimitRecovery = cap;
    const sending = h.api.sendText('one'), entry = h.api.outgoing()[0];
    h.requests[0].respond(200, rate(h, entry)); assert.equal(await sending, false); assert.equal(entry.textRateCaller, undefined);
  }
  const h = harness();
  h.storage.set(h.api.textOperationKey(), JSON.stringify([{ operationId: 'a'.repeat(32), peerId: peer, createdAt: new Date().toISOString() }]));
  h.api.restoreTextOperations(); const entry = h.api.outgoing()[0];
  h.requests[0].respond(200, { ...rate(h, entry), originalText: 'restored raw' }); await flush();
  assert.equal(entry.textRateCaller, undefined); assert.equal(h.requests.length, 1);
  h.api.applyTextOperation(entry, rate(h, entry, 2, 0)); assert.equal(entry.textRateCaller, undefined);
});

test('an ambiguous initial POST keeps missing-intent recovery separate and never reauthorizes rate CAS', async () => {
  const h = harness(); h.input.value = 'caption'; h.api.addImage();
  const sending = h.api.sendComposer(), entry = h.api.outgoing()[0];
  h.requests[0].reject(new Error('lost response')); await until(() => h.requests.length === 2);
  h.requests[1].respond(200, rate(h, entry)); await sending;
  assert.equal(entry.textRateCaller.policy.stopped, true); assert.equal(entry.textRecovery.writes, 1);
  assert.equal(entry.textRecovery.deadline, 130000); assert.equal(h.images(), 0);
  h.api.applyTextOperation(entry, view(entry, 'sent', { version: 2 })); assert.equal(h.images(), 0);
  assert.equal(h.requests.filter(r => r.path.endsWith('/retry')).length, 0);
});

test('verified missing may replay the exact body under its separate budget but cannot reopen rate permission', async () => {
  const h = harness(), sending = h.api.sendText('original body'), entry = h.api.outgoing()[0];
  h.requests[0].reject(new Error('lost response')); await until(() => h.requests.length === 2);
  h.requests[1].respond(410, { code: 'text_operation_missing', safeToSubmit: true });
  const replay = await next(h, 3); assert.equal(replay.path, h.requests[0].path); assert.deepEqual(replay.body, h.requests[0].body);
  replay.respond(200, rate(h, entry)); assert.equal(await sending, false);
  assert.equal(entry.textRecovery.writes, 2); assert.equal(entry.textRecovery.deadline, 130000);
  assert.equal(entry.textRateCaller.policy.retries, 0); assert.equal(entry.textRateCaller.policy.stopped, true);
  assert.equal(h.requests.filter(r => r.path.endsWith('/retry')).length, 0);
});
