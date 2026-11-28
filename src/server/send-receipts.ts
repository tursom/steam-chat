import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { HistoryItem } from '../types';
import { imageEchoIdentity } from '../storage/history-message';
import type { SendOperationView, SendOwner } from './send-operations';

const MAX_BYTES = 64 * 1024;
const ID = /^[a-f0-9]{32}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const fault = (message: string, statusCode: number) => Object.assign(new Error(message), { statusCode });
const code = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
type ReceiptOwner = { userId: number; sessionHash: string; account: string };
type Receipt = { version: 1; owner: ReceiptOwner; operation: SendOperationView; digest: string };

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid send receipt');
}
function object(value: unknown): asserts value is Record<string, any> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value));
}
function text(value: unknown, max: number, nonempty = false): asserts value is string {
  check(typeof value === 'string' && value.length <= max && (!nonempty || value.trim().length > 0));
}
function integer(value: unknown, min = 0): asserts value is number {
  check(Number.isSafeInteger(value) && (value as number) >= min);
}
function steamId(value: unknown): asserts value is string {
  check(typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= 0xffffffffffffffffn);
}
function keys(value: Record<string, any>, allowed: readonly string[]) {
  check(Object.keys(value).every(key => allowed.includes(key)));
}
function receiptOwner(owner: SendOwner): ReceiptOwner {
  object(owner); integer(owner.userId, 1); text(owner.sessionId, 8192, true); steamId(owner.account);
  return { userId: owner.userId, sessionHash: hash(owner.sessionId), account: owner.account };
}

// Deliberately project fields, including the nested item. Never serialize a raw
// operation, error, session, persistence diagnostic or caller-supplied property.
const viewKeys = ['id', 'peerId', 'name', 'steamAccountId', 'state', 'version', 'phase', 'attempts',
  'totalAttempts', 'maxAttempts', 'nextRetryAt', 'deadline', 'createdAt', 'expiresAt', 'retryable',
  'hasImage', 'cooldownUntil', 'previousOperationId', 'replacementId', 'batchId', 'batchIndex', 'batchSize', 'item'];
const itemKeys = ['id', 'steamAccountId', 'type', 'echo', 'message', 'date', 'name', 'ordinal', 'eventId', 'sentAt', 'steamMetadata'];
function projectView(input: unknown, account: string, strict = false): SendOperationView {
  object(input);
  if (strict) keys(input, viewKeys);
  check(typeof input.id === 'string' && ID.test(input.id));
  steamId(input.peerId); check(input.steamAccountId === account); text(input.name, 240);
  check(input.state === 'sent');
  integer(input.version, 1);
  check(['prepare', 'begin', 'upload', 'commit', 'unknown'].includes(input.phase));
  for (const key of ['attempts', 'totalAttempts', 'nextRetryAt', 'deadline', 'createdAt', 'expiresAt', 'cooldownUntil']) integer(input[key]);
  integer(input.maxAttempts, 1);
  check(typeof input.retryable === 'boolean' && typeof input.hasImage === 'boolean');
  if (strict) check(input.retryable === false && input.hasImage === false);
  const view: SendOperationView = {
    id: input.id, peerId: input.peerId, name: input.name, steamAccountId: account, state: 'sent',
    version: input.version, phase: input.phase, attempts: input.attempts, totalAttempts: input.totalAttempts,
    maxAttempts: input.maxAttempts, nextRetryAt: input.nextRetryAt, deadline: input.deadline,
    createdAt: input.createdAt, expiresAt: input.expiresAt, retryable: false, hasImage: false, cooldownUntil: input.cooldownUntil
  };
  for (const key of ['previousOperationId', 'replacementId', 'batchId'] as const) {
    if (input[key] !== undefined) { check(typeof input[key] === 'string' && ID.test(input[key])); view[key] = input[key]; }
  }
  if (input.batchId !== undefined || input.batchIndex !== undefined || input.batchSize !== undefined) {
    check(view.batchId !== undefined); integer(input.batchIndex); integer(input.batchSize, 1);
    check(input.batchSize <= 10 && input.batchIndex < input.batchSize);
    view.batchIndex = input.batchIndex; view.batchSize = input.batchSize;
  }
  const item = input.item;
  object(item);
  if (strict) keys(item, itemKeys);
  check(item.echo === true && item.id === view.peerId && item.steamAccountId === account);
  text(item.message, 48 * 1024, true); text(item.date, 128); text(item.name, 1024);
  // Echo-first history preserves its immutable BBCode message representation.
  // Keep that exact event rather than rewriting it into a different image row.
  check(item.type === 'image' || item.type === 'message'
    && Boolean(imageEchoIdentity({ ...item, imageSendSource: 'echo' })));
  check(item.ordinal === null || typeof item.ordinal === 'string' || typeof item.ordinal === 'number');
  if (typeof item.ordinal === 'string') text(item.ordinal, 128);
  if (typeof item.ordinal === 'number') integer(item.ordinal);
  const stored: HistoryItem = { id: item.id, steamAccountId: account, type: item.type, echo: true,
    message: item.message, date: item.date, name: item.name, ordinal: item.ordinal };
  if (item.eventId !== undefined) { text(item.eventId, 1024, true); stored.eventId = item.eventId; }
  if (item.sentAt !== undefined) { text(item.sentAt, 128, true); stored.sentAt = item.sentAt; }
  if (item.steamMetadata !== undefined) { check(item.steamMetadata === false); stored.steamMetadata = false; }
  view.item = stored;
  return view;
}

export class SendReceipts {
  private readonly root: string;
  constructor(root: string) { this.root = path.resolve(root); }

  private filename(id: string) {
    if (typeof id !== 'string' || !ID.test(id)) throw fault('Invalid operation ID', 400);
    return path.join(this.root, id.slice(0, 2), `${id}.json`);
  }
  private async directory(directory: string) {
    const stat = await fs.lstat(directory);
    check(stat.isDirectory() && !stat.isSymbolicLink());
  }
  private async read(id: string, owner: SendOwner): Promise<Receipt | undefined> {
    const filename = this.filename(id);
    try {
      await this.directory(this.root); await this.directory(path.dirname(filename));
      // O_NONBLOCK prevents a substituted FIFO from hanging a request. The
      // bounded read also avoids allocating an arbitrarily large corrupt file.
      const file = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      let raw: unknown;
      try {
        const stat = await file.stat();
        check(stat.isFile() && stat.size > 0 && stat.size <= MAX_BYTES);
        const bytes = Buffer.alloc(MAX_BYTES + 1);
        let length = 0;
        while (length < bytes.length) {
          const result = await file.read(bytes, length, bytes.length - length, length);
          if (!result.bytesRead) break;
          length += result.bytesRead;
        }
        check(length > 0 && length <= MAX_BYTES);
        raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
      } finally { await file.close(); }
      object(raw); keys(raw, ['version', 'owner', 'operation', 'digest']); check(raw.version === 1);
      object(raw.owner); keys(raw.owner, ['userId', 'sessionHash', 'account']);
      integer(raw.owner.userId, 1); steamId(raw.owner.account);
      check(typeof raw.owner.sessionHash === 'string' && DIGEST.test(raw.owner.sessionHash));
      check(typeof raw.digest === 'string' && DIGEST.test(raw.digest));
      const operation = projectView(raw.operation, raw.owner.account, true);
      check(operation.id === id);
      if (raw.owner.userId !== owner.userId || raw.owner.sessionHash !== hash(owner.sessionId) || raw.owner.account !== owner.account) {
        throw fault('没有权限访问这条发送凭据。', 403);
      }
      return { version: 1, owner: { userId: raw.owner.userId, sessionHash: raw.owner.sessionHash, account: raw.owner.account }, operation, digest: raw.digest };
    } catch (error) {
      if (code(error) === 'ENOENT') return undefined;
      if ((error as any)?.statusCode === 403) throw error;
      throw fault('发送成功凭据读取失败，请稍后重试。', 503);
    }
  }
  async get(id: string, owner: SendOwner): Promise<SendOperationView | undefined> {
    const receipt = await this.read(id, owner);
    if (!receipt) return undefined;
    const view: SendOperationView & { recovered: true } = { ...receipt.operation, recovered: true,
      state: 'sent', hasImage: false, retryable: false };
    return view;
  }
  private async syncDirectories(filename: string) {
    // Repeat even on an identical save: a previous publication may have been
    // visible when directory fsync failed. Never turn that into a resend.
    for (const directory of [path.dirname(filename), this.root, path.dirname(this.root)]) {
      const handle = await fs.open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      try { await handle.sync(); } finally { await handle.close(); }
    }
  }
  private async prepareDirectory(directory: string, recursive = false) {
    try { await fs.mkdir(directory, { recursive, mode: 0o700 }); }
    catch (error) { if (code(error) !== 'EEXIST') throw error; }
    await this.directory(directory);
    const handle = await fs.open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try { await handle.chmod(0o700); } finally { await handle.close(); }
  }
  private identical(existing: Receipt | undefined, expected: Receipt) {
    if (!existing) throw fault('发送成功凭据读取失败，请稍后重试。', 503);
    if (JSON.stringify(existing) !== JSON.stringify(expected)) throw fault('同一发送任务已有不同的成功凭据。', 409);
  }
  async save(owner: SendOwner, operation: SendOperationView, digest: string): Promise<void> {
    let receipt: Receipt;
    try {
      const storedOwner = receiptOwner(owner);
      check(typeof digest === 'string' && DIGEST.test(digest));
      receipt = { version: 1, owner: storedOwner, operation: projectView(operation, storedOwner.account), digest };
    } catch { throw fault('Invalid successful send receipt', 400); }
    const filename = this.filename(receipt.operation.id);
    const bytes = JSON.stringify(receipt);
    if (Buffer.byteLength(bytes) > MAX_BYTES) throw fault('Send receipt exceeds 64 KiB', 400);
    try {
      const existing = await this.read(receipt.operation.id, owner);
      if (existing) {
        this.identical(existing, receipt); await this.syncDirectories(filename); return;
      }
      await this.prepareDirectory(this.root, true); await this.prepareDirectory(path.dirname(filename));
      const temporary = path.join(path.dirname(filename), `${receipt.operation.id}.${randomBytes(16).toString('hex')}.tmp`);
      let created = false;
      try {
        const file = await fs.open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        created = true;
        try { await file.chmod(0o600); await file.writeFile(bytes); await file.sync(); }
        finally { await file.close(); }
        try { await fs.link(temporary, filename); }
        catch (error) {
          if (code(error) !== 'EEXIST') throw error;
          this.identical(await this.read(receipt.operation.id, owner), receipt);
        }
      } finally {
        if (created) await fs.unlink(temporary);
      }
      // A failure here leaves a complete, immutable final file. Removing it
      // could allow an old ID to execute again; surface the storage error.
      await this.syncDirectories(filename);
    } catch (error) {
      if ([403, 409, 503].includes((error as any)?.statusCode)) throw error;
      throw fault('发送成功凭据写入失败。', 503);
    }
  }
  async matchUpload(id: string, owner: SendOwner, binding: { peerId: string; name: string; previousOperationId?: string },
    load: () => Promise<Buffer>): Promise<SendOperationView | undefined> {
    const view = await this.get(id, owner);
    if (!view) return undefined;
    if (view.batchId !== undefined || view.peerId !== binding.peerId || typeof binding.name !== 'string'
      || view.name !== binding.name.slice(0, 240) || view.previousOperationId !== binding.previousOperationId) {
      throw fault('同一发送任务不能更换联系人、名称、原任务关联或批次。', 409);
    }
    // The public view contains no digest. Re-read the immutable record after
    // metadata checks, before asking the request to load any image bytes.
    const receipt = await this.read(id, owner);
    if (!receipt) throw fault('发送成功凭据读取失败，请稍后重试。', 503);
    const buffer = await load();
    if (!Buffer.isBuffer(buffer) || hash(buffer) !== receipt.digest) throw fault('同一发送任务不能更换图片。', 409);
    return view;
  }
}
