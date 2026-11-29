import test, { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { sendSteamImage, sendSteamImageAttempt, ImageUploadPhase } from '../src/server/image-upload';
const SteamCommunity = require('steamcommunity');
const { createChatService } = require('../src/server/chat-service');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const peer = '76561198000000001';
const image = 'https://images.steamusercontent.com/ugc/123/0123456789ABCDEF0123456789ABCDEF01234567/';
type Complete = (error: unknown, response?: unknown, body?: unknown) => void;

function fixture(onRequest: (phase: ImageUploadPhase, complete: Complete) => boolean = () => false) {
  const community = new SteamCommunity();
  const calls: string[] = [], waits: number[] = [], logs: string[] = [];
  const diagnostics: unknown[] = [];
  let authorizations = 0;
  community.getSessionID = () => 'PRIVATE_SESSION';
  // Exercise the installed SDK's real HTTP/error-processing methods. Nothing
  // reaches Steam; only its lowest-level request transport is replaced.
  community.request = (options: { uri: string; method: string }, complete: Complete) => {
    const phase = options.uri.includes('beginfileupload') ? 'begin' : options.uri.includes('commitfileupload') ? 'commit' : 'upload';
    calls.push(phase);
    if (onRequest(phase, complete)) return;
    const body = phase === 'begin' ? { success: 1, hmac: 'PRIVATE_HMAC', timestamp: 1,
      result: { ugcid: '1', url_host: 'upload.invalid', url_path: '/PRIVATE_UPLOAD_URL', use_https: true,
        request_headers: [{ name: 'Authorization', value: 'PRIVATE_HEADER' }] } }
      : phase === 'commit' ? { success: 1, result: { success: 1, details: { url: image } } } : '';
    complete(null, { statusCode: 200, headers: {} }, body);
  };
  const send = (receiver: typeof community) => new Promise((resolve, reject) => {
    community.sendImageToUser.call(receiver, peer, png, {}, (error: unknown, result: unknown) => error ? reject(error) : resolve(result));
  });
  const options = { authorize() { authorizations++; }, logger: { warn(message: string, info?: unknown) { logs.push(message); diagnostics.push(info); } },
    async wait(ms: number) { waits.push(ms); } };
  return { community, calls, waits, logs, diagnostics, send, options, authorizations: () => authorizations };
}

function httpFailure(complete: Complete, statusCode = 500) {
  complete(null, { statusCode, headers: { 'x-private': 'PRIVATE_HEADER' } }, {
    error: 'PRIVATE_BODY', sessionid: 'PRIVATE_SESSION', hmac: 'PRIVATE_HMAC', url: 'https://upload.invalid/PRIVATE_UPLOAD_URL'
  });
}

async function until(check: () => boolean | Promise<boolean>) {
  for (let n = 0; n < 300; n++) { if (await check()) return; await delay(10); }
  assert.fail('Timed out waiting for image operation');
}

async function operationFixture(t: TestContext, f: ReturnType<typeof fixture>) {
  const { createAuthStore } = require('../src/auth/store');
  const { createSessionManager } = require('../src/auth/session');
  const dir = await mkdtemp(join(tmpdir(), 'image-upload-diagnostics-'));
  const auth = createAuthStore({ dbPath: join(dir, 'auth.sqlite') });
  const user = auth.createInitialAdmin({ username: 'admin', password: 'password123' });
  const account = '76561198000000002';
  auth.upsertSteamAccount({ steamId: account, setActive: true });
  const sessions = createSessionManager({ store: auth });
  const cookie = sessions.createSetCookie(user).split(';')[0];
  const saved: unknown[] = [];
  let onMessage: (item: object) => void;
  let fetches = 0;
  const service = createChatService({ authStore: auth, sessionManager: sessions, steamCommunity: f.community,
    imageEmoteDir: join(dir, 'emotes'), sendReceiptDir: join(dir, 'receipts'), logger: f.options.logger,
    steamLoginService: { getStatus: () => ({ status: 'online', steamId: account }), ensureOnline() {} },
    sendOperationOptions: { tickMs: 2, windowMs: 2000, maxAttempts: 2, delaysMs: [5], random: () => 0.5 },
    historyStorage: { canSend: () => true, append(item: unknown) { saved.push(item); return item; },
      onMessage: (listener: typeof onMessage) => { onMessage = listener; return () => {}; },
      onStatus: () => () => {}, onDurable: () => () => {} },
    fetchImpl: async () => { fetches++; return new Response('', { status: 404 }); } });
  t.after(async () => { await service.stop(); auth.close(); await rm(dir, { recursive: true, force: true }); });
  service.server.listen(0, '127.0.0.1'); await once(service.server, 'listening');
  const base = `http://127.0.0.1:${service.server.address().port}`;
  const request = (path: string, body?: unknown) => fetch(base + path, { headers: { Cookie: cookie },
    ...(body !== undefined ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  const status = async (id: string) => (await request(`/api/send-operations/${id}`)).json();
  const start = () => request('/api/send-operations/upload', {
    operationId: 'a'.repeat(32), kind: 'image', id: peer, steamAccountId: account, img: png.toString('base64')
  });
  const echo = () => onMessage({ id: peer, steamAccountId: account, echo: true, type: 'message',
    message: `[img src=${image} thumbnail_src=${image}?imw=512][/img]`, date: new Date().toISOString(), ordinal: 0 });
  return { request, status, start, saved, echo, dir, fetches: () => fetches };
}

function timeout(complete: Complete, phase: ImageUploadPhase) {
  if (phase === 'upload') {
    complete(null, { statusCode: 200, headers: {} }, '<h1>Sorry!</h1><h3>A server error occurred. (16)</h3>');
  } else complete(null, { statusCode: phase === 'begin' ? 500 : 200, headers: {} }, { success: 16, message: 'A server error occurred. (16)' });
}

for (const phase of ['begin', 'upload'] as const) {
  test(`installed SDK ${phase} Timeout/16 safely retries with exponential delays before the only commit`, async () => {
    let failures = 0;
    const f = fixture((step, complete) => {
      if (step !== phase || failures >= 2) return false;
      failures++; timeout(complete, step); return true;
    });
    const originalPost = f.community.httpRequestPost, originalHttp = f.community.httpRequest;
    assert.equal(await sendSteamImage(f.community, f.send, f.options), image);
    assert.deepEqual(f.waits, [1000, 2000]); assert.equal(f.authorizations(), 3);
    assert.equal(f.calls.filter(step => step === 'commit').length, 1);
    assert.equal(f.community.httpRequestPost, originalPost); assert.equal(f.community.httpRequest, originalHttp);
    assert.equal(f.logs.length, 2); assert.ok(f.logs.every(line => line.includes('"eresult":16') && line.includes('"uncertain":false')));
    assert.doesNotMatch(f.logs.join('\n'), /PRIVATE_|76561198000000001|file_sha|sessionid/);
  });

  test(`installed SDK exhausted ${phase} Timeout/16 is confirmed unsent and bounded at three attempts`, async () => {
    const f = fixture((step, complete) => { if (step !== phase) return false; timeout(complete, step); return true; });
    await assert.rejects(sendSteamImage(f.community, f.send, f.options), (error: any) => {
      assert.equal(error.imageUploadPhase, phase); assert.equal(error.uncertain, false); assert.equal(error.eresult, 16);
      assert.match(error.message, /已自动重试 2 次/); return true;
    });
    assert.deepEqual(f.waits, [1000, 2000]); assert.equal(f.calls.includes('commit'), false); assert.equal(f.authorizations(), 3);
  });
}

test('installed SDK commit timeout is unknown and never replays begin, PUT or commit', async () => {
  const f = fixture((phase, complete) => { if (phase !== 'commit') return false; timeout(complete, phase); return true; });
  await assert.rejects(sendSteamImage(f.community, f.send, f.options), (error: any) => {
    assert.equal(error.uncertain, true); assert.equal(error.imageUploadPhase, 'commit'); assert.equal(error.eresult, 16);
    assert.match(error.message, /提交图片超时/); return true;
  });
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']); assert.deepEqual(f.waits, []);
});

test('transport timeout retries before commit, while an opaque custom sender fails closed', async () => {
  let failures = 0;
  const f = fixture((phase, complete) => {
    if (phase !== 'upload' || failures++) return false;
    complete(Object.assign(new Error('socket timeout'), { code: 'ETIMEDOUT' })); return true;
  });
  assert.equal(await sendSteamImage(f.community, f.send, f.options), image); assert.deepEqual(f.waits, [1000]);
  let sends = 0;
  const custom = { sendImageToUser() {} };
  await assert.rejects(sendSteamImage(custom, async () => { sends++; throw new Error('A server error occurred. (16)'); }, f.options),
    (error: any) => error.uncertain === true && error.imageUploadPhase === 'unknown');
  assert.equal(sends, 1); assert.deepEqual(f.waits, [1000]);
});

test('permission/online/account checks run again after the delay and can stop the next attempt', async () => {
  const f = fixture((phase, complete) => { timeout(complete, phase); return true; });
  let allowed = true;
  await assert.rejects(sendSteamImage(f.community, f.send, { ...f.options,
    authorize() { if (!allowed) throw Object.assign(new Error('Account changed'), { statusCode: 409 }); },
    async wait() { allowed = false; }
  }), (error: any) => error.statusCode === 409);
  assert.deepEqual(f.calls, ['begin']);
});

test('concurrent installed SDK uploads keep independent phases without mutating shared methods', async () => {
  let heldCommit: Complete | undefined, begins = 0;
  const f = fixture((phase, complete) => {
    if (phase === 'begin' && ++begins === 2) { timeout(heldCommit!, 'commit'); heldCommit = undefined; }
    if (phase === 'commit' && begins === 1) { heldCommit = complete; return true; }
    return false;
  });
  const first = sendSteamImage(f.community, f.send, f.options);
  const rejected = assert.rejects(first, (error: any) => error.imageUploadPhase === 'commit' && error.uncertain === true);
  assert.ok(heldCommit);
  const second = sendSteamImage(f.community, f.send, f.options);
  await rejected; assert.equal(await second, image); assert.deepEqual(f.waits, []);
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit', 'begin', 'upload', 'commit']);
});

for (const phase of ['begin', 'commit'] as const) {
  test(`HTTP image ${phase} error preserves certainty and does not persist a successful message`, async t => {
    const f = fixture((step, complete) => {
      if (step !== phase) return false;
      complete(null, { statusCode: 200, headers: {} }, { success: phase === 'begin' ? 9 : 16 }); return true;
    });
    let saved = 0;
    const service = createChatService({ steamCommunity: f.community, historyStorage: {
      canSend: () => true, append() { saved++; }, onMessage: () => () => {}, onStatus: () => () => {}, onDurable: () => () => {}
    }, steamLoginService: { getStatus: () => ({ status: 'online', steamId: '76561198000000002' }) }, logger: f.options.logger });
    t.after(() => service.stop()); service.server.listen(0, '127.0.0.1'); await once(service.server, 'listening');
    const response = await fetch(`http://127.0.0.1:${service.server.address().port}/image`, {
      method: 'POST', body: JSON.stringify({ id: peer, img: png.toString('base64') })
    });
    assert.equal(response.status, 502);
    const body = await response.json(); assert.equal(body.imageUploadPhase, phase); assert.equal(body.uncertain, phase === 'commit');
    assert.equal(saved, 0); assert.equal(f.calls.filter(step => step === 'begin').length, 1);
  });
}

test('commit login rejection must not refresh and replay a possibly delivered upload', async t => {
  const f = fixture((phase, complete) => { if (phase !== 'commit') return false;
    complete(null, { statusCode: 200, headers: {} }, { success: 21 }); return true; });
  let refreshed = 0;
  const service = createChatService({ steamCommunity: f.community, refreshWebSession() { refreshed++; }, logger: f.options.logger });
  t.after(() => service.stop());
  await assert.rejects(service.sendImageMessage(peer, { img: png.toString('base64') }), (error: any) => error.uncertain === true);
  assert.equal(refreshed, 0); assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

test('installed SDK commit HTTP 500 reports Steam submission uncertainty with a numeric upstream status', async () => {
  const f = fixture((phase, complete) => { if (phase !== 'commit') return false; httpFailure(complete); return true; });
  await assert.rejects(sendSteamImageAttempt(f.community, f.send), (error: any) => {
    assert.equal(error.message, 'Steam 提交图片返回 HTTP 500，发送结果未确认，请先检查聊天记录。');
    assert.equal(error.imageUploadPhase, 'commit'); assert.equal(error.uncertain, true); assert.equal(error.retryable, false);
    assert.equal(error.upstreamStatus, 500); assert.equal(error.statusCode, 502);
    assert.doesNotMatch(JSON.stringify(error), /PRIVATE_|upload.invalid|sessionid|hmac/); return true;
  });
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']);
});

for (const phase of ['begin', 'upload'] as const) {
  test(`installed SDK ${phase} HTTP 503 remains a safely retryable precommit failure`, async () => {
    const f = fixture((step, complete) => { if (step !== phase) return false; httpFailure(complete, 503); return true; });
    await assert.rejects(sendSteamImageAttempt(f.community, f.send), (error: any) => {
      assert.equal(error.message, `Steam ${phase === 'begin' ? '准备图片上传' : '上传图片'}返回 HTTP 503，尚未发送，请稍后重试。`);
      assert.equal(error.imageUploadPhase, phase); assert.equal(error.uncertain, false); assert.equal(error.retryable, true);
      assert.equal(error.upstreamStatus, 503); return true;
    });
    assert.equal(f.calls.includes('commit'), false);
  });

  test(`legacy installed SDK ${phase} HTTP 502 preserves bounded automatic retries`, async () => {
    let failures = 0;
    const f = fixture((step, complete) => {
      if (step !== phase || failures++ >= 2) return false;
      httpFailure(complete, 502); return true;
    });
    assert.equal(await sendSteamImage(f.community, f.send, f.options), image);
    assert.deepEqual(f.waits, [1000, 2000]); assert.equal(f.calls.filter(step => step === 'commit').length, 1);
    assert.ok(f.logs.every(line => line.includes('"httpStatus":502') && line.includes('"retry":true')));
    assert.doesNotMatch(JSON.stringify([f.logs, f.diagnostics]), /PRIVATE_|upload.invalid|sessionid|hmac|76561198000000001/);
  });

  test(`image task ${phase} HTTP 503 exhausts safe retries and logs only allowlisted diagnostics`, async t => {
    const f = fixture((step, complete) => { if (step !== phase) return false; httpFailure(complete, 503); return true; });
    const api = await operationFixture(t, f);
    const response = await api.start(); assert.equal(response.status, 202);
    const op = await response.json(); await until(async () => (await api.status(op.id)).state === 'failed');
    const view = await api.status(op.id);
    assert.equal(view.phase, phase); assert.equal(view.retryable, true); assert.equal(view.attempts, 2);
    assert.match(view.error, /HTTP 503，尚未发送，请稍后重试。/);
    assert.equal(f.calls.filter(step => step === phase).length, 2); assert.equal(f.calls.includes('commit'), false);
    assert.equal(api.saved.length, 0);
    assert.equal(f.logs.length, 2);
    for (let index = 0; index < f.logs.length; index++) {
      const info = { operationId: op.id, attempt: index + 1, totalAttempts: index + 1,
        phase, uncertain: false, upstreamStatus: 503 };
      assert.deepEqual(f.diagnostics[index], { ...info, eresult: undefined });
      assert.equal(f.logs[index], `Steam image operation attempt failed ${JSON.stringify(info)}`);
    }
    assert.doesNotMatch(JSON.stringify([f.logs, f.diagnostics]), /PRIVATE_|upload.invalid|sessionid|hmac|76561198000000001/);
  });
}

test('commit HTTP 500 stays unknown after an image echo, with no success archive or automatic/manual replay', async t => {
  let commit: Complete | undefined;
  const f = fixture((phase, complete) => { if (phase !== 'commit') return false; commit = complete; return true; });
  const api = await operationFixture(t, f);
  const response = await api.start(); assert.equal(response.status, 202);
  const op = await response.json(); await until(() => Boolean(commit));
  api.echo();
  assert.equal((await api.status(op.id)).state, 'sending', 'An echo cannot confirm a pending commit');
  httpFailure(commit!);
  await until(async () => (await api.status(op.id)).state === 'unknown');
  const view = await api.status(op.id);
  assert.equal(view.error, 'Steam 提交图片返回 HTTP 500，发送结果未确认，请先检查聊天记录。');
  assert.equal(view.phase, 'commit'); assert.equal(view.retryable, false); assert.equal(view.item, undefined);
  assert.equal((await api.request(`/api/send-operations/${op.id}/retry`, { expectedVersion: view.version })).status, 409);
  assert.equal((await api.start()).status, 202, 'Duplicate activation must only return the existing unknown task');
  await delay(30);
  assert.equal((await api.status(op.id)).state, 'unknown');
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']); assert.equal(api.saved.length, 0);
  await assert.rejects(stat(join(api.dir, 'receipts')), { code: 'ENOENT' });
  assert.equal(api.fetches(), 0, 'Resource GETs cannot establish delivery');
  const info = { operationId: op.id, attempt: 1, totalAttempts: 1, phase: 'commit', uncertain: true, upstreamStatus: 500 };
  assert.deepEqual(f.diagnostics, [{ ...info, eresult: undefined }]);
  assert.deepEqual(f.logs, [`Steam image operation attempt failed ${JSON.stringify(info)}`]);
  assert.doesNotMatch(JSON.stringify([f.logs, f.diagnostics]), /PRIVATE_|upload.invalid|sessionid|hmac|76561198000000001/);
});

test('legacy /image commit HTTP 500 exposes a constrained upstream status without persisting success', async t => {
  const f = fixture((phase, complete) => { if (phase !== 'commit') return false; httpFailure(complete); return true; });
  let saved = 0;
  const service = createChatService({ steamCommunity: f.community, logger: f.options.logger,
    steamLoginService: { getStatus: () => ({ status: 'online', steamId: '76561198000000002' }) },
    historyStorage: { canSend: () => true, append() { saved++; },
      onMessage: () => () => {}, onStatus: () => () => {}, onDurable: () => () => {} } });
  t.after(() => service.stop()); service.server.listen(0, '127.0.0.1'); await once(service.server, 'listening');
  const response = await fetch(`http://127.0.0.1:${service.server.address().port}/image`, {
    method: 'POST', body: JSON.stringify({ id: peer, img: png.toString('base64') })
  });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'Steam 提交图片返回 HTTP 500，发送结果未确认，请先检查聊天记录。',
    uncertain: true, upstreamStatus: 500, imageUploadPhase: 'commit' });
  assert.deepEqual(f.calls, ['begin', 'upload', 'commit']); assert.equal(saved, 0);
  assert.doesNotMatch(JSON.stringify([f.logs, f.diagnostics]), /PRIVATE_|upload.invalid|sessionid|hmac/);
});

test('opaque custom HTTP errors cannot supply a known phase or upstream HTTP status', async () => {
  const community = { sendImageToUser() {} };
  let sends = 0;
  const send = async () => { sends++; throw Object.assign(new Error('HTTP error 500'), {
    upstreamStatus: 500, httpStatus: 500, imageUploadPhase: 'commit', body: 'PRIVATE_BODY', url: 'PRIVATE_UPLOAD_URL'
  }); };
  for (const run of [() => sendSteamImageAttempt(community, send),
    () => sendSteamImage(community, send, { authorize() {}, logger: { warn() {} } })]) {
    await assert.rejects(run(), (error: any) => {
      assert.equal(error.message, 'HTTP error 500'); assert.equal(error.imageUploadPhase, 'unknown');
      assert.equal(error.uncertain, true); assert.equal(error.upstreamStatus, undefined);
      assert.notEqual(error.retryable, true); return true;
    });
  }
  assert.equal(sends, 2);
});

test('tracked upstream status accepts only integer HTTP status numbers', async () => {
  for (const statusCode of ['500', 500.5, NaN, Infinity, 99, 600, undefined]) {
    const f = fixture((_phase, complete) => {
      complete(new Error('HTTP error 500'), { statusCode, headers: {} }, {}); return true;
    });
    await assert.rejects(sendSteamImageAttempt(f.community, f.send), (error: any) => {
      assert.equal(error.upstreamStatus, undefined); assert.equal(error.message, 'HTTP error 500'); return true;
    });
  }
});

for (const eresult of [16, 84]) {
  test(`attempt HTTP 500 preserves the existing EResult ${eresult} wording and classification`, async () => {
    const f = fixture((_phase, complete) => {
      complete(null, { statusCode: 500, headers: {} }, { success: eresult }); return true;
    });
    await assert.rejects(sendSteamImageAttempt(f.community, f.send), (error: any) => {
      assert.equal(error.message, eresult === 16 ? 'Steam 处理图片超时（Timeout/16）。' : 'Steam 发送频率受限，请等待冷却后重试。');
      assert.equal(error.upstreamStatus, 500); assert.equal(error.eresult, eresult);
      assert.equal(error.uncertain, false); assert.equal(error.retryable, true); return true;
    });
  });
}
