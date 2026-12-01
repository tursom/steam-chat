import type { HistoryItem } from '../types';
import type { SendOwner } from './send-operations';
import { TextSendStore, TextSendInput, TextSendIntent, assertTextSendBinding, enrichTextSendItem, textSendItem, validateTextSendInput } from './text-send-store';

export type { SendOwner } from './send-operations';
export type TextSendOperationView = {
  id: string; kind: 'text'; peerId: string; steamAccountId: string; originalText: string;
  state: 'queued' | 'sending' | 'sent' | 'failed' | 'unknown'; version: number; createdAt: number; retryable: boolean;
  item?: HistoryItem; error?: string; previousOperationId?: string; replacementId?: string; recovered?: boolean;
  code?: string; retryAt?: number; retryAfterMs?: number; serverNow?: number;
};
export type TextSendOperationOptions = {
  store: TextSendStore;
  send: (input: { id: string; owner: SendOwner; peerId: string; originalText: string; authorize: () => void;
    confirmed: (item: HistoryItem) => void }) => Promise<HistoryItem>;
  onChange?: (owner: SendOwner, view: TextSendOperationView) => void;
  onError?: (error: unknown, operationId: string) => void;
  cooldownUntil?: (account: string) => number;
  tickMs?: number; windowMs?: number; resultMs?: number; maxTasks?: number; maxUserTasks?: number;
};
type Operation = {
  view: TextSendOperationView; owner: SendOwner; authorize: () => void;
  running: boolean; notSent: boolean; pinned: boolean; deadline: number; expiresAt: number;
};
const fault = (message: string, statusCode = 409) => Object.assign(new Error(message), { statusCode });
const active = (op: Operation) => op.running || op.view.state === 'queued' || op.view.state === 'sending';

export class TextSendOperations {
  private operations = new Map<string, Operation>();
  private tasks = new Set<Promise<void>>();
  private timer: ReturnType<typeof setInterval>;
  private scheduled = false;
  private closed = false;
  private closing?: Promise<void>;
  constructor(private options: TextSendOperationOptions) {
    for (const key of ['tickMs', 'windowMs', 'resultMs', 'maxTasks', 'maxUserTasks'] as const) {
      const value = options[key];
      if (value !== undefined && (!Number.isSafeInteger(value) || value < (key === 'resultMs' ? 0 : 1))) throw fault(`Invalid ${key}`, 400);
    }
    options.store.claimExecutor(this);
    this.timer = setInterval(() => this.pump(), options.tickMs ?? 100);
    this.timer.unref?.();
  }
  private report(error: unknown, id: string) {
    try { this.options.onError?.(error, id); } catch { /* Diagnostics cannot alter send evidence. */ }
  }
  private view(op: Operation): TextSendOperationView {
    const result = { ...op.view, ...(op.view.item ? { item: { ...op.view.item } } : {}) };
    if (result.state === 'failed' && result.code === 'steam_rate_limited') {
      const shared = this.options.cooldownUntil?.(op.owner.account) ?? 0;
      if (!Number.isSafeInteger(shared) || shared < 0) throw fault('Invalid shared text cooldown', 503);
      result.retryAt = Math.max(result.retryAt ?? 0, shared);
      result.serverNow = Date.now();
      // This is a projection, not a new rate event or a new CAS version. Old
      // relative delays must not restart the cooldown on every GET/WS receipt.
      result.retryAfterMs = Math.max(0, result.retryAt - result.serverNow);
    }
    return result;
  }
  private checkRetryCooldown(op: Operation) {
    const current = this.view(op);
    if ((current.retryAt ?? 0) <= Date.now()) return;
    if (current.code === 'steam_rate_limited') throw Object.assign(fault('Steam 发送频率受限，请等待冷却结束。', 429), {
      code: current.code, uncertain: false, retryAt: current.retryAt,
      retryAfterMs: current.retryAfterMs, serverNow: current.serverNow
    });
    throw fault('Text send rate limit has not expired', 429);
  }
  private publish(op: Operation, changed = true) {
    if (changed) op.view.version++;
    try { this.options.onChange?.({ ...op.owner }, this.view(op)); } catch (error) { this.report(error, op.view.id); }
  }
  private checkOwner(op: Operation, owner: SendOwner) {
    if (op.owner.userId !== owner.userId || op.owner.sessionId !== owner.sessionId || op.owner.account !== owner.account) {
      throw fault('Text send owner mismatch', 403);
    }
  }
  private recovered(intent: TextSendIntent): TextSendOperationView {
    return { id: intent.id, kind: 'text', peerId: intent.peerId, steamAccountId: intent.owner.account,
      originalText: intent.originalText, state: intent.item ? 'sent' : 'unknown', version: 1, createdAt: intent.createdAt,
      retryable: false, recovered: true, previousOperationId: intent.previousOperationId, replacementId: intent.replacementId,
      ...(intent.item ? { item: { ...intent.item } } : {}) };
  }
  private cleanup() {
    const now = Date.now();
    for (const [id, op] of this.operations) {
      if (!active(op) && !op.pinned && op.expiresAt <= now) this.operations.delete(id);
    }
  }
  private capacity(owner: SendOwner, adding: boolean) {
    if (this.closed) throw Object.assign(fault('Text send service is stopping', 503), { uncertain: false });
    this.cleanup();
    if (adding && this.operations.size >= (this.options.maxTasks ?? 1000)
      || [...this.operations.values()].filter(op => op.owner.userId === owner.userId && active(op)).length >= (this.options.maxUserTasks ?? 10)) {
      throw Object.assign(fault('Text send capacity exceeded', 429), { uncertain: false });
    }
  }
  submit(owner: SendOwner, input: TextSendInput, authorize: () => void): TextSendOperationView {
    owner = { ...owner }; input = { ...input };
    validateTextSendInput(owner, input);
    const known = this.operations.get(input.operationId);
    if (known?.view.state === 'sent') {
      this.checkOwner(known, owner);
      if (known.view.peerId !== input.peerId || known.view.originalText !== input.msg || known.view.previousOperationId !== input.previousOperationId) {
        throw fault('Text send binding conflict');
      }
      return this.view(known);
    }
    const existing = this.options.store.get(owner, input.operationId);
    if (existing) { assertTextSendBinding(existing, input); return this.get(input.operationId, owner); }
    // Nothing below this point can resurrect an existing intent as executable work.
    if (input.previousOperationId) {
      const previous = this.get(input.previousOperationId, owner);
      if (previous.peerId !== input.peerId || previous.originalText !== input.msg) throw fault('Text send replacement binding conflict');
      if (previous.replacementId) throw Object.assign(fault('Text send already has a replacement'), { replacementId: previous.replacementId });
      if (previous.state !== 'unknown') throw fault('Only an unknown text send can be replaced');
    }
    this.capacity(owner, true);
    try { authorize(); }
    catch (error) { throw Object.assign(error instanceof Error ? error : new Error('Text send admission rejected'), { uncertain: false }); }
    // Callers own their request objects. Capture the exact validated binding before yielding.
    const savedOwner = Object.freeze({ ...owner });
    const registered = this.options.store.register(savedOwner, { ...input });
    if (!registered.created) return this.get(registered.intent.id, savedOwner);
    const op: Operation = { view: { ...this.recovered(registered.intent), state: 'queued', recovered: undefined },
      owner: savedOwner, authorize, running: false, notSent: false, pinned: false,
      deadline: Date.now() + (this.options.windowMs ?? 30000), expiresAt: Infinity };
    this.operations.set(op.view.id, op);
    if (input.previousOperationId) {
      const previous = this.operations.get(input.previousOperationId);
      if (previous) { previous.view.replacementId = op.view.id; this.publish(previous); }
    }
    const result = this.view(op);
    this.publish(op, false); this.schedule();
    return result;
  }
  get(id: string, owner: SendOwner): TextSendOperationView {
    this.cleanup();
    const op = this.operations.get(id);
    if (op) {
      this.checkOwner(op, owner);
      // In-memory Ack evidence survives any subsequent ledger read/write outage.
      if (op.view.state === 'sent') return this.view(op);
    }
    const intent = this.options.store.get(owner, id);
    // Preserve a successful ledger miss for the GET adapter. Shared lookups
    // (including missing replacement parents) do not themselves grant replay.
    if (!intent) throw Object.assign(fault('Text send operation is not registered', 410), {
      code: 'text_operation_not_registered'
    });
    if (!op) return this.recovered(intent);
    op.view.replacementId = intent.replacementId;
    if (intent.item) this.confirm(op, { ...intent.item });
    return this.view(op);
  }
  retry(id: string, owner: SendOwner, expectedVersion: number, authorize: () => void): TextSendOperationView {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw fault('Invalid expectedVersion', 400);
    const current = this.get(id, owner);
    const op = this.operations.get(id);
    if (!op || current.version !== expectedVersion || current.state !== 'failed' || !current.retryable || !op.notSent || op.running) {
      throw fault('Text send retry version/state conflict');
    }
    this.checkRetryCooldown(op);
    this.capacity(owner, false); authorize();
    // Authorization may run application code. Re-read the account deadline at
    // the synchronous claim barrier; the SDK boundary checks it again later.
    this.checkRetryCooldown(op);
    // Claim the current version synchronously, before any SDK work can run.
    op.authorize = authorize; op.notSent = false;
    op.view.state = 'queued'; op.view.retryable = false;
    delete op.view.error; delete op.view.code; delete op.view.retryAt; delete op.view.retryAfterMs;
    op.deadline = Date.now() + (this.options.windowMs ?? 30000); op.expiresAt = Infinity;
    this.publish(op); this.schedule();
    return this.view(op);
  }
  private schedule() {
    if (this.scheduled || this.closed) return;
    this.scheduled = true;
    setImmediate(() => { this.scheduled = false; this.pump(); });
  }
  private unknown(op: Operation, message: string) {
    op.view.state = 'unknown'; op.view.retryable = false; op.view.error = message; op.notSent = false;
    op.expiresAt = Date.now() + (this.options.resultMs ?? 3600000); this.publish(op);
  }
  private pump() {
    if (this.closed) return;
    this.cleanup();
    const now = Date.now();
    for (const op of this.operations.values()) {
      if (op.view.state === 'queued' && !op.running && now >= op.deadline) {
        this.reject(op, Object.assign(new Error('排队等待已超时，任务尚未调用发送接口，可手动重试。'), { retryable: true, code: 'text_queue_timeout' }), true);
      } else if (op.view.state === 'sending' && now >= op.deadline) {
        this.unknown(op, '发送结果未确认，请检查聊天记录。');
      }
    }
    for (const op of this.operations.values()) {
      if (this.closed) break;
      if (op.view.state !== 'queued' || op.running) continue;
      if ([...this.operations.values()].filter(other => other.running && other.owner.account === op.owner.account).length >= 2) continue;
      op.running = true; op.view.state = 'sending';
      // Register the task before callbacks or SDK code can reenter close().
      const task = Promise.resolve().then(() => this.execute(op)).catch(error => this.report(error, op.view.id)).finally(() => {
        op.running = false; this.tasks.delete(task); this.schedule();
      });
      this.tasks.add(task); this.publish(op);
    }
  }
  private reject(op: Operation, error: unknown, definitelyNotSent = false) {
    if (op.view.state === 'sent') { this.report(error, op.view.id); return; }
    if (op.view.state === 'unknown') return;
    const detail = error && typeof error === 'object' ? error as Record<string, unknown> : {};
    const message = error instanceof Error ? error.message : '文字发送失败。';
    const explicit = definitelyNotSent || detail.uncertain === false;
    const permanent = [400, 401, 403, 413].includes(Number(detail.statusCode));
    op.view.state = explicit ? 'failed' : 'unknown'; op.notSent = explicit;
    op.view.retryable = explicit && !permanent && (Number(detail.statusCode) === 429 || detail.retryable !== false);
    op.view.error = message;
    if (typeof detail.code === 'string') op.view.code = detail.code.slice(0, 128);
    for (const key of ['retryAt', 'retryAfterMs'] as const) {
      if (Number.isSafeInteger(detail[key]) && Number(detail[key]) >= 0) op.view[key] = Number(detail[key]);
    }
    if (op.view.code === 'steam_rate_limited' && op.view.retryAt === undefined) {
      op.view.retryAt = Date.now() + (op.view.retryAfterMs ?? 30000);
    }
    op.expiresAt = Date.now() + (this.options.resultMs ?? 3600000); this.publish(op);
  }
  private confirm(op: Operation, input: HistoryItem) {
    const item = enrichTextSendItem(op.view.item, textSendItem({ peerId: op.view.peerId,
      owner: { userId: op.owner.userId, sessionHash: '', account: op.owner.account } }, input));
    op.view.item = item; op.view.state = 'sent'; op.view.retryable = false; op.notSent = false; op.pinned = true;
    delete op.view.error; delete op.view.code; delete op.view.retryAt; delete op.view.retryAfterMs;
    op.expiresAt = Date.now() + (this.options.resultMs ?? 3600000);
    try { this.options.store.success(op.owner, op.view.id, item); op.pinned = false; }
    catch (error) { this.report(error, op.view.id); }
    this.publish(op);
  }
  private async execute(op: Operation) {
    if (this.closed) {
      this.reject(op, Object.assign(new Error('服务停止，任务尚未调用发送接口。'), { retryable: false, code: 'not_sent' }), true);
      return;
    }
    if (op.view.state !== 'sending') return;
    if (Date.now() >= op.deadline) { this.unknown(op, '发送结果未确认，请检查聊天记录。'); return; }
    try { op.authorize(); } catch (error) { this.reject(op, error, true); return; }
    if (this.closed) {
      this.reject(op, Object.assign(new Error('服务停止，任务尚未调用发送接口。'), { retryable: false, code: 'not_sent' }), true);
      return;
    }
    if (Date.now() >= op.deadline) { this.unknown(op, '发送结果未确认，请检查聊天记录。'); return; }
    let result: HistoryItem;
    try {
      result = await this.options.send({ id: op.view.id, owner: { ...op.owner }, peerId: op.view.peerId,
        originalText: op.view.originalText, authorize: () => {
          try { op.authorize(); }
          catch (error) { throw Object.assign(error instanceof Error ? error : new Error(String(error)), { uncertain: false }); }
        }, confirmed: item => {
          try { this.confirm(op, item); }
          catch (error) {
            this.report(error, op.view.id);
            throw Object.assign(new Error('Invalid text send acknowledgement'), { uncertain: true });
          }
        } });
    } catch (error) { this.reject(op, error); return; }
    try { this.confirm(op, result); }
    catch (error) {
      this.report(error, op.view.id);
      if (!op.view.item) this.unknown(op, '发送确认数据无效，请检查聊天记录。');
    }
  }
  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closed = true; clearInterval(this.timer);
    for (const op of this.operations.values()) {
      if (!op.running && op.view.state === 'queued') this.reject(op,
        Object.assign(new Error('服务停止，任务尚未调用发送接口。'), { retryable: false, code: 'not_sent' }), true);
    }
    this.closing = (async () => {
      try { await Promise.all([...this.tasks]); }
      finally { this.options.store.close(); }
    })();
    return this.closing;
  }
}
