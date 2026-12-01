import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(resolve(__dirname, '../../web/app.ts'), 'utf8');
const script = ts.transpileModule(source.slice(0, source.indexOf('\nbootstrap().catch')), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
}).outputText;
const oldApp = '/app.js?v=1111111111111111';
const descriptor = { type: 'steam-chat-shell-ready', shellId: 'aaaaaaaaaaaaaaaa', appUrl: '/app.js?v=2222222222222222' };
class Element {
  value = ''; type = ''; checked = false; defaultChecked = false;
  textContent = ''; id = ''; hidden = false; src = ''; dataset = {};
  children: Element[] = [];
  classList = { toggle() {}, add() {}, remove() {} };
  append(...nodes: Element[]) { this.children.push(...nodes); }
  addEventListener() {} setAttribute() {} closest(): null { return null; }
  querySelector(): null { return null; } querySelectorAll(): Element[] { return []; }
}
function harness() {
  let now = 100000, reloads = 0, updates = 0, timerId = 0, modal = false;
  const docListeners = new Map<string, Array<(event: any) => void>>();
  const workerListeners = new Map<string, (event: any) => void>();
  const timers = new Map<number, () => unknown>();
  const root = new Element(), chat = new Element(), input = new Element(), scriptNode = new Element(); scriptNode.src = `https://chat.test${oldApp}`;
  const controls: Element[] = [input], forms: Element[] = [], edits: Element[] = [];
  const posted: any[] = [], registrations: any[] = [];
  const worker = { postMessage: (value: unknown): void => { posted.push(value); } };
  let resolveUpdate: (() => void) | null = null;
  const registration = { active: worker, update: () => { updates++; return new Promise<void>(resolve => { resolveUpdate = resolve; }); } };
  const serviceWorker = { controller: worker as typeof worker | null, ready: Promise.resolve(registration),
    register: (...args: any[]) => { registrations.push(args); return Promise.resolve(registration); },
    addEventListener: (name: string, listener: (event: any) => void) => workerListeners.set(name, listener) };
  const document = { visibilityState: 'visible',
    querySelector: (selector: string) => selector === '#app' ? root : selector === '#chatLayout' ? chat
      : selector === '#shellUpdateStatus' ? root.children.find(node => node.id === 'shellUpdateStatus') || null
      : selector.startsWith('.sheet,') && modal ? new Element() : null,
    querySelectorAll: (selector: string) => selector === 'script[src]' ? [scriptNode] : selector === 'input, textarea' ? controls
      : selector === 'form' ? forms : selector === '[contenteditable="true"]' ? edits : [],
    createElement: () => new Element(),
    addEventListener: (name: string, listener: (event: any) => void) => { docListeners.set(name, [...(docListeners.get(name) || []), listener]); },
    removeEventListener() {} };
  const sandbox = { document, navigator: { serviceWorker }, window: { isSecureContext: true, addEventListener() {} },
    location: { origin: 'https://chat.test', href: 'https://chat.test/', pathname: '/', reload: () => reloads++ },
    localStorage: { getItem: (): string | null => null }, URL, console,
    Date: class Clock extends Date { static now() { return now; } },
    setInterval: (callback: () => unknown) => { timers.set(++timerId, callback); return timerId; },
    setTimeout: () => ++timerId, clearTimeout() {}, clearInterval() {}, __test: undefined as any };
  runInNewContext(`${script}
    state.me = {id:1,sessionVersion:2}; state.view = 'chat'; shellBootstrapDone = true;
    globalThis.__test = {state, setupAppInstallation, setupShellUpdates, maybeReloadShell, shellReloadSafe, documentAppUrl, validateShellDescriptor,
      set: (name, value) => { switch(name) {
        case 'bootstrap': shellBootstrapDone = value; break; case 'consoleDirty': consoleDirty = value; break;
        case 'api': apiRequestsInFlight = value; break; case 'history': historyBusy = value; break;
        case 'draft': imageDrafts.set(1, value); break; case 'reader': pendingImageReaders.add(value); break;
        case 'transfer': imageTransfers.set(1, value); break; case 'composer': composerSending.add(value); break;
        case 'batch': textBatchBusy.add(value); break; case 'paused': pausedTextBatches.add(value); break;
        case 'textRequest': textOperationRequests.add(value); break; case 'imageRequest': imageOperationRequests.add(value); break;
        case 'outgoing': outgoingMessages.set(1, value); break; } },
      pending: () => pendingShell, finalRecheckDraft: () => { const original = shellReloadSafe; let first = true;
        shellReloadSafe = () => { const safe = original(); if(first) { first = false; document.querySelectorAll('input, textarea')[0].value = 'arrived now'; } return safe; }; }};`, sandbox);
  return { api: sandbox.__test, document, location: sandbox.location, input, controls, forms, edits, scriptNode, serviceWorker, registration,
    posted, registrations, timers, root, worker, updates: () => updates, reloads: () => reloads,
    finishUpdate: () => resolveUpdate?.(), advance: (ms: number) => { now += ms; }, modal: () => { modal = true; },
    emit(name: string, event: any = {}) { for (const listener of docListeners.get(name) || []) listener(event); },
    message(data: unknown = descriptor, source: unknown = worker) { workerListeners.get('message')?.({ data, source }); },
    controllerchange() { workerListeners.get('controllerchange')?.({}); } };
}
async function settled() { for (let i = 0; i < 20; i++) await Promise.resolve(); }

test('SW registration disables cache; ready and controllerchange request the explicit descriptor', async () => {
  const h = harness(); h.api.setupAppInstallation(); await settled();
  assert.deepEqual(JSON.parse(JSON.stringify(h.registrations)), [['/sw.js', { scope: '/', updateViaCache: 'none' }]]);
  assert.deepEqual(JSON.parse(JSON.stringify(h.posted)), [{ type: 'steam-chat-shell-info' }]);
  h.controllerchange(); assert.equal(h.posted.length, 2); assert.equal(h.api.pending(), null);
  assert.equal(h.updates(), 1);
});

test('only an active worker exact same-origin hashed app descriptor can target automatic reload', async () => {
  const invalid: unknown[] = [null, {}, { ...descriptor, appUrl: 'https://evil.test/app.js?v=2222222222222222' },
    { ...descriptor, appUrl: '//evil.test/app.js?v=2222222222222222' }, { ...descriptor, appUrl: '/console.js?v=2222222222222222' },
    { ...descriptor, appUrl: '/app.js' }, { ...descriptor, appUrl: '/app.js?v=2222222222222222#x' },
    { ...descriptor, shellId: 'bad' }, { ...descriptor, type: 'other' }, { ...descriptor, extra: true }];
  for (const value of invalid) {
    const h = harness(); h.api.setupShellUpdates(); h.advance(16000); h.message(value);
    assert.equal(h.api.pending(), null); assert.equal(h.reloads(), 0);
  }
  const h = harness(); h.api.setupShellUpdates(); h.advance(16000); h.message(descriptor, {});
  assert.equal(h.api.pending(), null); h.message(); assert.equal(h.reloads(), 1);
});

test('unknown document script identity and same app target never reload', () => {
  for (const src of ['', 'https://other.test' + oldApp, 'https://chat.test/app.js', `https://chat.test${descriptor.appUrl}`]) {
    const h = harness(); h.scriptNode.src = src; h.api.setupShellUpdates(); h.advance(16000); h.message();
    assert.equal(h.reloads(), 0);
    assert.equal(!!h.api.pending(), src !== `https://chat.test${descriptor.appUrl}`);
  }
});

test('visible idle main chat reloads once after quiet period, preserving a pending notice until safe', () => {
  const h = harness(); h.api.setupShellUpdates(); h.message();
  assert.equal(h.reloads(), 0); assert.ok(h.root.children.some(node => node.id === 'shellUpdateStatus'));
  h.advance(14000); assert.equal(h.api.maybeReloadShell(), false);
  h.emit('keydown', { key: 'x' }); h.advance(14000); assert.equal(h.api.maybeReloadShell(), false);
  h.advance(1001); assert.equal(h.api.maybeReloadShell(), true); assert.equal(h.reloads(), 1);
  assert.equal(h.api.maybeReloadShell(), false); assert.equal(h.reloads(), 1);
});

test('the current build descriptor does not display an update notification', () => {
  const h = harness(); h.api.setupShellUpdates(); h.advance(16000); h.message({ ...descriptor, appUrl: oldApp });
  assert.equal(h.api.pending(), null); assert.equal(h.reloads(), 0); assert.equal(h.root.children.length, 0);
});

test('bootstrap, login, admin, forced password, hidden page and every pending payload block reload', () => {
  const blockers: Array<[string, (h: ReturnType<typeof harness>) => void]> = [
    ['bootstrap restore', h => h.api.set('bootstrap', false)], ['login', h => { h.api.state.me = null; }],
    ['admin', h => { h.api.state.view = 'users'; }], ['forced password', h => { h.api.state.me.forcePasswordChange = true; }],
    ['other route', h => { h.location.pathname = '/admin'; }], ['hidden', h => { h.document.visibilityState = 'hidden'; }],
    ['textarea draft', h => { h.input.value = 'unsent'; }], ['hidden input draft', h => { const input = new Element(); input.value = 'secret draft'; input.hidden = true; h.controls.push(input); }],
    ['checkbox edit', h => { h.input.type = 'checkbox'; h.input.checked = true; }],
    ['dirty form', h => { const form = new Element(); h.forms.push(form); h.emit('input', { target: { closest: () => form } }); }],
    ['content editable', h => { const edit = new Element(); edit.textContent = 'pending'; h.edits.push(edit); }],
    ['modal', h => h.modal()], ['consoleDirty', h => h.api.set('consoleDirty', true)],
    ...['api', 'history', 'draft', 'reader', 'transfer', 'composer', 'batch', 'paused', 'textRequest', 'imageRequest'].map(name =>
      [name, (h: ReturnType<typeof harness>) => h.api.set(name, 1)] as [string, (h: ReturnType<typeof harness>) => void]),
    ['unknown outgoing', h => h.api.set('outgoing', { state: 'unknown' })],
    ['early sent without eventId', h => h.api.set('outgoing', { state: 'sent' })],
    ['operation busy', h => h.api.set('outgoing', { state: 'sent', eventId: 'canonical', textOperationBusy: true })],
    ['operation query', h => h.api.set('outgoing', { state: 'sent', eventId: 'canonical', textQuery: {} })],
    ['paused suffix', h => h.api.set('outgoing', { state: 'sent', eventId: 'canonical', textBatch: { paused: true, next: 1, entries: [{}, {}] } })]
  ];
  for (const [name, block] of blockers) {
    const h = harness(); h.api.setupShellUpdates(); block(h); h.advance(16000); h.message();
    assert.equal(h.reloads(), 0, name); assert.ok(h.api.pending(), name);
    if (name === 'textarea draft') assert.equal(h.input.value, 'unsent');
  }
});

test('a canonical sent row is safe; a draft appearing between safe checks cancels reload synchronously', () => {
  const h = harness(); h.api.setupShellUpdates(); h.api.set('outgoing', { state: 'sent', eventId: 'canonical' });
  h.advance(16000); h.message(); assert.equal(h.reloads(), 1);
  const racing = harness(); racing.api.setupShellUpdates(); racing.advance(16000); racing.api.finalRecheckDraft(); racing.message();
  assert.equal(racing.reloads(), 0); assert.equal(racing.input.value, 'arrived now'); assert.ok(racing.api.pending());
});

test('periodic and visible update checks are throttled and do not overlap or reload a busy page', async () => {
  const h = harness(); h.api.setupAppInstallation(); h.input.value = 'keep'; await settled();
  assert.equal(h.updates(), 1); h.advance(70000); for (const callback of h.timers.values()) callback();
  assert.equal(h.updates(), 1, 'inflight update is not overlapped'); h.finishUpdate(); await settled();
  for (const callback of h.timers.values()) callback(); assert.equal(h.updates(), 2);
  h.finishUpdate(); await settled(); h.emit('visibilitychange'); assert.equal(h.updates(), 2);
  h.advance(60000); h.emit('visibilitychange'); assert.equal(h.updates(), 3);
  h.message(); assert.equal(h.reloads(), 0); assert.equal(h.input.value, 'keep');
});

test('an activated worker without claim is queried in preference to the old document controller', async () => {
  const h = harness(); h.api.setupAppInstallation(); await settled(); h.finishUpdate(); await settled();
  const nextMessages: unknown[] = [], next = { postMessage: (message: unknown) => nextMessages.push(message) };
  h.registration.active = next; h.emit('visibilitychange');
  assert.equal(nextMessages.length, 1);
  h.advance(16000); h.message(descriptor, h.worker); assert.equal(h.reloads(), 0);
  h.message(descriptor, next); assert.equal(h.reloads(), 1);
});

test('pending descriptor from a superseded worker and continuous scrolling both defer reload', async () => {
  const h = harness(); h.api.setupAppInstallation(); await settled(); h.message();
  h.registration.active = { postMessage() {} }; h.advance(16000);
  assert.equal(h.api.maybeReloadShell(), false); assert.equal(h.reloads(), 0);
  const scrolling = harness(); scrolling.api.setupShellUpdates(); scrolling.message(); scrolling.advance(14000);
  scrolling.emit('scroll'); scrolling.advance(14000); assert.equal(scrolling.api.maybeReloadShell(), false);
  scrolling.advance(1001); assert.equal(scrolling.api.maybeReloadShell(), true);
});
