import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const account = '76561198000000001', peer = '76561198000000002', id = 'a'.repeat(32);
const confirmed = { eventId: 'known-image', id: peer, steamAccountId: account, echo: true, type: 'image',
  message: 'https://images.example.test/exact-upload.png', name: 'Sender', date: '2026-01-01' };
function harness() {
  const source = readFileSync(resolve(__dirname, '../../web/app.ts'), 'utf8');
  const ast = ts.createSourceFile('app.ts', source, ts.ScriptTarget.Latest, true);
  const names = new Set(['applyImageOperation', 'queryImageOperation', 'finishOutgoing', 'saveImageOperationMetadata',
    'imageOperationKey', 'steamUgcImageUrl', 'uploadImageOperation', 'activateImageOperation']);
  const declarations = ast.statements.filter(node => ts.isFunctionDeclaration(node) && names.has(node.name?.text || ''));
  assert.equal(declarations.length, names.size);
  const code = ts.transpileModule(declarations.map(node => node.getText(ast)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
  }).outputText;
  const outgoing = new Map<number, any>(), storage = new Map<string, string>();
  const history = new Map([[confirmed.eventId, confirmed]]), requests: string[] = [];
  let reply: unknown = {}, failure: unknown;
  const context = {
    state: { me: { id: 1 }, steam: { steamId: account }, activeId: peer, chatPanel: 'thread', ws: null as null },
    chatContext: () => 'original-account-context', outgoingMessages: outgoing,
    sessionStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
    isRecord: (value: unknown) => value !== null && typeof value === 'object',
    asMessages: (items: unknown[]) => items,
    refreshOutgoing() {}, startImageOperationPolling() {},
    updateImageTransfer(transfer: any, stage: string, percent: number, error?: string) { Object.assign(transfer, { stage, percent, error }); },
    jsonBody: (body: unknown) => ({ body }), errorMessage: (error: any) => error.message,
    crypto: { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xaa) },
    receiveHistoryMessage: (item: typeof confirmed) => { history.set(item.eventId, item); },
    document: { visibilityState: 'visible' }, WebSocket: { OPEN: 1 },
    imageOperationRequests: new Set(), networkDeadlineMs: 1000, AbortController, setTimeout, clearTimeout, URL,
    api: async (path: string) => { requests.push(path); if (failure) throw failure; return reply; },
    __test: undefined as any
  };
  runInNewContext(`${code}\nglobalThis.__test = {applyImageOperation, queryImageOperation, saveImageOperationMetadata,
    uploadImageOperation, activateImageOperation};`, context);
  const entry: any = { localId: 1, context: 'original-account-context', state: 'unknown', operationMissing: true,
    item: { id: peer, type: 'image', echo: true, message: '[图片]' },
    operation: { id, peerId: peer, steamAccountId: account, version: 99, state: 'unknown' } };
  outgoing.set(1, entry);
  const receipt = { id, peerId: peer, steamAccountId: account, version: 1, state: 'sent', recovered: true,
    hasImage: false, retryable: false, item: confirmed };
  return { ...context.__test, entry, receipt, context, outgoing, storage, history, requests,
    respond(value: unknown, error?: unknown) { reply = value; failure = error; } };
}

test('a lower-version success receipt removes the unknown row even when its exact history event is already loaded', () => {
  const h = harness(); h.saveImageOperationMetadata();
  h.applyImageOperation(h.entry, h.receipt);
  assert.equal(h.entry.state, 'sent'); assert.equal(h.outgoing.size, 0); assert.equal(h.history.size, 1);
  assert.equal(h.storage.get(`steam-chat.send-operations.1.${account}`), '[]');
});

test('forced checking re-queries a missing operation and applies the recovered result', async () => {
  const h = harness(); h.respond(h.receipt);
  await h.queryImageOperation(h.entry);
  assert.equal(h.requests.length, 0, 'background polling does not loop over a missing task');
  await h.queryImageOperation(h.entry, true);
  assert.deepEqual(h.requests, [`/api/send-operations/${id}`]); assert.equal(h.outgoing.size, 0);
});

test('the exact BBCode image event is recovered when the Steam echo won canonical history identity', () => {
  const h = harness();
  h.receipt.item = { ...confirmed, type: 'message', message: '[img src=https://images.example.test/exact-upload.png][/img]' };
  h.applyImageOperation(h.entry, h.receipt);
  assert.equal(h.entry.state, 'sent'); assert.equal(h.outgoing.size, 0);
  assert.equal(h.history.get(confirmed.eventId)?.type, 'message');
});

test('an old canonical message containing a complete Steam UGC image URL can be recovered', () => {
  const h = harness();
  h.receipt.item = { ...confirmed, type: 'message', message: `https://images.steamusercontent.com/ugc/123/${'a'.repeat(40)}/` };
  h.applyImageOperation(h.entry, h.receipt);
  assert.equal(h.entry.state, 'sent'); assert.equal(h.outgoing.size, 0);
});

test('recovery does not override account, peer, identity, echo or current context checks', () => {
  for (const change of [
    (value: any) => { value.id = 'b'.repeat(32); },
    (value: any) => { value.peerId = 'another-peer'; },
    (value: any) => { value.steamAccountId = 'another-account'; },
    (value: any) => { value.item = { ...confirmed, id: 'another-peer' }; },
    (value: any) => { value.item = { ...confirmed, steamAccountId: 'another-account' }; },
    (value: any) => { value.item = { ...confirmed, echo: false }; },
    (value: any) => { value.state = 'unknown'; },
    (value: any) => { value.item = undefined; }
  ]) {
    const h = harness(); change(h.receipt); h.applyImageOperation(h.entry, h.receipt);
    assert.equal(h.entry.state, 'unknown'); assert.equal(h.outgoing.size, 1);
  }
  const h = harness(); h.entry.context = 'stale-context'; h.applyImageOperation(h.entry, h.receipt);
  assert.equal(h.entry.state, 'unknown');
});

test('a receipt without an event identity stays confirmed and cannot be downgraded by a late unknown response', () => {
  const h = harness(); h.receipt.item = { ...confirmed, eventId: undefined } as any;
  h.applyImageOperation(h.entry, h.receipt);
  assert.equal(h.entry.state, 'sent'); assert.equal(h.outgoing.size, 1);
  h.applyImageOperation(h.entry, { ...h.receipt, recovered: false, state: 'unknown', version: 100 });
  assert.equal(h.entry.state, 'sent');
});

test('missing query responses cannot downgrade a confirmed row retained without an event identity', async () => {
  for (const status of [404, 410]) {
    const h = harness(); h.receipt.item = { ...confirmed, eventId: undefined } as any;
    h.applyImageOperation(h.entry, h.receipt);
    h.respond(undefined, { status, message: 'Original task collected' });
    await h.queryImageOperation(h.entry, true);
    assert.equal(h.entry.state, 'sent'); assert.equal(h.entry.operation.state, 'sent');
    assert.equal(h.entry.operationMissing, false); assert.equal(h.outgoing.size, 1);
  }
});

test('history evidence alone cannot clear an unknown image; missing or unreadable receipts remain unknown', async () => {
  for (const status of [410, 503, 403]) {
    const h = harness(); h.entry.operationMissing = false;
    h.respond(undefined, { status, message: 'Unavailable' });
    await h.queryImageOperation(h.entry, true);
    assert.equal(h.entry.state, 'unknown'); assert.equal(h.outgoing.size, 1);
    assert.equal(h.entry.operationMissing, status === 410, 'permission and storage failures are not proof of deletion');
  }
});

for (const entryPoint of ['upload', 'start']) test(`late ${entryPoint} upload progress and HTTP failure cannot undo a sent transfer`, async () => {
  const h = harness();
  const transfer = { name: 'photo.png', stage: 'uploading', percent: 0, error: undefined as string | undefined };
  h.entry.transfer = transfer; h.entry.state = 'sending'; h.entry.operation.state = 'prepared';
  let fail!: (error: unknown) => void, progress!: (percent: number) => void;
  h.context.api = (_path: string, _options: unknown, callback: typeof progress) => {
    progress = callback;
    return new Promise((_resolve, reject) => { fail = reject; });
  };
  const pending = entryPoint === 'upload'
    ? h.uploadImageOperation(h.entry, { img: 'image-bytes' }, transfer)
    : h.activateImageOperation(h.entry, { img: 'image-bytes' });
  h.receipt.item = { ...confirmed, eventId: undefined } as any;
  h.applyImageOperation(h.entry, h.receipt);
  assert.equal(transfer.stage, 'sent');
  progress(50); assert.equal(transfer.stage, 'sent', 'late browser progress cannot reopen a completed transfer');
  h.context.api = async () => h.receipt;
  fail({ status: 503, message: 'Original HTTP reply lost' }); await pending;
  assert.equal(h.entry.state, 'sent'); assert.equal(h.entry.operation.state, 'sent');
  assert.equal(transfer.stage, 'sent'); assert.equal(transfer.error, undefined); assert.equal(h.entry.error, undefined);
});
