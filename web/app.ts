type Role = 'admin' | 'user';
type View = 'chat' | 'accounts' | 'users' | 'roles' | 'audit' | 'settings' | 'emotes';
type Tone = 'muted' | 'ok' | 'warn' | 'error';
type ChatListTab = 'recent' | 'unread' | 'friends' | 'groups';
type ChatPanel = 'list' | 'thread';
type ChatIconName = 'arrow-left' | 'image' | 'link' | 'paperclip' | 'plus' | 'search' | 'send' | 'smile' | 'x'
  | 'panel-right' | 'panel-left-close' | 'panel-left-open' | 'messages-square' | 'gamepad-2' | 'users' | 'settings-2' | 'shield' | 'scroll-text' | 'log-out' | 'external-link' | 'copy'
  | 'clock' | 'circle-alert' | 'circle-help' | 'refresh-cw';
type Permission =
  | 'user.view'
  | 'user.manage'
  | 'role.manage'
  | 'session.manage'
  | 'audit.view'
  | 'steam.manage'
  | 'steam.account.manage'
  | 'steam.grant.manage'
  | 'steam.account.all'
  | 'chat.use'
  | 'emote.manage'
  | 'self.password.change';

type User = {
  id: number;
  username: string;
  displayName: string;
  note: string;
  role: Role;
  roleId?: string;
  roleName?: string;
  overrideCount?: number;
  steamGrantSummary?: Array<{ steamAccountId: number; level: string; scope: string; peerCount: number; expiresAt: string | null }>;
  disabled: boolean;
  forcePasswordChange: boolean;
  sessionVersion: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  lastSeenAt: string | null;
  passwordChangedAt: string | null;
  failedLoginCount: number;
  lockedUntil: string | null;
  locked: boolean;
  steamAccountCount: number;
};

type UserSession = {
  id: string;
  userId: number;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  ip: string | null;
  userAgent: string | null;
};

type SteamAccount = {
  id: number;
  steamId: string;
  label: string;
  accountNameHint: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  lastActiveAt: string | null;
  refreshTokenUpdatedAt: string | null;
  authorizedUserCount: number;
  active: boolean;
};

type AuditLog = {
  id: number;
  actorUserId: number | null;
  actorUsername: string | null;
  action: string;
  targetType: string;
  targetId: string;
  detail: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
};

type SteamStatus = {
  status: string;
  requiresGuard: boolean;
  guardType: 'email' | 'device' | null;
  domain: string | null;
  lastCodeWrong: boolean;
  error: string | null;
  steamId: string | null;
  activeAccount?: Pick<SteamAccount, 'id' | 'steamId' | 'label'> | null;
  accessAllowed?: boolean;
  accessRevision?: string;
  textMessageLimit?: number;
  steamGrant?: { level: 'read' | 'chat' | 'full'; scope: 'all' | 'some'; peerCount?: number; peers?: string[]; expiresAt?: string | null; via?: string } | null;
  qrLogin?: { imageDataUrl: string | null; scanned: boolean; expiresAt: number } | null;
};

type MeResponse = {
  needsSetup: boolean;
  user: User | null;
  permissions: Permission[];
  permissionDetails?: Array<{ permission: Permission; effective: boolean; source: string }>;
  steam: SteamStatus;
  config?: { wsPath?: string; sendOperations?: boolean; textSendOperations?: boolean; textSendRecovery?: boolean; textRateLimitRecovery?: boolean; imageOperationUpload?: boolean; imageUploadRecovery?: boolean; imageBatchEpoch?: string };
};

type ListEntry = Record<string, unknown> & {
  id: string;
  name?: string;
  avatar?: string;
  preview?: string;
  updatedAt?: string;
  gameName?: string;
  online?: boolean;
  clanId?: string;
  clanid?: string;
  nickname?: string;
  gameAppId?: number;
  richPresence?: string;
  lastOnline?: string;
};

type MessageItem = ListEntry & {
  eventId?: string;
  type?: string;
  echo?: boolean;
  date?: string;
  sentAt?: string;
  message?: string;
  ordinal?: string | number | null;
};

type OpenGraphPreview = {
  url: string;
  imageUrl: string;
  title: string;
  description: string;
};

const supportedBbcodeTags = ['og', 'url', 'img', 'video', 'youtube', 'emoticon', 'sticker', 'roomeffect'] as const;
type SupportedBbcodeTag = (typeof supportedBbcodeTags)[number];
const supportedBbcodeTagSet = new Set<string>(supportedBbcodeTags);
const supportedBbcodePattern = new RegExp(`\\[(${supportedBbcodeTags.join('|')})(?=[\\s=\\]])`, 'gi');

type SteamImagePreview = {
  sourceUrl: string;
  displayUrl: string;
  sourceSet: string;
  width: number;
  height: number;
};

type ImageEmoteGroup = { id: string; name: string };
type CustomImageEmote = { id: string; groupId: string; name: string; bytes: number; width: number; height: number };
type ImageEmoteCatalog = { version: number; groups: ImageEmoteGroup[]; images: CustomImageEmote[] };
let imageEmoteCatalog: ImageEmoteCatalog = { version: 0, groups: [], images: [] };
let imageEmoteRequest = 0;
let imageEmoteLoading = false;
let imageEmoteBusy = false;
let imageEmoteError = '';
let imageEmoteGroup = '';
let imageEmoteMobileDetail = false;
let customImageEmoteGroup = '';
const emoteFileUrl = (id: string) => `/api/image-emotes/file/${encodeURIComponent(id)}`;

type InventoryItem = Record<string, unknown> & {
  name?: string;
  use_count?: number | string;
};

type WsPayload = Record<string, unknown> & {
  type?: string;
  id?: string;
  name?: string;
  message?: string;
  ordinal?: string | number | null;
  echo?: boolean;
  date?: string;
  sentAt?: string;
  error?: string;
};

type AppState = {
  me: User | null;
  needsSetup: boolean;
  permissions: Permission[];
  permissionDetails: Array<{ permission: Permission; effective: boolean; source: string }>;
  unreadCounts: Record<string, number>;
  steam: SteamStatus;
  view: View;
  users: User[];
  userSessions: Record<number, UserSession[]>;
  userSteamAccounts: Record<number, SteamAccount[]>;
  steamAccounts: SteamAccount[];
  auditLogs: AuditLog[];
  conversations: ListEntry[];
  friends: ListEntry[];
  groups: ListEntry[];
  emoticons: InventoryItem[];
  stickers: InventoryItem[];
  effects: InventoryItem[];
  activeId: string;
  activeName: string;
  chatListTab: ChatListTab;
  chatQuery: string;
  chatPanel: ChatPanel;
  friendDetailsOpen: boolean;
  chatListCollapsed: boolean;
  historyLimit: number;
  wsPath: string;
  sendOperations: boolean;
  textSendOperations?: boolean;
  textSendRecovery?: boolean;
  textRateLimitRecovery?: boolean;
  imageOperationUpload: boolean;
  imageUploadRecovery: boolean;
  imageBatchEpoch: string;
  ws: WebSocket | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  statusTimer: ReturnType<typeof setInterval> | null;
  userQuery: string;
  userRole: string;
  userStatus: string;
  auditAction: string;
  auditTargetType: string;
  feedback: string;
  feedbackTone: Tone;
};

const defaultSteamStatus: SteamStatus = {
  status: 'logged_out',
  requiresGuard: false,
  guardType: null,
  domain: null,
  lastCodeWrong: false,
  error: null,
  steamId: null,
  activeAccount: null,
  accessAllowed: false,
  qrLogin: null
};

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing app root');
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

const state: AppState = {
  me: null,
  needsSetup: false,
  permissions: [],
  permissionDetails: [],
  unreadCounts: {},
  steam: defaultSteamStatus,
  view: normalizeView(localStorage.getItem('steam-chat.view')),
  users: [],
  userSessions: {},
  userSteamAccounts: {},
  steamAccounts: [],
  auditLogs: [],
  conversations: [],
  friends: [],
  groups: [],
  emoticons: [],
  stickers: [],
  effects: [],
  activeId: localStorage.getItem('steam-chat.target') || '',
  activeName: '',
  chatListTab: (['recent', 'unread', 'friends', 'groups'].includes(localStorage.getItem('steam-chat.list-tab') || '') ? localStorage.getItem('steam-chat.list-tab') : 'recent') as ChatListTab,
  chatQuery: '',
  chatPanel: 'list',
  friendDetailsOpen: false,
  chatListCollapsed: localStorage.getItem('steam-chat.list-collapsed') === 'true',
  historyLimit: clampLimit(localStorage.getItem('steam-chat.history-limit') || 100),
  wsPath: '/ws',
  sendOperations: false,
  textSendOperations: undefined,
  textSendRecovery: undefined,
  textRateLimitRecovery: undefined,
  imageOperationUpload: false,
  imageUploadRecovery: false,
  imageBatchEpoch: '',
  ws: null,
  reconnectTimer: null,
  statusTimer: null,
  userQuery: '',
  userRole: '',
  userStatus: '',
  auditAction: '',
  auditTargetType: '',
  feedback: '就绪',
  feedbackTone: 'muted'
};

type OutgoingState = 'sending' | 'sent' | 'failed' | 'unknown';
type OutgoingMessage = { localId: number; context: string; item: MessageItem; state: OutgoingState; error?: string; eventId?: string;
  retryText?: string; readonly textSteamAccountId?: string; textCheckBusy?: boolean; textCheckReason?: string; textCandidateFound?: boolean; replacementLocalId?: number; previousLocalId?: number;
  textOperation?: TextSendOperation; textOperationOwner?: string; textMetadataKey?: string; textPostStarted?: boolean; textPostRejected?: boolean;
  textRetryRequested?: boolean; textConfirmed?: boolean; textOperationBusy?: boolean; textWaitPaused?: boolean; textOperationMissing?: boolean; textQuery?: Promise<boolean>; textLastQuery?: number;
  textRecovery?: TextRecovery; textMissingAuthority?: object;
  textRateCaller?: TextRateCaller; textRateAnchors?: Map<string, TextRateAnchor>;
  textBatch?: TextBatch; textBatchIndex?: number; textQueued?: boolean };
type TextSendOperation = { id: string; kind: 'text'; peerId: string; steamAccountId: string; originalText: string;
  state: 'queued' | 'sending' | 'sent' | 'failed' | 'unknown'; version: number; createdAt: string | number; retryable: boolean;
  item?: MessageItem; error?: string; previousOperationId?: string; replacementId?: string; recovered?: boolean;
  code?: string; retryAt?: number; retryAfterMs?: number; serverNow?: number };
type TextBatch = { entries: OutgoingMessage[]; next: number; running: boolean; paused: boolean; nextSendAt: number; owner: string; ratePolicy?: TextRatePolicy };
type TextRatePolicy = { readonly deadline: number; retries: number; stopped: boolean };
type TextRateAnchor = { firstSeenAt: number; relativeAt: number; absoluteAt?: number };
type TextRateCaller = { readonly policy: TextRatePolicy; readonly id: string; readonly current: () => boolean;
  readonly versions: Set<number>; waiting: boolean };
// Memory only: sessionStorage retains operation identities, never this body.
type TextRecovery = { readonly body: string; readonly id: string; readonly current: () => boolean;
  readonly deadline: number; writes: number; stopped: boolean; recovering: boolean };
const textBatchBusy = new Set<string>();
const pausedTextBatches = new Set<TextBatch>();
type ImageOperation = { id: string; peerId: string; steamAccountId: string; state: string; version: number;
  attempts: number; maxAttempts: number; nextRetryAt: number; phase: string; error?: string; retryable: boolean; hasImage: boolean; item?: MessageItem; cooldownUntil?: number; replacementId?: string;
  batchId?: string; batchIndex?: number; batchSize?: number; waitingForOperationId?: string; recovered?: boolean };
type ImageOperationEntry = OutgoingMessage & { operation?: ImageOperation; imagePayload?: Record<string, string>; transfer?: ImageTransfer;
  operationBusy?: boolean; operationCancelBusy?: boolean; operationQueryBusy?: boolean; operationQueryError?: boolean; lastOperationQuery?: number; operationMissing?: boolean; operationCreatingFailed?: boolean;
  uploadRejection?: string; imageReading?: boolean; uploadRecovery?: ImageUploadRecovery };
type ImageUploadRecovery = { generation: number; owner: string; authorization: string; deadline: number;
  posts: number; stopped: boolean; recovering: boolean; exhausted: boolean };
const outgoingMessages = new Map<number, OutgoingMessage>();
const textAccountCooldowns = new Map<string, number>();
let textCooldownTimer: ReturnType<typeof setTimeout> | null = null;
const maxSteamCooldownMs = 24 * 60 * 60 * 1000;
let outgoingId = 0;
let chatEpoch = 0;
// Unlike historyRequest (which also changes on pagination), this invalidates
// a user send chain for the entire lifetime of a thread selection.
let textContextGeneration = 0;
let historyRequest = 0;
let listRequest = 0;
let healthRequest = 0;
let historyItems: MessageItem[] = [];
let historyBefore = '';
let historyAfter = '';
let historyAt = '';
let historyBusy = false;
let historyBrowsingRequest = false;
let historyDetached = false;
let historyLive: MessageItem[] = [];
let historyScroll: { dispose: () => void; following: () => boolean } | null = null;
const pendingImageReaders = new Set<FileReader>();
type ImageDraft = { id: number; context: string; peerId: string; file: File; url: string };
const imageDrafts = new Map<number, ImageDraft>();
const composerSending = new Set<string>();
let imageDraftId = 0;
type ImageTransferStage = 'reading' | 'uploading' | 'processing' | 'sent' | 'failed' | 'cancelled' | 'unknown';
type ImageTransfer = { id: number; context: string; peerId: string; name: string; stage: ImageTransferStage; percent: number | null; error?: string };
const imageTransfers = new Map<number, ImageTransfer>();
let apiRequestsInFlight = 0;
let imageTransferId = 0;
let conversationsBefore = '';
let conversationsBusy = false;
let conversationsLoaded = false;
let historyLoaded = false;
const recentConversationUpdates = new Map<string, ListEntry>();
let storageHealth: unknown;

type ThreadSnapshot = {
  items: MessageItem[]; live: MessageItem[]; before: string; after: string; at: string;
  detached: boolean; top: number; following: boolean; savedAt: number; rebase?: boolean;
};
const threadCache = new Map<string, ThreadSnapshot>();
const networkThreads = new Set<string>();
const cacheMaxAge = 24 * 60 * 60 * 1000;
let cacheGeneration = 0;
let cacheTimer: ReturnType<typeof setTimeout> | null = null;
let cacheDatabase: Promise<IDBDatabase | null> | null = null;
let historyRefreshing = false;
let historyCacheRebase = false;
let historyFromCache = false;

function cacheScope() {
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  if (state.steam.steamGrant?.scope === 'some' && !state.steam.accessRevision) return '';
  return state.me && account && steamAccessAllowed() ? `${state.me.id}:${state.me.sessionVersion || 0}:${account}${state.steam.accessRevision ? `:${state.steam.accessRevision}` : ''}` : '';
}

function openChatCache(): Promise<IDBDatabase | null> {
  if (cacheDatabase) return cacheDatabase;
  cacheDatabase = new Promise(resolve => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const request = indexedDB.open('steam-chat-recent', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); cacheDatabase = null; };
        resolve(db);
      };
      request.onerror = request.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return cacheDatabase;
}

function clearChatCache(persistent = true) {
  cacheGeneration++;
  threadCache.clear();
  networkThreads.clear();
  if (cacheTimer) clearTimeout(cacheTimer);
  cacheTimer = null;
  if (persistent) void openChatCache().then(db => {
    try { db?.transaction('snapshots', 'readwrite').objectStore('snapshots').clear(); } catch { /* Optional local cache. */ }
  });
}

function rememberThread() {
  if (!cacheScope() || !state.activeId || isCommunityGroup()) return;
  const messages = document.querySelector<HTMLElement>('#messages');
  if (!messages) return;
  if (!historyItems.length) { if (historyLoaded) threadCache.delete(state.activeId); return; }
  // Never truncate a page while retaining its cursor: that would skip history.
  if (historyItems.length > 1000) { threadCache.delete(state.activeId); return; }
  const following = historyScroll?.following() ?? Boolean(messages && messages.scrollHeight - messages.scrollTop - messages.clientHeight < 48);
  threadCache.delete(state.activeId);
  threadCache.set(state.activeId, { items: [...historyItems], live: [...historyLive], before: historyBefore,
    after: historyAfter, at: historyAt, detached: historyDetached, top: messages?.scrollTop || 0, following, savedAt: Date.now(), rebase: historyCacheRebase });
  while (threadCache.size > 20) threadCache.delete(threadCache.keys().next().value!);
}

function updateCachedMessage(item: MessageItem) {
  if (item.id === state.activeId && document.querySelector('#messages')) return;
  const cached = threadCache.get(item.id);
  if (!cached || !item.eventId) return;
  cached.live = sortHistoryItems([...cached.live, item]).slice(-500);
  if (!cached.detached) cached.items = sortHistoryItems([...cached.items, item]);
  if (cached.items.length > 1000) threadCache.delete(item.id);
}

function restoreThread() {
  const cached = threadCache.get(state.activeId);
  if (!cacheScope() || !cached) return false;
  if (Date.now() - cached.savedAt > cacheMaxAge) { threadCache.delete(state.activeId); return false; }
  historyItems = [...cached.items]; historyLive = [...cached.live];
  historyBefore = cached.before; historyAfter = cached.after; historyAt = cached.at; historyDetached = cached.detached;
  historyCacheRebase = cached.rebase === true;
  historyFromCache = true;
  if (cached.detached && historyBusy) { historyRequest++; historyBusy = historyBrowsingRequest = false; }
  renderHistory(historyItems);
  const messages = document.querySelector<HTMLElement>('#messages');
  if (messages && !cached.following) { messages.scrollTop = cached.top; watchHistoryLayout(messages, false); }
  const date = document.querySelector<HTMLInputElement>('#historyDate');
  if (date) date.value = historyAt;
  updateHistoryControls();
  return true;
}

function scheduleChatCache() {
  if (cacheTimer || !cacheScope()) return;
  const scope = cacheScope(), generation = cacheGeneration;
  cacheTimer = setTimeout(() => {
    cacheTimer = null;
    if (scope !== cacheScope() || generation !== cacheGeneration) return;
    rememberThread();
    const snapshot = { scope, savedAt: Date.now(), conversations: state.conversations.slice(0, 100),
      threads: [...threadCache].filter(([, entry]) => entry.items.length <= 500 && Date.now() - entry.savedAt < cacheMaxAge) };
    // A single bounded snapshot also bounds storage across users and accounts.
    while (JSON.stringify(snapshot).length > 2 * 1024 * 1024 && snapshot.threads.length) snapshot.threads.shift();
    if (JSON.stringify(snapshot).length > 2 * 1024 * 1024) return;
    void openChatCache().then(db => {
      if (!db || scope !== cacheScope() || generation !== cacheGeneration) return;
      try { db.transaction('snapshots', 'readwrite').objectStore('snapshots').put(snapshot, 'recent'); } catch { /* Quota/private browsing. */ }
    });
  }, 500);
}

async function restoreChatCache() {
  const scope = cacheScope(), generation = cacheGeneration;
  if (!scope) return;
  const db = await openChatCache();
  if (!db || scope !== cacheScope() || generation !== cacheGeneration) return;
  const snapshot: unknown = await new Promise(resolve => {
    try {
      const request = db.transaction('snapshots').objectStore('snapshots').get('recent');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  if (scope !== cacheScope() || generation !== cacheGeneration || !isRecord(snapshot) || snapshot.scope !== scope
    || typeof snapshot.savedAt !== 'number' || Date.now() - snapshot.savedAt > cacheMaxAge) return;
  // Network/live data always wins over an asynchronous disk read.
  if (!conversationsLoaded && !state.conversations.length) state.conversations = asListEntries(snapshot.conversations).slice(0, 100);
  if (Array.isArray(snapshot.threads)) for (const pair of snapshot.threads.slice(-20)) {
    if (!Array.isArray(pair) || typeof pair[0] !== 'string' || !isRecord(pair[1]) || threadCache.has(pair[0]) || networkThreads.has(pair[0])) continue;
    const entry = pair[1];
    if (!Array.isArray(entry.items) || entry.items.length > 500 || typeof entry.savedAt !== 'number'
      || Date.now() - entry.savedAt > cacheMaxAge) continue;
    threadCache.set(pair[0], { items: asMessages(entry.items).filter(item => item.id === pair[0]), live: [],
      before: typeof entry.before === 'string' ? entry.before : '', after: typeof entry.after === 'string' ? entry.after : '',
      at: typeof entry.at === 'string' ? entry.at : '', detached: entry.detached === true,
      top: typeof entry.top === 'number' ? entry.top : 0, following: entry.following === true, savedAt: entry.savedAt, rebase: true });
  }
  updateChatLists();
  if (!historyLoaded && !historyItems.length && document.querySelector('#chatLayout')) restoreThread();
}

function chatContext() {
  return `${chatEpoch}|${state.me?.id || ''}|${state.steam.activeAccount?.id || ''}|${state.steam.steamId || ''}|${steamAccessAllowed()}`;
}

function resetHistory() {
  textContextGeneration++;
  reactionPickerRefreshers.clear();
  document.querySelector('.room-effect-overlay')?.remove();
  for (const reader of pendingImageReaders) reader.abort();
  pendingImageReaders.clear();
  renderImageTransfers();
  renderImageDrafts();
  historyRequest += 1;
  historyItems = [];
  historyLoaded = false;
  historyCacheRebase = false;
  historyFromCache = false;
  historyLive = [];
  historyBefore = historyAfter = historyAt = '';
  historyBusy = historyDetached = historyBrowsingRequest = false;
  renderHistory([]);
  updateHistoryControls();
}

function invalidateChat(purgePersistent = true) {
  suspendTextBatches();
  textAccountCooldowns.clear();
  if (textCooldownTimer !== null) clearTimeout(textCooldownTimer);
  textCooldownTimer = null;
  clearChatCache(purgePersistent);
  inventoryTask = null;
  inventoryContext = '';
  inventorySavedScope = '';
  inventoryFailedCategories.clear();
  inventoryRefreshAt = 0;
  if (inventoryRefreshTimer) clearTimeout(inventoryRefreshTimer);
  inventoryRefreshTimer = null;
  if (purgePersistent) {
    try { localStorage.removeItem?.(inventoryStorageKey); } catch { /* Optional browser cache. */ }
  }
  state.emoticons = []; state.stickers = []; state.effects = [];
  stopImageOperationPolling();
  stopTextOperationPolling();
  resetDurableSync();
  closeDesktopNotifications();
  notificationAudio?.pause();
  lastNotificationSound = 0;
  desktopNotificationEvents.clear();
  roomEffectEvents.clear();
  reactionSnapshots.clear();
  reactionGeneration++;
  reactionLastLoad = 0;
  chatEpoch += 1;
  listRequest += 1;
  healthRequest += 1;
  conversationsBefore = '';
  conversationsBusy = false;
  conversationsLoaded = false;
  recentConversationUpdates.clear();
  imageEmoteRequest++;
  imageEmoteCatalog = { version: 0, groups: [], images: [] };
  imageEmoteLoading = false;
  imageEmoteError = '';
  imageTransfers.clear();
  for (const entry of outgoingMessages.values()) {
    if (entry.textOperation && entry.textOperationOwner !== textBatchOwner()) persistTextOperation(entry, true);
  }
  outgoingMessages.clear();
  clearImageDrafts();
  storageHealth = undefined;
  resetHistory();
  updateStorageHealth();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function create<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function chatIcon(name: ChatIconName) {
  const node = create('span', `ui-icon icon-${name}`);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function chatIconButton(name: ChatIconName, label: string, className = 'icon-btn') {
  const button = create('button', className);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(chatIcon(name));
  return button;
}

function clear(node: HTMLElement) {
  destroyVideoPlayers(node);
  node.replaceChildren();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || '');
}

function clampLimit(value: unknown): number {
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 100;
  return Math.min(parsed, 500);
}

function normalizeView(value: unknown): View {
  const view = ({ steam: 'accounts', steamAccounts: 'accounts', account: 'settings', imageEmotes: 'emotes' } as Record<string, string>)[String(value)] || String(value || '');
  return ['chat', 'accounts', 'users', 'roles', 'audit', 'settings', 'emotes'].includes(view) ? view as View : 'chat';
}

function asListEntries(value: unknown): ListEntry[] {
  return Array.isArray(value) ? value.filter(isRecord).map((item) => ({ ...item, id: String(item.id || '') })) : [];
}

function asMessages(value: unknown): MessageItem[] {
  return Array.isArray(value) ? value.filter(isRecord).map((item) => ({ ...item, id: String(item.id || '') })) : [];
}

function asInventory(value: unknown): InventoryItem[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function setFeedback(text: string, tone: Tone = 'muted') {
  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackTimer = null;
  state.feedback = text;
  state.feedbackTone = tone;
  const node = document.querySelector<HTMLElement>('#feedback');
  if (node) {
    const content = node.querySelector<HTMLElement>('#feedbackText');
    if (content) content.textContent = text;
    else node.textContent = text;
    node.dataset.tone = tone;
    node.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite');
    presentChatFeedback(node, tone);
  }
}

function presentChatFeedback(node: HTMLElement, tone: Tone) {
  node.hidden = tone === 'muted';
  if (tone === 'muted' || tone === 'error') return;
  feedbackTimer = setTimeout(() => dismissChatFeedback(node), tone === 'warn' ? 4000 : 2400);
}

function dismissChatFeedback(node = document.querySelector<HTMLElement>('#feedback')) {
  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackTimer = null;
  state.feedback = '就绪';
  state.feedbackTone = 'muted';
  if (node) node.hidden = true;
}

function steamLabel(status = state.steam.status): string {
  const labels: Record<string, string> = {
    logged_out: '未连接',
    logging_in: '登录中',
    waiting_guard: '等待验证',
    waiting_qr: '等待扫码',
    online: '在线',
    error: '异常',
    reconnecting: '重连中'
  };
  return labels[status] || status;
}

function steamOnline() {
  return state.steam.status === 'online';
}

function steamAccessAllowed() {
  return hasPermission('chat.use') && state.steam.accessAllowed !== false;
}

function currentSteamGrant() {
  // Older servers did not send a level; their account grants were always full.
  return state.steam.steamGrant === undefined && steamAccessAllowed()
    ? { level: 'full' as const, scope: 'all' as const, peerCount: 0, expiresAt: null }
    : state.steam.steamGrant;
}

function grantAtLeast(level: 'read' | 'chat' | 'full') {
  const grant = currentSteamGrant();
  return steamAccessAllowed() && !!grant && ['none', 'read', 'chat', 'full'].indexOf(grant.level) >= ['none', 'read', 'chat', 'full'].indexOf(level)
    && (!grant.expiresAt || Date.parse(grant.expiresAt) > Date.now());
}

function hasPermission(permission: Permission) {
  return state.permissions.includes(permission);
}

function displayName(user: User) {
  return user.displayName || user.username;
}

function dateTime(value: unknown): string {
  if (!value) return '无';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function compactJson(value: unknown): string {
  if (!isRecord(value) || !Object.keys(value).length) return '{}';
  return JSON.stringify(value);
}

function steamStatusSignature(status = state.steam) {
  return [
    status.status,
    status.requiresGuard,
    status.guardType || '',
    status.domain || '',
    status.lastCodeWrong,
    status.error || '',
    status.steamId || '',
    status.activeAccount?.id || '',
    status.accessAllowed,
    status.accessRevision,
    JSON.stringify(status.steamGrant)
  ].join('|');
}

function updateSteamStatus(status: SteamStatus) {
  const previousSignature = steamStatusSignature();
  const previousLoginMode = steamLoginMode();
  const wasOnline = steamOnline();
  const previousAccess = steamAccessAllowed();
  const previousGrant = JSON.stringify([state.steam.steamGrant, state.steam.accessRevision]);
  const previousAccount = `${state.steam.activeAccount?.id || ''}|${state.steam.steamId || state.steam.activeAccount?.steamId || ''}`;
  state.steam = { ...defaultSteamStatus, ...status };
  if (steamOnline() || state.steam.status === 'waiting_qr') steamQrError = '';
  // The live Steam ID may disappear during reconnect while the active account
  // remains the same. That transition must not purge its persisted inventory.
  const accountChanged = previousAccount !== `${state.steam.activeAccount?.id || ''}|${state.steam.steamId || state.steam.activeAccount?.steamId || ''}`;
  const grantChanged = previousGrant !== JSON.stringify([state.steam.steamGrant, state.steam.accessRevision]);
  if (accountChanged || !steamAccessAllowed() || grantChanged) {
    invalidateChat(previousAccount !== '|' || !steamAccessAllowed());
    stopWebSocket();
    state.activeName = '';
    state.friendDetailsOpen = false;
    state.friends = [];
    state.groups = [];
    state.conversations = [];
  }
  restorePausedTextBatches();
  const badge = document.querySelector<HTMLElement>('#steamBadge');
  if (badge) {
    badge.textContent = steamLabel();
    badge.dataset.status = state.steam.status;
  }
  const hint = document.querySelector<HTMLElement>('#steamHint');
  if (hint) hint.textContent = state.steam.error || (state.steam.steamId ? `SteamID ${state.steam.steamId}` : '后台服务已启动');
  const subtitle = document.querySelector<HTMLElement>('#pageSubtitle');
  if (subtitle) subtitle.textContent = pageSubtitle();
  const accountName = document.querySelector<HTMLElement>('#chatAccountName');
  if (accountName) accountName.textContent = chatAccountName();
  const accountStatus = document.querySelector<HTMLElement>('#chatAccountStatus');
  if (accountStatus) {
    accountStatus.textContent = chatAccountLabel();
    accountStatus.dataset.status = state.steam.status;
  }
  if (steamStatusSignature() !== previousSignature) {
    const head = document.querySelector<HTMLElement>('#threadHead');
    if (head) renderThreadHeader(head);
    syncFriendDetails();
  }
  updateChatAvailability();
  updateChatScopeNote();
  if (grantChanged) {
    updateChatTabs(); refreshReactionBars();
    if (document.querySelector('#chatLayout')) void refreshChatData();
  }
  if ((accountChanged || previousAccess !== steamAccessAllowed()) && state.me && document.querySelector('#chatLayout')) {
    updateChatLists();
    void loadHistory();
    ensureWebSocket();
  }
  if ((accountChanged || grantChanged || previousAccess !== steamAccessAllowed()) && state.sendOperations && state.me && grantAtLeast('full')) restoreImageOperations();
  if (accountChanged || grantChanged || previousAccess !== steamAccessAllowed()) restoreTextOperations();
  const steamView = document.querySelector<HTMLElement>('#steamConnectionView');
  if (steamView && (previousLoginMode !== steamLoginMode()
    || (!hasPermission('steam.manage') && previousSignature !== steamStatusSignature()))) steamView.replaceWith(renderSteamView());
  const summaryStatus = document.querySelector<HTMLElement>('#steamSummaryStatus');
  if (summaryStatus) summaryStatus.textContent = steamLabel();
  const summaryDetail = document.querySelector<HTMLElement>('#steamSummaryDetail');
  if (summaryDetail) summaryDetail.textContent = steamSummaryDetail();
  syncSteamLoginUi();
  if (state.me && hasPermission('steam.account.manage') && (accountChanged || (!wasOnline && steamOnline()))) void loadSteamAccounts();
}

async function api(path: string, options: RequestInit = {}, onUploadProgress?: (percent: number | null) => void): Promise<unknown> {
  const context = chatContext();
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  const controller = !options.signal && (!options.method || options.method === 'GET') ? new AbortController() : null;
  const deadline = controller ? setTimeout(() => controller.abort(), networkDeadlineMs) : null;
  if (controller) options = { ...options, signal: controller.signal };
  apiRequestsInFlight++;
  try {
    const headers = new Headers(options.headers || {});
    headers.set('Accept', 'application/json');
    if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const response = onUploadProgress
      ? await uploadRequest(path, { ...options, headers }, onUploadProgress)
      : await fetch(path, { ...options, headers, credentials: 'same-origin' });
    const payload: unknown = await response.json().catch((): null => null);
    if (!response.ok) {
      if (response.status === 403 && isRecord(payload) && ['steam_grant_insufficient', 'steam_peer_out_of_scope'].includes(String(payload.code))) {
        if (!authorizationRefresh) await refreshMyAuthorization();
        setFeedback(typeof payload.error === 'string' ? payload.error : 'Steam 授权已调整，请联系管理员。', 'error');
      }
      if (context === chatContext() && response.status === 401 && !path.startsWith('/api/auth/me') && !path.startsWith('/api/auth/login')) {
        stopWebSocket();
        state.me = null;
        state.permissions = [];
        state.needsSetup = false;
        renderLogin();
      }
      if (context === chatContext() && response.status === 403 && !(isRecord(payload) && ['steam_grant_insufficient', 'steam_peer_out_of_scope'].includes(String(payload.code))) && /^\/api\/(history|conversations|messages\/sync)(?:\?|$)/.test(path)) {
        invalidateChat();
        state.conversations = []; state.friends = []; state.groups = [];
        state.steam.accessAllowed = false;
        stopWebSocket(); updateChatLists(); updateChatAvailability();
      }
      const cooldown = steamRateLimitMetadata(payload, response.headers?.get('Retry-After'), undefined, path.startsWith('/api/text-send-operations'));
      if (cooldown && account && context === chatContext()) {
        textAccountCooldowns.set(account, Math.max(textAccountCooldowns.get(account) || 0, cooldown.retryAt));
        updateTextCooldownControls();
      }
      throw Object.assign(new Error(isRecord(payload) && typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`), {
        status: response.status, ...(isRecord(payload) && typeof payload.uncertain === 'boolean' ? { uncertain: payload.uncertain } : {}),
        ...(isRecord(payload) && typeof payload.safeToUpload === 'boolean' ? { safeToUpload: payload.safeToUpload } : {}),
        ...(isRecord(payload) && typeof payload.safeToSubmit === 'boolean' ? { safeToSubmit: payload.safeToSubmit } : {}),
        ...(isRecord(payload) ? { operation: payload.operation, replacementId: payload.replacementId, code: payload.code } : {}),
        ...cooldown
      });
    }
    return payload;
  } finally { apiRequestsInFlight--; if (deadline !== null) clearTimeout(deadline); }
}

function uploadRequest(path: string, options: RequestInit, onProgress: (percent: number | null) => void): Promise<{ ok: boolean; status: number; headers: Headers; json: () => Promise<unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(options.method || 'POST', path, true);
    xhr.timeout = 120000;
    xhr.withCredentials = true;
    new Headers(options.headers || {}).forEach((value, name) => xhr.setRequestHeader(name, value));
    xhr.upload.onprogress = (event) => onProgress(event.lengthComputable && event.total > 0 ? Math.min(99, Math.floor(event.loaded / event.total * 100)) : null);
    xhr.upload.onload = () => onProgress(100);
    const abort = () => xhr.abort();
    const cleanup = () => options.signal?.removeEventListener('abort', abort);
    xhr.onload = () => { cleanup(); resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status,
      headers: new Headers({ 'Retry-After': xhr.getResponseHeader('Retry-After') || '' }),
      json: async () => JSON.parse(xhr.responseText) }); };
    const uncertain = () => { cleanup(); reject(Object.assign(new Error('发送结果未确认，请先检查聊天记录。'), { uncertain: true })); };
    xhr.onerror = uncertain;
    xhr.ontimeout = uncertain;
    xhr.onabort = uncertain;
    if (typeof options.body !== 'string') { reject(new Error('Invalid image upload body')); return; }
    if (options.signal?.aborted) { uncertain(); return; }
    options.signal?.addEventListener('abort', abort, { once: true });
    xhr.send(options.body);
  });
}

function jsonBody(body: Record<string, unknown>): RequestInit {
  return {
    method: 'POST',
    body: JSON.stringify(body)
  };
}

function formValue(form: HTMLFormElement, name: string): string {
  const value = new FormData(form).get(name);
  return typeof value === 'string' ? value : '';
}

function authPage(title: string, subtitle: string, form: HTMLElement, purgePersistent = true) {
  historyScroll?.dispose();
  invalidateChat(purgePersistent);
  stopStatusPolling();
  stopWebSocket();
  clear(root);
  const page = create('section', 'auth-page');
  const panel = create('section', 'auth-panel');
  const logo = create('div', 'auth-logo'); logo.append(chatIcon('messages-square'));
  panel.append(logo, create('h1', '', title), create('p', 'muted', subtitle), form);
  page.append(panel);
  root.append(page);
}

function renderSetup() {
  const form = create('form', 'stack-form') as HTMLFormElement;
  form.innerHTML = `
    <label>管理员账号<input name="username" autocomplete="username" minlength="3" maxlength="64" required></label>
    <label>昵称<input name="displayName" autocomplete="nickname" maxlength="80" required></label>
    <label>后台密码<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
    <label>确认密码<input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required></label>
    <button type="submit">创建管理员</button>
    <p class="form-error" id="setupError"></p>
  `;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorNode = form.querySelector<HTMLElement>('#setupError');
    try {
      if (formValue(form, 'password') !== formValue(form, 'confirmPassword')) throw new Error('两次输入的密码不一致');
      await api('/api/auth/setup', jsonBody({
        username: formValue(form, 'username'),
        displayName: formValue(form, 'displayName'),
        password: formValue(form, 'password')
      }));
      await bootstrap();
    } catch (error) {
      if (errorNode) errorNode.textContent = errorMessage(error);
    }
  });
  authPage('创建管理员', '这个账号将成为超级管理员，拥有全部权限。', form);
}

function renderLogin() {
  const form = create('form', 'stack-form') as HTMLFormElement;
  form.innerHTML = `
    <label>账号<input name="username" autocomplete="username" required></label>
    <label>密码<input name="password" type="password" autocomplete="current-password" required></label>
    <button type="submit">登录</button>
    <p class="form-error" id="loginError"></p>
  `;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorNode = form.querySelector<HTMLElement>('#loginError');
    try {
      await api('/api/auth/login', jsonBody({
        username: formValue(form, 'username'),
        password: formValue(form, 'password')
      }));
      await bootstrap();
    } catch (error) {
      if (errorNode) errorNode.textContent = errorMessage(error);
    }
  });
  authPage('登录 Steam Chat', '登录后继续你的 Steam 会话。', form);
}

function renderForcedPassword() {
  const form = create('form', 'stack-form');
  form.innerHTML = '<label>当前密码<input name="oldPassword" type="password" autocomplete="current-password" required></label><label>新密码<input name="newPassword" type="password" autocomplete="new-password" minlength="8" required></label><label>确认新密码<input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required></label><p class="form-error" role="alert"></p><button type="submit">设置新密码</button>';
  form.addEventListener('submit', async event => {
    event.preventDefault();
    try {
      if (formValue(form, 'newPassword') !== formValue(form, 'confirmPassword')) throw new Error('两次输入的密码不一致');
      await api('/api/auth/password', jsonBody({ oldPassword: formValue(form, 'oldPassword'), newPassword: formValue(form, 'newPassword') }));
      await bootstrap();
    } catch (error) { form.querySelector('.form-error')!.textContent = errorMessage(error); }
  });
  authPage('设置新密码', '为保障账号安全，请修改密码后继续。', form, false);
}

function navButton(view: View, label: string) {
  const icons: Record<View, ChatIconName> = { accounts: 'gamepad-2', chat: 'messages-square', users: 'users', roles: 'shield', audit: 'scroll-text', settings: 'settings-2', emotes: 'image' };
  const button = chatIconButton(icons[view], label, state.view === view ? 'is-active' : '');
  button.append(create('span', 'nav-label', label));
  button.addEventListener('click', () => {
    openConsole(view);
  });
  return button;
}

function panel(title: string, className = '') {
  const section = create('section', `panel${className ? ` ${className}` : ''}`);
  section.append(create('h2', 'panel-title', title));
  return section;
}

function renderShell() {
  rememberThread();
  historyScroll?.dispose();
  if (!state.me) {
    renderLogin();
    return;
  }
  if (state.me.forcePasswordChange) { renderForcedPassword(); return; }
  if (!canOpenView(state.view)) state.view = 'chat';
  clear(root);
  root.append(renderChatView());
  const feedback = create('div', 'feedback chat-toast toast');
  feedback.id = 'feedback';
  feedback.dataset.tone = state.feedbackTone;
  feedback.setAttribute('role', 'status');
  feedback.setAttribute('aria-live', state.feedbackTone === 'error' ? 'assertive' : 'polite');
  const feedbackText = create('span', '', state.feedback);
  feedbackText.id = 'feedbackText';
  feedback.append(feedbackText);
  const dismiss = chatIconButton('x', '关闭提示', 'toast-close');
  dismiss.addEventListener('click', () => dismissChatFeedback(feedback));
  feedback.append(dismiss);
  feedback.hidden = state.feedbackTone === 'muted';
  root.append(feedback);
  syncSteamLoginUi();
  void refreshChatData();
  if (state.activeId) void loadHistory();
  requestDurableSync();
  if (state.view !== 'chat') renderConsole(state.view);
  if (state.view === 'chat' && hasPermission('steam.manage')) void loadSteamAccounts();
  ensureWebSocket();
  startStatusPolling();
}

function pageTitle() {
  return consolePages.find(([view]) => view === state.view)?.[1] || '聊天';
}

function pageSubtitle() {
  if (state.view === 'chat') {
    if (!steamOnline()) return 'Steam 未在线，聊天操作已禁用';
    return steamAccessAllowed() ? '好友、群组、历史和实时消息' : '当前后台用户未被授权访问活动 Steam 账户';
  }
  if (state.view === 'users') return '后台用户、会话、角色、资料和 Steam 授权';
  if (state.view === 'accounts') return 'Steam 账户资料、连接状态和授权';
  if (state.view === 'audit') return '关键管理动作和敏感字段脱敏记录';
  if (state.view === 'emotes') return '管理共享图片表情、分组和素材';
  if (state.view === 'settings') return '通知偏好、我的权限与账号安全';
  return '角色、权限和个人覆盖';
}

function renderCurrentView() {
  if (state.view === 'chat') return renderChatView();
  if (state.view === 'users' && hasPermission('user.view')) return renderUsersView();
  if (state.view === 'accounts') return renderSteamAccountsView();
  if (state.view === 'roles') return renderRolesView();
  if (state.view === 'audit' && hasPermission('audit.view')) return renderAuditView();
  if (state.view === 'emotes' && hasPermission('emote.manage')) return renderImageEmotesView();
  return renderSettingsView();
}

const consolePages: Array<[View, string]> = [['accounts', 'Steam 账户'], ['users', '用户'], ['roles', '角色与权限'], ['audit', '审计日志'], ['emotes', '图片表情'], ['settings', '设置']];
let consoleOpener: HTMLElement | null = null;
let consoleDirty = false;
let consoleSave: (() => Promise<void>) | undefined;
let consoleUndo: (() => void) | undefined;
let consoleFocusDispose: (() => void) | null = null;

function canOpenView(view: View) {
  if (view === 'accounts') return ['steam.manage', 'steam.account.manage', 'steam.grant.manage'].some(p => hasPermission(p as Permission));
  if (view === 'users') return hasPermission('user.view');
  if (view === 'roles') return hasPermission('role.manage') || hasPermission('user.view');
  if (view === 'audit') return hasPermission('audit.view');
  if (view === 'emotes') return hasPermission('emote.manage');
  return true;
}

function trapDialogFocus(dialog: HTMLElement, onClose: () => void) {
  const onKey = (event: KeyboardEvent) => {
    const dialogs = [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].filter(node => !node.hidden);
    if (dialogs.at(-1) !== dialog) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); onClose(); }
    if (event.key !== 'Tab') return;
    const items = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')]
      .filter(node => node.getClientRects().length && !node.closest('[hidden]'));
    if (!items.length) { event.preventDefault(); dialog.focus(); return; }
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.shiftKey && index <= 0) { event.preventDefault(); items.at(-1)!.focus(); }
    if (!event.shiftKey && (index === items.length - 1 || index < 0)) { event.preventDefault(); items[0].focus(); }
  };
  dialog.tabIndex = -1;
  document.addEventListener('keydown', onKey, true);
  queueMicrotask(() => (dialog.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)') || dialog).focus());
  return () => document.removeEventListener('keydown', onKey, true);
}

function openDialog(title: string, content: HTMLElement, onSave?: () => void | Promise<void>, saveLabel = '保存') {
  const opener = document.activeElement as HTMLElement | null;
  const scrim = create('div', 'modal-scrim');
  const modal = create('section', 'modal');
  modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-label', title);
  const head = create('header'); head.append(create('h2', '', title));
  const x = chatIconButton('x', '关闭弹窗'); head.append(x);
  const body = create('div', 'modal-body'); body.append(content);
  const foot = create('footer'); const cancel = create('button', 'ghost-btn', onSave ? '取消' : '关闭');
  const error = create('p', 'form-error'); error.setAttribute('role', 'alert'); body.append(error);
  let busy = false;
  const close = () => { if (busy) return; dispose(); scrim.remove(); modal.remove(); if (opener?.isConnected) opener.focus(); };
  x.addEventListener('click', close); cancel.addEventListener('click', close); scrim.addEventListener('click', close); foot.append(cancel);
  if (onSave) {
    const save = create('button', 'primary-btn', saveLabel);
    const submit = async () => {
      if (busy) return;
      const form = content instanceof HTMLFormElement ? content : content.querySelector('form');
      if (form && !form.reportValidity()) return;
      busy = true; save.disabled = true; error.textContent = '';
      try { await onSave(); busy = false; close(); }
      catch (failure) { error.textContent = errorMessage(failure); }
      finally { busy = false; save.disabled = false; }
    };
    save.addEventListener('click', () => void submit());
    content.addEventListener('submit', event => { event.preventDefault(); void submit(); }); foot.append(save);
  }
  modal.append(head, body, foot); root.append(scrim, modal);
  const dispose = trapDialogFocus(modal, close);
  return close;
}

function confirmDialog(message: string): Promise<boolean> {
  return new Promise(resolve => {
    const close = openDialog('确认操作', create('p', '', message), () => { resolve(true); }, '确认');
    const modal = root.querySelector<HTMLElement>('.modal:last-child')!;
    const finish = () => resolve(false);
    modal.querySelector('header button')?.addEventListener('click', finish);
    modal.querySelector('footer button')?.addEventListener('click', finish);
    modal.previousElementSibling?.addEventListener('click', finish);
    const observer = new MutationObserver(() => { if (!modal.isConnected) { observer.disconnect(); resolve(false); } });
    observer.observe(root, { childList: true });
    void close;
  });
}

function setConsoleDirty(dirty: boolean, onSave?: () => Promise<void>, onUndo?: () => void) {
  consoleDirty = dirty; consoleSave = onSave; consoleUndo = onUndo;
  document.querySelector('.savebar')?.remove();
  if (!dirty) return;
  const bar = create('div', 'savebar'); bar.append(create('span', '', '有未保存的更改'));
  const undo = create('button', 'ghost-btn', '撤销');
  undo.addEventListener('click', () => { const reset = consoleUndo; setConsoleDirty(false); reset?.(); });
  const save = create('button', 'primary-btn', '保存');
  save.addEventListener('click', async () => {
    save.disabled = true;
    try { await consoleSave?.(); setConsoleDirty(false); setFeedback('已保存，已写入审计日志', 'ok'); }
    catch (error) { setFeedback(errorMessage(error), 'error'); }
    finally { save.disabled = false; }
  });
  bar.append(undo, save); document.querySelector('.sheet-main')?.append(bar);
}

async function discardConsoleDraft() {
  if (!consoleDirty) return true;
  if (!await confirmDialog('放弃未保存的更改？')) return false;
  const undo = consoleUndo; setConsoleDirty(false); undo?.(); return true;
}

async function openConsole(page: View) {
  if (state.me?.forcePasswordChange) return;
  if (!canOpenView(page)) page = 'chat';
  if (!await discardConsoleDraft()) return;
  if (state.view === 'chat') consoleOpener = document.activeElement as HTMLElement | null;
  state.view = page; localStorage.setItem('steam-chat.view', page);
  if (page === 'chat') { closeConsoleElements(); consoleOpener?.focus(); return; }
  renderConsole(page);
}

function closeConsoleElements() {
  consoleFocusDispose?.(); consoleFocusDispose = null;
  document.querySelector('.sheet')?.remove(); document.querySelector('.sheet-scrim')?.remove();
}

function renderConsole(page: View) {
  closeConsoleElements();
  const scrim = create('div', 'sheet-scrim');
  const sheet = create('section', 'sheet'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', '控制台');
  const links = create('nav', 'sheet-links'); links.setAttribute('aria-label', '控制台页面');
  links.append(create('strong', 'sheet-brand', '控制台'));
  for (const [view, label] of consolePages) if (canOpenView(view)) links.append(navButton(view, label));
  const main = create('div', 'sheet-main');
  const header = create('header', 'sheet-head');
  const copy = create('div'); copy.append(create('h1', '', pageTitle()), create('p', 'muted', pageSubtitle()));
  const close = chatIconButton('x', '关闭控制台'); close.addEventListener('click', () => void openConsole('chat'));
  header.append(copy, close);
  const content = create('div', 'sheet-content'); content.append(renderCurrentView());
  main.append(header, content); sheet.append(links, main); root.append(scrim, sheet);
  scrim.addEventListener('click', () => void openConsole('chat'));
  consoleFocusDispose = trapDialogFocus(sheet, () => void openConsole('chat'));
  if (page === 'users') { void loadUsers(); void loadSteamAccounts(); void loadRoles(); }
  if (page === 'roles') { void loadRoles(); void loadUsers(); }
  if (page === 'accounts') void loadSteamAccounts();
  if (page === 'audit') void loadAuditLogs();
  if (page === 'emotes') void loadImageEmotes();
  if (page === 'settings') void loadStorageHealth();
}

let authorizationRefresh: Promise<void> | null = null;
// Only /api/config can make absence mean false. Auth responses are partial;
// omitted fields cannot erase capabilities already negotiated by this page.
function applyTextCapabilities(config: unknown, authoritative = false): boolean {
  if (!isRecord(config) || Array.isArray(config)) return false;
  const complete = authoritative && typeof config.wsPath === 'string' && /^\/(?!\/)/.test(config.wsPath)
    && ['textSendOperations', 'textSendRecovery', 'textRateLimitRecovery', 'sendOperations'].every(key => config[key] === undefined || typeof config[key] === 'boolean');
  if (complete || typeof config.textSendOperations === 'boolean') state.textSendOperations = config.textSendOperations === true;
  if (complete || typeof config.textSendRecovery === 'boolean') state.textSendRecovery = config.textSendRecovery === true;
  if (complete || typeof config.textRateLimitRecovery === 'boolean') state.textRateLimitRecovery = config.textRateLimitRecovery === true;
  if (state.textSendRecovery === true) state.textSendOperations = true;
  return complete;
}

function refreshMyAuthorization(): Promise<void> {
  if (authorizationRefresh) return authorizationRefresh;
  authorizationRefresh = (async () => {
    const payload = await api('/api/auth/me') as MeResponse;
    state.me = payload.user; state.permissions = payload.permissions || []; state.permissionDetails = payload.permissionDetails || [];
    applyTextCapabilities(payload.config);
    state.imageUploadRecovery = payload.config?.imageUploadRecovery === true;
    // Purge cached content when a peer scope changes, including changes that keep accessAllowed true.
    invalidateChat(); state.conversations = []; state.friends = []; state.groups = [];
    updateSteamStatus(payload.steam || defaultSteamStatus);
    if (!canOpenView(state.view)) void openConsole('chat');
    updateChatLists(); updateChatAvailability(); refreshReactionBars();
    await refreshChatData();
    if (currentSteamGrant()?.scope === 'some' && state.activeId && ![...state.conversations, ...state.friends].some(item => item.id === state.activeId)) deselectConversation();
  })().catch(() => {}).finally(() => { authorizationRefresh = null; });
  return authorizationRefresh;
}

function setTheme(theme: 'auto' | 'light' | 'dark') {
  localStorage.setItem('steam-chat.theme', theme);
  if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = theme;
}

function openMeMenu(anchor: HTMLElement) {
  document.querySelector('.me-menu')?.remove();
  const menu = create('div', 'me-menu menu');
  menu.append(create('strong', 'menu-head', displayName(state.me!)), create('p', 'muted', `@${state.me!.username} · ${state.me!.roleName || '成员'}`));
  const add = (label: string, run: () => void) => { const button = create('button', '', label); button.addEventListener('click', () => { close(); run(); }); menu.append(button); };
  if (hasPermission('steam.manage')) {
    for (const account of state.steamAccounts.filter(item => item.enabled)) add(`切换至 ${account.label || account.steamId}`, () => void connectSteamAccount(account.id));
    if (!state.steamAccounts.length) void loadSteamAccounts().then(() => { if (menu.isConnected && state.steamAccounts.length) { close(); openMeMenu(anchor); } });
  }
  for (const [theme, label] of [['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']] as const) add(`主题 · ${label}`, () => setTheme(theme));
  add('控制台', () => void openConsole(hasPermission('steam.manage') ? 'accounts' : 'settings'));
  add('退出登录', () => void logoutApp());
  const close = () => { menu.remove(); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); };
  const outside = (event: PointerEvent) => { if (!menu.contains(event.target as Node) && !anchor.contains(event.target as Node)) close(); };
  const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { close(); anchor.focus(); } };
  anchor.parentElement!.append(menu); document.addEventListener('pointerdown', outside); document.addEventListener('keydown', key);
  menu.querySelector('button')?.focus();
}

function openPalette() {
  if (!state.me || state.me.forcePasswordChange) return;
  if (document.querySelector('.palette')) return;
  const opener = document.activeElement as HTMLElement | null;
  const scrim = create('div', 'modal-scrim'); const palette = create('section', 'palette');
  palette.setAttribute('role', 'dialog'); palette.setAttribute('aria-modal', 'true'); palette.setAttribute('aria-label', '快速跳转');
  const input = create('input'); input.placeholder = '搜索会话、页面和命令'; input.setAttribute('aria-label', '快速跳转');
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-controls', 'paletteResults'); input.setAttribute('aria-autocomplete', 'list');
  const results = create('div', 'palette-results'); results.id = 'paletteResults'; results.setAttribute('role', 'listbox');
  let selected = 0; let actions: Array<() => void> = [];
  const close = () => { dispose(); palette.remove(); scrim.remove(); opener?.focus(); };
  const mark = () => { [...results.querySelectorAll<HTMLElement>('[role="option"]')].forEach((node, index) => { node.classList.toggle('is-on', index === selected); node.setAttribute('aria-selected', String(index === selected)); if (index === selected) input.setAttribute('aria-activedescendant', node.id); }); };
  const fill = () => {
    clear(results); actions = []; selected = 0;
    const query = input.value.trim().toLocaleLowerCase();
    const add = (label: string, action: () => void) => {
      if (query && !label.toLocaleLowerCase().includes(query)) return;
      const index = actions.length; actions.push(action);
      const button = create('button', '', label); button.tabIndex = -1; button.id = `palette-result-${index}`; button.setAttribute('role', 'option');
      button.addEventListener('pointerdown', event => event.preventDefault()); button.addEventListener('click', () => { close(); action(); }); results.append(button);
    };
    const conversations = new Map([...state.conversations, ...state.friends].map(item => [item.id, resolvedChatEntry(item)]));
    results.append(create('h3', '', '会话'));
    [...conversations.values()].filter(item => [item.name, item.nickname, item.id].some(value => String(value || '').toLocaleLowerCase().includes(query))).slice(0, 8)
      .forEach(item => add(`${item.name || item.id} ${item.nickname || ''} ${item.id}`, () => { void openConsole('chat').then(() => openConversation(item.id, item.name)); }));
    results.append(create('h3', '', '页面'));
    consolePages.filter(([view]) => canOpenView(view)).forEach(([view, label]) => add(label, () => void openConsole(view)));
    results.append(create('h3', '', '命令'));
    if (steamAccessAllowed() && currentSteamGrant()?.scope !== 'some') add('新建会话', () => document.querySelector<HTMLButtonElement>('.new-chat-btn')?.click());
    add('切换主题', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
    add('退出登录', () => void logoutApp()); mark();
  };
  input.addEventListener('input', fill);
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + actions.length) % Math.max(1, actions.length); mark(); }
    if (event.key === 'Enter') { event.preventDefault(); const action = actions[selected]; if (action) { close(); action(); } }
  });
  palette.append(input, results); root.append(scrim, palette); scrim.addEventListener('click', close);
  const dispose = trapDialogFocus(palette, close); fill(); input.focus();
}

let steamLoginRequest: 'qr' | 'cancel' | 'password' | null = null;
let steamLoginRevision = 0;
let steamQrError = '';
let steamQrAttempted = false;

function steamLoginMode() {
  if (state.steam.requiresGuard) return `guard|${state.steam.guardType}|${state.steam.domain}|${state.steam.lastCodeWrong}`;
  return ['logging_in', 'online', 'reconnecting'].includes(state.steam.status) ? 'connected' : 'password';
}

function steamLoginBlocked() {
  return steamLoginRequest !== null || state.steam.status === 'waiting_qr'
    || ['logging_in', 'reconnecting'].includes(state.steam.status) || state.steam.requiresGuard;
}

function steamSummaryDetail() {
  const account = state.steam.activeAccount;
  return state.steam.error || (account ? `${account.label || account.steamId} · ${account.steamId}`
    : state.steam.steamId ? `当前 SteamID：${state.steam.steamId}` : '当前没有可用的 Steam 会话');
}

function renderSteamQrLogin() {
  const section = panel('Steam 扫码登录', 'steam-qr-panel');
  section.id = 'steamQrLogin';
  syncSteamQrLogin(section);
  return section;
}

function syncSteamQrLogin(section: HTMLElement) {
  const waiting = state.steam.status === 'waiting_qr';
  const qr = waiting ? state.steam.qrLogin : null;
  const expired = Boolean(qr && qr.expiresAt <= Date.now());
  const signature = JSON.stringify([waiting, qr, expired, steamLoginRequest, steamQrError, steamQrAttempted,
    state.steam.status, state.steam.requiresGuard, state.steam.error]);
  if (section.dataset.signature === signature) return;
  section.dataset.signature = signature;
  clear(section);
  section.append(create('h2', 'panel-title', 'Steam 扫码登录'));
  const message = create('p', 'steam-qr-message');
  message.setAttribute('role', 'status');
  message.setAttribute('aria-live', 'polite');
  if (steamLoginRequest === 'qr') message.textContent = '正在生成二维码…';
  else if (steamLoginRequest === 'cancel') message.textContent = '正在取消扫码登录…';
  else if (steamQrError) message.textContent = steamQrError;
  else if (expired) message.textContent = '二维码已过期，请重新生成。';
  else if (waiting && qr?.scanned) message.textContent = '已扫码，请在手机 Steam App 中确认登录。';
  else if (waiting) message.textContent = qr?.imageDataUrl ? '请使用手机 Steam App 扫描二维码。' : '正在加载二维码…';
  else if (steamOnline()) message.textContent = 'Steam 已在线；如需登录其他账户，请先退出当前账户。';
  else message.textContent = state.steam.error || '打开手机 Steam App，进入 Steam 令牌页面扫描二维码并确认登录。';
  if (steamQrError || expired || state.steam.error) message.className += ' warn-text';
  section.append(message);
  if (waiting && qr?.imageDataUrl && !expired && !qr.scanned && !steamLoginRequest) {
    const image = create('img', 'steam-qr-image');
    image.src = qr.imageDataUrl;
    image.alt = 'Steam 登录二维码，请使用手机 Steam App 扫描';
    image.width = 256;
    image.height = 256;
    section.append(image, create('p', 'muted', '打开 Steam App → Steam 令牌 → 扫描二维码，然后在手机上确认登录。'));
  }
  const actions = create('div', 'page-actions');
  if (!waiting || expired || steamQrError) {
    const start = create('button', '', steamQrAttempted || expired || state.steam.status === 'error' ? '重新生成二维码' : '扫码登录 Steam');
    start.type = 'button';
    start.disabled = steamLoginRequest !== null || ['logging_in', 'reconnecting', 'online'].includes(state.steam.status) || state.steam.requiresGuard;
    start.addEventListener('click', () => changeSteamQrLogin('POST'));
    actions.append(start);
  }
  if (waiting) {
    const cancel = create('button', 'ghost-btn', '取消扫码登录');
    cancel.type = 'button';
    cancel.disabled = steamLoginRequest !== null;
    cancel.addEventListener('click', () => changeSteamQrLogin('DELETE'));
    actions.append(cancel);
  }
  section.append(actions);
}

function syncSteamLoginUi() {
  const qr = document.querySelector<HTMLElement>('#steamQrLogin');
  if (qr) syncSteamQrLogin(qr);
  document.querySelectorAll<HTMLInputElement | HTMLButtonElement>('.steam-password-login input, .steam-password-login button').forEach(control => {
    control.disabled = steamLoginBlocked();
  });
  document.querySelectorAll<HTMLButtonElement>('.steam-account-connect').forEach(button => {
    button.disabled = steamLoginBlocked() || button.dataset.unavailable === 'true';
  });
  const logout = document.querySelector<HTMLButtonElement>('#steamLogout');
  if (logout) logout.disabled = steamLoginRequest !== null || state.steam.status === 'waiting_qr' || state.steam.status === 'logged_out';
}

async function changeSteamQrLogin(method: 'POST' | 'DELETE') {
  if (!hasPermission('steam.manage') || steamLoginRequest !== null) return;
  if (method === 'POST' && (['logging_in', 'reconnecting', 'online'].includes(state.steam.status) || state.steam.requiresGuard)) return;
  steamLoginRequest = method === 'POST' ? 'qr' : 'cancel';
  steamLoginRevision++;
  steamQrError = '';
  if (method === 'POST') steamQrAttempted = true;
  syncSteamLoginUi();
  try {
    if (method === 'POST' && state.steam.status === 'waiting_qr') {
      try {
        const cancelled = await api('/api/steam/login/qr', { method: 'DELETE' });
        updateSteamStatus(cancelled as SteamStatus);
      } catch (error) {
        // The server may already have expired the QR while the browser still displays its last poll.
        if (!isRecord(error) || error.status !== 409) throw error;
      }
    }
    const status = await api('/api/steam/login/qr', { method });
    updateSteamStatus(status as SteamStatus);
  } catch (error) {
    steamQrError = errorMessage(error);
    setFeedback(steamQrError, 'error');
  } finally {
    steamLoginRequest = null;
    steamLoginRevision++;
    syncSteamLoginUi();
  }
}

async function submitSteamPassword(form: HTMLFormElement, path: string) {
  if (steamLoginBlocked()) return;
  const rawLogonID = formValue(form, 'logonID').trim();
  const body = jsonBody({
    accountName: formValue(form, 'accountName'), password: formValue(form, 'password'),
    label: formValue(form, 'label'), ...(rawLogonID ? { logonID: Number(rawLogonID) } : {})
  });
  steamLoginRequest = 'password';
  steamLoginRevision++;
  syncSteamLoginUi();
  try {
    const status = await api(path, body);
    updateSteamStatus(status as SteamStatus);
    form.reset();
    if (state.view === 'accounts') await loadSteamAccounts();
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  } finally {
    steamLoginRequest = null;
    steamLoginRevision++;
    syncSteamLoginUi();
  }
}

function renderSteamView() {
  const view = create('div', 'steam-view');
  view.id = 'steamConnectionView';
  const summary = create('section', 'status-panel');
  const statusText = create('strong', '', steamLabel());
  statusText.id = 'steamSummaryStatus';
  const detail = create('p', 'muted', steamSummaryDetail());
  detail.id = 'steamSummaryDetail';
  summary.append(statusText, detail);
  view.append(summary);

  if (!hasPermission('steam.manage')) {
    const access = panel('访问状态', 'status-note-panel');
    const accessDenied = steamOnline() && !steamAccessAllowed();
    const accessText = !steamOnline()
      ? 'Steam 未在线，等待管理员连接 Steam。'
      : accessDenied ? '当前账号未被授权访问活动 Steam 账户。' : '普通用户只能在 Steam 在线且被授权后使用聊天。';
    access.append(create('p', accessDenied ? 'warn-text' : 'muted', accessText));
    view.append(access);
    return view;
  }

  if (hasPermission('steam.manage')) view.append(renderSteamQrLogin());
  if (state.steam.requiresGuard) {
    const guardPanel = panel('Steam Guard', 'form-panel');
    const guardForm = create('form', 'inline-form') as HTMLFormElement;
    const guardText = state.steam.guardType === 'email'
      ? `邮箱验证码${state.steam.domain ? `：${state.steam.domain}` : ''}`
      : '手机 2FA 验证码';
    const codeLabel = create('label', '', guardText);
    const codeInput = create('input') as HTMLInputElement;
    codeInput.name = 'code';
    codeInput.autocomplete = 'one-time-code';
    codeInput.required = true;
    const submit = create('button', '', '提交验证');
    submit.type = 'submit';
    codeLabel.append(codeInput);
    guardForm.append(codeLabel, submit);
    if (state.steam.lastCodeWrong) guardForm.prepend(create('p', 'warn-text', '上一次验证码被拒绝，请等待新的验证码后再提交。'));
    guardForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        const result = await api('/api/steam/guard', jsonBody({ code: formValue(guardForm, 'code') }));
        updateSteamStatus(result as SteamStatus);
        renderShell();
      } catch (error) {
        setFeedback(errorMessage(error), 'error');
      }
    });
    guardPanel.append(guardForm);
    view.append(guardPanel);
  } else if (!['logging_in', 'online', 'reconnecting'].includes(state.steam.status)) {
    const loginPanel = panel('登录 Steam', 'form-panel');
    const loginForm = create('form', 'stack-form narrow-form steam-password-login') as HTMLFormElement;
    loginForm.innerHTML = `
      <label>显示名称<input name="label" autocomplete="off" placeholder="例如：客服一号"></label>
      <label>Steam 账号<input name="accountName" autocomplete="username" required></label>
      <label>Steam 密码<input name="password" type="password" autocomplete="current-password" required></label>
      <label>Logon ID<input name="logonID" inputmode="numeric" placeholder="留空使用后台固定值"></label>
      <button type="submit">登录 Steam</button>
    `;
    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      await submitSteamPassword(loginForm, '/api/steam/login');
    });
    loginPanel.append(loginForm);
    view.append(loginPanel);
  }

  const actions = create('div', 'page-actions');
  const logout = create('button', 'danger-btn', '退出 Steam 并删除 token');
  logout.id = 'steamLogout';
  logout.type = 'button';
  logout.disabled = state.steam.status === 'logged_out';
  logout.addEventListener('click', async () => {
    try {
      const result = await api('/api/steam/logout', { method: 'POST' });
      updateSteamStatus(result as SteamStatus);
      renderShell();
    } catch (error) {
      setFeedback(errorMessage(error), 'error');
    }
  });
  actions.append(logout);
  view.append(actions);
  return view;
}

function renderUsersView() {
  return consoleRenderUsersView();
}

function renderUserTable(container: HTMLElement) {
  consoleRenderUserTable(container);
}

function renderUserDetail(user: User): HTMLElement | null {
  return consoleRenderUserDetail(user);
}

async function loadUsers() {
  await consoleLoadUsers();
}

async function editUserProfile(user: User) {
  consoleEditUser(user);
}

async function patchUser(id: number, patch: Record<string, unknown>) {
  try {
    await consolePatchUser(id, patch);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

async function resetUserPassword(id: number) {
  consoleResetPassword(id);
}

async function loadUserSessions(id: number) {
  try {
    await consoleLoadSessions(id);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

async function revokeSession(userId: number, sessionId: string) {
  try {
    await consoleRevokeSession(userId, sessionId);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

async function revokeUserSessions(userId: number) {
  try {
    await consoleRevokeSession(userId);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

async function loadUserSteamAccounts(id: number) {
  try {
    await consoleLoadUserGrants(id);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

async function saveUserSteamAccounts(id: number, steamAccountIds: number[]) {
  try {
    await consoleSaveLegacyGrants(id, steamAccountIds);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

async function deleteUser(id: number) {
  try {
    await consoleDeleteUser(id);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

function renderSteamAccountsView() {
  return consoleRenderSteamAccountsView();
}

function renderSteamAccountTable(container: HTMLElement) {
  consoleRenderSteamAccountTable(container);
}

async function loadSteamAccounts() {
  await consoleLoadSteamAccounts();
}

async function connectSteamAccount(id: number) {
  try {
    await consoleConnectSteamAccount(id);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

async function editSteamAccount(account: SteamAccount) {
  consoleEditSteamAccount(account);
}

async function patchSteamAccount(id: number, patch: Record<string, unknown>) {
  try {
    await consolePatchSteamAccount(id, patch);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

async function logoutSteamAccount(id: number) {
  try {
    await consoleLogoutSteamAccount(id);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

async function deleteSteamAccount(id: number) {
  try {
    await consoleDeleteSteamAccount(id);
  } catch (error) {
    setFeedback(errorMessage(error), 'error');
  }
}

function renderAuditView() {
  return consoleRenderAuditView();
}

function renderAuditTable(container: HTMLElement) {
  consoleRenderAuditTable(container);
}

async function loadAuditLogs() {
  await consoleLoadAuditLogs();
}

type AppInstallEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};
let pendingAppInstall: AppInstallEvent | null = null;
let installSetup = false;
type ShellDescriptor = { type: 'steam-chat-shell-ready'; shellId: string; appUrl: string };
let shellRegistration: ServiceWorkerRegistration | null = null;
let pendingShell: ShellDescriptor | null = null;
let pendingShellWorker: MessageEventSource | null = null;
let shellBootstrapDone = false;
let shellLastInteraction = Date.now();
let shellLastUpdateCheck = 0;
let shellUpdateChecking = false;
let shellReloading = false;
const shellDirtyForms = new WeakSet<HTMLFormElement>();

function documentAppUrl(): string | null {
  const scripts = [...document.querySelectorAll<HTMLScriptElement>('script[src]')].map(node => {
    try { return new URL(node.src, location.href); } catch { return null; }
  }).filter(url => url?.origin === location.origin && url.pathname === '/app.js');
  return scripts.length === 1 && /^\?v=[a-f0-9]{16}$/.test(scripts[0]!.search) && !scripts[0]!.hash
    ? `${scripts[0]!.pathname}${scripts[0]!.search}` : null;
}

function validateShellDescriptor(value: unknown): ShellDescriptor | null {
  if (!isRecord(value) || Object.keys(value).sort().join(',') !== 'appUrl,shellId,type'
    || value.type !== 'steam-chat-shell-ready' || typeof value.shellId !== 'string' || !/^[a-f0-9]{16}$/.test(value.shellId)
    || typeof value.appUrl !== 'string' || !/^\/app\.js\?v=[a-f0-9]{16}$/.test(value.appUrl)) return null;
  const target = new URL(value.appUrl, location.href);
  if (target.origin !== location.origin || target.pathname !== '/app.js') return null;
  return value as ShellDescriptor;
}

function shellReloadSafe(): boolean {
  if (!shellBootstrapDone || shellReloading || !state.me || state.me.forcePasswordChange || state.view !== 'chat'
    || !['/', '/index.html'].includes(location.pathname) || !document.querySelector('#chatLayout')
    || document.visibilityState !== 'visible' || Date.now() - shellLastInteraction < 15000 || consoleDirty
    || apiRequestsInFlight || authorizationRefresh || historyBusy || conversationsBusy || imageEmoteBusy
    || imageDrafts.size || pendingImageReaders.size || imageTransfers.size || composerSending.size
    || textBatchBusy.size || pausedTextBatches.size || textOperationRequests.size || imageOperationRequests.size
    || document.querySelector('.sheet, .modal, .palette, .me-menu, [aria-modal="true"]:not([hidden]), dialog[open]')
    || activeChatFloatingPanels.size) return false;
  for (const node of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
    if (node.value || 'checked' in node && node.checked !== node.defaultChecked) return false;
  }
  if ([...document.querySelectorAll<HTMLFormElement>('form')].some(form => shellDirtyForms.has(form))
    || [...document.querySelectorAll<HTMLElement>('[contenteditable="true"]')].some(node => node.textContent)) return false;
  for (const entry of outgoingMessages.values()) {
    const image = entry as ImageOperationEntry;
    if (entry.state !== 'sent' || !entry.eventId || entry.textOperationBusy || entry.textQuery || entry.textCheckBusy
      || entry.textQueued || entry.textRecovery?.recovering || image.operationBusy || image.operationQueryBusy
      || image.operationCancelBusy || image.imageReading || entry.textBatch?.running
      || entry.textBatch && (entry.textBatch.paused || entry.textBatch.next < entry.textBatch.entries.length)) return false;
  }
  return true;
}

function maybeReloadShell(): boolean {
  if (!pendingShell) return false;
  let notice = document.querySelector<HTMLElement>('#shellUpdateStatus');
  if (!notice) {
    notice = create('div', 'muted', '应用有更新；空闲时将自动更新，也可稍后重新打开。');
    notice.id = 'shellUpdateStatus'; notice.setAttribute('role', 'status'); root.append(notice);
  }
  if (pendingShellWorker !== (shellRegistration?.active || navigator.serviceWorker.controller)) return false;
  const current = documentAppUrl();
  if (!current || current === pendingShell.appUrl || !shellReloadSafe()) return false;
  // No asynchronous boundary may separate the final draft/context check and reload.
  if (!shellReloadSafe() || documentAppUrl() !== current) return false;
  shellReloading = true;
  location.reload();
  return true;
}

function requestShellInfo() {
  // Activation deliberately need not claim the old document. Ask the worker
  // that will serve the next navigation, even while this page has an old controller.
  (shellRegistration?.active || navigator.serviceWorker.controller)?.postMessage({ type: 'steam-chat-shell-info' });
}

function checkShellUpdate() {
  if (!shellRegistration || shellUpdateChecking || document.visibilityState !== 'visible' || Date.now() - shellLastUpdateCheck < 60000) return;
  shellLastUpdateCheck = Date.now(); shellUpdateChecking = true;
  void shellRegistration.update().then(() => requestShellInfo()).catch(() => {}).finally(() => { shellUpdateChecking = false; });
}

function setupShellUpdates() {
  navigator.serviceWorker.addEventListener('message', event => {
    if (!event.source || event.source !== (shellRegistration?.active || navigator.serviceWorker.controller)) return;
    const descriptor = validateShellDescriptor(event.data);
    if (!descriptor) return;
    if (documentAppUrl() === descriptor.appUrl) {
      pendingShell = null; pendingShellWorker = null;
      document.querySelector('#shellUpdateStatus')?.remove();
      return;
    }
    pendingShell = descriptor;
    pendingShellWorker = event.source;
    maybeReloadShell();
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => { pendingShell = null; pendingShellWorker = null; requestShellInfo(); });
  for (const name of ['pointerdown', 'pointermove', 'keydown', 'input', 'change', 'focusin', 'wheel', 'touchstart', 'scroll']) document.addEventListener(name, event => {
    shellLastInteraction = Date.now();
    if (name === 'input' || name === 'change') {
      const form = (event.target as HTMLElement | null)?.closest<HTMLFormElement>('form');
      if (form) shellDirtyForms.add(form);
    }
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { shellLastInteraction = Date.now(); requestShellInfo(); checkShellUpdate(); }
  });
  setInterval(() => { checkShellUpdate(); maybeReloadShell(); }, 5000);
  void navigator.serviceWorker.ready.then(registration => { shellRegistration = registration; requestShellInfo(); checkShellUpdate(); }).catch(() => {});
}

function setupAppInstallation() {
  if (installSetup) return;
  installSetup = true;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    pendingAppInstall = event as AppInstallEvent;
    updateAppInstallation();
  });
  window.addEventListener('appinstalled', () => {
    pendingAppInstall = null;
    updateAppInstallation(true);
  });
  if ('serviceWorker' in navigator && window.isSecureContext) {
    setupShellUpdates();
    void navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // Installation UI remains useful even when a browser blocks service workers.
    });
  }
}

function updateAppInstallation(installed = false) {
  const button = document.querySelector<HTMLButtonElement>('#installApp');
  if (!button) return;
  const standalone = installed || window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone;
  button.textContent = standalone ? '已在应用窗口中打开' : pendingAppInstall ? '安装 Steam Chat' : '查看安装方法';
  button.disabled = Boolean(standalone);
  const card = button.closest<HTMLElement>('.panel');
  if (card) card.hidden = Boolean(standalone) || !pendingAppInstall;
}

function appInstallationPanel() {
  const section = panel('安装应用', 'form-panel');
  const button = create('button', 'ghost-btn', '安装 Steam Chat');
  button.id = 'installApp'; button.type = 'button';
  const instructions = create('p', 'muted', '安装到桌面或主屏幕后，可用独立窗口打开 Steam Chat。');
  button.addEventListener('click', async () => {
    const prompt = pendingAppInstall;
    if (!prompt) {
      instructions.textContent = 'Chrome / Edge：打开浏览器菜单，选择“安装应用”。iPhone / iPad：在 Safari 中点击分享，再选择“添加到主屏幕”。Mac Safari：在文件菜单中选择“添加到程序坞”。若没有安装选项，请使用支持安装的浏览器并通过 HTTPS 打开。';
      return;
    }
    pendingAppInstall = null;
    button.disabled = true;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      instructions.textContent = choice.outcome === 'accepted' ? '已接受安装，请从桌面或应用列表打开。' : '已取消安装，可以稍后从浏览器菜单安装。';
    } catch { instructions.textContent = '无法启动安装，请从浏览器菜单安装或添加到主屏幕。'; }
    updateAppInstallation();
  });
  section.append(instructions, button, create('p', 'muted', '安装后仍需联网。关闭应用后的消息推送暂不支持。'));
  queueMicrotask(() => updateAppInstallation());
  return section;
}

function renderSettingsView() {
  const view = create('div', 'account-view settings-view');
  const notifications = panel('消息通知', 'form-panel');
  notifications.append(
    create('p', 'muted', '开启后，网页在后台或正在查看其他会话时，新消息会触发桌面通知。点击通知可打开对应会话。'),
    desktopNotificationControl(),
    notificationSoundControls(),
    create('p', 'muted', '此偏好仅保存在当前浏览器。需要允许浏览器和系统通知，并保持网页打开。通知不显示消息正文。')
  );
  view.append(notifications);
  const backgroundOnly = create('input'); backgroundOnly.type = 'checkbox';
  backgroundOnly.checked = localStorage.getItem('steam-chat.notify-background-only') === 'true';
  backgroundOnly.addEventListener('change', () => localStorage.setItem('steam-chat.notify-background-only', String(backgroundOnly.checked)));
  const backgroundLabel = create('label', 'check-label'); backgroundLabel.append(backgroundOnly, create('span', '', '仅在页面不在前台时提醒')); notifications.append(backgroundLabel);
  const permissions = panel('我的权限', 'form-panel');
  permissions.append(create('span', 'badge accent', state.me?.roleName || '成员'));
  const tags = create('div', 'chips');
  const sources: Record<string, string> = { super: '超级管理员', role: '来自角色', grant: '个人授予', revoke: '个人收回', implied: '由管理用户权限赋予' };
  for (const permission of state.permissions) {
    const detail = state.permissionDetails.find(item => item.permission === permission);
    const tag = create('span', 'badge mono', `${detail?.source === 'grant' ? '+ ' : ''}${permission}`);
    tag.title = sources[detail?.source || 'role'] || '来自角色'; tags.append(tag);
  }
  permissions.append(tags);
  const grant = currentSteamGrant();
  if (grant) permissions.append(create('p', '', `${chatAccountName()} · ${{ read: '只读', chat: '聊天', full: '完整' }[grant.level]} · ${grant.scope === 'some' ? `仅 ${grant.peerCount || 0} 位指定好友` : '全部会话'} · ${grant.expiresAt ? `至 ${new Date(grant.expiresAt).toLocaleDateString('zh-CN')}` : '永久'}`));
  else permissions.append(create('p', 'muted', '当前活动账户暂无 Steam 授权'));
  view.append(permissions);
  const accountPanel = panel('账号安全 · 修改密码', 'form-panel');
  const form = create('form', 'stack-form narrow-form') as HTMLFormElement;
  form.innerHTML = `
    <label>当前密码<input name="oldPassword" type="password" autocomplete="current-password" required></label>
    <label>新密码<input name="newPassword" type="password" autocomplete="new-password" minlength="8" required></label>
    <button type="submit">修改密码</button>
  `;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await api('/api/auth/password', jsonBody({
        oldPassword: formValue(form, 'oldPassword'),
        newPassword: formValue(form, 'newPassword')
      }));
      form.reset();
      setFeedback('密码已修改', 'ok');
    } catch (error) {
      setFeedback(errorMessage(error), 'error');
    }
  });
  if (hasPermission('self.password.change')) accountPanel.append(form);
  else accountPanel.append(create('p', 'muted', '你没有修改自己密码的权限'));
  const logoutOthers = create('button', 'ghost-btn', '退出其他设备');
  logoutOthers.addEventListener('click', async () => {
    if (!await confirmDialog('退出其他设备？其他设备需要重新登录。')) return;
    try {
      await api('/api/auth/logout-all', jsonBody({ keepCurrentSession: true }));
      setFeedback('其他设备已退出登录', 'ok');
    } catch (error) { setFeedback(errorMessage(error), 'error'); }
  });
  accountPanel.append(logoutOthers);
  view.append(accountPanel);
  view.append(appInstallationPanel());
  const storage = panel('消息存储', 'form-panel');
  const detail = create('p', 'muted', storageHealthText(storageHealth)); detail.id = 'storageDetails';
  const refresh = create('button', 'ghost-btn', '刷新状态'); refresh.addEventListener('click', () => void loadStorageHealth());
  storage.append(detail, refresh); view.append(storage);
  return view;
}

function renderChatView() {
  for (const close of activeChatFloatingPanels) close();
  closeThreadDatePopover?.();
  document.removeEventListener('pointerdown', dismissFriendDetailsFromPointer, true);
  document.removeEventListener('keydown', dismissFriendDetailsFromKey, true);
  const view = create('div', 'shell chat-layout');
  view.id = 'chatLayout';
  view.dataset.mobile = state.chatPanel;
  view.dataset.mobilePanel = state.chatPanel;
  view.dataset.hasConversation = String(Boolean(state.activeId));
  const lists = create('aside', 'clist chat-lists');
  lists.setAttribute('aria-label', '会话列表');

  const listHead = create('header', 'ctop');
  const me = create('button', 'me-btn');
  me.type = 'button';
  me.title = '我的账号与控制台';
  me.setAttribute('aria-label', me.title);
  me.setAttribute('aria-haspopup', 'menu');
  me.append(renderAvatar(null, state.me ? displayName(state.me) : '?', 'av avatar sm'));
  me.addEventListener('click', () => openMeMenu(me));
  const search = create('button', 'jump');
  search.type = 'button';
  search.title = '搜索会话与页面（Ctrl/⌘ K）';
  search.setAttribute('aria-label', '搜索或跳转 ⌘ K');
  search.append(chatIcon('search'), create('span', '', '搜索或跳转'), create('kbd', '', '⌘ K'));
  search.addEventListener('click', () => openPalette());
  const newConversation = chatIconButton('plus', '新建会话', 'icon-btn new-chat-btn');
  newConversation.dataset.newConversation = '';
  newConversation.hidden = currentSteamGrant()?.scope === 'some';
  newConversation.disabled = !grantAtLeast('read');
  if (newConversation.disabled) newConversation.title = '当前账户没有聊天访问授权';
  newConversation.addEventListener('click', openNewConversationDialog);
  listHead.append(me, search, newConversation);

  const tabList = create('div', 'conv-tabs chat-tabs');
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', '会话分类');
  const tabLabels: Array<[ChatListTab, string]> = [['recent', '全部'], ['unread', '未读'], ['friends', '好友'], ['groups', '群组']];
  if (currentSteamGrant()?.scope === 'some' && state.chatListTab === 'groups') state.chatListTab = 'recent';
  for (const [tab, label] of tabLabels) {
    const button = create('button', state.chatListTab === tab ? 'is-active is-on' : '', label);
    button.type = 'button';
    button.dataset.chatTab = tab;
    button.hidden = tab === 'groups' && currentSteamGrant()?.scope === 'some';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', 'chatListSections');
    button.setAttribute('aria-selected', String(state.chatListTab === tab));
    button.tabIndex = state.chatListTab === tab ? 0 : -1;
    button.addEventListener('click', () => {
      state.chatListTab = tab;
      localStorage.setItem('steam-chat.list-tab', tab);
      updateChatTabs();
      updateChatLists();
    });
    button.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const tabs = Array.from(tabList.querySelectorAll<HTMLButtonElement>('[data-chat-tab]')).filter(item => !item.hidden);
      const index = tabs.indexOf(button);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      tabs[next]?.click();
      tabs[next]?.focus();
    });
    tabList.append(button);
  }

  const scope = create('div', 'scope-note');
  scope.id = 'chatScopeNote';
  scope.setAttribute('role', 'status');
  const listBody = create('div', 'conv-list conversation-list');
  listBody.id = 'chatListSections';
  listBody.setAttribute('role', 'tabpanel');
  renderChatListSections(listBody);

  const account = create('button', 'cstatus chat-account');
  account.type = 'button';
  account.title = '打开控制台';
  const statusDot = create('span', 'dot status-dot');
  statusDot.dataset.status = state.steam.status;
  statusDot.setAttribute('aria-hidden', 'true');
  const accountStatus = create('span', 'sr-only');
  accountStatus.id = 'chatAccountStatus';
  accountStatus.textContent = chatAccountLabel();
  accountStatus.title = chatAccountLabel();
  accountStatus.setAttribute('aria-label', chatAccountLabel());
  accountStatus.dataset.status = state.steam.status;
  const accountCopy = create('span', 'chat-account-copy');
  const accountName = create('strong', '', chatAccountName());
  accountName.id = 'chatAccountName';
  accountCopy.append(accountName, accountStatus);
  account.append(statusDot, accountCopy, create('span', 'console-link', '控制台 ›'));
  account.addEventListener('click', () => openConsole(hasPermission('steam.manage') ? 'accounts' : 'settings'));
  lists.append(listHead, tabList, scope, listBody, account);

  const thread = create('main', 'cthread thread');
  thread.setAttribute('role', 'region'); thread.setAttribute('aria-label', '会话区');
  const head = create('header', 'thread-head');
  head.id = 'threadHead';
  renderThreadHeader(head);
  const messages = create('div', 'messages');
  messages.id = 'messages';
  messages.setAttribute('role', 'log');
  messages.setAttribute('aria-live', 'polite');
  messages.setAttribute('aria-relevant', 'additions');
  messages.setAttribute('aria-label', '聊天消息');
  const health = create('div', 'banner-warn storage-health');
  health.id = 'storageHealth';
  health.hidden = true;
  health.tabIndex = 0;
  health.title = '查看消息存储详情';
  health.setAttribute('role', 'status');
  health.setAttribute('aria-live', 'polite');
  const healthCopy = create('span', 'storage-health-copy');
  const healthDetails = create('button', '', '详情');
  healthDetails.type = 'button';
  healthDetails.title = '查看消息存储详情';
  health.append(healthCopy, healthDetails);
  health.addEventListener('click', () => openConsole('settings'));
  health.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openConsole('settings'); }
  });
  const composer = renderComposer();
  const drop = create('div', 'drop-overlay');
  drop.hidden = true;
  drop.append(chatIcon('image'), create('strong', '', '释放发送图片'), create('span', '', `发送给 ${state.activeName || state.activeId}`));
  let dragDepth = 0;
  const canDrop = () => grantAtLeast('full') && steamOnline() && Boolean(state.activeId) && !isCommunityGroup();
  thread.addEventListener('dragenter', event => {
    if (!event.dataTransfer?.types.includes('Files') || !canDrop()) return;
    event.preventDefault();
    dragDepth += 1;
    drop.hidden = false;
    const recipient = drop.querySelector('span:last-child');
    if (recipient) recipient.textContent = `发送给 ${state.activeName || state.activeId}`;
  });
  thread.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) drop.hidden = true; });
  thread.addEventListener('dragover', event => {
    if (!event.dataTransfer?.types.includes('Files') || !canDrop()) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  thread.addEventListener('drop', () => { dragDepth = 0; drop.hidden = true; });
  thread.append(head, health, messages, renderHistoryTools(), composer, drop);
  view.append(lists, thread);
  syncChatListCollapsed(view);
  updateChatScopeNote(scope);
  view.dataset.detailsOpen = String(state.friendDetailsOpen && Boolean(state.activeId));
  setTimeout(() => {
    if (state.activeId) {
      const restored = restoreThread();
      if (durableSyncCursor && !historyDetached) void loadHistory('latest', '', { preserve: restored, cacheRefresh: restored });
      else if (durableSyncCursor && historyDetached && historyCacheRebase) void loadHistory('date', historyAt);
    }
    else renderHistory([]);
    updateChatAvailability();
    syncFriendDetails();
    updateHistoryControls();
    updateStorageHealth();
    void loadStorageHealth();
  }, 0);
  return view;
}

const activeChatFloatingPanels = new Set<() => void>();

function openNewConversationDialog() {
  if (!grantAtLeast('read') || currentSteamGrant()?.scope === 'some') return;
  const content = create('form', 'stack-form new-chat-form');
  const label = create('label', '', 'SteamID64');
  const target = create('input');
  target.name = 'target';
  target.inputMode = 'numeric';
  target.autocomplete = 'off';
  target.placeholder = 'SteamID64';
  target.pattern = '[0-9]{17,18}';
  target.required = true;
  label.append(target);
  const friends = create('div', 'new-chat-friends');
  for (const friend of state.friends) {
    const choice = create('button', 'conv list-item', friend.name || friend.id);
    choice.type = 'button';
    choice.addEventListener('click', () => { close(); openConversation(friend.id, friend.name || friend.id); });
    friends.append(choice);
  }
  content.append(label, create('p', 'hint', '输入 SteamID64，或从好友中选择。'), friends);
  const close = openDialog('新建会话', content, () => {
    openConversation(target.value.trim());
  }, '打开会话');
  target.focus();
}

function updateChatScopeNote(note = document.querySelector<HTMLElement>('#chatScopeNote')) {
  const statusDot = document.querySelector<HTMLElement>('.cstatus > .status-dot');
  if (statusDot) statusDot.dataset.status = state.steam.status;
  if (!note) return;
  const grant = currentSteamGrant();
  const expiry = grant?.expiresAt ? Date.parse(grant.expiresAt) : NaN;
  const expiring = Number.isFinite(expiry) && expiry - Date.now() < 7 * 86400000;
  note.hidden = !grant || (grant.level === 'full' && grant.scope === 'all' && !expiring);
  note.classList.toggle('is-warning', expiring);
  const levels = { read: '只读', chat: '聊天', full: '完整' };
  note.textContent = grant ? `${chatAccountName()}：${levels[grant.level]} · ${grant.scope === 'some' ? `仅 ${grant.peerCount || 0} 位指定好友` : '全部会话'}${grant.expiresAt ? ` · 至 ${new Date(grant.expiresAt).toLocaleDateString('zh-CN')}` : ''}` : '';
}

function renderChatListSections(container: HTMLElement) {
  const existing = new Map(Array.from(container.children).filter(row => (row as HTMLElement).dataset.peerId)
    .map(row => [(row as HTMLElement).dataset.peerId, row as HTMLElement]));
  const desired: HTMLElement[] = [];
  const items = filterChatEntries(chatEntriesForActiveTab(), state.chatQuery);
  if (!items.length) {
    const empty = create('div', 'conversation-empty empty-state');
    empty.append(create('strong', '', !grantAtLeast('read') ? '此账号尚无聊天访问权限'
      : state.chatQuery.trim() ? '没有匹配的会话' : state.chatListTab === 'unread' ? '没有未读会话' : '还没有会话'));
    if (!grantAtLeast('read')) empty.append(create('span', '', '请联系管理员分配 Steam 授权。'));
    else if (!state.chatQuery.trim() && state.chatListTab === 'recent' && currentSteamGrant()?.scope !== 'some') {
      const start = create('button', 'btn primary', '新建会话');
      start.type = 'button';
      start.addEventListener('click', openNewConversationDialog);
      empty.append(start);
    }
    desired.push(empty);
  }
  for (const item of items) {
    const signature = JSON.stringify([item.name, item.avatar, item.preview, item.updatedAt, item.gameName,
      item.clanId, item.clanid, item.online, item.personaState, state.unreadCounts[item.id] || 0, state.chatListTab,
      state.chatListCollapsed, formatConversationTime(item.updatedAt)]);
    let row = existing.get(item.id);
    if (!row || row.dataset.signature !== signature) {
      row = renderListItem(item); row.dataset.peerId = item.id; row.dataset.signature = signature;
    }
    row.className = `conv list-item${item.id === state.activeId ? ' is-active' : ''}`;
    row.setAttribute('aria-current', String(item.id === state.activeId));
    desired.push(row);
  }
  if (state.chatListTab === 'recent' && conversationsBefore) {
    const more = create('button', 'ghost-btn conversations-more', conversationsBusy ? '加载中…' : '加载更多会话');
    more.type = 'button';
    more.disabled = conversationsBusy;
    more.addEventListener('click', () => void loadConversations(true));
    desired.push(more);
  }
  const retained = new Set(desired);
  for (const row of Array.from(container.children)) if (!retained.has(row as HTMLElement)) row.remove();
  desired.forEach((row, index) => { if (container.children[index] !== row) container.insertBefore(row, container.children[index] || null); });
}

function filterChatEntries(items: ListEntry[], query: string): ListEntry[] {
  const normalized = query.trim().toLocaleLowerCase('zh-CN');
  if (!normalized) return items;
  return items.filter((item) => [item.name, item.id, item.preview, item.nickname]
    .some((value) => String(value || '').toLocaleLowerCase('zh-CN').includes(normalized)));
}

function resolvedChatEntry(entry: ListEntry): ListEntry {
  const persona = state.friends.find(item => item.id === entry.id) || state.groups.find(item => item.id === entry.id);
  if (!persona) return entry;
  const name = persona.name && persona.name !== entry.id && persona.name !== 'Unknown' ? persona.name : entry.name || entry.id;
  return { ...entry, ...persona, id: entry.id, name, avatar: persona.avatar || entry.avatar,
    preview: entry.preview, updatedAt: entry.updatedAt };
}

function chatEntriesForActiveTab() {
  if (!grantAtLeast('read')) return [];
  const grant = currentSteamGrant();
  const allowed = (item: ListEntry) => grant?.scope !== 'some' || (!isCommunityGroup(item.id)
    && (!grant.peers || grant.peers.includes(item.id)));
  if (state.chatListTab === 'friends') return state.friends.filter(allowed);
  if (state.chatListTab === 'groups') return grant?.scope === 'some' ? [] : state.groups;
  const closed = readClosedConversations();
  return state.conversations.filter((entry) => allowed(entry) && !isConversationClosed(entry, closed)
    && (state.chatListTab !== 'unread' || state.unreadCounts[entry.id] > 0)).map(resolvedChatEntry);
}

// Closed recent conversations are a per-browser preference keyed by Steam account.
// Each entry stores the conversation's last message time (server clock) when it was
// closed, so any newer message brings the conversation back.
const closedConversationsStorageKey = 'steam-chat.closed-conversations';

function closedConversationKey(id: string) {
  return `${state.steam.activeAccount?.steamId || state.steam.steamId || ''}|${id}`;
}

function readClosedConversations(): Record<string, number> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(closedConversationsStorageKey) || '{}');
    return isRecord(value) ? value as Record<string, number> : {};
  } catch {
    return {};
  }
}

function writeClosedConversations(closed: Record<string, number>) {
  const entries = Object.entries(closed).sort((left, right) => right[1] - left[1]).slice(0, 500);
  localStorage.setItem(closedConversationsStorageKey, JSON.stringify(Object.fromEntries(entries)));
}

function isConversationClosed(entry: ListEntry, closed: Record<string, number>) {
  const closedAt = closed[closedConversationKey(entry.id)];
  return typeof closedAt === 'number' && conversationTimestamp(entry.updatedAt) <= closedAt;
}

function closeConversation(id: string) {
  const entry = state.conversations.find((item) => item.id === id);
  if (!entry) return;
  const closed = readClosedConversations();
  closed[closedConversationKey(id)] = conversationTimestamp(entry.updatedAt);
  writeClosedConversations(closed);
  if (id === state.activeId) deselectConversation();
  updateChatLists();
  setFeedback(`已关闭会话「${resolvedChatEntry(entry).name || id}」，有新消息时会重新出现。`, 'ok');
}

function reopenConversation(id: string) {
  const closed = readClosedConversations();
  const key = closedConversationKey(id);
  if (!(key in closed)) return;
  delete closed[key];
  writeClosedConversations(closed);
}

function deselectConversation() {
  state.activeId = '';
  state.activeName = '';
  state.friendDetailsOpen = false;
  state.chatPanel = 'list';
  localStorage.removeItem('steam-chat.target');
  resetHistory();
  syncChatPanel();
  const head = document.querySelector<HTMLElement>('#threadHead');
  if (head) renderThreadHeader(head);
  syncFriendDetails();
  updateChatAvailability();
}

let closeContextMenu: (() => void) | null = null;

type ContextMenuAction = { label: string; danger?: boolean; run: () => void };

function openContextMenu(event: MouseEvent, anchor: HTMLElement, actions: ContextMenuAction[]) {
  closeContextMenu?.();
  const menu = create('div', 'ctx-menu context-menu');
  menu.setAttribute('role', 'menu');
  const items = actions.map((action) => {
    const item = create('button', `context-menu-item${action.danger ? ' is-danger' : ''}`, action.label);
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.addEventListener('click', () => {
      close();
      action.run();
    });
    return item;
  });
  menu.append(...items);
  document.body.append(menu);
  // Menus opened from the keyboard report no pointer position; anchor them to the item.
  const rect = anchor.getBoundingClientRect();
  const fromKeyboard = event.clientX === 0 && event.clientY === 0;
  const x = fromKeyboard ? rect.left + 16 : event.clientX;
  const y = fromKeyboard ? rect.bottom - 8 : event.clientY;
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8))}px`;
  const onPointerDown = (pointer: PointerEvent) => {
    if (!(pointer.target instanceof Node && menu.contains(pointer.target))) close();
  };
  const onKeyDown = (key: KeyboardEvent) => {
    if (key.key === 'Escape' || key.key === 'Tab') {
      // Keep Escape from also closing panels such as the friend details drawer.
      key.stopPropagation();
      if (key.key === 'Escape') key.preventDefault();
      close();
      anchor.focus();
    } else if (key.key === 'ArrowDown' || key.key === 'ArrowUp') {
      key.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const step = key.key === 'ArrowDown' ? 1 : -1;
      items[(index + step + items.length) % items.length]?.focus();
    }
  };
  const close = () => {
    menu.remove();
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('scroll', close, true);
    window.removeEventListener('resize', close);
    window.removeEventListener('blur', close);
    if (closeContextMenu === close) closeContextMenu = null;
  };
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('scroll', close, true);
  window.addEventListener('resize', close);
  window.addEventListener('blur', close);
  closeContextMenu = close;
  items[0]?.focus({ preventScroll: true });
}

function setChatListCollapsed(collapsed: boolean) {
  state.chatListCollapsed = collapsed;
  localStorage.setItem('steam-chat.list-collapsed', String(collapsed));
  const layout = document.querySelector<HTMLElement>('#chatLayout');
  if (layout) syncChatListCollapsed(layout);
  updateChatLists();
  document.querySelector<HTMLButtonElement>('#chatListToggle')?.focus();
}

// Collapsed mode narrows the list to an avatar column; names move to tooltips.
function syncChatListCollapsed(layout: HTMLElement) {
  layout.dataset.listCollapsed = String(state.chatListCollapsed);
  const toggle = layout.querySelector<HTMLButtonElement>('#chatListToggle');
  if (!toggle) return;
  const label = state.chatListCollapsed ? '展开会话列表' : '收起会话列表';
  toggle.replaceChildren(chatIcon(state.chatListCollapsed ? 'panel-left-open' : 'panel-left-close'));
  toggle.title = label;
  toggle.setAttribute('aria-label', label);
  toggle.setAttribute('aria-expanded', String(!state.chatListCollapsed));
}

function updateChatTabs() {
  if (currentSteamGrant()?.scope === 'some' && state.chatListTab === 'groups') {
    state.chatListTab = 'recent';
    localStorage.setItem('steam-chat.list-tab', 'recent');
  }
  document.querySelectorAll<HTMLButtonElement>('[data-chat-tab]').forEach((button) => {
    const active = button.dataset.chatTab === state.chatListTab;
    button.classList.toggle('is-active', active);
    button.classList.toggle('is-on', active);
    button.hidden = button.dataset.chatTab === 'groups' && currentSteamGrant()?.scope === 'some';
    button.tabIndex = active ? 0 : -1;
    button.setAttribute('aria-selected', String(active));
  });
}

function updateChatLists() {
  updateChatTabs();
  updateChatScopeNote();
  document.querySelectorAll<HTMLButtonElement>('[data-new-conversation]').forEach(button => {
    button.hidden = currentSteamGrant()?.scope === 'some';
    button.disabled = !grantAtLeast('read');
    button.title = button.disabled ? '当前账户没有聊天访问授权' : '新建会话';
  });
  const layout = document.querySelector<HTMLElement>('#chatLayout');
  if (layout) layout.dataset.mobile = state.chatPanel;
  const list = document.querySelector<HTMLElement>('#chatListSections');
  if (list) renderChatListSections(list);
}

function renderAvatar(item: ListEntry | null, name: string, className = 'avatar') {
  const avatar = create('span', className, String(name || '?').slice(0, 1).toUpperCase());
  let hue = 0;
  for (const char of item?.id || name || '?') hue = (Math.imul(hue, 31) + char.codePointAt(0)!) | 0;
  avatar.setAttribute('style', `--h: ${((hue % 360) + 360) % 360}`);
  avatar.dataset.presence = friendPresenceTone(item);
  if (item?.avatar) {
    const image = document.createElement('img');
    image.src = item.avatar;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.alt = '';
    avatar.replaceChildren(image);
  }
  if (item) {
    const dot = create('span', `dot online-dot p-${friendPresenceTone(item)}`);
    dot.setAttribute('aria-hidden', 'true');
    avatar.append(dot);
  }
  return avatar;
}

function activeChatEntry(): ListEntry | null {
  const recent = state.conversations.find((item) => item.id === state.activeId);
  const persona = state.friends.find((item) => item.id === state.activeId)
    || state.groups.find((item) => item.id === state.activeId);
  const entry = recent || persona;
  return entry ? resolvedChatEntry(entry) : null;
}

function chatAccountName() {
  const account = state.steam.activeAccount;
  return account?.label || account?.steamId || 'Steam Chat';
}

function chatAccountLabel() {
  return state.steam.activeAccount ? steamLabel() : `Steam · ${steamLabel()}`;
}

function friendStatusLabel(item: ListEntry | null) {
  if (item && isCommunityGroup(item.id)) return 'Steam 社区群组';
  if (!steamOnline()) return `Steam ${steamLabel()}`;
  if (!steamAccessAllowed()) return '无账户访问权限';
  if (item?.gameName) return `正在玩 ${item.gameName}`;
  if (item?.gameAppId) return '正在游戏中';
  const personaLabels: Record<number, string> = { 0: '离线', 1: '在线', 2: '忙碌', 3: '离开', 4: '打盹', 5: '想交易', 6: '想玩游戏' };
  if (typeof item?.personaState === 'number' && personaLabels[item.personaState]) return personaLabels[item.personaState];
  if (typeof item?.online !== 'boolean') return '状态未知';
  return item.online ? '在线' : '离线';
}

function setFriendDetailsOpen(open: boolean, restoreFocus = true) {
  if (open) closeThreadDatePopover?.();
  state.friendDetailsOpen = open && Boolean(state.activeId) && steamAccessAllowed();
  syncFriendDetails();
  if (state.friendDetailsOpen) document.querySelector<HTMLButtonElement>('#friendDetailsClose')?.focus();
  else if (restoreFocus) document.querySelector<HTMLButtonElement>('#friendDetailsToggle')?.focus();
}

function dismissFriendDetailsFromPointer(event: PointerEvent) {
  if (!(event.target instanceof Node)) return;
  const details = document.querySelector<HTMLElement>('#friendDetails');
  const toggle = document.querySelector<HTMLElement>('#friendDetailsToggle');
  if (!details?.contains(event.target) && !toggle?.contains(event.target)) setFriendDetailsOpen(false);
}

function dismissFriendDetailsFromKey(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  setFriendDetailsOpen(false);
}

function syncFriendDetails() {
  const open = state.friendDetailsOpen && Boolean(state.activeId) && steamAccessAllowed();
  const focusedClose = document.activeElement?.id === 'friendDetailsClose';
  const layout = document.querySelector<HTMLElement>('#chatLayout');
  if (layout) layout.dataset.detailsOpen = String(open);
  const details = document.querySelector<HTMLElement>('#friendDetails');
  if (details) {
    details.hidden = !open;
    renderFriendDetails(details);
    if (open && focusedClose) details.querySelector<HTMLButtonElement>('#friendDetailsClose')?.focus();
  }
  const backdrop = document.querySelector<HTMLElement>('#friendDetailsBackdrop');
  if (backdrop) backdrop.hidden = !open;
  const toggle = document.querySelector<HTMLButtonElement>('#friendDetailsToggle');
  if (toggle) toggle.setAttribute('aria-expanded', String(open));
  document.removeEventListener('pointerdown', dismissFriendDetailsFromPointer, true);
  document.removeEventListener('keydown', dismissFriendDetailsFromKey, true);
  if (open) {
    document.addEventListener('pointerdown', dismissFriendDetailsFromPointer, true);
    document.addEventListener('keydown', dismissFriendDetailsFromKey, true);
  }
}

type PresenceTone = 'game' | 'online' | 'away' | 'offline' | 'unknown';

function friendPresenceTone(item: ListEntry | null): PresenceTone {
  if (!steamOnline() || !item) return 'unknown';
  if (item.gameName || item.gameAppId) return 'game';
  // EPersonaState: 2 busy, 3 away, 4 snooze.
  if (typeof item.personaState === 'number' && [2, 3, 4].includes(item.personaState)) return 'away';
  if (typeof item.online !== 'boolean') return 'unknown';
  return item.online ? 'online' : 'offline';
}

function relativeTime(value: unknown): string {
  const time = Date.parse(String(value || ''));
  if (!Number.isFinite(time)) return '';
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} 小时前`;
  if (minutes < 30 * 24 * 60) return `${Math.floor(minutes / (24 * 60))} 天前`;
  return new Date(time).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
}

function copyButton(label: string, value: string) {
  const button = chatIconButton('copy', label, 'friend-copy-btn');
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(`已复制${label.replace(/^复制/, '')}`, 'ok');
    } catch (_) {
      setFeedback('复制失败，请手动选择文本复制', 'error');
    }
  });
  return button;
}

function renderFriendDetails(container: HTMLElement) {
  clear(container);
  const isGroup = Boolean(state.activeId) && state.groups.some((entry) => entry.id === state.activeId);
  const isFriend = Boolean(state.activeId) && state.friends.some((entry) => entry.id === state.activeId);
  const head = create('header', 'friend-details-head');
  head.append(create('h2', '', isGroup ? '群组资料' : isFriend ? '好友资料' : '会话资料'));
  const close = chatIconButton('x', '关闭会话资料', 'icon-btn');
  close.id = 'friendDetailsClose';
  close.addEventListener('click', () => setFriendDetailsOpen(false));
  head.append(close);
  container.append(head);
  if (!state.activeId || !steamAccessAllowed()) return;
  const item = activeChatEntry();
  const name = item?.name || state.activeName || state.activeId;
  const nickname = !isGroup && item?.nickname && item.nickname !== name ? item.nickname : '';
  const tone: PresenceTone = isGroup ? 'unknown' : friendPresenceTone(item);

  // Identity: avatar with presence ring, the same name the list shows, the account's nickname and status.
  const profile = create('section', 'profile-id friend-profile');
  profile.dataset.presence = tone;
  const avatar = renderAvatar(item, name, 'av xl friend-avatar');
  avatar.querySelector('.online-dot')?.remove();
  profile.append(avatar, create('h3', '', name));
  if (nickname) profile.append(create('p', 'friend-persona', `备注：${nickname}`));
  let status = friendStatusLabel(item);
  if (tone === 'offline' && item?.lastOnline) status = `${relativeTime(item.lastOnline)}在线`;
  profile.append(create('span', 'friend-status', status));
  if (/^\d{17,18}$/.test(state.activeId)) {
    const profileLink = externalLink('friend-profile-link', `https://steamcommunity.com/${isGroup ? 'gid' : 'profiles'}/${state.activeId}`, isGroup ? '群组主页' : 'Steam 主页');
    profileLink.append(chatIcon('external-link'));
    profile.append(profileLink);
  }
  container.append(profile);

  // Current game: Steam store art when the app is known, otherwise the reported name.
  if (tone === 'game' && item) {
    const game = create('section', 'game-card friend-game');
    if (item.gameAppId) {
      const art = document.createElement('img');
      art.className = 'friend-game-art';
      art.alt = '';
      art.loading = 'lazy';
      art.src = proxiedImageUrl(`https://cdn.cloudflare.steamstatic.com/steam/apps/${item.gameAppId}/header.jpg`);
      art.onerror = () => art.remove();
      game.append(art);
    }
    const copy = create('div', 'friend-game-copy');
    copy.append(create('span', 'friend-game-label', '正在玩'), create('strong', '', item.gameName || 'Steam 游戏'));
    if (item.richPresence) copy.append(create('span', 'friend-game-presence', item.richPresence));
    if (item.gameAppId) {
      const store = externalLink('friend-game-store', `https://store.steampowered.com/app/${item.gameAppId}/`, '商店页面');
      store.append(chatIcon('external-link'));
      copy.append(store);
    }
    game.append(copy);
    container.append(game);
  }

  const facts = create('dl', 'facts friend-facts');
  const fact = (label: string, value: string, action?: HTMLElement) => {
    const row = create('div', 'friend-fact');
    const detail = create('dd', '', value);
    row.append(create('dt', '', label), detail);
    if (action) row.append(action);
    facts.append(row);
    return detail;
  };
  fact('SteamID', state.activeId, copyButton('复制 SteamID', state.activeId)).className = 'is-mono';
  fact('关系', isGroup ? 'Steam 社区群组' : isFriend ? 'Steam 好友' : '会话联系人');
  if (item?.nickname) fact('备注', item.nickname);
  if (tone === 'offline' && item?.lastOnline) fact('最后在线', new Date(item.lastOnline).toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
  if (state.steam.activeAccount) fact('当前账户', state.steam.activeAccount.label || state.steam.activeAccount.steamId);
  const grant = currentSteamGrant();
  fact('我的授权', grant ? `${({ read: '只读', chat: '聊天', full: '完整' })[grant.level]} · ${grant.scope === 'some' ? '指定好友' : '全部会话'}` : '无授权');
  container.append(facts);
}

let closeThreadDatePopover: (() => void) | null = null;

function renderThreadHeader(container: HTMLElement) {
  closeThreadDatePopover?.();
  clear(container);
  const collapse = chatIconButton(state.chatListCollapsed ? 'panel-left-open' : 'panel-left-close', state.chatListCollapsed ? '展开会话列表' : '收起会话列表', 'icon-btn chat-list-toggle');
  collapse.id = 'chatListToggle';
  collapse.setAttribute('aria-controls', 'chatListSections');
  collapse.setAttribute('aria-expanded', String(!state.chatListCollapsed));
  collapse.addEventListener('click', () => setChatListCollapsed(!state.chatListCollapsed));
  const back = chatIconButton('arrow-left', '返回会话列表', 'icon-btn thread-back mobile-only');
  back.addEventListener('click', () => {
    setFriendDetailsOpen(false, false);
    showChatList();
    const layout = document.querySelector<HTMLElement>('#chatLayout');
    if (layout) layout.dataset.mobile = 'list';
  });
  const item = activeChatEntry();
  const name = item?.name || state.activeName || state.activeId || '未选择会话';
  const identity = create('button', 'thread-name thread-identity');
  identity.type = 'button';
  identity.id = 'friendDetailsToggle';
  identity.title = state.activeId ? '查看会话资料' : '请先选择会话';
  identity.disabled = !state.activeId || !steamAccessAllowed();
  identity.setAttribute('aria-controls', 'friendDetails');
  identity.setAttribute('aria-haspopup', 'dialog');
  identity.setAttribute('aria-expanded', String(state.friendDetailsOpen));
  identity.addEventListener('click', () => setFriendDetailsOpen(!state.friendDetailsOpen));
  identity.append(create('strong', '', name), create('span', `presence-text p-${friendPresenceTone(item)}`, state.activeId ? friendStatusLabel(item) : 'Steam Chat'));
  const actions = create('div', 'thread-actions');
  const date = create('button', 'date-chip');
  date.id = 'dateChip';
  date.type = 'button';
  date.title = '跳转到日期';
  date.setAttribute('aria-controls', 'datePopover');
  date.disabled = !state.activeId || !grantAtLeast('read');
  date.append(chatIcon('scroll-text'), create('span', '', messageDayLabel(historyAt ? new Date(historyAt).getTime() : Date.now())));
  const popover = renderDatePopover();
  const dateControls = bindFloatingPanel(date, popover);
  closeThreadDatePopover = dateControls.close;
  date.addEventListener('click', () => {
    setFriendDetailsOpen(false, false);
    dateControls.toggle();
    if (!popover.hidden) popover.querySelector<HTMLInputElement>('#historyDate')?.focus();
  });
  actions.append(date, popover);
  const detailsBackdrop = create('button', 'sr-only friend-details-backdrop');
  detailsBackdrop.id = 'friendDetailsBackdrop';
  detailsBackdrop.type = 'button';
  detailsBackdrop.hidden = !state.friendDetailsOpen || !state.activeId;
  detailsBackdrop.setAttribute('aria-label', '关闭会话资料');
  detailsBackdrop.addEventListener('click', () => setFriendDetailsOpen(false));
  const details = create('aside', 'popover profile-pop friend-details');
  details.id = 'friendDetails';
  details.setAttribute('role', 'dialog');
  details.setAttribute('aria-label', '会话资料');
  details.hidden = detailsBackdrop.hidden;
  renderFriendDetails(details);
  const older = create('button', 'ghost-btn sr-only history-older', '更早消息');
  older.id = 'historyOlder';
  older.type = 'button';
  older.addEventListener('click', () => void loadHistory('older'));
  container.append(back, collapse, renderAvatar(item, name, 'av thread-avatar'), identity, actions, older, detailsBackdrop, details);
}

function formatConversationTime(value: unknown) {
  if (!value) return '';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

function renderListItem(item: ListEntry) {
  const button = create('button', `conv list-item${item.id === state.activeId ? ' is-active' : ''}`);
  button.type = 'button';
  button.setAttribute('aria-current', item.id === state.activeId ? 'true' : 'false');
  const name = item.name || item.id;
  const body = create('span', 'conv-body item-body');
  const title = create('span', 'conv-top item-title');
  title.append(create('strong', '', name), create('time', '', formatConversationTime(item.updatedAt)));
  const preview = String(item.preview || item.gameName || item.clanId || item.clanid || item.id)
    .replace(/\[sticker\b[^\]]*\][\s\S]*?\[\/sticker\]/gi, '[贴纸]')
    .replace(/\[(?:img|image)\b[^\]]*\][\s\S]*?\[\/(?:img|image)\]/gi, '[图片]');
  const bottom = create('span', 'conv-bottom');
  bottom.append(create('span', 'conv-preview item-preview', preview));
  const unread = state.unreadCounts[item.id] || 0;
  if (unread) {
    const badge = create('span', 'unread-badge unread', unread > 99 ? '99+' : String(unread));
    badge.setAttribute('aria-label', `${unread} 条未读消息`);
    bottom.append(badge);
  }
  body.append(title, bottom);
  button.append(renderAvatar(item, name, 'av avatar'), body);
  // The collapsed list shows avatars only; the body stays readable by assistive tech.
  if (state.chatListCollapsed) button.title = name;
  const open = () => {
    state.unreadCounts[item.id] = 0;
    openConversation(item.id, item.name || item.id);
  };
  let longPressed = false;
  button.addEventListener('click', event => {
    if (longPressed) { event.preventDefault(); longPressed = false; return; }
    open();
  });
  const showMenu = (event: MouseEvent) => {
    event.preventDefault();
    const actions: ContextMenuAction[] = [{ label: '打开会话', run: open }];
    if (state.unreadCounts[item.id]) actions.push({ label: '标为已读', run: () => { state.unreadCounts[item.id] = 0; updateChatLists(); } });
    if (state.conversations.some(entry => entry.id === item.id)) actions.push({ label: '关闭会话', danger: true, run: () => closeConversation(item.id) });
    openContextMenu(event, button, actions);
  };
  button.addEventListener('contextmenu', showMenu);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let startX = 0;
  let startY = 0;
  const cancelPress = () => { if (timer) clearTimeout(timer); timer = null; };
  button.addEventListener('pointerdown', event => {
    cancelPress();
    longPressed = false;
    if (event.pointerType === 'mouse' || event.button !== 0) return;
    startX = event.clientX;
    startY = event.clientY;
    timer = setTimeout(() => {
      timer = null;
      if (!button.isConnected) return;
      longPressed = true;
      showMenu(new MouseEvent('contextmenu', { clientX: startX, clientY: startY }));
    }, 500);
  });
  button.addEventListener('pointermove', event => {
    if (Math.hypot(event.clientX - startX, event.clientY - startY) > 10) cancelPress();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, cancelPress);
  return button;
}

function renderComposer() {
  const shell = create('footer', 'composer');
  const disabledNote = create('div', 'composer-note offline-note', 'Steam 未在线，暂时不能发送。草稿会保留，连接恢复后可继续。');
  disabledNote.id = 'offlineNote';
  const picker = create('div', 'popover picker');
  picker.id = 'picker';
  picker.hidden = true;
  picker.setAttribute('role', 'dialog');
  picker.setAttribute('aria-label', '表情和贴纸');
  const box = create('div', 'composer-box');
  const row = create('div', 'composer-row compose-row');
  const pickerButton = chatIconButton('smile', '表情和贴纸', 'icon-btn tool composer-tool');
  pickerButton.id = 'pickerToggle';
  const pickerControls = bindFloatingPanel(pickerButton, picker);
  pickerButton.addEventListener('click', () => {
    attachmentControls.close();
    if (picker.hidden) {
      if (usesTouchInput()) document.querySelector<HTMLTextAreaElement>('#messageInput')?.blur();
      renderPicker(picker); void loadImageEmotes(); void loadChatInventory();
    }
    pickerControls.toggle();
  });

  const attachment = create('div', 'attachment-shell');
  const attachmentButton = chatIconButton('image', '添加图片（也可粘贴或拖入）', 'icon-btn tool composer-tool');
  attachmentButton.id = 'attachmentToggle';
  const attachmentMenu = create('div', 'popover attachment-menu');
  attachmentMenu.id = 'attachmentMenu';
  attachmentMenu.hidden = true;
  attachmentMenu.setAttribute('role', 'dialog');
  attachmentMenu.setAttribute('aria-label', '添加图片');
  const fileInput = create('input') as HTMLInputElement;
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.multiple = true;
  fileInput.hidden = true;
  const uploadButton = create('button', 'attachment-action');
  uploadButton.type = 'button';
  uploadButton.append(chatIcon('image'), create('span', '', '上传图片'));
  const urlButton = create('button', 'attachment-action');
  urlButton.type = 'button';
  urlButton.append(chatIcon('link'), create('span', '', '图片 URL'));
  const imageForm = create('form', 'image-url-form') as HTMLFormElement;
  imageForm.hidden = true;
  imageForm.innerHTML = '<input name="url" type="url" placeholder="https://..." aria-label="图片 URL" required><button type="submit">发送</button>';
  const attachmentControls = bindFloatingPanel(attachmentButton, attachmentMenu);
  attachmentButton.addEventListener('click', () => {
    pickerControls.close();
    if (attachmentMenu.hidden) imageForm.hidden = true;
    attachmentControls.toggle();
  });
  uploadButton.addEventListener('click', () => {
    attachmentControls.close();
    fileInput.click();
  });
  urlButton.addEventListener('click', () => {
    imageForm.hidden = !imageForm.hidden;
    if (!imageForm.hidden) imageForm.querySelector<HTMLInputElement>('input')?.focus();
  });
  fileInput.addEventListener('change', () => {
    sendFiles(fileInput.files);
    fileInput.value = '';
  });
  imageForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const url = formValue(imageForm, 'url').trim();
    if (!url) return;
    imageForm.reset();
    attachmentControls.close();
    void sendImage({ url });
  });
  attachmentMenu.append(uploadButton, urlButton, imageForm);
  attachment.append(attachmentButton, attachmentMenu, fileInput);

  const input = create('textarea') as HTMLTextAreaElement;
  input.id = 'messageInput';
  input.rows = 1;
  input.placeholder = '发送消息';
  input.setAttribute('aria-label', '消息');
  input.addEventListener('paste', handleImagePaste);
  input.addEventListener('input', () => resizeComposerInput(input));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void sendComposer();
    }
  });
  const send = chatIconButton('send', '发送消息（Enter）', 'icon-btn send send-btn');
  send.id = 'sendButton';
  send.addEventListener('click', () => void sendComposer());
  const drafts = create('div', 'image-drafts');
  drafts.id = 'imageDrafts';
  drafts.setAttribute('aria-label', '待发送图片');
  row.append(pickerButton, attachment, input, send);
  box.append(drafts, row);
  renderImageDrafts(drafts);
  const transfers = create('div', 'transfers image-transfers');
  transfers.id = 'imageTransfers';
  transfers.setAttribute('aria-label', '图片发送进度');
  renderImageTransfers(transfers);
  const hint = create('p', 'composer-hint', '聊天授权：可发送文字与 Steam 表情；图片、贴纸、效果和回应需要「完整」授权。');
  hint.hidden = currentSteamGrant()?.level !== 'chat';
  shell.append(disabledNote, transfers, box, hint, picker);
  shell.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement>('button, input, textarea').forEach((node) => {
    if (!['image-transfer-dismiss', 'image-draft-remove', 'image-draft-preview'].includes(node.className)) node.dataset.chatControl = '';
  });
  return shell;
}

function bindFloatingPanel(trigger: HTMLButtonElement, panel: HTMLElement) {
  const close = () => {
    activeChatFloatingPanels.delete(close);
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', handlePointerDown);
    document.removeEventListener('keydown', handleKeyDown, true);
  };
  const handlePointerDown = (event: PointerEvent) => {
    if (event.target instanceof Node && !panel.contains(event.target) && !trigger.contains(event.target)) close();
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.focus();
    }
  };
  const toggle = () => {
    if (!panel.hidden) {
      close();
      return;
    }
    panel.hidden = false;
    activeChatFloatingPanels.add(close);
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
  };
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');
  return { close, toggle };
}

function resizeComposerInput(input: HTMLTextAreaElement) {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
}

function isCommunityGroup(id = state.activeId) {
  return state.groups.some(group => group.id === id);
}

function updateChatAvailability() {
  const group = isCommunityGroup();
  const unavailable = !steamOnline() || !steamAccessAllowed();
  const disabled = unavailable || group || !state.activeId || !grantAtLeast('chat');
  document.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement>('[data-chat-control]').forEach((node) => {
    node.disabled = disabled;
  });
  updateTextSendButton();
  const box = document.querySelector<HTMLElement>('.composer-box');
  if (box) box.hidden = steamAccessAllowed() && !grantAtLeast('chat');
  const attachment = document.querySelector<HTMLButtonElement>('#attachmentToggle');
  if (attachment) { attachment.disabled = disabled || !grantAtLeast('full'); attachment.title = grantAtLeast('full') ? '添加图片' : '图片需要「完整」授权'; }
  const hint = document.querySelector<HTMLElement>('.composer-hint');
  if (hint) { hint.hidden = !grantAtLeast('chat') || grantAtLeast('full'); hint.textContent = '聊天授权：可发送文字与 Steam 表情；图片、贴纸、效果和回应需要「完整」授权。'; }
  const note = document.querySelector<HTMLElement>('#offlineNote');
  if (note) {
    note.textContent = !steamAccessAllowed() ? '此账号尚无聊天访问权限，请联系管理员分配 Steam 授权。' : !grantAtLeast('chat') ? `你在「${chatAccountName()}」上的授权为只读：可以浏览会话和历史，不能发送消息。` : group ? '这是 Steam 社区群组，尚未接入群聊频道。' : 'Steam 未在线，暂时不能发送。草稿会保留，连接恢复后可继续。';
    note.hidden = !unavailable && !group && grantAtLeast('chat');
  }
}

let inventoryContext = '';
let inventoryTask: Promise<void> | null = null;
const inventoryStorageKey = 'steam-chat.inventory.v1';
let inventorySavedScope = '';
let inventoryRefreshAt = 0;
let inventoryRefreshTimer: ReturnType<typeof setTimeout> | null = null;
const inventoryFailedCategories = new Set<string>();
const inventoryFreshMs = 10 * 60 * 1000;

function restoreChatInventory() {
  const scope = cacheScope();
  if (!scope || inventorySavedScope === scope) return;
  if (inventorySavedScope) {
    state.emoticons = []; state.stickers = []; state.effects = [];
    inventoryContext = ''; inventoryRefreshAt = 0;
    inventoryFailedCategories.clear();
  }
  inventorySavedScope = scope;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(inventoryStorageKey) || 'null');
    if (!isRecord(saved) || saved.version !== 1 || saved.scope !== scope || !isRecord(saved.inventory)) return;
    const inventory = saved.inventory;
    if (![inventory.emoticons, inventory.stickers, inventory.effects].every(Array.isArray)) return;
    state.emoticons = asInventory(inventory.emoticons);
    state.stickers = asInventory(inventory.stickers);
    state.effects = asInventory(inventory.effects);
  } catch { /* Corrupt, unavailable or private-mode storage falls back to the API. */ }
}

function saveChatInventory() {
  const scope = cacheScope();
  if (!scope) return;
  // Only fields used to show and send picker items are needed in browser storage.
  const entries = (items: InventoryItem[]) => items.map(({ name, title, imageUrl }) => ({ name, title, imageUrl }));
  const saved = JSON.stringify({ version: 1, scope, inventory: {
    emoticons: entries(state.emoticons), stickers: entries(state.stickers), effects: entries(state.effects)
  } });
  if (saved.length > 2 * 1024 * 1024) return;
  try { localStorage.setItem(inventoryStorageKey, saved); } catch { /* Optional cache; in-memory data stays usable. */ }
}

function scheduleInventoryRefresh(context: string) {
  if (inventoryRefreshTimer) clearTimeout(inventoryRefreshTimer);
  inventoryRefreshTimer = setTimeout(() => {
    inventoryRefreshTimer = null;
    if (context !== chatContext() || !steamAccessAllowed()) return;
    const picker = document.querySelector<HTMLElement>('#picker');
    if ((picker && !picker.hidden) || document.querySelector('.reaction-picker')) void loadChatInventory();
  }, Math.max(100, inventoryRefreshAt - Date.now()));
}

async function loadChatInventory() {
  const context = chatContext();
  const scope = cacheScope();
  if (!steamAccessAllowed()) return;
  restoreChatInventory();
  if (!steamOnline() || inventoryContext === context && Date.now() < inventoryRefreshAt) return;
  if (inventoryTask) return inventoryTask;
  const task = (async () => {
    try {
      const inventory = await api('/api/emoticons');
      if (context !== chatContext() || scope !== cacheScope() || !isRecord(inventory)) return;
      if (!Array.isArray(inventory.emoticons) || !Array.isArray(inventory.stickers)
        || inventory.effects !== undefined && !Array.isArray(inventory.effects)) throw new Error('素材列表不完整');
      inventoryContext = context;
      const cache = isRecord(inventory.cache) ? inventory.cache : {};
      inventoryFailedCategories.clear();
      if (Array.isArray(cache.failedCategories)) for (const category of cache.failedCategories) {
        if (category === 'emoticons' || category === 'stickers' || category === 'effects') inventoryFailedCategories.add(category);
      }
      for (const category of ['emoticons', 'stickers', 'effects'] as const) {
        if (Array.isArray(inventory[category])) {
          const incoming = asInventory(inventory[category]);
          state[category] = inventoryFailedCategories.has(category)
            ? [...new Map([...state[category], ...incoming].map(item => [item.name, item])).values()] : incoming;
        }
      }
      const refreshing = cache.refreshing === true || cache.stale === true;
      const now = Date.now();
      const retryAt = typeof cache.retryAt === 'number' && Number.isFinite(cache.retryAt) ? Math.min(cache.retryAt, now + 60_000) : 0;
      const updatedAt = typeof cache.updatedAt === 'number' && Number.isFinite(cache.updatedAt)
        && cache.updatedAt > 0 && cache.updatedAt <= now ? cache.updatedAt : now;
      inventoryRefreshAt = refreshing ? Math.max(now + 2000, retryAt) : Math.max(now + 1000, updatedAt + inventoryFreshMs);
      inventorySavedScope = cacheScope();
      saveChatInventory();
      const picker = document.querySelector<HTMLElement>('#picker');
      if (picker && !picker.hidden) renderPicker(picker);
      refreshReactionPickerInventories();
      scheduleInventoryRefresh(context);
    } catch {
      // Keep the last usable lists while a failed/slow refresh is retried.
      if (context === chatContext() && scope === cacheScope()) {
        inventoryContext = context;
        for (const category of ['emoticons', 'stickers', 'effects']) inventoryFailedCategories.add(category);
        inventoryRefreshAt = Date.now() + 30_000;
        const picker = document.querySelector<HTMLElement>('#picker');
        if (picker && !picker.hidden) renderPicker(picker);
        refreshReactionPickerInventories();
        scheduleInventoryRefresh(context);
      }
    }
  })();
  inventoryTask = task;
  try { await task; } finally {
    if (inventoryTask === task) { inventoryTask = null; refreshReactionPickerInventories(); }
  }
}

async function refreshChatData(includeConversations = true) {
  if (!state.me) return;
  if (!steamAccessAllowed()) {
    state.conversations = [];
    state.friends = [];
    state.groups = [];
    state.emoticons = [];
    state.stickers = [];
    state.effects = [];
    updateChatLists();
    updateChatAvailability();
    return;
  }
  const context = chatContext();
  const request = ++listRequest;
  try {
    const conversationsRequest = includeConversations ? loadConversations() : Promise.resolve();
    if (steamOnline()) {
      const friendsRequest = api('/api/friends').catch((): InventoryItem[] => []);
      friendsRequest.then(friends => {
        if (context === chatContext() && request === listRequest) {
          state.friends = asListEntries(friends);
          if (document.querySelector('#chatLayout')) {
            updateChatLists();
            const head = document.querySelector<HTMLElement>('#threadHead');
            if (head) renderThreadHeader(head);
            syncFriendDetails();
          }
        }
      }).catch(() => {});
      const groupsRequest = api('/api/groups').catch((): ListEntry[] => []);
      const [friends, groups] = await Promise.all([friendsRequest, groupsRequest, conversationsRequest]);
      if (context !== chatContext() || request !== listRequest) return;
      state.friends = asListEntries(friends);
      state.groups = asListEntries(groups);
    } else {
      await conversationsRequest;
      if (context !== chatContext() || request !== listRequest) return;
      state.friends = [];
      state.groups = [];
    }
    if (document.querySelector('#chatLayout')) {
      updateChatLists();
      if (!state.activeName) state.activeName = activeChatEntry()?.name || '';
      const head = document.querySelector<HTMLElement>('#threadHead');
      if (head) renderThreadHeader(head);
      syncFriendDetails();
      updateChatAvailability();
    }
  } catch (error) {
    if (context === chatContext() && request === listRequest) setFeedback('会话列表暂时无法加载，请稍后重试。', 'warn');
  }
}

function openConversation(id: unknown, name = '') {
  const target = String(id || '').trim();
  if (!target) {
    setFeedback('请输入 SteamID64', 'warn');
    return;
  }
  const alreadyActive = target === state.activeId;
  if (!alreadyActive) rememberThread();
  reopenConversation(target);
  state.activeId = target;
  if (!alreadyActive) resetHistory();
  state.activeName = name || target;
  state.chatPanel = 'thread';
  if (state.sendOperations) saveImageOperationMetadata();
  localStorage.setItem('steam-chat.target', state.activeId);
  if (state.view !== 'chat') return;
  const layout = document.querySelector<HTMLElement>('#chatLayout');
  if (!layout) {
    renderShell();
    return;
  }
  syncChatPanel();
  updateChatLists();
  const head = document.querySelector<HTMLElement>('#threadHead');
  if (head) renderThreadHeader(head);
  syncFriendDetails();
  updateChatAvailability();
  if (!alreadyActive) {
    const restored = restoreThread();
    if (!historyDetached) void loadHistory('latest', '', { preserve: restored, cacheRefresh: restored });
    else if (historyCacheRebase) void loadHistory('date', historyAt);
  }
  else {
    const messages = document.querySelector<HTMLElement>('#messages');
    if (messages) followHistoryBottom(messages);
  }
}

function showChatList() {
  state.chatPanel = 'list';
  if (state.sendOperations) saveImageOperationMetadata();
  setFriendDetailsOpen(false, false);
  syncChatPanel();
}

function syncChatPanel() {
  const layout = document.querySelector<HTMLElement>('#chatLayout');
  if (!layout) return;
  layout.dataset.mobilePanel = state.chatPanel;
  layout.dataset.mobile = state.chatPanel;
  layout.dataset.hasConversation = String(Boolean(state.activeId));
}

function pageCursor(payload: unknown, key = 'nextCursor'): string {
  return isRecord(payload) && typeof payload[key] === 'string' ? payload[key] as string : '';
}

let conversationRequest = 0;
async function loadConversations(more = false, signal?: AbortSignal) {
  if (!state.me || !steamAccessAllowed() || (more && (conversationsBusy || !conversationsBefore))) return;
  const context = chatContext();
  const request = ++conversationRequest;
  const params = new URLSearchParams({ limit: String(state.historyLimit) });
  if (more) params.set('before', conversationsBefore);
  conversationsBusy = true;
  updateChatLists();
  try {
    const payload = await api(`/api/conversations?${params}`, { signal });
    if (signal?.aborted || context !== chatContext() || request !== conversationRequest) return;
    const items = asListEntries(isRecord(payload) ? payload.items : payload);
    const merged = new Map((more ? state.conversations : []).map((item) => [item.id, item]));
    for (const item of items) if (!more || !merged.has(item.id)) merged.set(item.id, item);
    for (const [id, local] of recentConversationUpdates) {
      const stored = items.find((entry) => entry.id === id);
      const storedAt = conversationTimestamp(stored?.updatedAt);
      const localAt = conversationTimestamp(local.updatedAt);
      if (stored && (storedAt > localAt || (storedAt === localAt && stored.preview === local.preview && stored.lastEcho === local.lastEcho))) {
        recentConversationUpdates.delete(id);
        merged.set(id, { ...merged.get(id), ...stored });
      } else {
        merged.set(id, { ...merged.get(id), ...local });
      }
    }
    state.conversations = [...merged.values()].sort((left, right) => conversationTimestamp(right.updatedAt) - conversationTimestamp(left.updatedAt));
    conversationsLoaded = true;
    conversationsBefore = pageCursor(payload);
    scheduleChatCache();
    return true;
  } catch (_) {
    if (!signal?.aborted && context === chatContext() && request === conversationRequest) setFeedback('会话列表暂时无法加载，请稍后重试。', 'warn');
  } finally {
    if (context === chatContext() && request === conversationRequest) {
      conversationsBusy = false;
      updateChatLists();
    }
  }
}

function renderHistoryTools() {
  const tools = create('div', 'detached history-tools');
  tools.id = 'historyTools';
  tools.hidden = !historyDetached;
  tools.setAttribute('role', 'status');
  const status = create('span');
  status.id = 'historyStatus';
  const newer = create('button', 'ghost-btn', '较新消息');
  newer.id = 'historyNewer';
  newer.type = 'button';
  newer.addEventListener('click', () => void loadHistory('newer'));
  const latest = create('button', 'ghost-btn', '回到最新 ↓');
  latest.id = 'historyLatest';
  latest.type = 'button';
  latest.addEventListener('click', () => void loadHistory());
  tools.append(status, newer, latest);
  return tools;
}

function renderDatePopover() {
  const popover = create('div', 'popover date-pop');
  popover.id = 'datePopover';
  popover.hidden = true;
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', '跳转到日期');
  popover.append(create('strong', '', '跳转到日期'));
  const quick = create('div', 'quick');
  const actions = create('form', 'history-actions');
  const date = create('input');
  date.type = 'datetime-local';
  date.id = 'historyDate';
  date.setAttribute('aria-label', '消息日期和时间');
  date.value = historyAt;
  const jump = create('button', 'btn primary', '跳转');
  jump.id = 'historyJump';
  jump.type = 'submit';
  actions.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!date.value || !Number.isFinite(new Date(date.value).getTime())) {
      setFeedback('请选择有效的日期和时间。', 'warn');
      return;
    }
    closeThreadDatePopover?.();
    document.querySelector<HTMLButtonElement>('#dateChip')?.focus();
    void loadHistory('date', date.value);
  });
  for (const label of ['昨天', '上周一', '一个月前']) {
    const button = create('button', 'chip', label);
    button.type = 'button';
    button.addEventListener('click', () => {
      const value = new Date();
      value.setHours(0, 0, 0, 0);
      if (label === '昨天') value.setDate(value.getDate() - 1);
      else if (label === '上周一') value.setDate(value.getDate() - ((value.getDay() + 6) % 7) - 7);
      else {
        const day = value.getDate();
        value.setDate(1);
        value.setMonth(value.getMonth() - 1);
        const last = new Date(value.getFullYear(), value.getMonth() + 1, 0).getDate();
        value.setDate(Math.min(day, last));
      }
      const local = new Date(value.getTime() - value.getTimezoneOffset() * 60000);
      date.value = local.toISOString().slice(0, 16);
      actions.requestSubmit();
    });
    quick.append(button);
  }
  actions.append(date, jump);
  popover.append(quick, actions, create('p', 'hint', '跳转后可继续向上或向下浏览，随时回到最新。'));
  return popover;
}

function updateHistoryControls() {
  for (const [id, disabled, hidden] of [
    ['historyOlder', historyBusy || !historyBefore, false],
    ['historyNewer', historyBusy || !historyAfter, !historyDetached],
    ['historyJump', false, false],
    ['historyLatest', false, !historyDetached]
  ] as Array<[string, boolean, boolean]>) {
    const button = document.querySelector<HTMLButtonElement>(`#${id}`);
    if (button) {
      button.disabled = disabled || !state.activeId || !grantAtLeast('read');
      button.hidden = hidden;
    }
  }
  const older = document.querySelector<HTMLElement>('#historyOlder');
  if (older) older.textContent = historyBusy ? (historyRefreshing ? '正在同步…' : '加载中…') : '更早消息';
  const tools = document.querySelector<HTMLElement>('#historyTools');
  if (tools) {
    tools.hidden = !historyDetached;
    tools.setAttribute('aria-busy', String(historyBusy));
  }
  const status = document.querySelector<HTMLElement>('#historyStatus');
  const count = historyLive.length;
  if (status) status.textContent = `正在查看${historyAt ? ` ${messageDayLabel(new Date(historyAt).getTime())} 的` : ''}历史${count ? ` · ${count} 条新消息` : ''}`;
  const dateChip = document.querySelector<HTMLButtonElement>('#dateChip');
  if (dateChip) dateChip.disabled = !state.activeId || !grantAtLeast('read');
}

function storageHealthText(payload: unknown): string {
  if (!isRecord(payload)) return '消息存储状态暂不可用';
  return [['jsonl', '消息归档'], ['rocksdb', '历史索引']].map(([key, label]) => {
    const health = payload[key];
    if (!isRecord(health)) return `${label}：状态未知`;
    const labels: Record<string, string> = { healthy: '正常', failed: '暂时异常', lagging: '正在同步', closed: '已关闭' };
    const notes = [labels[String(health.state)] || '状态未知'];
    if (health.writable === false) notes.push('暂不可写入');
    if (health.durable === false) notes.push('尚未持久保存');
    if (typeof health.queued === 'number' && health.queued > 0) notes.push(`${health.queued} 条待处理`);
    if (typeof health.missed === 'number' && health.missed > 0) notes.push(`${health.missed} 条未写入`);
    return `${label}：${notes.join('，')}`;
  }).join(' · ');
}

function storageHealthy(payload: unknown): boolean {
  return isRecord(payload) && ['jsonl', 'rocksdb'].every((key) => {
    const health = payload[key];
    return isRecord(health) && health.state === 'healthy' && health.writable !== false && health.durable !== false
      && !(typeof health.queued === 'number' && health.queued > 0) && !(typeof health.missed === 'number' && health.missed > 0);
  });
}

function updateStorageHealth() {
  const node = document.querySelector<HTMLElement>('#storageHealth');
  const text = storageHealthText(storageHealth);
  if (node) {
    const label = node.querySelector('.storage-health-copy');
    if (label) label.textContent = text;
    else node.textContent = text;
  }
  const detail = document.querySelector('#storageDetails');
  if (detail) detail.textContent = text;
  // Only surface storage state when it needs attention.
  if (node) node.hidden = storageHealth === undefined || storageHealthy(storageHealth);
}

async function loadStorageHealth(signal?: AbortSignal) {
  if (!state.me || !steamAccessAllowed()) return;
  const context = chatContext();
  const request = ++healthRequest;
  try {
    const payload = await api('/api/history/status', { signal });
    if (signal?.aborted || context !== chatContext() || request !== healthRequest) return;
    storageHealth = payload;
  } catch (_) {
    if (signal?.aborted || context !== chatContext() || request !== healthRequest) return;
    storageHealth = null;
  }
  updateStorageHealth();
}

function uniqueMessages(items: MessageItem[]): MessageItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item.eventId) return true;
    if (seen.has(item.eventId)) return false;
    seen.add(item.eventId);
    return true;
  });
}

async function loadHistory(mode: 'latest' | 'older' | 'newer' | 'date' = 'latest', date = '', options: { signal?: AbortSignal; preserve?: boolean; cacheRefresh?: boolean } = {}) {
  const messages = document.querySelector<HTMLElement>('#messages');
  if (!messages || !state.activeId || !steamAccessAllowed()) return;
  if (isCommunityGroup()) {
    resetHistory();
    clear(messages);
    const empty = create('div', 'thread-empty');
    empty.append(create('strong', '', 'Steam 社区群组'), create('p', 'muted', '群聊频道尚未接入'), externalLink('ghost-btn', `https://steamcommunity.com/gid/${state.activeId}`, '打开群组主页'));
    messages.append(empty);
    return;
  }
  if ((mode === 'older' || mode === 'newer') && (historyBusy || !(mode === 'older' ? historyBefore : historyAfter))) return;
  const target = state.activeId;
  const context = chatContext();
  const request = ++historyRequest;
  const current = () => request === historyRequest && target === state.activeId && context === chatContext() && messages === document.querySelector('#messages');
  historyBusy = true;
  historyRefreshing = mode === 'latest' && Boolean(options.preserve);
  historyBrowsingRequest = mode !== 'latest';
  updateHistoryControls();
  try {
    const params = new URLSearchParams({ id: target, limit: String(state.historyLimit) });
    if (mode === 'older') params.set('before', historyBefore);
    if (mode === 'newer') params.set('after', historyAfter);
    if (mode === 'date') params.set('at', String(new Date(date).getTime()));
    const payload = await api(`/api/history?${params}`, { signal: options.signal });
    if (options.signal?.aborted || !current()) return;
    const items = uniqueMessages(asMessages(isRecord(payload) ? payload.items : payload));
    for (const item of items) reconcileOutgoingText(item);
    historyLoaded = true;
    networkThreads.add(target);
    const confirmed = new Set(items.map((item) => item.eventId).filter(Boolean));
    historyLive = historyLive.filter((item) => !item.eventId || !confirmed.has(item.eventId));
    if (mode === 'older' || mode === 'newer') {
      messages.setAttribute('aria-live', 'off');
      const seen = new Set(historyItems.map((item) => item.eventId).filter(Boolean));
      const additions = items.filter((item) => !item.eventId || !seen.has(item.eventId));
      const top = messages.scrollTop;
      const height = messages.scrollHeight;
      messages.querySelector('.thread-empty')?.remove();
      if (mode === 'older') {
        messages.prepend(...additions.map(renderMessage));
        historyItems = [...additions, ...historyItems];
        messages.scrollTop = top + messages.scrollHeight - height;
        historyBefore = pageCursor(payload);
      } else {
        messages.append(...additions.map(renderMessage));
        historyItems.push(...additions);
        messages.scrollTop = top;
        historyAfter = pageCursor(payload, 'previousCursor');
      }
      watchHistoryLayout(messages, false);
    } else {
      const top = messages.scrollTop;
      const following = historyScroll?.following() ?? messages.scrollHeight - top - messages.clientHeight < 48;
      historyDetached = mode === 'date';
      historyAt = mode === 'date' ? date : '';
      // A disconnected cache must not imply that the gap between two pages is loaded.
      const overlap = items.some(item => item.eventId && historyItems.some(old => old.eventId === item.eventId));
      const preserve = options.preserve && !historyCacheRebase && (!options.cacheRefresh || overlap);
      historyItems = sortHistoryItems([...(preserve ? historyItems : []), ...items, ...(historyDetached ? [] : historyLive)]);
      if (!preserve || !historyBefore) historyBefore = pageCursor(payload);
      historyAfter = pageCursor(payload, 'previousCursor');
      historyCacheRebase = false;
      historyFromCache = false;
      renderHistory(historyItems);
      if (preserve && !following) { messages.scrollTop = top; watchHistoryLayout(messages, false); }
      void loadReactionSnapshots(true);
      if (historyDetached) messages.scrollTop = 0;
      const input = document.querySelector<HTMLInputElement>('#historyDate');
      if (input) input.value = historyAt;
    }
    rememberThread();
    scheduleChatCache();
    return true;
  } catch (_) {
    if (!options.signal?.aborted && current()) setFeedback('历史消息暂时无法加载，请重试。', 'warn');
  } finally {
    if (current()) {
      historyBusy = false;
      historyBrowsingRequest = false;
      updateHistoryControls();
    }
  }
}

function conversationTimestamp(value: unknown): number {
  const at = Date.parse(String(value || ''));
  return Number.isFinite(at) ? at : 0;
}

function updateRecentConversation(item: MessageItem, render = true) {
  const previous = state.conversations.find((entry) => entry.id === item.id);
  const updatedAt = item.sentAt || item.date || new Date().toISOString();
  if (previous && conversationTimestamp(previous.updatedAt) > conversationTimestamp(updatedAt)) return;
  const friend = state.friends.find((entry) => entry.id === item.id);
  const name = friend?.name || previous?.name
    || (item.id === state.activeId ? state.activeName : '')
    || (!item.echo ? item.name : '') || item.id;
  const preview = item.type === 'image' || /\[img\b/i.test(item.message || '') ? '[图片]' : /\[sticker\b|^\/sticker\b/i.test(item.message || '') ? '[贴纸]' : (item.message || '').replace(/\s+/g, ' ').trim() || '[空消息]';
  const conversation: ListEntry = { ...previous, id: item.id, name, updatedAt, preview,
    lastType: item.type || 'message', lastEcho: Boolean(item.echo) };
  recentConversationUpdates.set(item.id, conversation);
  state.conversations = [conversation, ...state.conversations.filter((entry) => entry.id !== item.id)]
    .sort((left, right) => conversationTimestamp(right.updatedAt) - conversationTimestamp(left.updatedAt));
  if (render) updateChatLists();
}

const desktopNotificationEvents = new Set<string>();
const desktopNotifications = new Set<Notification>();
const notificationSounds = [
  { id: 'steam-message', label: 'Steam 消息（默认）' },
  { id: 'steam-room', label: 'Steam 聊天室' },
  { id: 'steam-mention', label: 'Steam 提及' }
];
let notificationAudio: HTMLAudioElement | null = null;
let lastNotificationSound = 0;

function selectedNotificationSound() {
  const selected = localStorage.getItem('steam-chat.notification-sound');
  return notificationSounds.find(sound => sound.id === selected)?.id || 'steam-message';
}

async function playNotificationSound(preview = false) {
  if (typeof Audio === 'undefined') return false;
  if (!preview && (localStorage.getItem('steam-chat.sound-enabled') === 'false' || Date.now() - lastNotificationSound < 1500)) return false;
  if (!preview) lastNotificationSound = Date.now();
  try {
    notificationAudio ||= new Audio();
    notificationAudio.pause();
    notificationAudio.src = `/sounds/${selectedNotificationSound()}.m4a`;
    notificationAudio.volume = 0.6;
    await notificationAudio.play();
    return true;
  } catch { return false; }
}

function notificationSoundControls() {
  const section = create('div', 'stack-form');
  const enabled = create('input'); enabled.type = 'checkbox';
  enabled.checked = localStorage.getItem('steam-chat.sound-enabled') !== 'false';
  const label = create('label', 'check-label'); label.append(enabled, create('span', '', '新消息提示音'));
  const selectLabel = create('label', '', '提示音');
  const select = create('select');
  for (const sound of notificationSounds) {
    const option = create('option', '', sound.label); option.value = sound.id; select.append(option);
  }
  select.value = selectedNotificationSound();
  select.addEventListener('change', () => localStorage.setItem('steam-chat.notification-sound', select.value));
  selectLabel.append(select);
  const preview = create('button', 'ghost-btn', '试听提示音'); preview.type = 'button';
  const hint = create('p', 'muted', '提示音独立于桌面通知，默认开启。后台或其他会话收到消息时播放；首次使用请点击试听以允许浏览器播放声音。');
  preview.addEventListener('click', async () => {
    hint.textContent = await playNotificationSound(true) ? '试听已播放，设置保存在当前浏览器。' : '声音播放被阻止或加载失败，请检查浏览器网站声音权限后重试。';
  });
  enabled.addEventListener('change', () => {
    localStorage.setItem('steam-chat.sound-enabled', String(enabled.checked));
    if (!enabled.checked) notificationAudio?.pause();
  });
  section.append(label, selectLabel, preview, hint);
  return section;
}

function closeDesktopNotifications() {
  for (const notification of desktopNotifications) notification.close();
  desktopNotifications.clear();
}

function desktopNotificationControl() {
  const button = create('button', 'ghost-btn desktop-notifications');
  button.type = 'button';
  const supported = typeof Notification !== 'undefined' && globalThis.isSecureContext;
  const update = () => {
    const enabled = localStorage.getItem('steam-chat.desktop-notifications') === 'true';
    button.textContent = !supported ? '浏览器不支持桌面通知'
      : Notification.permission === 'denied' ? '通知已被浏览器屏蔽'
      : enabled && Notification.permission === 'granted' ? '桌面通知：已开启' : '开启桌面通知';
    button.disabled = !supported || Notification.permission === 'denied';
    button.title = Notification.permission === 'denied' ? '请在浏览器的网站设置中允许通知' : '网页保持打开时通知新消息';
  };
  // Some browsers do not expose Notification at all.
  if (!supported) { button.textContent = '浏览器不支持桌面通知'; button.disabled = true; return button; }
  update();
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      if (localStorage.getItem('steam-chat.desktop-notifications') === 'true' && Notification.permission === 'granted') {
        localStorage.setItem('steam-chat.desktop-notifications', 'false');
        closeDesktopNotifications();
      } else {
        const permission = await Notification.requestPermission();
        localStorage.setItem('steam-chat.desktop-notifications', String(permission === 'granted'));
      }
    } catch { setFeedback('无法启用桌面通知，请检查浏览器通知设置', 'warn'); }
    update();
  });
  return button;
}

function notifyIncomingMessage(item: MessageItem) {
  if (!state.me || !steamAccessAllowed() || item.echo || !item.id) return;
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  if (item.steamAccountId && item.steamAccountId !== account) return;
  // Only stable event IDs are deduplicated; identical intentional messages stay distinct.
  if (item.eventId) {
    if (desktopNotificationEvents.has(item.eventId)) return;
    desktopNotificationEvents.add(item.eventId);
    if (desktopNotificationEvents.size > 1000) desktopNotificationEvents.delete(desktopNotificationEvents.values().next().value!);
  }
  if (state.view === 'chat' && state.activeId === item.id && state.chatPanel === 'thread'
    && document.visibilityState === 'visible' && document.hasFocus()) return;
  if (localStorage.getItem('steam-chat.notify-background-only') === 'true' && document.visibilityState === 'visible' && document.hasFocus()) return;
  void playNotificationSound();
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted'
    || localStorage.getItem('steam-chat.desktop-notifications') !== 'true') return;
  const context = chatContext();
  const name = resolvedChatEntry({ id: item.id, name: item.name }).name || item.id;
  try {
    // Keep message contents off lock screens by default.
    const notification = new Notification(name, { body: item.type === 'image' ? '发来了一张图片' : '发来了一条新消息', tag: item.eventId });
    desktopNotifications.add(notification);
    notification.onclose = () => desktopNotifications.delete(notification);
    notification.onclick = async () => {
      notification.close();
      desktopNotifications.delete(notification);
      if (context !== chatContext() || !state.me || !steamAccessAllowed()) return;
      window.focus();
      await openConsole('chat');
      if (state.view !== 'chat') return;
      openConversation(item.id, name);
    };
  } catch { /* Unsupported desktop delivery must never interrupt incoming messages. */ }
}

const unreadEvents = new Set<string>();
function receiveHistoryMessage(item: MessageItem) {
  if (!item.id || !steamAccessAllowed()) return;
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  if (item.steamAccountId && item.steamAccountId !== account) return;
  const outgoingEvidenceChanged = reconcileOutgoingText(item);
  const unreadKey = item.eventId || `${item.id}|${item.sentAt || item.date}|${item.message}`;
  if (!item.echo && (item.id !== state.activeId || historyDetached || document.hidden) && !unreadEvents.has(unreadKey)) {
    unreadEvents.add(unreadKey); if (unreadEvents.size > 2000) unreadEvents.delete(unreadEvents.values().next().value!);
    state.unreadCounts[item.id] = (state.unreadCounts[item.id] || 0) + 1;
  }
  updateRecentConversation(item);
  updateCachedMessage(item);
  scheduleChatCache();
  notifyIncomingMessage(item);
  if (item.id === state.activeId && state.view === 'chat' && !historyDetached && document.visibilityState === 'visible') {
    const match = /^\[roomeffect\s+type="([a-z0-9_]+)"[^\]]*\]\s*\[\/roomeffect\]$/i.exec(item.message || '');
      if (match && (!item.eventId || !roomEffectEvents.has(item.eventId))) {
        if (item.eventId) {
          roomEffectEvents.add(item.eventId);
          if (roomEffectEvents.size > 1000) roomEffectEvents.delete(roomEffectEvents.values().next().value!);
        }
        playRoomEffect(match[1]);
      }
  }
  if (item.id !== state.activeId) return;
  historyLive = uniqueMessages([...historyLive, item]).slice(-500);
  if (historyDetached) { updateHistoryControls(); return; }
  if (item.eventId && historyItems.some((entry) => entry.eventId === item.eventId)) {
    if (outgoingEvidenceChanged) refreshOutgoing();
    return;
  }
  historyItems.push(item);
  if (outgoingEvidenceChanged) { refreshOutgoing(); return; }
  const messages = document.querySelector<HTMLElement>('#messages');
  if (!messages) return;
  const atBottom = historyScroll ? historyScroll.following()
    : messages.scrollHeight - messages.scrollTop - messages.clientHeight < 48;
  messages.querySelector('.thread-empty')?.remove();
  messages.setAttribute('aria-live', 'polite');
  messages.append(renderMessage(item));
  markMessageRuns(messages, Math.max(0, messages.children.length - 1));
  if (atBottom) followHistoryBottom(messages);
  else watchHistoryLayout(messages, false);
}

function followHistoryBottom(messages: HTMLElement) {
  messages.scrollTop = messages.scrollHeight;
  watchHistoryLayout(messages, true);
}

function watchHistoryLayout(messages: HTMLElement, follow: boolean) {
  historyScroll?.dispose();
  if (typeof ResizeObserver === 'undefined') return;
  let frame = 0;
  let disposed = false;
  const setFollowing = (value: boolean) => {
    follow = value && !historyDetached;
    messages.dataset.followBottom = String(follow);
  };
  setFollowing(follow);
  const settle = () => {
    if (disposed || !follow || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (disposed || !messages.isConnected) { dispose(); return; }
      if (follow && !historyDetached && messages.clientHeight > 0) messages.scrollTop = messages.scrollHeight;
    });
  };
  const onScroll = () => {
    if (messages.scrollTop <= 24 && historyBefore && !historyBusy) void loadHistory('older');
    const top = messages.getBoundingClientRect().top;
    const first = [...messages.querySelectorAll<HTMLElement>('[data-sent-at]')].find(row => row.getBoundingClientRect().bottom >= top);
    const chip = document.querySelector('#dateChip');
    if (chip && first) chip.textContent = messageDayLabel(Number(first.dataset.sentAt));
    if (messages.scrollHeight - messages.scrollTop - messages.clientHeight < 2) setFollowing(true);
    else settle();
  };
  const onWheel = (event: WheelEvent) => { if (event.deltaY < 0) setFollowing(false); };
  const onTouchMove = () => setFollowing(false);
  const onPointerDown = (event: PointerEvent) => {
    if (event.target === messages) setFollowing(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) setFollowing(false);
  };
  // Browser scroll anchoring and layout changes are not user scroll intent.
  // Settle after layout, and disable following only on actual interaction.
  const observer = new ResizeObserver(() => {
    if (disposed || !messages.isConnected) { dispose(); return; }
    settle();
  });
  const dispose = () => {
    disposed = true;
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
    messages.removeEventListener('scroll', onScroll);
    messages.removeEventListener('wheel', onWheel);
    messages.removeEventListener('touchmove', onTouchMove);
    messages.removeEventListener('pointerdown', onPointerDown);
    messages.removeEventListener('keydown', onKeyDown);
    delete messages.dataset.followBottom;
    if (historyScroll?.dispose === dispose) historyScroll = null;
  };
  historyScroll = { dispose, following: () => follow };
  messages.addEventListener('scroll', onScroll, { passive: true });
  messages.addEventListener('wheel', onWheel, { passive: true });
  messages.addEventListener('touchmove', onTouchMove, { passive: true });
  messages.addEventListener('pointerdown', onPointerDown, { passive: true });
  messages.addEventListener('keydown', onKeyDown);
  observer.observe(messages);
  for (const row of Array.from(messages.children)) observer.observe(row);
  settle();
}

function textSendCheckReason(found: boolean) {
  return found
    ? '聊天记录中找到相同内容的消息，但无法确认是否对应本次发送。请核对记录，确认后可移除此提示。'
    : '未找到可确认的发送记录，消息仍可能已发送；请稍后再检查。';
}

function reconcileOutgoingText(item: MessageItem) {
  if (!item.echo || !item.eventId || item.type && item.type !== 'message') return false;
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  if (item.steamAccountId && item.steamAccountId !== account) return false;
  const sentAt = Date.parse(String(item.sentAt || item.date || '').replace(' ', 'T'));
  if (!Number.isFinite(sentAt)) return false;
  const normalize = (text: string) => text
    .replace(/(?<!\\)\[emoticon\]([^\[\]\r\n]+)\[\/emoticon\]/gi, ':$1:')
    .replace(/(?<!\\)\[url(?:=(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\]\s]+)))?\](https?:\/\/[^\s\[\]<>"']+)\[\/url\]/gi,
      (original, quoted: string | undefined, singleQuoted: string | undefined, bare: string | undefined, body: string) => {
        const target = quoted ?? singleQuoted ?? bare;
        return target === undefined || target === body ? body : original;
      });
  const text = normalize(item.message || '');
  // Body/time matches are evidence candidates, never request confirmations.
  // The same event can be a candidate for several intentional identical sends.
  // Revisit existing history too: a prior date-page load must not hide evidence.
  let changed = false;
  for (const entry of outgoingMessages.values()) {
    if (entry.context !== chatContext() || entry.item.id !== item.id || entry.item.type !== 'message'
      || entry.state !== 'sending' && entry.state !== 'unknown' || entry.retryText === undefined || entry.textQueued) continue;
    const startedAt = Date.parse(entry.item.sentAt || '');
    if (!Number.isFinite(startedAt) || sentAt < startedAt - 2000) continue;
    const candidates = [entry.retryText, entry.retryText.replace(/\[/g, '\\['), entry.item.message || ''];
    if (!candidates.some(candidate => normalize(candidate) === text)) continue;
    if (!entry.textCandidateFound || entry.textCheckReason !== textSendCheckReason(true)) {
      entry.textCandidateFound = true;
      entry.textCheckReason = textSendCheckReason(true);
      changed = true;
    }
  }
  return changed;
}

function visibleOutgoing() {
  if (historyDetached) return [];
  return [...outgoingMessages.values()].filter(entry => entry.context === chatContext() && entry.item.id === state.activeId
    && (!entry.eventId || !historyItems.some(item => item.eventId === entry.eventId)));
}

function refreshOutgoing(forceBottom = false) {
  const messages = document.querySelector<HTMLElement>('#messages');
  if (!messages) return;
  const top = messages.scrollTop;
  const following = forceBottom || (!historyDetached && (historyScroll?.following() ?? messages.scrollHeight - top - messages.clientHeight < 48));
  renderHistory(historyItems);
  if (!following) {
    messages.scrollTop = top;
    watchHistoryLayout(messages, false);
  }
}

function beginOutgoing(id: string, message: string, type = 'message', retryText?: string, textBatch?: TextBatch) {
  const returnToLatest = historyDetached || historyBrowsingRequest;
  if (returnToLatest) {
    if (historyDetached) historyItems = [];
    historyRequest += 1;
    historyBusy = historyDetached = historyBrowsingRequest = false;
    historyBefore = historyAfter = historyAt = '';
    const date = document.querySelector<HTMLInputElement>('#historyDate');
    if (date) date.value = '';
  }
  const entry: OutgoingMessage = { localId: ++outgoingId, context: chatContext(), state: 'sending', retryText,
    ...(textBatch ? { textBatch, textQueued: true, textBatchIndex: textBatch.entries.length } : {}),
    textSteamAccountId: retryText === undefined ? undefined : state.steam.activeAccount?.steamId || state.steam.steamId || '',
    item: { id, message, type, echo: true, name: '我', sentAt: new Date().toISOString() } };
  outgoingMessages.set(entry.localId, entry);
  refreshOutgoing(true);
  if (returnToLatest) void loadHistory();
  return entry;
}

function finishOutgoing(entry: OutgoingMessage, status: OutgoingState, response?: unknown, error?: string) {
  if (entry.context !== chatContext() || !outgoingMessages.has(entry.localId)) {
    // A late original reply can settle a suspended batch without publishing
    // its contents into the currently selected account's history.
    if (entry.textBatch && pausedTextBatches.has(entry.textBatch) && entry.textBatch.owner === textBatchOwner()) {
      entry.state = status;
      entry.error = error;
    }
    return;
  }
  entry.state = status;
  entry.error = error;
  if (status === 'failed') { entry.textCandidateFound = undefined; entry.textCheckReason = undefined; }
  if (isRecord(response)) {
    const account = state.steam.activeAccount?.steamId || state.steam.steamId;
    const item = asMessages([response.item]).find(item => item.id === entry.item.id && item.echo
      && (!item.steamAccountId || item.steamAccountId === account));
    if (item) {
      entry.item = item;
      if (item.eventId) {
        entry.eventId = item.eventId;
        outgoingMessages.delete(entry.localId);
        receiveHistoryMessage(item);
      }
    }
  }
  if (entry.item.id === state.activeId) refreshOutgoing();
}

function outgoingFailure(error: unknown, requireDeliveryEvidence = false): 'failed' | 'unknown' {
  if (isRecord(error) && typeof error.uncertain === 'boolean') return error.uncertain ? 'unknown' : 'failed';
  // Text submissions require delivery evidence; keep legacy image handling
  // separate until that path uses the same explicit delivery contract.
  if (requireDeliveryEvidence) return 'unknown';
  return isRecord(error) && typeof error.status === 'number' && error.status >= 400 && error.status < 500 ? 'failed' : 'unknown';
}

const renderedHistoryRows = new WeakMap<MessageItem, HTMLElement>();

function renderHistory(items: MessageItem[]) {
  const messages = document.querySelector<HTMLElement>('#messages');
  if (!messages) return;
  messages.setAttribute('aria-live', 'off');
  const existing = new Map(Array.from(messages.children).filter(row => (row as HTMLElement).dataset.eventId)
    .map(row => [(row as HTMLElement).dataset.eventId, row]));
  const desired: Element[] = [];
  const outgoing = visibleOutgoing();
  const historyRows = new Map<MessageItem, Element>();
  if (!items.length && !outgoing.length) {
    const empty = create('div', 'thread-empty');
    if (!steamAccessAllowed()) empty.append(create('strong', '', '此账号尚无聊天访问权限'), create('p', 'muted', '请联系管理员分配 Steam 授权。'));
    else if (state.activeId) empty.append(create('strong', '', '暂无消息'));
    else empty.append(chatIcon('messages-square'), create('strong', '', '选择一个会话'), create('span', 'muted', '从左侧选择一个会话，或新建会话开始聊天'));
    desired.push(empty);
  } else {
    for (const item of items) {
      const row = (item.eventId && existing.get(item.eventId)) || renderedHistoryRows.get(item) || renderMessage(item);
      const historyRow = row as HTMLElement;
      if (historyRow.dataset.outgoingId) {
        historyRow.querySelector('.local-outgoing-state')?.remove();
        delete historyRow.dataset.outgoingId; delete historyRow.dataset.state;
        historyRow.dataset.sendState = 'sent';
      }
      renderedHistoryRows.set(item, row as HTMLElement);
      historyRows.set(item, row);
      desired.push(row);
    }
  }
  // Unsubmitted suffixes follow their attempted predecessors and recorded
  // messages, even when a retry/replacement was created after the suffix.
  const queuedText = outgoing.filter(entry => entry.textQueued).sort((a, b) =>
    (a.textBatch?.entries[0].localId || a.localId) - (b.textBatch?.entries[0].localId || b.localId)
    || (a.textBatchIndex || 0) - (b.textBatchIndex || 0));
  for (const entry of [...outgoing.filter(entry => !entry.textQueued), ...queuedText]) {
    const localImage = entry.item.type === 'image' && (/^data:image\//i.test(entry.item.message || '') || (entry.item.message || '').startsWith('/api/image-emotes/file/') || (entry.item.message || '').startsWith('/api/send-operations/'));
    const row = renderMessage(localImage ? { ...entry.item, message: '[图片]' } : entry.item);
    row.dataset.outgoingId = String(entry.localId);
    row.dataset.sendState = entry.state;
    row.dataset.state = (entry as ImageOperationEntry).operation?.state || entry.state;
    const rateWaiting = textRateOwned(entry) && entry.textRateCaller!.waiting;
    if (rateWaiting) row.dataset.sendState = row.dataset.state = 'sending';
    if (localImage) {
      const content = row.querySelector('.message-content');
      const image = create('img', 'outgoing-image-preview');
      image.src = entry.item.message!;
      image.alt = '图片';
      content?.replaceChildren(image);
    }
    const labels: Record<OutgoingState, string> = { sending: '发送中…', sent: '已发送', failed: '发送失败', unknown: '结果未确认，请先检查聊天记录' };
    const operationEntry = entry as ImageOperationEntry;
    if (operationEntry.operation || entry.textOperation) row.dataset.operationId = operationEntry.operation?.id || entry.textOperation!.id;
    const status = create('span', 'message-send-state');
    if (operationEntry.operation) status.append(create('span', 'outgoing-status-label', imageOperationLabel(operationEntry.operation, operationEntry.uploadRejection, operationEntry.uploadRecovery)));
    else if (rateWaiting) {
      status.dataset.textRateStatus = String(entry.localId);
      status.textContent = textRateLabel(entry);
    } else status.textContent = entry.state !== 'sent' && entry.textRecovery?.recovering
      ? '连接中断，正在恢复发送并核对结果…'
      : entry.state === 'unknown' && entry.retryText !== undefined ? '结果未确认' : labels[entry.state];
    if (entry.textBatch) {
      status.textContent = `第 ${entry.textBatchIndex! + 1}/${entry.textBatch.entries.length} 段 · ${entry.textQueued
        ? entry.textBatch.paused ? '已暂停，尚未发送' : '等待前段发送' : status.textContent}`;
    }
    if (entry.state !== 'sent') status.prepend(chatIcon(rateWaiting || operationEntry.operation?.state === 'retry_wait' ? 'refresh-cw' : entry.state === 'failed' ? 'circle-alert' : entry.state === 'unknown' ? 'circle-help' : 'clock'));
    status.setAttribute('role', 'status');
    if (entry.error && !rateWaiting && !(entry.state === 'unknown' && entry.retryText !== undefined && /^(?:文字)?发送结果未确认，请先检查聊天记录。?$/.test(entry.error))) {
      status.title = entry.error;
      const reason = entry.error === 'RateLimitExceeded' ? 'Steam 发送频率受限，请稍后再试' : entry.error;
      status.append(create('span', 'outgoing-error', reason));
    }
    if (operationEntry.operationQueryError) status.append(create('span', 'outgoing-error', '暂时无法查询发送结果，连接恢复后会继续核对。'));
    const foot = row.querySelector('.msg-foot') || row.querySelector('.bubble') || row;
    const bubble = create('div', 'local-outgoing-state'); foot.append(bubble);
    bubble.append(status);
    if (operationEntry.operation || operationEntry.operationCreatingFailed) appendImageOperationActions(bubble as HTMLElement, operationEntry);
    if ((entry.retryText !== undefined || entry.textOperation) && !operationEntry.operation && !operationEntry.operationCreatingFailed) appendTextOutgoingActions(bubble, entry);
    if (!textRateOwned(entry) && (entry.state === 'failed' || entry.state === 'unknown')) {
      const dismiss = create('button', 'ghost-btn outgoing-dismiss', '移除此提示');
      dismiss.type = 'button';
      dismiss.title = '仅移除本地发送提示，不删除聊天记录，也不重发消息';
      if (entry.textBatch) {
        dismiss.textContent = '移除本次分段发送提示';
        dismiss.title = '移除本批次的失败提示及尚未发送的段落，不删除已发送记录，也不重发消息';
      }
      dismiss.addEventListener('click', () => {
        stopTextRateCaller(entry);
        if (operationEntry.operation) void dismissImageOperation(operationEntry);
        if (entry.textBatch) {
          entry.textBatch.paused = true;
          for (const part of entry.textBatch.entries) if (part.textQueued) outgoingMessages.delete(part.localId);
        }
        outgoingMessages.delete(entry.localId);
        if (entry.textOperation) persistTextOperation(entry, true);
        saveImageOperationMetadata();
        refreshOutgoing();
      });
      bubble.append(dismiss);
    }
    // Insert local attempts at their send time instead of pinning them after all history.
    const sentAt = entry.textQueued ? NaN : Date.parse(entry.item.sentAt || entry.item.date || '');
    const next = Number.isFinite(sentAt) ? items.find(item => {
      const time = Date.parse(item.sentAt || item.date || '');
      return Number.isFinite(time) && time > sentAt;
    }) : undefined;
    const nextRow = next ? historyRows.get(next) : undefined;
    if (nextRow) desired.splice(desired.indexOf(nextRow), 0, row);
    else desired.push(row);
  }
  // Detaching an iframe resets its browsing context, even if the same node is reused.
  // Keep retained history connected; only remove obsolete rows and insert new ones.
  const retained = new Set(desired);
  for (const child of Array.from(messages.children)) if (!retained.has(child)) {
    destroyVideoPlayers(child);
    child.remove();
  }
  let position = 0;
  for (const row of desired) {
    const cursor = messages.children[position];
    if (row !== cursor) {
      if (cursor) messages.insertBefore(row, cursor);
      else messages.append(row);
    }
    position++;
  }
  markMessageRuns(messages);
  if (historyDetached) watchHistoryLayout(messages, false);
  else followHistoryBottom(messages);
}

const messageRunGapMs = 5 * 60 * 1000;

function messageDayLabel(time: number): string {
  const date = new Date(time);
  const today = new Date();
  const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((dayStart(today) - dayStart(date)) / 86400000);
  if (days === 0) return '今天';
  if (days === 1) return '昨天';
  return date.toLocaleDateString('zh-CN', {
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'short'
  });
}

// Group consecutive messages from one sender and mark day boundaries.
// State lives on data attributes so retained rows never need re-rendering.
function markMessageRuns(messages: HTMLElement, start = 0) {
  const previous = messages.children[start - 1] as HTMLElement | undefined;
  let previousSender = previous?.dataset.sender || '';
  let previousTime = previous ? Number(previous.dataset.sentAt) : NaN;
  let previousDay = Number.isFinite(previousTime) ? new Date(previousTime).toDateString() : '';
  for (const row of Array.from(messages.children).slice(start) as HTMLElement[]) {
    const sender = row.dataset.sender || '';
    const time = Number(row.dataset.sentAt);
    if (!sender) {
      previousSender = '';
      continue;
    }
    const day = Number.isFinite(time) ? new Date(time).toDateString() : previousDay;
    if (day && day !== previousDay) row.dataset.day = messageDayLabel(time);
    else delete row.dataset.day;
    const continued = !row.dataset.state && sender === previousSender && day === previousDay
      && Number.isFinite(time) && Number.isFinite(previousTime) && time - previousTime < messageRunGapMs;
    if (continued) row.dataset.continued = 'true';
    else delete row.dataset.continued;
    row.classList.toggle('is-cont', continued);
    previousSender = row.dataset.state ? '' : sender;
    previousTime = Number.isFinite(time) ? time : previousTime;
    previousDay = day;
  }
}

type MessageReaction = { type: number; name: string; users: string[] };
const reactionSnapshots = new Map<string, MessageReaction[]>();
let reactionGeneration = 0;
let reactionLastLoad = 0;
let reactionLoading = false;
const reactionPending = new Set<string>();
const reactionPickerRefreshers = new Map<HTMLElement, () => void>();

function refreshReactionPickerInventories() {
  for (const [picker, refresh] of reactionPickerRefreshers) {
    if (!picker.isConnected) reactionPickerRefreshers.delete(picker);
    else refresh();
  }
}

function messageReactionKey(item: MessageItem) {
  const timestamp = Math.floor(Date.parse(item.sentAt || item.date || '') / 1000);
  const ordinal = Number(item.ordinal);
  return item.eventId && Number.isInteger(timestamp) && timestamp > 0 && Number.isInteger(ordinal)
    ? `${item.id}:${timestamp}:${ordinal}` : '';
}

function refreshReactionBars() {
  refreshReactionPickerInventories();
  const nodes = document.querySelectorAll<HTMLElement>('#messages [data-event-id]');
  const items = new Map(historyItems.map(item => [item.eventId, item]));
  for (const node of Array.from(nodes)) {
    const item = items.get(node.dataset.eventId);
    const bar = node.querySelector<HTMLElement>('.message-reactions');
    if (item && bar && !bar.querySelector('.reaction-picker')) renderReactionBar(bar, item);
  }
}

async function loadReactionSnapshots(force = false) {
  if (!state.me || !steamOnline() || !steamAccessAllowed() || isCommunityGroup() || state.view !== 'chat'
    || !state.activeId || !historyItems.length || reactionLoading || reactionPending.size
    || (!force && (document.visibilityState !== 'visible' || Date.now() - reactionLastLoad < 30000))) return;
  const context = chatContext(), peer = state.activeId, generation = reactionGeneration;
  const newest = Math.max(...historyItems.map(item => Math.floor(Date.parse(item.sentAt || item.date || '') / 1000)).filter(Number.isFinite));
  if (!Number.isFinite(newest)) return;
  reactionLoading = true; reactionLastLoad = Date.now();
  try {
    const params = new URLSearchParams({ id: peer, before: String(newest + 1), steamAccountId: state.steam.activeAccount?.steamId || state.steam.steamId || '' });
    const result = await api(`/api/message-reactions?${params}`);
    if (context !== chatContext() || peer !== state.activeId || generation !== reactionGeneration || !isRecord(result) || !Array.isArray(result.items)) return;
    for (const item of result.items) {
      if (!isRecord(item) || !Array.isArray(item.reactions)) continue;
      const key = `${peer}:${item.timestamp}:${item.ordinal}`;
      reactionSnapshots.set(key, item.reactions as MessageReaction[]);
    }
    while (reactionSnapshots.size > 1000) reactionSnapshots.delete(reactionSnapshots.keys().next().value!);
    refreshReactionBars();
  } catch { /* Keep the last confirmed reactions when Steam is temporarily unavailable. */ }
  finally { reactionLoading = false; }
}

function renderReactionBar(bar: HTMLElement, item: MessageItem) {
  const oldPicker = bar.querySelector<HTMLElement>('.reaction-picker');
  if (oldPicker) reactionPickerRefreshers.delete(oldPicker);
  clear(bar);
  const key = messageReactionKey(item);
  if (!key || !reactionSnapshots.has(key) || isCommunityGroup(item.id)) return;
  const reactions = reactionSnapshots.get(key)!;
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  const eligible = steamOnline() && grantAtLeast('full') && !reactionPending.has(key);
  const reactorName = (id: string) => id === account ? '你' : state.friends.find(friend => friend.id === id)?.name || (id === item.id ? resolvedChatEntry({ id }).name : '') || id;
  const icon = (type: number, name: string) => type === 1 ? emoticonNode(name.replace(/^:|:$/g, '')) : stickerNode(name);
  const change = async (type: number, name: string, add: boolean) => {
    if (!steamOnline() || !grantAtLeast('full') || reactionPending.has(key)) return;
    const context = chatContext();
    reactionGeneration++; reactionPending.add(key); renderReactionBar(bar, item);
    try {
      const [, timestamp, ordinal] = key.split(':');
      const result = await api('/api/message-reactions', jsonBody({ id: item.id, timestamp: Number(timestamp), ordinal: Number(ordinal), reactionType: type, reaction: name, add, steamAccountId: account }));
      if (context !== chatContext() || !isRecord(result) || !Array.isArray(result.users)) return;
      const current = (reactionSnapshots.get(key) || []).filter(reaction => reaction.type !== type || reaction.name !== name);
      if (result.users.length) current.push({ type, name, users: result.users as string[] });
      reactionSnapshots.set(key, current);
    } catch (error) {
      if (context === chatContext()) setFeedback(`表情回应未确认：${errorMessage(error)}。请检查后再操作。`, 'warn');
    } finally {
      reactionPending.delete(key);
      if (context === chatContext()) refreshReactionBars();
    }
  };
  for (const reaction of reactions) {
    if (!reaction.users.length) continue;
    const mine = reaction.users.includes(account || '');
    const button = create('button', `reaction-chip${mine ? ' is-self' : ''}`);
    button.type = 'button'; button.disabled = !eligible;
    button.setAttribute('aria-pressed', String(mine));
    button.title = `${reaction.users.map(reactorName).join('、')} 以 ${reaction.name} 回应`;
    if (!grantAtLeast('full')) button.title = '表情回应需要「完整」授权';
    button.setAttribute('aria-label', button.title);
    button.append(icon(reaction.type, reaction.name), create('span', '', String(reaction.users.length)));
    button.addEventListener('click', () => void change(reaction.type, reaction.name, !mine));
    bar.append(button);
  }
  const add = create('button', 'reaction-add', '☺'); add.type = 'button'; add.disabled = !eligible;
  add.title = grantAtLeast('full') ? '添加表情回应' : '表情回应需要「完整」授权'; add.setAttribute('aria-label', '添加表情回应');
  add.addEventListener('click', () => {
    const existing = bar.querySelector<HTMLElement>('.reaction-picker');
    if (existing) { reactionPickerRefreshers.delete(existing); existing.remove(); return; }
    const context = chatContext();
    const picker = create('div', 'reaction-picker');
    const close = () => { reactionPickerRefreshers.delete(picker); picker.remove(); };
    const refresh = () => {
      if (context !== chatContext() || !bar.isConnected || !picker.isConnected || !grantAtLeast('full')) { close(); return; }
      clear(picker);
      const closeButton = create('button', 'ghost-btn', '关闭'); closeButton.type = 'button'; closeButton.addEventListener('click', close);
      picker.append(closeButton);
      const grid = create('div', 'picker-grid');
      for (const [type, inventory] of [[1, state.emoticons], [2, state.stickers]] as const) {
        for (const entry of inventory) {
          const emoticon = normalizeEmoticonName(String(entry.name || ''));
          const name = type === 1 ? (emoticon ? `:${emoticon}:` : '') : String(entry.name || '');
          if (!name) continue;
          const button = create('button'); button.type = 'button'; button.title = String(entry.title || name);
          button.disabled = !steamOnline() || !grantAtLeast('full') || reactionPending.has(key);
          button.append(icon(type, name));
          const mine = reactions.some(reaction => reaction.type === type && reaction.name === name && reaction.users.includes(account || ''));
          button.addEventListener('click', () => void change(type, name, !mine)); grid.append(button);
        }
      }
      if (!grid.children.length) grid.append(create('span', 'muted', inventoryTask ? '正在加载表情…' : '暂无可用表情，请稍后重试'));
      picker.append(grid);
    };
    bar.append(picker);
    reactionPickerRefreshers.set(picker, refresh);
    restoreChatInventory();
    const loading = loadChatInventory();
    refresh();
    void loading.then(refresh);
  });
  bar.append(add);
}

function renderMessage(item: MessageItem) {
  const row = create('article', `msg msg-row${item.echo ? ' is-self' : ''}`);
  if (item.eventId) row.dataset.eventId = item.eventId;
  row.dataset.sender = item.echo ? 'self' : String(item.id || item.name || '');
  const sentAt = new Date(String(item.sentAt || item.date || '').replace(' ', 'T')).getTime();
  if (Number.isFinite(sentAt)) row.dataset.sentAt = String(sentAt);
  const bubble = create('div', 'msg-main bubble');
  const meta = create('header', 'msg-head meta');
  meta.append(create('strong', '', item.echo ? state.me ? displayName(state.me) : '我' : item.name || item.id));
  if (item.echo) meta.append(create('span', 'me-tag', '我'));
  meta.append(create('time', '', formatTime(item.sentAt || item.date)));
  if (item.eventId && item.echo) {
    const unparsedSticker = /^\/(?:sticker|roomeffect)(?:\s|$)/i.test((item.message || '').trim());
    row.dataset.sendState = unparsedSticker ? 'unknown' : 'sent';
    if (unparsedSticker) row.dataset.state = 'unknown';
    if (unparsedSticker) meta.append(create('span', 'message-send-state', /^\/roomeffect/i.test(item.message || '') ? '聊天效果结果未确认' : '贴纸结果未确认'));
  }
  const content = create('div', 'msg-body message-content');
  const message = item.message || '';
  if (item.type === 'image') {
    if (isRemoteImageSource(message)) content.append(imageNode(message));
    else appendMessageText(content, message || '[图片]');
  } else {
    appendMessageText(content, message);
  }
  bubble.append(meta, content);
  const reactions = create('div', 'message-reactions');
  const foot = create('div', 'msg-foot'); foot.append(reactions); bubble.append(foot);
  renderReactionBar(reactions, item);
  if (Number.isFinite(sentAt)) {
    // Shown beside the bubble on hover; the meta line already carries the time for assistive tech.
    const hoverTime = create('time', 'msg-hover-time', formatTime(new Date(sentAt).toISOString()));
    hoverTime.dateTime = new Date(sentAt).toISOString();
    hoverTime.setAttribute('aria-hidden', 'true');
    bubble.append(hoverTime);
  }
  const avatar = renderAvatar(item.echo ? null : activeChatEntry(), item.echo ? state.me ? displayName(state.me) : '我' : item.name || item.id, 'msg-av avatar');
  const tools = create('div', 'msg-tools');
  const react = chatIconButton('smile', '添加表情回应'); react.disabled = !grantAtLeast('full') || !messageReactionKey(item);
  if (!grantAtLeast('full')) react.title = '表情回应需要「完整」授权';
  react.addEventListener('click', () => reactions.querySelector<HTMLButtonElement>('.reaction-add')?.click());
  const copy = copyButton('复制消息', item.message || ''); tools.append(react, copy);
  row.append(avatar, bubble, tools);
  let press: ReturnType<typeof setTimeout> | null = null;
  row.addEventListener('pointerdown', event => { if (event.pointerType !== 'mouse') press = setTimeout(() => row.classList.add('show-tools'), 500); });
  for (const name of ['pointerup', 'pointercancel', 'pointermove']) row.addEventListener(name, () => { if (press) clearTimeout(press); press = null; });
  return row;
}

function appendMessageText(container: HTMLElement, text: string) {
  const imageUrl = steamUgcImageUrl(text.trim());
  if (imageUrl) {
    container.append(steamImageNode({ sourceUrl: imageUrl, displayUrl: imageUrl, sourceSet: '', width: 0, height: 0 }));
    return;
  }
  const lowerText = text.toLowerCase();
  let lastIndex = 0;
  while (lastIndex < text.length) {
    const block = findSupportedBbcodeStart(text, lastIndex);
    if (!block) break;
    const { start, tag } = block;
    if (start > lastIndex) appendInlineMessageText(container, text.slice(lastIndex, start));

    const openEnd = findBbcodeTagEnd(text, start + tag.length + 1);
    if (openEnd < 0) {
      appendInlineMessageText(container, text.slice(start));
      return;
    }
    const closeTag = `[/${tag}]`;
    const closeStart = lowerText.indexOf(closeTag, openEnd + 1);
    if (closeStart < 0) {
      appendInlineMessageText(container, text.slice(start));
      return;
    }

    const blockEnd = closeStart + closeTag.length;
    const attributes = text.slice(start + tag.length + 1, openEnd);
    const body = text.slice(openEnd + 1, closeStart);
    if (!appendSupportedBbcode(container, tag, attributes, body)) {
      if (tag === 'youtube') container.append(document.createTextNode(text.slice(start, blockEnd)));
      else appendInlineMessageText(container, text.slice(start, blockEnd));
    }
    lastIndex = blockEnd;
  }
  if (lastIndex < text.length) appendInlineMessageText(container, text.slice(lastIndex));
}

function findSupportedBbcodeStart(text: string, fromIndex: number): { start: number; tag: SupportedBbcodeTag } | null {
  supportedBbcodePattern.lastIndex = fromIndex;
  let match: RegExpExecArray | null;
  while ((match = supportedBbcodePattern.exec(text))) {
    let escapes = 0;
    for (let i = match.index - 1; i >= 0 && text[i] === '\\'; i--) escapes++;
    if (escapes % 2) continue;
    const tag = match[1].toLowerCase();
    if (isSupportedBbcodeTag(tag)) return { start: match.index, tag };
  }
  return null;
}

function isSupportedBbcodeTag(value: string): value is SupportedBbcodeTag {
  return supportedBbcodeTagSet.has(value);
}

function findBbcodeTagEnd(text: string, fromIndex: number): number {
  let quote = '';
  for (let index = fromIndex; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (character === '\\' && index + 1 < text.length) index += 1;
      else if (character === quote) quote = '';
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ']') {
      return index;
    }
  }
  return -1;
}

function appendSupportedBbcode(
  container: HTMLElement,
  tag: SupportedBbcodeTag,
  attributes: string,
  body: string
): boolean {
  if (tag === 'og') {
    const preview = parseOpenGraphPreview(attributes);
    if (!preview) return false;
    container.append(openGraphNode(preview));
    if (body.trim() !== preview.url && !bbcodeLinkMatchesSource(body, preview.url)) appendInlineMessageText(container, body);
    return true;
  }

  if (tag === 'url') {
    const url = parseUrlTarget(attributes, body);
    if (!url) return false;
    if (steamUgcImageUrl(url) && (!body.trim() || body.trim() === url)) {
      container.append(steamImageNode({ sourceUrl: url, displayUrl: url, sourceSet: '', width: 0, height: 0 }));
      return true;
    }
    container.append(externalLink('', url, body.trim() ? body : url));
    const player = externalMediaPlayer(url);
    if (player) container.append(player);
    return true;
  }

  if (tag === 'emoticon') {
    const name = normalizeEmoticonName(body.trim());
    if (attributes.trim() || !name) return false;
    container.append(emoticonNode(name));
    return true;
  }

  if (tag === 'roomeffect') {
    const values = parseBbcodeAttributes(attributes, new Set(['type', 'amount', 'limit']));
    const type = values?.type?.trim() || '';
    if (!type || body.trim()) return false;
    container.append(roomEffectNode(type));
    return true;
  }

  if (tag === 'sticker') {
    const values = parseBbcodeAttributes(attributes, new Set(['type', 'limit']));
    const type = values?.type?.trim() || '';
    if (!values || !type || body.trim()) return false;
    container.append(stickerNode(type));
    return true;
  }

  if (tag === 'video') {
    const source = parseSteamVideoSource(attributes, body);
    if (!source) return false;
    container.append(steamVideoNode(source));
    return true;
  }

  if (tag === 'youtube') {
    const video = parseYoutubeBbcode(attributes, body);
    if (!video) return false;
    const player = youtubePlayer(video.url);
    if (!player) return false;
    container.append(player);
    return true;
  }

  const preview = parseSteamImagePreview(attributes, body);
  if (!preview) return false;
  container.append(steamImageNode(preview));
  return true;
}

function parseUrlTarget(attributes: string, body: string): string {
  if (!attributes.trim()) return httpUrl(body);
  const values = parseBbcodeAttributes(`href${attributes}`, new Set(['href']));
  return values ? httpUrl(values.href) : '';
}

function parseOpenGraphPreview(attributes: string): OpenGraphPreview | null {
  const values = parseBbcodeAttributes(attributes, new Set(['url', 'img', 'title', 'desc']), true);
  if (!values) return null;
  const url = httpUrl(values.url);
  if (!url) return null;
  return {
    url,
    imageUrl: httpUrl(values.img),
    title: values.title || '',
    description: values.desc || ''
  };
}

function parseBbcodeAttributes(source: string, allowed: Set<string>, requireQuoted = false): Record<string, string> | null {
  const values: Record<string, string> = {};
  let index = 0;
  while (index < source.length) {
    while (index < source.length && /\s/.test(source[index])) index += 1;
    if (index >= source.length) break;
    if (!/[a-z_]/i.test(source[index])) return null;

    const nameStart = index;
    index += 1;
    while (index < source.length && /[a-z0-9_-]/i.test(source[index])) index += 1;
    const name = source.slice(nameStart, index).toLowerCase();
    if (!allowed.has(name) || Object.hasOwn(values, name)) return null;

    while (index < source.length && /\s/.test(source[index])) index += 1;
    if (source[index] !== '=') return null;
    index += 1;
    while (index < source.length && /\s/.test(source[index])) index += 1;
    const quote = source[index];
    if (requireQuoted && quote !== '"' && quote !== "'") return null;

    let value = '';
    const quoted = quote === '"' || quote === "'";
    if (quoted) {
      index += 1;
      let closed = false;
      while (index < source.length) {
        const character = source[index];
        if (character === quote) {
          closed = true;
          index += 1;
          break;
        }
        if (character === '\\' && index + 1 < source.length && (source[index + 1] === quote || source[index + 1] === '\\')) {
          value += source[index + 1];
          index += 2;
        } else {
          value += character;
          index += 1;
        }
      }
      if (!closed) return null;
    } else {
      const valueStart = index;
      while (index < source.length && !/\s/.test(source[index])) index += 1;
      value = source.slice(valueStart, index);
    }
    if (!value && !quoted) return null;
    values[name] = value;
  }
  return values;
}

function steamUgcImageUrl(value: string): string {
  try {
    const url = new URL(value);
    if (url.href === value && url.protocol === 'https:' && !url.username && !url.password && !url.port
      && url.hostname === 'images.steamusercontent.com' && !url.search && !url.hash
      && /^\/ugc\/\d+\/[a-f0-9]{40}\/$/i.test(url.pathname)) return value;
  } catch { /* Not a complete Steam image URL. */ }
  return '';
}

function parseSteamImagePreview(attributes: string, body: string): SteamImagePreview | null {
  const values = parseBbcodeAttributes(attributes, new Set(['src', 'thumbnail_src', 'srcset', 'width', 'height', 'proxied']));
  if (!values) return null;
  const sourceUrl = httpUrl(values.src);
  if (!sourceUrl || (body.trim() !== sourceUrl && !bbcodeLinkMatchesSource(body, sourceUrl))) return null;
  return {
    sourceUrl,
    displayUrl: httpUrl(values.thumbnail_src) || sourceUrl,
    sourceSet: proxyImageSourceSet(values.srcset),
    width: positiveInteger(values.width),
    height: positiveInteger(values.height)
  };
}

function parseSteamVideoSource(attributes: string, body: string): string {
  const values = parseBbcodeAttributes(attributes, new Set(['src', 'type', 'steamvideo']));
  if (!values || values.type !== 'video/mp4' || values.steamvideo !== 'true') return '';
  const source = httpUrl(values.src);
  if (!source || (body.trim() !== source && !bbcodeLinkMatchesSource(body, source))) return '';
  const url = new URL(source);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash
    || !['cdn.steamusercontent.com', 'images.steamusercontent.com'].includes(url.hostname)
    || !/^\/ugc\/\d+\/[a-f0-9]{40}\/?$/i.test(url.pathname)) return '';
  return source;
}

type VideoPlayer = import('artplayer').default;
let artPlayerModule: Promise<typeof import('artplayer').default> | undefined;
const videoPlayers = new Map<HTMLElement, VideoPlayer>();

function loadArtPlayer() {
  if (!artPlayerModule) {
    const moduleUrl = '/vendor/artplayer-5.4.0.mjs';
    artPlayerModule = import(moduleUrl).then(module => {
      const ArtPlayer = module.default as typeof import('artplayer').default;
      ArtPlayer.FULLSCREEN_WEB_IN_BODY = false;
      ArtPlayer.RECONNECT_TIME_MAX = 0;
      ArtPlayer.LOG_VERSION = false;
      return ArtPlayer;
    }).catch(error => { artPlayerModule = undefined; throw error; });
  }
  return artPlayerModule;
}

function destroyVideoPlayers(root: Element) {
  for (const [container, player] of videoPlayers) {
    if (!root.contains(container)) continue;
    if (player.fullscreenWeb) player.fullscreenWeb = false;
    player.pause();
    player.destroy();
    videoPlayers.delete(container);
  }
}

function steamVideoNode(source: string) {
  const shell = create('div', 'steam-video');
  const load = create('button', 'steam-video-load', '▶ 播放视频');
  load.type = 'button';
  const fallback = externalLink('steam-video-link', source, '打开原视频');
  const status = create('p', 'steam-video-status', '');
  status.setAttribute('role', 'status');
  status.hidden = true;
  load.addEventListener('click', async () => {
    if (load.disabled || shell.querySelector('video')) return;
    load.disabled = true;
    load.textContent = '正在加载播放器…';
    status.hidden = true;
    const context = chatContext();
    const container = create('div', 'steam-video-player');
    let player: VideoPlayer;
    try {
      const ArtPlayer = await loadArtPlayer();
      if (!shell.isConnected || context !== chatContext()) return;
      shell.insertBefore(container, fallback);
      player = new ArtPlayer({
        container, url: source, type: 'mp4', lang: 'zh-cn', theme: '#fb7299',
        autoplay: false, playsInline: true, hotkey: true, setting: true,
        playbackRate: true, fullscreenWeb: true, fullscreen: true, miniProgressBar: true,
        gesture: true, mutex: true, moreVideoAttr: { preload: 'none', crossOrigin: 'anonymous' },
        cssVar: { '--art-border-radius': '8px', '--art-progress-height': '3px', '--art-control-height': '38px' }
      });
      videoPlayers.set(container, player);
      // The built-in menu rounds 0.75/1.25 to one decimal; keep the actual rate visible.
      for (const rate of ArtPlayer.PLAYBACK_RATE) {
        player.setting.update({ name: `playback-rate-${rate}`, html: rate === 1 ? '正常 (1x)' : `${rate}x` });
      }
      player.video.setAttribute('aria-label', 'Steam 视频播放器');
      player.on('destroy', () => {
        container.remove();
        load.hidden = false;
        load.disabled = false;
        load.textContent = '▶ 播放视频';
        status.hidden = true;
      });
      let scrollTop = 0;
      let followBottom = false;
      player.proxy(container, 'click', event => {
        if (player.fullscreenWeb || !(event.target as Element).closest('.art-control-fullscreenWeb')) return;
        const messages = document.querySelector<HTMLElement>('#messages');
        if (messages) {
          scrollTop = messages.scrollTop;
          followBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 48;
          watchHistoryLayout(messages, false);
        }
      }, { capture: true });
      player.on('fullscreenWeb', active => {
        const messages = document.querySelector<HTMLElement>('#messages');
        if (active) {
          for (const other of videoPlayers.values()) if (other !== player && other.fullscreenWeb) other.fullscreenWeb = false;
        }
        document.documentElement.classList.toggle('video-web-fullscreen', active);
        if (!active && messages) {
          requestAnimationFrame(() => {
            if (!messages.isConnected) return;
            messages.scrollTop = scrollTop;
            watchHistoryLayout(messages, followBottom);
          });
        }
      });
      // Escape also exits on touch devices, where ArtPlayer disables desktop hotkeys.
      player.proxy(document, 'keydown', event => {
        if ((event as KeyboardEvent).key === 'Escape' && player.fullscreenWeb) player.fullscreenWeb = false;
      });
      player.on('video:error', () => {
        status.textContent = '视频无法播放，请打开原视频链接。';
        status.hidden = false;
      });
      player.on('video:playing', () => { status.hidden = true; });
      load.hidden = true;
      // Loading the local module may consume the original click activation in some browsers.
      await player.play().catch(() => {
        if (player.isDestroy || player.video.error) return;
        status.textContent = '请点击播放器中的播放按钮开始播放。';
        status.hidden = false;
      });
    } catch {
      if (player) destroyVideoPlayers(container);
      container.remove();
      if (!shell.isConnected || context !== chatContext()) return;
      load.disabled = false;
      load.textContent = '重试加载播放器';
      status.textContent = '播放器加载失败，请重试或打开原视频。';
      status.hidden = false;
    }
  });
  shell.append(load, fallback, status);
  return shell;
}

function bbcodeLinkMatchesSource(body: string, sourceUrl: string): boolean {
  const trimmed = body.trim();
  if (!/^\[url(?=[=\]])/i.test(trimmed)) return false;
  const openEnd = findBbcodeTagEnd(trimmed, 4);
  if (openEnd < 0) return false;
  const closeStart = trimmed.toLowerCase().indexOf('[/url]', openEnd + 1);
  if (closeStart < 0 || closeStart + '[/url]'.length !== trimmed.length) return false;
  const linkBody = trimmed.slice(openEnd + 1, closeStart);
  const target = parseUrlTarget(trimmed.slice(4, openEnd), linkBody);
  return target === sourceUrl && linkBody.trim() === sourceUrl;
}

function positiveInteger(value: unknown): number {
  const source = typeof value === 'string' ? value.trim() : '';
  if (!/^[1-9]\d*$/.test(source)) return 0;
  const parsed = Number(source);
  return Number.isSafeInteger(parsed) ? parsed : 0;
}

function proxyImageSourceSet(value: unknown): string {
  const source = typeof value === 'string' ? value.trim() : '';
  if (!source) return '';
  const candidates: string[] = [];
  for (const candidate of source.split(',')) {
    const parts = candidate.trim().split(/\s+/);
    if (!parts[0] || parts.length > 2) return '';
    const url = httpUrl(parts[0]);
    const descriptor = parts[1] || '';
    if (!url || (descriptor && !validSourceSetDescriptor(descriptor))) return '';
    candidates.push(`${proxiedImageUrl(url)}${descriptor ? ` ${descriptor}` : ''}`);
  }
  return candidates.join(', ');
}

function validSourceSetDescriptor(value: string): boolean {
  if (/^[1-9]\d*w$/.test(value)) return true;
  const match = value.match(/^(\d+(?:\.\d+)?|\.\d+)x$/);
  return Boolean(match && Number(match[1]) > 0);
}

function httpUrl(value: unknown): string {
  const source = typeof value === 'string' ? value.trim() : '';
  if (!source) return '';
  try {
    const parsed = new URL(source);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? source : '';
  } catch (_) {
    return '';
  }
}

function proxiedImageUrl(url: string): string {
  return `/proxy/image?url=${encodeURIComponent(url)}`;
}

function externalLink(className: string, url: string, text = '') {
  const link = create('a', className, text);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function neteaseSongId(value: string): string | null {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !['music.163.com', 'www.music.163.com', 'y.music.163.com'].includes(url.hostname)
      || url.username || url.password || url.port) return null;
    const route = url.hash.startsWith('#/') ? new URL(url.hash.slice(1), url.origin) : url;
    if (!['/song', '/song/', '/m/song', '/m/song/'].includes(route.pathname)) return null;
    const id = route.searchParams.get('id');
    return id && /^[1-9]\d{0,19}$/.test(id) ? id : null;
  } catch { return null; }
}

function neteasePlayer(url: string): HTMLElement | null {
  const id = neteaseSongId(url);
  if (!id) return null;
  const shell = create('div', 'netease-player');
  const button = create('button', 'ghost-btn', '♫ 播放网易云音乐');
  button.type = 'button';
  const note = create('p', 'muted', '通过网易云官方播放器播放；若歌曲不可用，请打开原链接。');
  button.addEventListener('click', () => {
    if (shell.querySelector('iframe')) return;
    const frame = document.createElement('iframe');
    frame.title = '网易云音乐歌曲播放器';
    frame.src = `https://music.163.com/outchain/player?type=2&id=${id}&auto=0&height=66`;
    frame.setAttribute('allow', 'autoplay');
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    frame.referrerPolicy = 'no-referrer';
    const close = create('button', 'ghost-btn', '关闭播放器');
    close.type = 'button';
    close.addEventListener('click', () => { frame.remove(); close.remove(); button.hidden = false; });
    button.hidden = true;
    shell.append(frame, close);
  });
  shell.append(button, note);
  return shell;
}

type BilibiliVideo = { key: 'bvid' | 'aid'; id: string; page: number };

function bilibiliLink(value: string): URL | null {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    return url;
  } catch { return null; }
}

function bilibiliVideo(value: string): BilibiliVideo | null {
  const url = bilibiliLink(value);
  if (!url || !['bilibili.com', 'www.bilibili.com', 'm.bilibili.com'].includes(url.hostname)) return null;
  const match = /^\/video\/(BV[A-Za-z0-9]{10}|av([1-9]\d{0,19}))\/?$/.exec(url.pathname);
  if (!match) return null;
  const page = url.searchParams.get('p') || '1';
  if (!/^[1-9]\d{0,3}$/.test(page) || Number(page) > 1000) return null;
  return { key: match[2] ? 'aid' : 'bvid', id: match[2] || match[1], page: Number(page) };
}

function bilibiliPlayer(url: string): HTMLElement | null {
  const direct = bilibiliVideo(url);
  const parsed = bilibiliLink(url);
  const short = parsed && ['b23.tv', 'www.b23.tv'].includes(parsed.hostname) && /^\/[A-Za-z0-9]{1,32}\/?$/.test(parsed.pathname);
  if (!direct && !short) return null;
  const shell = create('div', 'bilibili-player');
  const button = create('button', 'ghost-btn', '▶ 播放 B 站视频');
  button.type = 'button';
  const note = create('p', 'muted', '通过 B 站官方播放器播放；若无法播放，请打开原视频。');
  note.setAttribute('role', 'status');
  const original = externalLink('bilibili-original', url, '打开原视频');
  button.addEventListener('click', async () => {
    if (button.disabled || shell.querySelector('iframe')) return;
    button.disabled = true;
    const context = chatContext();
    try {
      let video = direct;
      if (!video) {
        note.textContent = '正在解析 B 站分享链接…';
        const result = await api(`/api/bilibili/resolve?${new URLSearchParams({ url })}`);
        video = isRecord(result) && typeof result.url === 'string' ? bilibiliVideo(result.url) : null;
      }
      if (!shell.isConnected || context !== chatContext()) return;
      if (!video) throw new Error('分享链接未能解析为视频');
      const frame = create('iframe');
      const params = new URLSearchParams({ [video.key]: video.id, page: String(video.page), autoplay: '0' });
      frame.src = `https://player.bilibili.com/player.html?${params}`;
      frame.title = 'B 站视频播放器';
      frame.allowFullscreen = true;
      frame.setAttribute('allow', 'fullscreen; autoplay; picture-in-picture');
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox');
      frame.referrerPolicy = 'no-referrer';
      frame.addEventListener('error', () => { note.textContent = '播放器加载失败，请打开原视频。'; });
      const close = create('button', 'ghost-btn', '关闭播放器'); close.type = 'button';
      close.addEventListener('click', () => {
        frame.remove(); close.remove(); button.hidden = false; button.disabled = false;
      });
      button.hidden = true;
      note.textContent = '若视频需要登录或受到播放限制，请打开原视频。';
      shell.append(frame, close);
    } catch {
      if (!shell.isConnected || context !== chatContext()) return;
      button.disabled = false;
      note.textContent = '视频链接解析失败，请稍后重试或打开原视频。';
    }
  });
  shell.append(button, original, note);
  return shell;
}

type YoutubeVideo = { id: string; start: number; url: string };

function youtubeVideo(value: string): YoutubeVideo | null {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    let id = '';
    if (['youtu.be', 'www.youtu.be'].includes(url.hostname)) id = /^\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] || '';
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
      if (/^\/watch\/?$/.test(url.pathname) && url.searchParams.getAll('v').length === 1) id = url.searchParams.get('v') || '';
      else id = /^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] || '';
    } else if (['youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(url.hostname)) {
      id = /^\/embed\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] || '';
    }
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    const time = url.searchParams.get('start') || url.searchParams.get('t') || new URLSearchParams(url.hash.slice(1)).get('t') || '';
    const units = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(time);
    const seconds = /^\d+$/.test(time) ? Number(time) : units && time ? Number(units[1] || 0) * 3600 + Number(units[2] || 0) * 60 + Number(units[3] || 0) : 0;
    return { id, start: Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= 2147483647 ? seconds : 0, url: url.href };
  } catch { return null; }
}

function parseYoutubeBbcode(attributes: string, body: string): YoutubeVideo | null {
  const source = attributes.trim();
  const values = parseBbcodeAttributes(source.startsWith('=') ? `url${source}` : source, new Set(['url', 'v']));
  if (!values || values.v !== undefined && !/^[A-Za-z0-9_-]{11}$/.test(values.v)) return null;
  const parse = (value: string) => youtubeVideo(/^[A-Za-z0-9_-]{11}$/.test(value) ? `https://www.youtube.com/watch?v=${value}` : value);
  const sourceVideo = values.url === undefined ? null : parse(values.url);
  if (values.url !== undefined && !sourceVideo) return null;
  let video = sourceVideo || (values.v ? parse(values.v) : null);
  let content = body.trim();
  if (/^\[url(?=[=\]])/i.test(content)) {
    const end = findBbcodeTagEnd(content, 4);
    const close = content.toLowerCase().indexOf('[/url]', end + 1);
    if (end < 0 || close < 0) return null;
    const target = parseUrlTarget(content.slice(4, end), content.slice(end + 1, close));
    if (!target || !bbcodeLinkMatchesSource(content, target)) return null;
    content = target;
  }
  if (content) {
    const target = parse(content);
    if (!target || video && video.id !== target.id) return null;
    video ||= target;
  }
  if (!video || values.v && values.v !== video.id) return null;
  return video;
}

function youtubePlayer(url: string): HTMLElement | null {
  const video = youtubeVideo(url);
  if (!video) return null;
  const shell = create('div', 'youtube-player');
  const button = create('button', 'ghost-btn', '▶ 播放 YouTube 视频'); button.type = 'button';
  const original = externalLink('youtube-original', video.url, '打开原视频');
  const note = create('p', 'muted', '通过 YouTube 官方播放器播放；若无法播放，请打开原视频。');
  note.setAttribute('role', 'status');
  button.addEventListener('click', () => {
    if (shell.querySelector('iframe')) return;
    const frame = create('iframe');
    const params = new URLSearchParams({ autoplay: '0', playsinline: '1' });
    if (video.start) params.set('start', String(video.start));
    frame.src = `https://www.youtube-nocookie.com/embed/${video.id}?${params}`;
    frame.title = 'YouTube 视频播放器'; frame.allowFullscreen = true;
    frame.setAttribute('allow', 'encrypted-media; fullscreen; picture-in-picture; presentation');
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox');
    // YouTube requires a referring origin to identify embedded players (error 153).
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.addEventListener('error', () => { note.textContent = '播放器加载失败，请打开原视频。'; });
    const close = create('button', 'ghost-btn', '关闭播放器'); close.type = 'button';
    close.addEventListener('click', () => { frame.remove(); close.remove(); button.hidden = false; });
    button.hidden = true;
    note.textContent = '若视频需要登录或不允许嵌入播放，请打开原视频。';
    shell.append(frame, close);
  });
  shell.append(button, original, note);
  return shell;
}

function externalMediaPlayer(url: string): HTMLElement | null {
  return neteasePlayer(url) || bilibiliPlayer(url) || youtubePlayer(url);
}

function openGraphNode(preview: OpenGraphPreview) {
  const card = create('section', 'og-card');
  const main = create('div', 'og-main');

  if (preview.imageUrl) {
    const imageLink = externalLink('og-image-link', preview.url);
    const image = document.createElement('img');
    image.className = 'og-image';
    image.src = proxiedImageUrl(preview.imageUrl);
    image.alt = preview.title || '链接预览';
    image.loading = 'lazy';
    image.addEventListener('error', () => {
      imageLink.hidden = true;
    });
    imageLink.append(image);
    main.append(imageLink);
  }

  const body = create('div', 'og-body');
  if (preview.title) body.append(externalLink('og-title', preview.url, preview.title));
  if (preview.description) body.append(create('p', 'og-description', preview.description));
  main.append(body);

  const footer = create('div', 'og-footer');
  const domain = externalLink('og-domain', preview.url, new URL(preview.url).hostname.replace(/^www\./i, '').toUpperCase());
  domain.title = preview.url;
  const copyButton = create('button', 'og-copy-button');
  copyButton.type = 'button';
  copyButton.title = '复制链接';
  copyButton.setAttribute('aria-label', '复制链接');
  copyButton.append(create('span', 'og-copy-icon'));
  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(preview.url);
      copyButton.title = '已复制';
      setTimeout(() => {
        copyButton.title = '复制链接';
      }, 1500);
    } catch (_) {
      setFeedback('复制链接失败', 'error');
    }
  });
  footer.append(domain, copyButton);
  card.append(main, footer);
  const player = externalMediaPlayer(preview.url);
  if (player) card.append(player);
  return card;
}

function normalizeEmoticonName(value: string): string {
  const wrapped = value.match(/^([:\u02d0])([A-Za-z0-9_+\-.]+)\1$/);
  const name = wrapped ? wrapped[2] : value;
  return /^[A-Za-z0-9_+\-.]+$/.test(name) ? name : '';
}

function emoticonNode(name: string) {
  const image = document.createElement('img');
  image.className = 'emoticon';
  image.src = emoticonImageUrl(name);
  image.alt = `:${name}:`;
  return image;
}

function emoticonImageUrl(name: string): string {
  return proxiedImageUrl(`https://community.cloudflare.steamstatic.com/economy/emoticon/${encodeURIComponent(name)}`);
}

const roomEffectEvents = new Set<string>();
const roomEffectNames: Record<string, string> = {
  snow: '下雪', snowball: '雪球', balloons: '气球', confetti: '彩纸', goldfetti: '金色彩纸', firework: '烟花',
  lny2020_lanterns: '灯笼', lny2020_firework: '新春烟花', lny2020_confetti: '新春彩纸'
};

function roomEffectNode(type: string) {
  const node = create('div', 'room-effect-message');
  node.append(create('span', '', `聊天效果：${roomEffectNames[type] || type}`));
  if (roomEffectNames[type]) {
    const replay = create('button', 'ghost-btn', '播放效果');
    replay.type = 'button';
    replay.addEventListener('click', () => playRoomEffect(type));
    node.append(replay);
  }
  return node;
}

function playRoomEffect(type: string) {
  const messages = document.querySelector<HTMLElement>('#messages');
  if (!messages || !roomEffectNames[type] || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelector('.room-effect-overlay')?.remove();
  const overlay = create('div', 'room-effect-overlay');
  overlay.setAttribute('aria-hidden', 'true');
  const rect = messages.getBoundingClientRect();
  Object.assign(overlay.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  const symbols: Record<string, string> = { snow: '❄', snowball: '⚪', balloons: '🎈', confetti: '▰', goldfetti: '✦', firework: '✺', lny2020_lanterns: '🏮', lny2020_firework: '✺', lny2020_confetti: '▰' };
  for (let i = 0; i < (type === 'snowball' ? 1 : 32); i++) {
    const particle = create('span', `room-effect-particle effect-${type}`, symbols[type]);
    particle.style.left = `${Math.random() * 95}%`;
    particle.style.animationDelay = `${Math.random() * 1.5}s`;
    particle.style.setProperty('--effect-color', type === 'goldfetti' ? '#eab308' : `hsl(${Math.random() * 360} 80% 65%)`);
    overlay.append(particle);
  }
  document.body.append(overlay);
  setTimeout(() => overlay.remove(), 6500);
}

function stickerNode(type: string) {
  const image = document.createElement('img');
  image.className = 'sticker';
  image.src = `/proxy/sticker/${encodeURIComponent(type)}`;
  image.alt = type;
  image.loading = 'lazy';
  image.decoding = 'async';
  return image;
}

function steamImageNode(preview: SteamImagePreview) {
  const shell = create('span', 'bbcode-image-shell');
  let generation = 0;
  const load = (retry = false) => {
    const current = ++generation;
    const button = create('button', 'image-button bbcode-image-button');
    button.type = 'button';
    button.title = '查看大图';
    button.setAttribute('aria-label', '查看大图');
    if (preview.width && preview.height) {
      button.style.aspectRatio = `${preview.width} / ${preview.height}`;
      button.style.width = `${Math.max(1, Math.min(420, Math.floor((420 * preview.width) / preview.height)))}px`;
    }
    const image = document.createElement('img');
    image.className = 'bbcode-image';
    // Retry the original resource through the same authenticated read proxy.
    // A fresh local URL also avoids cached failures of the old thumbnail/srcset.
    image.src = retry ? `${proxiedImageUrl(preview.sourceUrl)}&reload=${Date.now()}-${current}` : proxiedImageUrl(preview.displayUrl);
    if (!retry && preview.sourceSet) image.srcset = preview.sourceSet;
    image.alt = '图片';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', () => {
      if (current !== generation) return;
      const failure = create('span', 'bbcode-image-error');
      failure.append(create('span', 'bbcode-image-error-label', '图片暂时无法加载'));
      const reload = create('button', 'ghost-btn bbcode-image-retry', '重新加载');
      reload.type = 'button';
      reload.title = '重新加载原图，不会重新发送消息';
      reload.addEventListener('click', () => { if (current === generation) load(true); });
      const fallback = externalLink('bbcode-image-fallback', preview.sourceUrl, '打开原图');
      failure.append(reload, fallback);
      shell.replaceChildren(failure);
    });
    button.addEventListener('click', () => openLightbox(proxiedImageUrl(preview.sourceUrl)));
    button.append(image);
    shell.replaceChildren(button);
  };
  load();
  return shell;
}

function appendInlineMessageText(container: HTMLElement, text: string) {
  text = text.replace(/\\([\\\[])/g, '$1');
  const pattern = /(?<![A-Za-z0-9_]):([A-Za-z0-9_+\-.]+):(?![A-Za-z0-9_])|\u02d0([A-Za-z0-9_+\-.]+)\u02d0|(https?:\/\/[^\s<>"'\[\]]+)/gi;
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > lastIndex) container.append(document.createTextNode(text.slice(lastIndex, match.index)));
    if (match[1] || match[2]) {
      container.append(emoticonNode(match[1] || match[2]));
    } else if (match[3]) {
      container.append(externalLink('', match[3], match[3]));
      const player = externalMediaPlayer(match[3]);
      if (player) container.append(player);
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) container.append(document.createTextNode(text.slice(lastIndex)));
}

function imageNode(sourceUrl: string) {
  const shell = create('button', 'image-button', '加载图片');
  shell.type = 'button';
  const image = document.createElement('img');
  image.src = proxiedImageUrl(sourceUrl);
  image.alt = '图片';
  image.loading = 'lazy';
  image.decoding = 'async';
  shell.dataset.loading = 'true';
  image.onload = () => { delete shell.dataset.loading; };
  shell.replaceChildren(image);
  image.onerror = () => { delete shell.dataset.loading; shell.textContent = '图片加载失败'; };
  shell.addEventListener('click', () => openLightbox(image.src));
  return shell;
}

function isRemoteImageSource(value: unknown): value is string {
  return typeof value === 'string' && /^https?:\/\//i.test(value);
}

function formatTime(value: unknown): string {
  if (!value) return '';
  const date = new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function activeIdOrWarn() {
  if (state.activeId) return state.activeId;
  setFeedback('请选择会话', 'warn');
  return '';
}

function requiresFullText(text: string) {
  return /^\s*\/(sticker|roomeffect)(\s|$)/i.test(text) || /\[(sticker|roomeffect)\b/i.test(text);
}

function textMessageTooLong(message: string, limit = state.steam.textMessageLimit === 1945 ? 1945 : 6340) {
  // Match text-message-limit.ts and the SDK's default left-bracket escaping.
  let size = 0;
  for (const character of message.replace(/\r\n?/g, '\n')) {
    const code = character.codePointAt(0)!;
    size += character === '\n' ? 61 : character === '[' ? 2
      : code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return size > limit
    ? `消息过长（发送长度 ${size}/${limit}，中文、表情和换行会占用更多长度），请缩短或分段发送。` : '';
}

function steamRateLimitMetadata(payload: unknown, retryAfter?: string | null, entry?: OutgoingMessage, operationResponse = false) {
  if (!isRecord(payload) || payload.code !== 'steam_rate_limited') return undefined;
  const now = Date.now();
  // Ledger snapshots are events, not fresh HTTP failures. Absolute deadlines
  // (even expired ones) win over stored relative durations. Relative-only
  // views get one anchor per version; GET/WS cannot restart their countdown.
  const validAbsolute = typeof payload.retryAt === 'number' && Number.isSafeInteger(payload.retryAt) && payload.retryAt >= 0;
  if (entry || operationResponse && validAbsolute) {
    const anchors = entry ? entry.textRateAnchors ||= new Map() : new Map<string, TextRateAnchor>();
    const key = `${payload.id}:${payload.version}`;
    let anchor = anchors.get(key);
    if (!anchor) {
      const relative = typeof payload.retryAfterMs === 'number' && Number.isSafeInteger(payload.retryAfterMs) && payload.retryAfterMs > 0
        ? Math.min(maxSteamCooldownMs, payload.retryAfterMs) : 30_000;
      anchor = { firstSeenAt: now, relativeAt: now + relative };
      anchors.set(key, anchor);
    }
    if (validAbsolute) {
      // Clamp against the first observation too, so identical far-future
      // snapshots cannot slide the validation bound forward on every refresh.
      anchor.absoluteAt = Math.max(anchor.absoluteAt ?? 0, Math.min(Number(payload.retryAt), anchor.firstSeenAt + maxSteamCooldownMs));
    }
    const retryAt = anchor.absoluteAt ?? anchor.relativeAt;
    return { code: 'steam_rate_limited' as const, retryAt, retryAfterMs: Math.max(0, retryAt - now) };
  }
  const durations: number[] = [];
  if (typeof payload.retryAt === 'number' && Number.isFinite(payload.retryAt) && payload.retryAt > now) durations.push(payload.retryAt - now);
  if (typeof payload.retryAfterMs === 'number' && Number.isFinite(payload.retryAfterMs) && payload.retryAfterMs > 0) durations.push(payload.retryAfterMs);
  // Retry-After is seconds. Ignore arbitrary strings, dates and non-finite values.
  if (retryAfter && /^\d+(?:\.\d+)?$/.test(retryAfter.trim())) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) durations.push(Math.min(seconds, maxSteamCooldownMs / 1000) * 1000);
  }
  // Bound untrusted server metadata so a bad timestamp cannot disable sending forever.
  const retryAfterMs = Math.min(maxSteamCooldownMs, durations.length ? Math.max(...durations) : 30_000);
  return { code: 'steam_rate_limited' as const, retryAt: now + retryAfterMs, retryAfterMs };
}

function textCooldownSeconds(account = state.steam.activeAccount?.steamId || state.steam.steamId || '') {
  return Math.max(0, Math.ceil(((textAccountCooldowns.get(account) || 0) - Date.now()) / 1000));
}

function textCooldownBlocked(account?: string) {
  const seconds = textCooldownSeconds(account);
  if (seconds) setFeedback(`Steam 发送频率受限，${seconds} 秒后可重试`, 'warn');
  return seconds > 0;
}

function updateTextSendButton() {
  const send = document.querySelector<HTMLButtonElement>('#sendButton');
  if (!send) return;
  const seconds = textCooldownSeconds();
  send.disabled = !steamOnline() || !steamAccessAllowed() || isCommunityGroup() || !state.activeId || !grantAtLeast('chat')
    || composerSending.has(`${chatContext()}|${state.activeId}`) || textBatchBusy.has(`${chatContext()}|${state.activeId}`) || seconds > 0;
  send.title = seconds ? `Steam 发送频率受限，${seconds} 秒后可重试` : '发送消息（Enter）';
}

function updateTextOutgoingButton(button: HTMLButtonElement, entry: OutgoingMessage) {
  if (button.dataset.textSendAction === 'resume') {
    if (entry.textBatch) nextTextBatchEntry(entry.textBatch);
    const seconds = textCooldownSeconds(entry.textSteamAccountId);
    button.textContent = seconds ? `${seconds} 秒后可继续` : '继续发送后续段落';
    button.disabled = seconds > 0 || !entry.textQueued || !entry.textBatch || entry.textBatch.running
      || textBatchBusy.has(`${entry.context}|${entry.item.id}`)
      || entry.textBatch.entries[entry.textBatch.next] !== entry || !canActOnOutgoingText(entry) || !steamOnline();
    return;
  }
  const resend = button.dataset.textSendAction === 'resend';
  const seconds = textCooldownSeconds(entry.textSteamAccountId);
  button.textContent = seconds ? `${seconds} 秒后可重试` : resend ? '仍要发送一份' : '重试发送';
  button.title = seconds ? `Steam 账号发送频率受限，${seconds} 秒后可重试` : '';
  button.disabled = seconds > 0 || textRateOwned(entry) || !canActOnOutgoingText(entry) || !steamOnline() || !!entry.textCheckBusy || !!entry.textOperationBusy
    || !!entry.textBatch && (entry.textBatch.running || textBatchBusy.has(`${entry.context}|${entry.item.id}`))
    || entry.state !== (resend ? 'unknown' : 'failed') || (resend && (entry.replacementLocalId !== undefined || !!entry.textOperation?.replacementId))
    || (!resend && !canRetryTextOperation(entry));
}

function updateTextCooldownControls() {
  if (textCooldownTimer !== null) clearTimeout(textCooldownTimer);
  textCooldownTimer = null;
  for (const [account, until] of textAccountCooldowns) if (until <= Date.now()) textAccountCooldowns.delete(account);
  updateTextSendButton();
  document.querySelectorAll<HTMLButtonElement>('[data-text-send-action]').forEach(button => {
    const entry = outgoingMessages.get(Number(button.dataset.textOutgoingId));
    if (entry) updateTextOutgoingButton(button, entry);
  });
  document.querySelectorAll<HTMLElement>('[data-text-rate-status]').forEach(label => {
    const entry = outgoingMessages.get(Number(label.dataset.textRateStatus));
    if (entry && textRateOwned(entry)) label.textContent = `${entry.textBatch ? `第 ${entry.textBatchIndex! + 1}/${entry.textBatch.entries.length} 段 · ` : ''}${textRateLabel(entry)}`;
  });
  if (textAccountCooldowns.size) textCooldownTimer = setTimeout(() => {
    textCooldownTimer = null;
    updateTextCooldownControls();
  }, 1000);
}

async function sendText(explicitMessage?: string, previewMessage?: string): Promise<boolean> {
  if (!grantAtLeast('chat')) { setFeedback('当前授权不能发送消息', 'warn'); return false; }
  const id = activeIdOrWarn();
  const input = document.querySelector<HTMLTextAreaElement>('#messageInput');
  const draft = explicitMessage ?? input?.value ?? '';
  const msg = draft.trim();
  if (!id || !msg || isCommunityGroup(id)) return false;
  if (requiresFullText(msg) && !grantAtLeast('full')) { setFeedback('贴纸和聊天效果需要「完整」授权', 'warn'); return false; }
  if (textBatchBusy.has(`${chatContext()}|${id}`)) return false;
  if (textCooldownBlocked()) return false;
  if (textMessageTooLong(msg)) return prepareTextBatch(id, msg, draft, explicitMessage === undefined ? input : null);
  const outgoing = beginOutgoing(id, previewMessage ?? msg.replace(/\[/g, '\\['), 'message', msg);
  if (explicitMessage === undefined && input) { input.value = ''; resizeComposerInput(input); }
  return sendOutgoingText(outgoing);
}

async function prepareTextBatch(id: string, message: string, draft: string, input: HTMLTextAreaElement | null): Promise<boolean> {
  const context = chatContext();
  const generation = textContextGeneration;
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  const key = `${context}|${id}`;
  if (!account) { setFeedback('Steam 账号尚未就绪', 'warn'); return false; }
  textBatchBusy.add(key);
  updateTextCooldownControls();
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), networkDeadlineMs);
  let batch: TextBatch | undefined;
  try {
    const result = await api('/api/messages/split', { ...jsonBody({ id, msg: message, steamAccountId: account }), signal: controller.signal });
    if (generation !== textContextGeneration || context !== chatContext() || id !== state.activeId || account !== (state.steam.activeAccount?.steamId || state.steam.steamId)
      || !grantAtLeast(requiresFullText(message) ? 'full' : 'chat')) return false;
    if (!isRecord(result) || result.steamAccountId !== account || !Array.isArray(result.parts) || !result.parts.length
      || ![1945, 6340].includes(Number(result.maxBytes)) || result.parts.some(part => typeof part !== 'string'
        || !part.trim() || textMessageTooLong(part, Number(result.maxBytes))) || result.parts.join('') !== message) {
      throw new Error('无法安全分段，原文已保留，请稍后重试。');
    }
    batch = { entries: [], next: 0, running: false, paused: false, nextSendAt: 0, owner: textBatchOwner() };
    for (const part of result.parts as string[]) batch.entries.push(beginOutgoing(id, part.replace(/\[/g, '\\['), 'message', part, batch));
    if (input && input.value === draft) { input.value = ''; resizeComposerInput(input); }
    refreshOutgoing(true);
  } catch (error) {
    if (context === chatContext() && id === state.activeId) setFeedback(errorMessage(error), 'warn');
  } finally {
    clearTimeout(deadline);
    textBatchBusy.delete(key);
    updateTextCooldownControls();
  }
  return batch ? runTextBatch(batch) : false;
}

function textBatchOwner() {
  return state.me ? `${state.me.id}:${state.me.sessionVersion || 0}` : '';
}

function suspendTextBatches() {
  const owner = textBatchOwner();
  for (const batch of pausedTextBatches) if (!owner || batch.owner !== owner) {
    for (const entry of batch.entries) if (entry.textOperation) persistTextOperation(entry, true);
    pausedTextBatches.delete(batch);
  }
  for (const entry of outgoingMessages.values()) {
    stopTextRateCaller(entry);
    const batch = entry.textBatch;
    if (!batch || !owner || batch.owner !== owner) continue;
    batch.paused = true;
    // Invalidating the view cannot prove that an in-flight request was rejected.
    if (!entry.textQueued && entry.state === 'sending') {
      entry.state = 'unknown';
      entry.error = '发送时会话发生变化，请检查发送结果后再继续。';
    }
    if (batch.next < batch.entries.length) pausedTextBatches.add(batch);
  }
}

function restorePausedTextBatches() {
  const owner = textBatchOwner();
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  let restored = false;
  for (const batch of pausedTextBatches) {
    if (!owner || batch.owner !== owner) { pausedTextBatches.delete(batch); continue; }
    if (!grantAtLeast('chat') || batch.entries[0].textSteamAccountId !== account) continue;
    for (const entry of batch.entries) {
      if (entry.state === 'sent') continue;
      entry.context = chatContext();
      outgoingMessages.set(entry.localId, entry);
      if (entry.textOperation) void queryTextOperation(entry, true);
    }
    pausedTextBatches.delete(batch);
    restored = true;
  }
  if (restored) refreshOutgoing();
}

function nextTextBatchEntry(batch: TextBatch) {
  while (!batch.running && batch.next < batch.entries.length && batch.entries[batch.next].state === 'sent' && !batch.entries[batch.next].textQueued) batch.next++;
  return batch.entries[batch.next];
}

async function runTextBatch(batch: TextBatch): Promise<boolean> {
  nextTextBatchEntry(batch);
  if (batch.running || batch.next >= batch.entries.length) return false;
  const first = batch.entries[batch.next];
  const context = chatContext(), peer = state.activeId, generation = textContextGeneration;
  if (!first.textQueued || !canActOnOutgoingText(first)) return false;
  const key = `${first.context}|${first.item.id}`;
  if (textBatchBusy.has(key)) return false;
  batch.running = true;
  batch.paused = false;
  // One explicit run owns the entire batch, including all later segments.
  batch.ratePolicy = { deadline: Date.now() + 180_000, retries: 0, stopped: false };
  textBatchBusy.add(key);
  updateTextCooldownControls();
  try {
    while (batch.next < batch.entries.length) {
      const entry = batch.entries[batch.next];
      const allowed = () => generation === textContextGeneration && context === chatContext() && peer === state.activeId
        && !batch.paused && !!entry.textQueued && canActOnOutgoingText(entry) && steamOnline()
        && (state.textRateLimitRecovery !== true || !batch.ratePolicy!.stopped && Date.now() < batch.ratePolicy!.deadline)
        && (state.textRateLimitRecovery === true || !textCooldownSeconds(entry.textSteamAccountId));
      if (!allowed()) return false;
      const delay = batch.nextSendAt - Date.now();
      if (state.textRateLimitRecovery === true) {
        // A late active Ack can arrive before a shared account cooldown ends.
        // Retain the original batch permission while waiting for both barriers.
        while (allowed()) {
          const wait = Math.max(batch.nextSendAt, textAccountCooldowns.get(entry.textSteamAccountId || '') || 0) - Date.now();
          if (wait <= 0) break;
          await new Promise<void>(resolve => setTimeout(resolve, Math.min(1000, wait, batch.ratePolicy!.deadline - Date.now())));
        }
      } else if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve, delay));
      if (!allowed() || textCooldownSeconds(entry.textSteamAccountId)) return false;
      entry.textQueued = false;
      entry.item = { ...entry.item, sentAt: new Date().toISOString() };
      refreshOutgoing();
      if (!(await sendOutgoingText(entry))) {
        if (entry.state === 'sent' || entry.textConfirmed) { batch.next++; batch.nextSendAt = Date.now() + 1000; }
        return false;
      }
      batch.next++;
      batch.nextSendAt = Date.now() + 1000;
      if (generation !== textContextGeneration || context !== chatContext() || peer !== state.activeId) return false;
    }
    return true;
  } finally {
    batch.ratePolicy.stopped = true;
    batch.running = false;
    if (batch.next < batch.entries.length) batch.paused = true;
    textBatchBusy.delete(key);
    updateTextCooldownControls();
    if (first.context === chatContext() && first.item.id === state.activeId) refreshOutgoing();
  }
}

function canActOnOutgoingText(entry: OutgoingMessage) {
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  return outgoingMessages.get(entry.localId) === entry && entry.context === chatContext() && !!state.me
    && entry.item.id === state.activeId && !isCommunityGroup(entry.item.id) && entry.item.type === 'message'
    && entry.retryText !== undefined && !!account && account === entry.textSteamAccountId
    && grantAtLeast(requiresFullText(entry.retryText) ? 'full' : 'chat');
}

function canQueryTextOperation(entry: OutgoingMessage) {
  return !!entry.textOperation && outgoingMessages.get(entry.localId) === entry && entry.context === chatContext()
    && !!state.me && entry.textOperationOwner === textBatchOwner() && steamAccessAllowed()
    && entry.textSteamAccountId === (state.steam.activeAccount?.steamId || state.steam.steamId);
}

function canRetryTextOperation(entry: OutgoingMessage) {
  const op = entry.textOperation;
  return !op || op.state === 'failed' && !op.recovered && op.retryable && !entry.textOperationMissing
    && (op.version > 0 || entry.textPostRejected === true);
}

async function retryOutgoingText(entry: OutgoingMessage): Promise<boolean> {
  if (textRateOwned(entry) || !canActOnOutgoingText(entry) || !steamOnline() || entry.state !== 'failed' || entry.textCheckBusy || entry.textOperationBusy || !canRetryTextOperation(entry)) return false;
  if (entry.textBatch && (entry.textBatch.running || entry.textBatch.entries[entry.textBatch.next] !== entry
    || textBatchBusy.has(`${entry.context}|${entry.item.id}`))) return false;
  const lengthError = textMessageTooLong(entry.retryText!);
  if (lengthError) { entry.error = lengthError; setFeedback(lengthError, 'warn'); refreshOutgoing(); return false; }
  if (textCooldownBlocked(entry.textSteamAccountId)) return false;
  if (entry.textOperation) entry.textRetryRequested = true;
  entry.state = 'sending';
  entry.error = entry.textCheckReason = undefined;
  entry.textCandidateFound = undefined;
  entry.item = { ...entry.item, sentAt: new Date().toISOString() };
  if (entry.textBatch) { entry.textQueued = true; return runTextBatch(entry.textBatch); }
  refreshOutgoing();
  return sendOutgoingText(entry);
}

async function resendOutgoingText(entry: OutgoingMessage): Promise<boolean> {
  if (!canActOnOutgoingText(entry) || !steamOnline() || entry.state !== 'unknown' || entry.textCheckBusy || entry.textOperationBusy || entry.replacementLocalId !== undefined || entry.textOperation?.replacementId) return false;
  if (entry.textBatch && (entry.textBatch.running || entry.textBatch.entries[entry.textBatch.next] !== entry
    || textBatchBusy.has(`${entry.context}|${entry.item.id}`))) return false;
  const lengthError = textMessageTooLong(entry.retryText!);
  if (lengthError) { setFeedback(lengthError, 'warn'); return false; }
  if (textCooldownBlocked(entry.textSteamAccountId)) return false;
  const replacement = beginOutgoing(entry.item.id, entry.item.message || '', 'message', entry.retryText);
  replacement.previousLocalId = entry.localId;
  if (entry.textOperation) {
    initializeTextOperation(replacement);
    // A lost POST reply can leave version zero even after the intent committed.
    // Only an explicit missing result permits an unlinked new operation.
    if (!entry.textOperationMissing) replacement.textOperation!.previousOperationId = entry.textOperation.id;
  }
  entry.replacementLocalId = replacement.localId;
  if (entry.textBatch) {
    const batch = entry.textBatch;
    replacement.textBatch = batch;
    replacement.textBatchIndex = entry.textBatchIndex;
    replacement.textQueued = true;
    batch.entries[batch.next] = replacement;
    entry.textBatch = undefined;
    refreshOutgoing(true);
    return runTextBatch(batch);
  }
  refreshOutgoing(true);
  return sendOutgoingText(replacement);
}

async function checkOutgoingText(entry: OutgoingMessage): Promise<void> {
  if (entry.textOperation) {
    if (!canQueryTextOperation(entry) || entry.textCheckBusy) return;
    entry.textCheckBusy = true;
    refreshOutgoing();
    try { await queryTextOperation(entry, true); }
    finally { entry.textCheckBusy = false; if (canQueryTextOperation(entry)) refreshOutgoing(); }
    return;
  }
  if (!canActOnOutgoingText(entry) || entry.state !== 'unknown' || entry.textCheckBusy) return;
  entry.textCheckBusy = true;
  entry.textCheckReason = undefined;
  // Steam only returns its recent tail. Already-loaded pages remain useful
  // evidence even when their messages have fallen outside that remote window.
  for (const item of [...historyItems, ...historyLive]) reconcileOutgoingText(item);
  refreshOutgoing();
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), networkDeadlineMs);
  try {
    const steamAccountId = state.steam.activeAccount?.steamId || state.steam.steamId;
    const response = await api('/api/messages/check', { ...jsonBody({ id: entry.item.id, msg: entry.retryText, sentAt: entry.item.sentAt, steamAccountId }), signal: controller.signal });
    if (!canActOnOutgoingText(entry) || entry.state !== 'unknown') return;
    if (!isRecord(response) || !Array.isArray(response.items)) throw new Error('检查接口未返回消息记录');
    const items = asMessages(response.items).filter(item => item.id === entry.item.id && item.echo === true
      && typeof item.eventId === 'string' && !!item.eventId && (!item.type || item.type === 'message')
      && typeof item.message === 'string' && Number.isFinite(Date.parse(item.sentAt || item.date || ''))
      && (!item.steamAccountId || item.steamAccountId === steamAccountId));
    for (const item of items) receiveHistoryMessage(item);
    if (outgoingMessages.get(entry.localId) === entry) entry.textCheckReason = textSendCheckReason(entry.textCandidateFound === true);
  } catch (error) {
    if (canActOnOutgoingText(entry) && entry.state === 'unknown') {
      entry.textCheckReason = `检查失败：${errorMessage(error)}。${entry.textCandidateFound ? textSendCheckReason(true) : '发送结果仍未确认。'}`;
    }
  } finally {
    clearTimeout(deadline);
    entry.textCheckBusy = false;
    if (entry.context === chatContext() && entry.item.id === state.activeId) refreshOutgoing();
  }
}

function appendTextOutgoingActions(container: HTMLElement, entry: OutgoingMessage) {
  if (textRateOwned(entry)) {
    const stop = create('button', 'ghost-btn outgoing-pause', entry.textBatch ? '暂停后续发送' : '停止自动重试');
    stop.type = 'button';
    stop.addEventListener('click', () => {
      stopTextRateCaller(entry);
      entry.textWaitPaused = true;
      if (entry.textBatch) entry.textBatch.paused = true;
      refreshOutgoing();
    });
    container.append(stop);
    return;
  }
  if (entry.textQueued && entry.textBatch) {
    const batch = entry.textBatch;
    nextTextBatchEntry(batch);
    if (batch.entries[batch.next] === entry && !batch.running) {
      const resume = create('button', 'ghost-btn outgoing-resume', '继续发送后续段落');
      resume.type = 'button';
      resume.dataset.textSendAction = 'resume';
      resume.dataset.textOutgoingId = String(entry.localId);
      updateTextOutgoingButton(resume, entry);
      resume.addEventListener('click', () => { if (!resume.disabled) void runTextBatch(batch); });
      container.append(resume);
    }
    const firstQueued = batch.entries.find(part => part.textQueued && outgoingMessages.has(part.localId));
    if (firstQueued === entry && batch.running && !batch.entries.some(part => textRateOwned(part))) {
      const pause = create('button', 'ghost-btn outgoing-pause', '暂停后续发送');
      pause.type = 'button';
      pause.addEventListener('click', () => { batch.paused = true; if (batch.ratePolicy) batch.ratePolicy.stopped = true; refreshOutgoing(); });
      container.append(pause);
    } else if (firstQueued === entry && !batch.running) {
      const dismiss = create('button', 'ghost-btn outgoing-dismiss', '移除未发送段落');
      dismiss.type = 'button';
      dismiss.addEventListener('click', () => {
        batch.paused = true;
        if (batch.ratePolicy) batch.ratePolicy.stopped = true;
        for (const part of batch.entries) if (part.textQueued) outgoingMessages.delete(part.localId);
        refreshOutgoing();
      });
      container.append(dismiss);
    }
    return;
  }
  if (entry.state !== 'failed' && entry.state !== 'unknown') return;
  const allowed = canActOnOutgoingText(entry);
  const action = (label: string, className: string, enabled: boolean, run: () => Promise<unknown>) => {
    const button = create('button', `ghost-btn ${className}`, label);
    button.type = 'button';
    button.disabled = !enabled;
    if (className === 'outgoing-retry' || className === 'outgoing-resend') {
      button.dataset.textSendAction = className === 'outgoing-resend' ? 'resend' : 'retry';
      button.dataset.textOutgoingId = String(entry.localId);
      updateTextOutgoingButton(button, entry);
    }
    button.addEventListener('click', () => { if (!button.disabled) { button.disabled = true; void run(); } });
    container.append(button);
  };
  if (entry.state === 'failed') action('重试发送', 'outgoing-retry', allowed && steamOnline(), () => retryOutgoingText(entry));
  else {
    container.append(create('span', 'outgoing-duplicate-risk', '消息可能已经送达，仍要发送一份可能产生重复消息。'));
    if (entry.textCheckReason) container.append(create('span', 'outgoing-check-reason', entry.textCheckReason));
    action(entry.textCheckBusy ? '正在检查…' : '检查发送结果', 'outgoing-check', (entry.textOperation ? canQueryTextOperation(entry) : allowed) && !entry.textCheckBusy, () => checkOutgoingText(entry));
    action('仍要发送一份', 'outgoing-resend', allowed && steamOnline() && !entry.textCheckBusy && entry.replacementLocalId === undefined, () => resendOutgoingText(entry));
    if (entry.replacementLocalId !== undefined) container.append(create('span', 'outgoing-replacement', '已另发一份，请查看新消息的发送状态。'));
  }
}

async function sendOutgoingText(outgoing: OutgoingMessage): Promise<boolean> {
  if (outgoing.textOperation || state.textSendOperations === true) return sendTextOperation(outgoing);
  const context = chatContext(), peer = state.activeId, generation = textContextGeneration, owner = textBatchOwner();
  try {
    const config = await api('/api/config');
    if (!applyTextCapabilities(config, true)) throw new Error('服务器未返回完整发送能力');
  } catch {
    finishOutgoing(outgoing, 'failed', undefined, '暂未确认服务器的文字发送能力，请稍后重试。');
    return false;
  }
  if (context !== chatContext() || peer !== state.activeId || generation !== textContextGeneration
    || owner !== textBatchOwner() || !canActOnOutgoingText(outgoing)) return false;
  if (Boolean(state.textSendOperations)) return sendTextOperation(outgoing);
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), networkDeadlineMs);
  try {
    const steamAccountId = outgoing.textSteamAccountId;
    const response = await api('/message', { ...jsonBody({ id: outgoing.item.id, msg: outgoing.retryText, ...(steamAccountId ? { steamAccountId } : {}) }), signal: controller.signal });
    if (!isRecord(response) || response.ok !== true) throw new Error('文字发送结果未确认，请先检查聊天记录。');
    outgoing.textConfirmed = true;
    finishOutgoing(outgoing, 'sent', response);
    return context === chatContext() && peer === state.activeId && generation === textContextGeneration;
  } catch (error) {
    finishOutgoing(outgoing, outgoingFailure(error, true), undefined, errorMessage(error));
    return false;
  } finally { clearTimeout(deadline); }
}

let textOperationTimer: ReturnType<typeof setInterval> | null = null;
const textOperationRequests = new Set<AbortController>();
function textOperationKey() {
  return `steam-chat.text-send-operations.${textBatchOwner()}.${state.steam.activeAccount?.steamId || state.steam.steamId}`;
}

function initializeTextOperation(entry: OutgoingMessage) {
  if (entry.textOperation) return;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  entry.textOperation = { id: [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join(''), kind: 'text',
    peerId: entry.item.id, steamAccountId: entry.textSteamAccountId || '', originalText: entry.retryText!,
    state: 'queued', version: 0, createdAt: entry.item.sentAt || new Date().toISOString(), retryable: false };
  entry.textOperationOwner = textBatchOwner();
  entry.textMetadataKey = textOperationKey();
}

// The storage key carries owner/account identity; the values contain no text.
// Merge by identity so adopting one row cannot discard other restored IDs.
function persistTextOperation(entry: OutgoingMessage, remove = false): boolean {
  if (!entry.textOperation || !entry.textMetadataKey) return false;
  if (!remove && !canQueryTextOperation(entry)) return false;
  try {
    let stored: unknown;
    try { stored = JSON.parse(sessionStorage.getItem(entry.textMetadataKey) || '[]'); } catch { stored = []; }
    const rows = (Array.isArray(stored) ? stored : []).filter(value => isRecord(value)
      && typeof value.operationId === 'string' && /^[a-f0-9]{32}$/.test(value.operationId)
      && value.operationId !== entry.textOperation!.id);
    if (!remove && (entry.state !== 'sent' || !entry.eventId)) rows.push({ operationId: entry.textOperation.id, peerId: entry.item.id,
      createdAt: typeof entry.textOperation.createdAt === 'number' ? new Date(entry.textOperation.createdAt).toISOString() : entry.textOperation.createdAt,
      thread: state.chatPanel === 'thread' && state.activeId === entry.item.id,
      ...(entry.state === 'sent' ? { confirmedSent: true } : {}) });
    sessionStorage.setItem(entry.textMetadataKey, JSON.stringify(rows.slice(-100)));
    return true;
  } catch { return false; }
}

function eligibleTextRateFailure(op: TextSendOperation | undefined): boolean {
  return !!op && op.state === 'failed' && op.retryable === true && !op.recovered
    && op.code === 'steam_rate_limited' && Number.isSafeInteger(op.version) && op.version > 0;
}

function stopTextRateCaller(entry: OutgoingMessage) {
  // Completed prefix rows are read-only observers, no longer active callers
  // of the shared batch policy. Their stale replies cannot stop a later segment.
  if (entry.textRateCaller && entry.textOperationBusy) entry.textRateCaller.policy.stopped = true;
}

function textRateOwned(entry: OutgoingMessage): boolean {
  return !!entry.textOperationBusy && !!entry.textRateCaller && !entry.textRateCaller.policy.stopped;
}

function textRateCurrent(entry: OutgoingMessage): boolean {
  const caller = entry.textRateCaller;
  if (!caller) return false;
  if (caller.policy.stopped || !entry.textOperationBusy || state.textRateLimitRecovery !== true || Date.now() >= caller.policy.deadline
    || entry.textWaitPaused || entry.textBatch?.paused || !caller.current()) {
    caller.policy.stopped = true;
    return false;
  }
  return true;
}

function textRateLabel(entry: OutgoingMessage) {
  return `Steam频率受限，${textCooldownSeconds(entry.textSteamAccountId)}秒后自动重试（已重试 ${entry.textRateCaller!.policy.retries}/3 次）`;
}

// A single loop retains the original caller and budgets. Never recurse through
// sendTextOperation: doing so would create a new missing-intent recovery budget.
async function waitTextRateOperation(entry: OutgoingMessage): Promise<boolean> {
  const caller = entry.textRateCaller!, policy = caller.policy;
  while (textRateCurrent(entry)) {
    if (entry.textOperation?.state === 'sent') return true;
    if (entry.textOperation?.state === 'unknown') break;
    if (entry.textOperation?.state === 'failed') {
      if (!eligibleTextRateFailure(entry.textOperation) || policy.retries >= 3) break;
      caller.waiting = true;
      refreshOutgoing();
      if (textCooldownSeconds(entry.textSteamAccountId)) {
        await new Promise<void>(resolve => setTimeout(resolve, Math.min(1000, policy.deadline - Date.now())));
        continue;
      }
      // GET projects the server's current shared account cooldown, including
      // extensions from other work which did not change this operation version.
      if (!(await queryTextOperation(entry, true, Math.min(10000, policy.deadline - Date.now())))) break;
      if (!textRateCurrent(entry)) break;
      if (entry.textOperation?.state !== 'failed') continue;
      if (!eligibleTextRateFailure(entry.textOperation)) break;
      if (textCooldownSeconds(entry.textSteamAccountId)) continue;
      const expectedVersion = entry.textOperation.version;
      if (caller.versions.has(expectedVersion)) break;
      // Freeze the CAS body and consume the shared budget before the await.
      if (!textRateCurrent(entry) || !canActOnOutgoingText(entry) || !canQueryTextOperation(entry)) break;
      const body = JSON.stringify({ expectedVersion });
      caller.versions.add(expectedVersion);
      policy.retries++;
      caller.waiting = false;
      const controller = new AbortController(); textOperationRequests.add(controller);
      const deadline = setTimeout(() => controller.abort(), Math.max(1, Math.min(10000, policy.deadline - Date.now())));
      try {
        const response = await api(`/api/text-send-operations/${caller.id}/retry`, { method: 'POST', body, signal: controller.signal });
        if (!applyTextOperation(entry, response)) stopTextRateCaller(entry);
      } catch (error) {
        const conflict = isRecord(error) && error.status === 409;
        const barrier = isRecord(error) && error.status === 429 && error.code === 'steam_rate_limited';
        // 503/transport loss may hide an accepted CAS. No later view, even a
        // newer explicit rate failure, can revive this caller's permission.
        if (!conflict && !barrier) { stopTextRateCaller(entry); entry.textWaitPaused = true; }
        if (isRecord(error) && isRecord(error.operation) && !applyTextOperation(entry, error.operation)) {
          stopTextRateCaller(entry); entry.textWaitPaused = true;
        }
        if (barrier) caller.versions.delete(expectedVersion);
        if (!(await queryTextOperation(entry, true, Math.max(1, Math.min(10000, policy.deadline - Date.now()))))) {
          stopTextRateCaller(entry); entry.textWaitPaused = true;
        }
      } finally { clearTimeout(deadline); textOperationRequests.delete(controller); }
      continue;
    }
    caller.waiting = false;
    await new Promise<void>(resolve => setTimeout(resolve, Math.min(1000, policy.deadline - Date.now())));
    if (!textRateCurrent(entry)) break;
    if (entry.state === 'sent') return true;
    if (!(await queryTextOperation(entry, true, Math.min(10000, policy.deadline - Date.now())))) break;
  }
  stopTextRateCaller(entry);
  caller.waiting = false;
  return false;
}

function applyTextOperation(entry: OutgoingMessage, value: unknown): boolean {
  const previous = entry.textOperation;
  // A fast worker's WS failure can overtake its older queued HTTP reply. Keep
  // the newer observation and its caller budget rather than treating ordinary
  // transport reordering as an ambiguous or newly eligible operation.
  if (previous && textRateOwned(entry) && textRateCurrent(entry) && isRecord(value)
    && value.id === previous.id && value.kind === 'text' && value.peerId === previous.peerId
    && value.steamAccountId === previous.steamAccountId && value.originalText === previous.originalText
    && Number.isSafeInteger(value.version) && Number(value.version) > 0 && Number(value.version) < previous.version
    && !value.recovered && value.item === undefined && ['queued', 'sending', 'failed'].includes(String(value.state))) return true;
  // A linked Ack may have removed the local row while its POST/GET was still
  // in flight. An older healthy reply cannot revoke that active confirmation.
  if (previous?.state === 'sent' && entry.state === 'sent' && textRateOwned(entry) && textRateCurrent(entry)
    && isRecord(value) && value.id === previous.id && value.kind === 'text' && value.peerId === previous.peerId
    && value.steamAccountId === previous.steamAccountId && value.originalText === previous.originalText
    && Number.isSafeInteger(value.version) && Number(value.version) > 0
    && ['queued', 'sending', 'sent', 'failed', 'unknown'].includes(String(value.state))
    && (!outgoingMessages.has(entry.localId) || value.state !== 'sent')) return true;
  if (!previous || !canQueryTextOperation(entry) || !isRecord(value) || value.id !== previous.id || value.kind !== 'text'
    || value.peerId !== entry.item.id || value.steamAccountId !== entry.textSteamAccountId
    || !Number.isSafeInteger(value.version) || Number(value.version) < 1 || typeof value.originalText !== 'string'
    || entry.retryText !== undefined && value.originalText !== entry.retryText
    || !['queued', 'sending', 'sent', 'failed', 'unknown'].includes(String(value.state))
    || value.recovered === true && value.state !== 'sent' && value.state !== 'unknown'
    || entry.state === 'sent' && value.state !== 'sent'
    || previous.recovered && value.recovered !== true && value.state !== 'sent'
    || Number(value.version) < previous.version && value.recovered !== true && value.state !== 'sent') return false;
  // An ignored WS receipt is not a failed read or a new operation observation.
  // HTTP callers still expire their permission if their response is invalid.
  if (value.version === previous.version && value.recovered !== true && value.state !== 'sent' && value.state !== previous.state) return false;
  if (value.item !== undefined && (!isRecord(value.item) || value.item.id !== entry.item.id
    || value.item.echo !== true || value.item.steamAccountId !== entry.textSteamAccountId)) return false;
  // An equal-version reply can arrive after its WS update. It is still an
  // authoritative answer to the current GET, without undoing recovery.
  const restoringText = entry.retryText === undefined;
  entry.textOperation = value as TextSendOperation;
  // Any actual ledger record revokes missing authority. In particular unknown
  // (including recovered unknown) can never authorize an automatic write.
  entry.textMissingAuthority = undefined;
  if (entry.textRecovery) entry.textRecovery.stopped = true;
  if (entry.textOperation.recovered) entry.textOperation.retryable = false;
  entry.retryText = value.originalText;
  entry.textPostStarted = true;
  entry.textPostRejected = false;
  entry.textOperationMissing = false;
  const automaticRate = eligibleTextRateFailure(entry.textOperation) && textRateCurrent(entry);
  if (entry.textRateCaller) entry.textRateCaller.waiting = automaticRate;
  if (value.state === 'unknown' || value.state === 'failed' && !automaticRate) {
    stopTextRateCaller(entry);
    if (entry.textOperationBusy) entry.textWaitPaused = true;
  }
  entry.error = typeof value.error === 'string' ? value.error : undefined;
  entry.textCheckReason = undefined;
  const cooldown = steamRateLimitMetadata(value, undefined, entry);
  if (cooldown && entry.textSteamAccountId) {
    textAccountCooldowns.set(entry.textSteamAccountId, Math.max(textAccountCooldowns.get(entry.textSteamAccountId) || 0, cooldown.retryAt));
    updateTextCooldownControls();
  }
  if (restoringText) entry.item = { ...entry.item, message: value.originalText.replace(/\[/g, '\\[') };
  if (value.state === 'sent') {
    if (entry.textBatch) entry.textBatch.nextSendAt = Math.max(entry.textBatch.nextSendAt, Date.now() + 1000);
    finishOutgoing(entry, 'sent', { item: value.item });
    // The early Ack proves success before history assigns a canonical eventId.
    // Keep its identity recoverable and poll read-only until that link arrives.
    persistTextOperation(entry, !!entry.eventId);
  } else {
    entry.state = value.state === 'failed' ? 'failed' : value.state === 'unknown' ? 'unknown' : 'sending';
    persistTextOperation(entry);
    refreshOutgoing();
  }
  return true;
}

async function queryTextOperation(entry: OutgoingMessage, force = false, timeoutMs = networkDeadlineMs): Promise<boolean> {
  if (!canQueryTextOperation(entry) || entry.textOperationMissing && !force) return false;
  if (entry.textQuery) return entry.textQuery;
  if (!force && Date.now() - (entry.textLastQuery || 0) < (entry.state === 'sending' || entry.state === 'sent' ? 5000 : 15000)) return false;
  const context = chatContext();
  entry.textMissingAuthority = undefined;
  entry.textLastQuery = Date.now();
  const controller = new AbortController();
  textOperationRequests.add(controller);
  const deadline = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  const query = (async () => {
    try {
      const view = await api(`/api/text-send-operations/${entry.textOperation!.id}`, { signal: controller.signal });
      return context === chatContext() && applyTextOperation(entry, view);
    } catch (error) {
      if (context !== chatContext() || !canQueryTextOperation(entry) || entry.state === 'sent') return false;
      stopTextRateCaller(entry);
      if (entry.textOperationBusy) entry.textWaitPaused = true;
      entry.state = 'unknown';
      const missingAuthority = isRecord(error) && error.status === 410 && error.code === 'text_operation_missing' && error.safeToSubmit === true;
      if (missingAuthority && entry.textRecovery && !entry.textRecovery.stopped) entry.textMissingAuthority = {};
      entry.textOperationMissing = state.textSendRecovery !== true && !entry.textRecovery && isRecord(error) && [404, 410].includes(Number(error.status));
      entry.textCheckReason = entry.textRecovery?.recovering ? '正在恢复连接并核对原发送任务…'
        : `检查失败：${errorMessage(error)}。发送结果仍未确认，请稍后再检查。`;
      refreshOutgoing();
      return false;
    } finally { clearTimeout(deadline); textOperationRequests.delete(controller); }
  })();
  entry.textQuery = query;
  try { return await query; } finally { if (entry.textQuery === query) entry.textQuery = undefined; }
}

function stopTextOperationPolling() {
  if (textOperationTimer !== null) clearInterval(textOperationTimer);
  textOperationTimer = null;
  for (const controller of textOperationRequests) controller.abort();
  textOperationRequests.clear();
}

function startTextOperationPolling() {
  if (textOperationTimer !== null) return;
  textOperationTimer = setInterval(() => {
    for (const entry of outgoingMessages.values()) {
      if (!entry.textOperation || entry.state === 'sent' && !!entry.eventId || entry.textOperationBusy || entry.textPostRejected) continue;
      void queryTextOperation(entry);
    }
  }, 1000);
}

function restoreTextOperations() {
  if (state.textSendOperations !== true || !state.me || !steamAccessAllowed() || !grantAtLeast('chat')) return;
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  if (!account) return;
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(textOperationKey()) || '[]');
    if (!Array.isArray(stored)) return;
    for (const value of stored.slice(-100)) {
      if (!isRecord(value) || typeof value.operationId !== 'string' || !/^[a-f0-9]{32}$/.test(value.operationId)
        || typeof value.peerId !== 'string' || !/^\d{17}$/.test(value.peerId)
        || typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt))
        || [...outgoingMessages.values()].some(entry => entry.textOperation?.id === value.operationId)) continue;
      // This local marker preserves an Ack already observed by this tab. It
      // cannot supply an eventId, clear history, or authorize another send.
      const confirmedSent = value.confirmedSent === true;
      const entry: OutgoingMessage = { localId: ++outgoingId, context: chatContext(), state: confirmedSent ? 'sent' : 'unknown',
        textSteamAccountId: account, textOperationOwner: textBatchOwner(), textMetadataKey: textOperationKey(), textPostStarted: true,
        item: { id: value.peerId, type: 'message', echo: true,
          message: confirmedSent ? '[已发送，正在关联聊天记录]' : '[文字发送状态待核对]', sentAt: value.createdAt },
        textOperation: { id: value.operationId, kind: 'text', peerId: value.peerId, steamAccountId: account,
          originalText: '', version: 0, createdAt: value.createdAt, state: confirmedSent ? 'sent' : 'unknown', retryable: false } };
      outgoingMessages.set(entry.localId, entry);
      if (value.thread === true && state.activeId === value.peerId) state.chatPanel = 'thread';
      void queryTextOperation(entry, true);
    }
    startTextOperationPolling(); syncChatPanel(); refreshOutgoing();
  } catch { /* Recovery never submits a task, even with corrupt storage. */ }
}

function canReplayTextOperation(entry: OutgoingMessage, recovery: TextRecovery): boolean {
  return !recovery.stopped && recovery.writes < 6 && Date.now() < recovery.deadline && recovery.current()
    && canActOnOutgoingText(entry) && canQueryTextOperation(entry) && steamOnline() && !entry.textBatch?.paused
    && !textCooldownSeconds(entry.textSteamAccountId) && entry.textOperation?.id === recovery.id;
}

async function recoverTextOperation(entry: OutgoingMessage, recovery: TextRecovery): Promise<void> {
  recovery.recovering = true;
  entry.error = undefined;
  refreshOutgoing();
  while (recovery.current() && canQueryTextOperation(entry) && Date.now() < recovery.deadline) {
    if (entry.textOperation?.state === 'sent' || entry.textOperation?.state === 'failed'
      || recovery.stopped && entry.textOperation?.state === 'unknown' && entry.textOperation.version > 0) break;
    await queryTextOperation(entry, true, Math.min(10000, recovery.deadline - Date.now()));
    if (entry.state === 'sent' || entry.state === 'failed' || recovery.stopped && entry.textOperation?.state === 'unknown') break;
    const authority = entry.textMissingAuthority;
    const replay = !!authority && canReplayTextOperation(entry, recovery);
    const delay = replay ? Math.min(8000, 1000 * 2 ** (recovery.writes - 1)) : 1000;
    await new Promise<void>(resolve => setTimeout(resolve, Math.min(delay, Math.max(0, recovery.deadline - Date.now()))));
    // Consume each receipt once, including when another GET invalidated it or
    // cancellation/context/deadline changed during pacing.
    const authorized = replay && entry.textMissingAuthority === authority;
    entry.textMissingAuthority = undefined;
    if (!authorized || !canReplayTextOperation(entry, recovery)) continue;
    const controller = new AbortController(); textOperationRequests.add(controller);
    const deadline = setTimeout(() => controller.abort(), Math.max(1, Math.min(10000, recovery.deadline - Date.now())));
    try {
      recovery.writes++;
      const response = await api('/api/text-send-operations', { method: 'POST', body: recovery.body, signal: controller.signal });
      if (recovery.current()) applyTextOperation(entry, response);
    } catch (error) {
      if (recovery.current() && isRecord(error) && isRecord(error.operation)) applyTextOperation(entry, error.operation);
      // Every ambiguous replay goes back through GET; no /retry automation.
      entry.textWaitPaused = true;
    } finally { clearTimeout(deadline); textOperationRequests.delete(controller); }
  }
  recovery.stopped = true;
  recovery.recovering = false;
  entry.textMissingAuthority = undefined;
  if (entry.state !== 'sent' && entry.state !== 'failed') entry.textCheckReason = '自动恢复已暂停，正在继续核对原发送结果。';
}

async function sendTextOperation(entry: OutgoingMessage): Promise<boolean> {
  if (!canActOnOutgoingText(entry) || entry.textOperationBusy) return false;
  initializeTextOperation(entry);
  if (!canQueryTextOperation(entry)) return false;
  const context = chatContext(), peer = state.activeId, generation = textContextGeneration;
  const raw = entry.retryText, account = entry.textSteamAccountId, owner = textBatchOwner();
  const current = () => context === chatContext() && peer === state.activeId && generation === textContextGeneration
    && entry.textOperationOwner === textBatchOwner() && owner === textBatchOwner() && entry.retryText === raw
    && entry.textSteamAccountId === account && account === (state.steam.activeAccount?.steamId || state.steam.steamId);
  const until = Date.now() + 30000;
  const retry = entry.textRetryRequested === true;
  entry.textRetryRequested = false;
  if (retry) entry.textWaitPaused = false; // An explicit manual retry starts a new invocation.
  entry.textOperationBusy = true;
  startTextOperationPolling();
  try {
    const op = entry.textOperation!;
    const post = !entry.textPostStarted || retry && op.version === 0 && entry.textPostRejected;
    if (state.textRateLimitRecovery === true && (post || retry) && !entry.textWaitPaused) {
      const policy = entry.textBatch?.ratePolicy || { deadline: Date.now() + 180_000, retries: 0, stopped: false };
      const id = op.id;
      entry.textRateCaller = { policy, id, versions: new Set(), waiting: false,
        current: () => current() && entry.item.id === peer && entry.textOperation?.id === id
          && entry.textOperation.originalText === raw && entry.textOperation.peerId === peer
          && entry.textOperation.steamAccountId === account && steamOnline() && steamAccessAllowed()
          && grantAtLeast(requiresFullText(raw!) ? 'full' : 'chat')
          && (outgoingMessages.get(entry.localId) === entry
            || entry.state === 'sent' && !!entry.eventId && !outgoingMessages.has(entry.localId)) };
    }
    const originalBody = JSON.stringify({ operationId: op.id, id: entry.item.id, msg: raw, steamAccountId: account,
      ...(op.previousOperationId ? { previousOperationId: op.previousOperationId } : {}) });
    const recovery: TextRecovery | undefined = state.textSendRecovery === true && post
      ? { body: originalBody, id: op.id, current, deadline: until, writes: 1, stopped: false, recovering: false } : undefined;
    if (recovery) entry.textRecovery = recovery;
    if (post || retry && op.version > 0) {
      // A failed storage write leaves this version-zero task unsubmitted.
      if (!persistTextOperation(entry)) {
        op.state = 'failed'; op.retryable = true; entry.textPostRejected = true;
        finishOutgoing(entry, 'failed', undefined, '无法保存发送任务，请允许浏览器会话存储后手动重试。');
        return false;
      }
      const controller = new AbortController(); textOperationRequests.add(controller);
      const deadline = setTimeout(() => controller.abort(), Math.min(10000, networkDeadlineMs));
      entry.textPostStarted = true;
      entry.textPostRejected = false;
      try {
        if (!current() || !canActOnOutgoingText(entry) || entry.textBatch?.paused || Date.now() >= until) return false;
        const response = await api(post ? '/api/text-send-operations' : `/api/text-send-operations/${op.id}/retry`, {
          method: 'POST', body: post ? originalBody : JSON.stringify({ expectedVersion: op.version }), signal: controller.signal });
        if (context === chatContext() && !applyTextOperation(entry, response)) stopTextRateCaller(entry);
      } catch (error) {
        if (!current()) return false;
        const explicitRate = isRecord(error) && error.status === 429 && error.code === 'steam_rate_limited'
          && isRecord(error.operation) && eligibleTextRateFailure(error.operation as TextSendOperation);
        if (entry.textRateCaller && !explicitRate) { stopTextRateCaller(entry); entry.textWaitPaused = true; }
        if (isRecord(error) && isRecord(error.operation) && !applyTextOperation(entry, error.operation)) {
          stopTextRateCaller(entry); entry.textWaitPaused = true;
        }
        if (entry.state === 'sent') return entry.textRateCaller ? textRateCurrent(entry) : current() && !entry.textWaitPaused;
        if (explicitRate && textRateCurrent(entry)) return await waitTextRateOperation(entry);
        const related = isRecord(error) ? error.replacementId ?? (isRecord(error.operation) ? error.operation.replacementId : undefined) : undefined;
        const replacementId = typeof related === 'string' && /^[a-f0-9]{32}$/.test(related) ? related : undefined;
        if (replacementId && op.previousOperationId) {
          // A competing tab already won the parent's replacement CAS. Adopt
          // that identity and only GET it; never create a third operation.
          persistTextOperation(entry, true);
          entry.textOperation = { ...op, id: replacementId, version: 0, state: 'unknown', retryable: false };
          if (recovery) recovery.stopped = true;
          persistTextOperation(entry);
          const parent = outgoingMessages.get(entry.previousLocalId!);
          if (parent?.textOperation) parent.textOperation.replacementId = replacementId;
        } else if (post && isRecord(error) && error.uncertain === false && entry.textOperation!.version === 0
          && !(recovery && error.status === 502)) {
          op.state = 'failed'; op.retryable = true; entry.textPostRejected = true;
          finishOutgoing(entry, 'failed', undefined, errorMessage(error));
          return false;
        }
        if (recovery) {
          entry.textWaitPaused = true;
          await recoverTextOperation(entry, recovery);
          return entry.textOperation?.state === 'sent' && current() && !entry.textWaitPaused;
        }
        if (!(await queryTextOperation(entry, true, until - Date.now()))) return false;
      } finally { clearTimeout(deadline); textOperationRequests.delete(controller); }
    }
    if (entry.textRateCaller) return await waitTextRateOperation(entry);
    if (recovery && entry.state !== 'sent' && entry.state !== 'failed' && entry.textOperation?.state !== 'unknown') {
      await recoverTextOperation(entry, recovery);
      return entry.textOperation?.state === 'sent' && current() && !entry.textWaitPaused;
    }
    while (current() && !entry.textWaitPaused) {
      if (entry.state === 'sent') return true;
      if (entry.state === 'failed' || entry.state === 'unknown') return false;
      const remaining = until - Date.now();
      if (remaining <= 0) break;
      await new Promise<void>(resolve => setTimeout(resolve, Math.min(1000, remaining)));
      if (!current() || entry.textWaitPaused) return false;
      if (entry.textOperation?.state === 'sent') return true;
      if (Date.now() >= until) break;
      if (!(await queryTextOperation(entry, true, until - Date.now()))) return false;
    }
    return false;
  } finally {
    if (entry.textRateCaller && !entry.textBatch) stopTextRateCaller(entry);
    entry.textOperationBusy = false;
    if (entry.state === 'sending') {
      entry.state = 'unknown';
      entry.textCheckReason = '本次等待已暂停，请检查发送结果后再继续。';
    }
    if (canQueryTextOperation(entry)) refreshOutgoing();
  }
}

function getImageDrafts(): ImageDraft[] {
  return [...imageDrafts.values()].filter(item => item.context === chatContext() && item.peerId === state.activeId);
}

function releaseImageDraft(draft: ImageDraft) {
  const image = document.querySelector<HTMLImageElement>('#lightboxImage');
  if (image?.src === draft.url) {
    image.src = '';
    const box = document.querySelector<HTMLElement>('#lightbox');
    if (box) box.hidden = true;
  }
  URL.revokeObjectURL(draft.url);
}

function removeImageDraft(id: number) {
  const draft = imageDrafts.get(id);
  if (!draft) return;
  releaseImageDraft(draft);
  imageDrafts.delete(id);
  renderImageDrafts();
}

function clearImageDrafts() {
  for (const draft of imageDrafts.values()) releaseImageDraft(draft);
  imageDrafts.clear();
  renderImageDrafts();
}

function renderImageDrafts(container = document.querySelector<HTMLElement>('#imageDrafts')) {
  if (!container) return;
  const drafts = getImageDrafts();
  clear(container);
  container.hidden = !drafts.length;
  container.parentElement?.classList.toggle('has-image-drafts', Boolean(drafts.length));
  for (const draft of drafts) {
    const item = create('div', 'image-draft');
    item.dataset.draftId = String(draft.id);
    const name = draft.file.name || '剪贴板图片';
    const preview = create('button', 'image-draft-preview');
    preview.type = 'button';
    preview.title = `预览 ${name}`;
    preview.setAttribute('aria-label', `预览 ${name}`);
    const image = create('img');
    image.src = draft.url;
    image.alt = name;
    preview.append(image);
    preview.addEventListener('click', () => openLightbox(draft.url));
    const remove = chatIconButton('x', `移除 ${name}`, 'image-draft-remove');
    remove.addEventListener('click', () => removeImageDraft(draft.id));
    item.append(preview, remove);
    container.append(item);
  }
}

function queueImageDrafts(files: File[]) {
  if (!canSendImages()) return;
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue;
    if (!file.size || file.size > 7 * 1024 * 1024) {
      setFeedback(file.size ? '图片不能超过 7 MiB。' : '不能添加空图片。', 'warn');
      continue;
    }
    if (getImageDrafts().length >= 10) { setFeedback('每个会话最多保留 10 张待发送图片。', 'warn'); break; }
    const bytes = [...imageDrafts.values()].reduce((total, item) => total + item.file.size, 0);
    if (bytes + file.size > 32 * 1024 * 1024) { setFeedback('待发送图片总大小不能超过 32 MiB。', 'warn'); continue; }
    try {
      const url = URL.createObjectURL(file);
      const draft: ImageDraft = { id: ++imageDraftId, context: chatContext(), peerId: state.activeId, file, url };
      imageDrafts.set(draft.id, draft);
    } catch (_) { setFeedback('无法读取粘贴的图片', 'error'); }
  }
  renderImageDrafts();
}

async function sendComposer() {
  if (!canSendImages()) return;
  const context = chatContext();
  const generation = textContextGeneration;
  const peerId = state.activeId;
  const key = `${context}|${peerId}`;
  if (composerSending.has(key)) return;
  const drafts = getImageDrafts();
  const text = document.querySelector<HTMLTextAreaElement>('#messageInput')?.value.trim();
  if (!text && !drafts.length) return;
  if (text && !drafts.length) { await sendText(); return; }
  composerSending.add(key);
  updateChatAvailability();
  try {
    if (text && !(await sendText())) return;
    if (generation !== textContextGeneration || context !== chatContext() || peerId !== state.activeId || !canSendImages()) return;
    const selected = drafts.filter(item => imageDrafts.has(item.id));
    const sending = sendFiles(selected.map(item => item.file));
    const accepted = typeof sending === 'boolean' ? sending : await sending;
    if (accepted) for (const item of selected) removeImageDraft(item.id);
  } finally {
    composerSending.delete(key);
    updateChatAvailability();
  }
}

function createImageTransfer(name: string, stage: ImageTransferStage): ImageTransfer {
  const completed = [...imageTransfers.values()].filter(item => ['sent', 'failed', 'cancelled', 'unknown'].includes(item.stage));
  for (const item of completed.slice(0, Math.max(0, completed.length - 19))) imageTransfers.delete(item.id);
  const transfer: ImageTransfer = { id: ++imageTransferId, context: chatContext(), peerId: state.activeId,
    name, stage, percent: stage === 'reading' || stage === 'uploading' ? 0 : null };
  imageTransfers.set(transfer.id, transfer);
  renderImageTransfers();
  return transfer;
}

let imageOperationTimer: ReturnType<typeof setInterval> | null = null;
const imageOperationRequests = new Set<AbortController>();
function imageOperationKey() { return `steam-chat.send-operations.${state.me?.id}.${state.steam.activeAccount?.steamId || state.steam.steamId}`; }
function saveImageOperationMetadata() {
  try {
    const entries = [...outgoingMessages.values()].map(item => item as ImageOperationEntry)
      .filter(item => item.context === chatContext() && item.operation);
    const known = new Set(entries.map(item => item.operation!.id));
    let stored: unknown;
    try { stored = JSON.parse(sessionStorage.getItem(imageOperationKey()) || '[]'); } catch { stored = []; }
    // A reservation can reply after its original UI context has been cleared.
    // Preserve those received identities until restoration adopts their rows.
    const pending = (Array.isArray(stored) ? stored : []).filter(item => isRecord(item)
      && item.pendingReservation === true && typeof item.operationId === 'string'
      && /^[a-f0-9]{32}$/.test(item.operationId) && !known.has(item.operationId));
    sessionStorage.setItem(imageOperationKey(), JSON.stringify([...entries.filter(item => item.state !== 'sent')
      .slice(-100).map(item => ({ operationId: item.operation!.id, peerId: item.item.id, createdAt: item.item.sentAt,
        uploadRejection: item.uploadRejection,
        thread: state.chatPanel === 'thread' && state.activeId === item.item.id })), ...pending].slice(-100)));
    return true;
  } catch { return false; }
}
function stopImageOperationPolling() {
  if (imageOperationTimer) clearInterval(imageOperationTimer);
  imageOperationTimer = null;
  for (const controller of imageOperationRequests) controller.abort();
  imageOperationRequests.clear();
}
function imageOperationLabel(op: ImageOperation, uploadRejection?: string, recovery?: ImageUploadRecovery) {
  if (op.state !== 'sent' && recovery?.recovering && !recovery.stopped) return '连接中断，正在自动恢复发送…';
  if (op.state !== 'sent' && recovery?.exhausted) return '自动恢复已暂停，正在继续核对发送结果…';
  const count = `第 ${op.attempts}/${op.maxAttempts} 次`;
  if (op.state === 'prepared' && uploadRejection) return '图片上传失败';
  if (op.state === 'retry_wait') return `${Math.max(0, Math.ceil((op.nextRetryAt - Date.now()) / 1000))} 秒后重试 · ${count}`;
  if (op.state === 'waiting_connection') return '等待 Steam 恢复连接…';
  if (op.state === 'prepared') return '准备上传图片…';
  if (op.state === 'queued' && op.waitingForOperationId) return '等待前一张图片确认…';
  if (op.state === 'queued') return '等待发送…';
  if (op.state === 'sending') return `发送中… · ${count}`;
  if (op.state === 'failed') return `发送失败 · 已尝试 ${op.attempts} 次`;
  if (op.state === 'cancelled') return '已停止重试';
  if (op.state === 'unknown') return '结果未确认，重发可能产生重复消息';
  return '已发送';
}
function applyImageOperation(entry: ImageOperationEntry, value: unknown) {
  const recoveredSent = isRecord(value) && value.recovered === true && value.state === 'sent'
    && isRecord(value.item) && value.item.id === entry.item.id && value.item.echo === true
    && value.item.steamAccountId === (state.steam.activeAccount?.steamId || state.steam.steamId)
    && typeof value.item.message === 'string' && Boolean(value.item.message)
    && (value.item.type === 'image' || value.item.type === 'message'
      && (/^\[img\b[^\]]*\][\s\S]*\[\/img\]$/i.test(value.item.message) || Boolean(steamUgcImageUrl(value.item.message))));
  const recoveredUnknown = isRecord(value) && value.recovered === true && value.state === 'unknown'
    && value.hasImage === false && value.retryable === false;
  const recovered = recoveredSent || recoveredUnknown;
  if (entry.context !== chatContext() || !outgoingMessages.has(entry.localId) || !isRecord(value)
    || typeof value.id !== 'string' || value.peerId !== entry.item.id || value.steamAccountId !== (state.steam.activeAccount?.steamId || state.steam.steamId)
    || !Number.isInteger(value.version) || Number(value.version) < 1
    || (entry.operation && (value.id !== entry.operation.id || value.steamAccountId !== entry.operation.steamAccountId))
    || (value.recovered === true && !recovered) || (entry.state === 'sent' && value.state !== 'sent')
    || (entry.operation?.recovered && value.recovered !== true && value.state !== 'sent')
    || (entry.operation && (Number(value.version) < entry.operation.version
      || value.version === entry.operation.version && value.state !== entry.operation.state) && !recovered && value.state !== 'sent')) return false;
  entry.operation = value as ImageOperation;
  const op = entry.operation;
  if (op.recovered) op.retryable = false;
  if (entry.uploadRecovery) {
    if (['sent', 'unknown', 'cancelled', 'failed'].includes(op.state)) entry.uploadRecovery.stopped = true;
    entry.uploadRecovery.exhausted = false;
  }
  if (!op.hasImage && ['failed', 'cancelled', 'unknown'].includes(op.state)) entry.imagePayload = undefined;
  entry.operationMissing = false; entry.error = op.error;
  if (op.state === 'prepared' && entry.uploadRejection) {
    entry.state = 'failed'; entry.error = entry.uploadRejection;
    if (entry.transfer) updateImageTransfer(entry.transfer, 'failed', null, entry.error);
    refreshOutgoing(); saveImageOperationMetadata();
    return true;
  }
  if (op.state !== 'prepared') entry.uploadRejection = undefined;
  if (op.state === 'prepared' && !entry.imagePayload && !entry.imageReading) entry.error = '原图尚未上传。请先停止此任务，再重新选择图片。';
  if (op.state === 'sent') {
    if (entry.transfer) updateImageTransfer(entry.transfer, 'sent', 100);
    finishOutgoing(entry, 'sent', { item: op.item });
    entry.imagePayload = undefined;
  } else {
    entry.state = op.state === 'failed' || op.state === 'cancelled' ? 'failed' : op.state === 'unknown' ? 'unknown' : 'sending';
    if (!entry.imagePayload) entry.item.message = op.hasImage ? `/api/send-operations/${op.id}/image` : '[图片]';
    if (entry.transfer) {
      if (op.state === 'prepared' && entry.imageReading) updateImageTransfer(entry.transfer, 'reading', entry.transfer.percent);
      else updateImageTransfer(entry.transfer, entry.state === 'sending' ? 'processing' : entry.state, null, op.error);
    }
    refreshOutgoing();
  }
  saveImageOperationMetadata();
  return true;
}
async function queryImageOperation(entry: ImageOperationEntry, force = false, recoveryRead = false): Promise<'prepared' | 'missing' | 'observed' | 'unavailable' | undefined> {
  if (!entry.operation || !outgoingMessages.has(entry.localId) || entry.operationQueryBusy || entry.operationBusy && !recoveryRead || (entry.operationMissing && !force && !state.imageUploadRecovery) || entry.context !== chatContext()) return;
  const now = Date.now();
  const interval = document.visibilityState !== 'visible' ? 60000
    : state.ws?.readyState === WebSocket.OPEN ? 15000 : entry.state === 'sending' ? 5000 : 15000;
  if (!force && now - (entry.lastOperationQuery || 0) < interval) return;
  entry.lastOperationQuery = now; entry.operationQueryBusy = true;
  const controller = new AbortController(); imageOperationRequests.add(controller);
  const deadline = setTimeout(() => controller.abort(), recoveryRead
    ? Math.max(1, Math.min(networkDeadlineMs, (entry.uploadRecovery?.deadline || Date.now()) - Date.now())) : networkDeadlineMs);
  try {
    const payload = await api(`/api/send-operations/${entry.operation.id}`, { signal: controller.signal });
    const wasUnavailable = entry.operationQueryError; entry.operationQueryError = false;
    const accepted = applyImageOperation(entry, payload);
    if (wasUnavailable && entry.context === chatContext() && outgoingMessages.has(entry.localId)) refreshOutgoing();
    return accepted ? entry.operation.state === 'prepared' ? 'prepared' : 'observed' : 'unavailable';
  }
  catch (error) {
    if (entry.context !== chatContext() || !outgoingMessages.has(entry.localId)) return;
    // A confirmed row without a history event ID can remain visible. Neither
    // task collection nor a late query failure can revoke that confirmation.
    if (entry.state === 'sent') return;
    if (state.imageUploadRecovery) {
      // Only a successful intent lookup can authorize another upload. Keep
      // polling through bare HTTP missing responses and storage failures.
      entry.operationMissing = false;
      if (isRecord(error) && [404, 410].includes(Number(error.status))
        && error.code === 'image_operation_missing' && error.safeToUpload === true) return 'missing';
      if (!recoveryRead) { entry.operationQueryError = true; refreshOutgoing(); }
      return 'unavailable';
    }
    if (isRecord(error) && [404, 410].includes(Number(error.status))) {
      entry.operationMissing = true; entry.state = entry.uploadRejection ? 'failed' : 'unknown';
      entry.error = entry.uploadRejection || '原发送状态已失效，请检查聊天记录。';
      entry.operation.state = entry.state; entry.operation.retryable = false; refreshOutgoing();
    } else if (!entry.operationQueryError) {
      entry.operationQueryError = true; refreshOutgoing();
    }
  } finally { clearTimeout(deadline); imageOperationRequests.delete(controller); entry.operationQueryBusy = false; }
}
function startImageOperationPolling() {
  if (imageOperationTimer) return;
  imageOperationTimer = setInterval(() => {
    for (const item of outgoingMessages.values()) {
      const entry = item as ImageOperationEntry;
      if (!entry.operation || entry.context !== chatContext()) continue;
      const label = document.querySelector<HTMLElement>(`[data-outgoing-id="${entry.localId}"] .outgoing-status-label`);
      if (label) label.textContent = imageOperationLabel(entry.operation, entry.uploadRejection, entry.uploadRecovery);
      const transferLabel = entry.transfer && document.querySelector<HTMLElement>(`[data-transfer-id="${entry.transfer.id}"] .image-transfer-status`);
      if (transferLabel) transferLabel.textContent = imageOperationLabel(entry.operation, entry.uploadRejection, entry.uploadRecovery);
      void queryImageOperation(entry);
    }
  }, 1000);
}
function restoreImageOperations() {
  if (!state.sendOperations || !state.me || !steamAccessAllowed()) return;
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(imageOperationKey()) || '[]');
    if (!Array.isArray(stored)) return;
    for (const value of stored.slice(-100)) {
      if (!isRecord(value) || typeof value.operationId !== 'string' || !/^[a-f0-9]{32}$/.test(value.operationId)
        || typeof value.peerId !== 'string' || !/^\d{17}$/.test(value.peerId)
        || [...outgoingMessages.values()].some(item => (item as ImageOperationEntry).operation?.id === value.operationId)) continue;
      const entry: ImageOperationEntry = { localId: ++outgoingId, context: chatContext(), state: 'sending',
        uploadRejection: typeof value.uploadRejection === 'string' ? value.uploadRejection.slice(0, 500) : undefined,
        item: { id: value.peerId, type: 'image', echo: true, message: '[图片]', sentAt: typeof value.createdAt === 'string' ? value.createdAt : new Date().toISOString() },
        operation: { id: value.operationId, peerId: value.peerId, steamAccountId: state.steam.activeAccount?.steamId || state.steam.steamId || '',
          version: 0, state: 'queued', attempts: 0, maxAttempts: 6, nextRetryAt: 0, phase: 'unknown', retryable: false, hasImage: false } };
      outgoingMessages.set(entry.localId, entry); void queryImageOperation(entry, true);
      if (value.thread === true && state.activeId === value.peerId) state.chatPanel = 'thread';
    }
    syncChatPanel(); startImageOperationPolling(); refreshOutgoing();
  } catch { /* Invalid or disabled browser storage does not start any sends. */ }
}
async function imageOperationAction(entry: ImageOperationEntry, action: string) {
  const cancelling = action === 'cancel';
  if (!entry.operation || (cancelling ? entry.operationCancelBusy : entry.operationBusy) || entry.context !== chatContext()) return;
  if (action === 'retry' && (entry.operation.state !== 'failed' || !entry.operation.retryable
    || entry.operation.recovered || entry.operationMissing)) return;
  if (cancelling && entry.uploadRecovery) { entry.uploadRecovery.stopped = true; entry.uploadRecovery.recovering = false; }
  if (cancelling) entry.operationCancelBusy = true;
  else entry.operationBusy = true;
  try { applyImageOperation(entry, await api(`/api/send-operations/${entry.operation.id}/${action}`, jsonBody({ expectedVersion: entry.operation.version }))); }
  catch (error) {
    if (entry.context !== chatContext() || entry.state === 'sent') return;
    entry.error = errorMessage(error); refreshOutgoing();
  } finally {
    if (cancelling) entry.operationCancelBusy = false;
    else entry.operationBusy = false;
    void queryImageOperation(entry, true);
  }
}
async function dismissImageOperation(entry: ImageOperationEntry) {
  if (!entry.operation || entry.context !== chatContext()) return;
  if (entry.uploadRecovery) { entry.uploadRecovery.stopped = true; entry.uploadRecovery.recovering = false; }
  await api(`/api/send-operations/${entry.operation.id}/cancel`, jsonBody({})).catch((): null => null);
}
async function resendImageOperation(entry: ImageOperationEntry) {
  if (entry.operationBusy || entry.context !== chatContext()) return;
  entry.operationBusy = true;
  try {
    let payload = entry.imagePayload;
    if (!payload && entry.operation && !entry.operationMissing) {
      const response = await fetch(`/api/send-operations/${entry.operation.id}/image`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error('原图已过期，请重新选择图片。');
      const blob = await response.blob();
      const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('读取原图失败')); reader.readAsDataURL(blob); });
      payload = { img: data };
    }
    if (!payload) throw new Error('原图已过期，请重新选择图片。');
    if (entry.context !== chatContext()) return;
    // Explicitly requesting another copy is a new logical send, never a retry of
    // an unknown commit. Keep the old row honest until the user dismisses it.
    const previousPeer = state.activeId;
    if (previousPeer !== entry.item.id) return;
    await sendImage(payload, undefined, entry.operationMissing ? undefined : entry.operation?.id);
  } catch (error) { if (entry.context === chatContext()) { entry.error = errorMessage(error); refreshOutgoing(); } }
  finally { entry.operationBusy = false; }
}
function appendImageOperationActions(bubble: HTMLElement, entry: ImageOperationEntry) {
  if (!grantAtLeast('full')) return;
  const action = (label: string, run: () => unknown) => {
    const button = create('button', 'ghost-btn image-operation-action', label); button.type = 'button';
    button.disabled = label === '立即重试' && (entry.operation?.cooldownUntil || 0) > Date.now();
    button.addEventListener('click', () => void run()); bubble.append(button);
  };
  const op = entry.operation;
  if (!op) { if (entry.operationCreatingFailed && entry.imagePayload) action('重试发送', () => startImageOperation(entry, entry.imagePayload!, entry.transfer)); return; }
  if (op.state === 'retry_wait') action('立即重试', () => imageOperationAction(entry, 'expedite'));
  if (['queued', 'prepared', 'sending', 'retry_wait', 'waiting_connection'].includes(op.state)) {
    action(op.phase === 'commit' || op.phase === 'unknown' ? '停止等待' : '停止重试', () => imageOperationAction(entry, 'cancel'));
  }
  if (op.state === 'failed' && op.retryable && !entry.operationMissing) action('重试发送', () => imageOperationAction(entry, 'retry'));
  if (op.state === 'prepared' && entry.imagePayload) action('继续发送', () => activateImageOperation(entry, entry.imagePayload!));
  if (op.state === 'unknown') {
    action('检查发送结果', () => { if (entry.operationMissing) requestDurableSync(); return queryImageOperation(entry, true); });
    if (!op.replacementId && (entry.imagePayload || (op.hasImage && !entry.operationMissing))) action('仍要发送一份', () => resendImageOperation(entry));
  }
}
async function activateImageOperation(entry: ImageOperationEntry, payload: Record<string, string>) {
  if (!entry.operation || entry.operationBusy || entry.context !== chatContext()) return;
  entry.operationBusy = true;
  entry.uploadRejection = undefined;
  try {
    const result = await api(`/api/send-operations/${entry.operation.id}/start`, jsonBody(payload), percent => {
      if (entry.transfer && entry.context === chatContext() && entry.state !== 'sent') updateImageTransfer(entry.transfer, percent === 100 ? 'processing' : 'uploading', percent === 100 ? null : percent);
    });
    applyImageOperation(entry, result);
  } catch (error) {
    if (entry.context === chatContext() && entry.state !== 'sent') {
      entry.error = errorMessage(error);
      if (isRecord(error) && [400, 404, 413].includes(Number(error.status)) && entry.operation?.state === 'prepared') {
        entry.operation.state = 'failed'; entry.state = 'failed'; entry.operation.retryable = false;
      }
      refreshOutgoing();
    }
  }
  finally { entry.operationBusy = false; void queryImageOperation(entry, true); }
}
async function startImageOperation(entry: ImageOperationEntry, payload: Record<string, string>, transfer?: ImageTransfer, previousOperationId?: string) {
  if (state.imageOperationUpload && typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    return uploadImageOperation(entry, payload, transfer, previousOperationId);
  }
  if (entry.operationBusy || entry.context !== chatContext()) return;
  entry.operationBusy = true;
  entry.imagePayload = { ...payload }; entry.transfer = transfer; entry.operationCreatingFailed = false;
  const context = entry.context;
  try {
    const result = await api('/api/send-operations', jsonBody({ kind: 'image', id: entry.item.id,
      steamAccountId: state.steam.activeAccount?.steamId || state.steam.steamId, name: transfer?.name || '图片', previousOperationId }));
    if (context !== chatContext()) return;
    applyImageOperation(entry, result);
    if (!entry.operation) throw new Error('服务器未创建有效的图片发送任务。');
    startImageOperationPolling();
    entry.operationBusy = false;
    await activateImageOperation(entry, payload);
  } catch (error) {
    if (context !== chatContext() || entry.state === 'sent') return;
    // No activation can have been sent when preparation failed.
    entry.operationCreatingFailed = true; entry.error = errorMessage(error); entry.state = 'failed';
    if (transfer) updateImageTransfer(transfer, 'failed', null, entry.error);
    refreshOutgoing();
  } finally { entry.operationBusy = false; }
}

async function uploadImageOperation(entry: ImageOperationEntry, payload: Record<string, string>, transfer?: ImageTransfer, previousOperationId?: string) {
  if (entry.operationBusy || entry.context !== chatContext()) return;
  const operationId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  const steamAccountId = state.steam.activeAccount?.steamId || state.steam.steamId || '';
  entry.operationBusy = true; entry.imagePayload = { ...payload }; entry.transfer = transfer;
  entry.operation = { id: operationId, peerId: entry.item.id, steamAccountId, state: 'queued', version: 0,
    attempts: 0, maxAttempts: 6, nextRetryAt: 0, phase: 'prepare', retryable: false, hasImage: false };
  // Only the identity is stored; the immutable replay body stays in memory.
  const identitySaved = saveImageOperationMetadata();
  if (state.imageUploadRecovery && !identitySaved) {
    entry.operation = undefined; entry.operationBusy = false; entry.operationCreatingFailed = true;
    entry.state = 'failed'; entry.error = '无法保存图片发送任务，请允许浏览器会话存储后手动重试。';
    if (transfer) updateImageTransfer(transfer, 'failed', null, entry.error);
    refreshOutgoing();
    return;
  }
  entry.operationCreatingFailed = false;
  startImageOperationPolling();
  if (state.imageUploadRecovery) {
    try {
      await recoverImageUpload(entry, JSON.stringify({ ...payload, operationId, kind: 'image', id: entry.item.id,
        steamAccountId, name: transfer?.name || '图片', previousOperationId }));
    } finally { entry.operationBusy = false; }
    return;
  }
  try {
    const result = await api('/api/send-operations/upload', jsonBody({ ...payload, operationId, kind: 'image', id: entry.item.id,
      steamAccountId, name: transfer?.name || '图片', previousOperationId }), percent => {
      if (transfer && entry.context === chatContext() && entry.state !== 'sent') updateImageTransfer(transfer, percent === 100 ? 'processing' : 'uploading', percent === 100 ? null : percent);
    });
    applyImageOperation(entry, result);
  } catch (error) {
    if (entry.context !== chatContext() || !outgoingMessages.has(entry.localId) || entry.state === 'sent') return;
    // A push may already have confirmed this operation while its HTTP response was lost.
    const rejected = isRecord(error) && [400, 413, 415, 422].includes(Number(error.status));
    if (rejected) entry.uploadRejection = errorMessage(error);
    if (entry.operation.version === 0 || (rejected && entry.operation.state === 'prepared')) {
      if (entry.operation.version === 0) entry.operation.state = 'unknown';
      entry.state = rejected ? 'failed' : 'unknown';
    }
    entry.error = errorMessage(error);
    if (transfer) updateImageTransfer(transfer, entry.state === 'failed' ? 'failed' : entry.state === 'unknown' ? 'unknown' : 'processing', null, entry.error);
    refreshOutgoing(); saveImageOperationMetadata();
  } finally {
    entry.operationBusy = false;
    if (entry.operation.version === 0) void queryImageOperation(entry, true);
  }
}

function imageUploadAuthorization() {
  return JSON.stringify([state.me?.id, state.me?.sessionVersion, state.permissions,
    state.steam.steamGrant, state.steam.accessRevision, steamAccessAllowed()]);
}

async function recoverImageUpload(entry: ImageOperationEntry, body: string) {
  const recovery: ImageUploadRecovery = { generation: textContextGeneration, owner: textBatchOwner(),
    authorization: imageUploadAuthorization(), deadline: Date.now() + 120000,
    posts: 0, stopped: false, recovering: false, exhausted: false };
  entry.uploadRecovery = recovery;
  const operationId = entry.operation!.id, account = entry.operation!.steamAccountId;
  const current = () => !recovery.stopped && state.imageUploadRecovery && entry.context === chatContext()
    && recovery.generation === textContextGeneration && recovery.owner === textBatchOwner()
    && recovery.authorization === imageUploadAuthorization() && grantAtLeast('full') && steamAccessAllowed()
    && state.activeId === entry.item.id && (state.steam.activeAccount?.steamId || state.steam.steamId) === account
    && outgoingMessages.get(entry.localId) === entry && entry.operation?.id === operationId
    && !['sent', 'unknown', 'failed', 'cancelled'].includes(entry.operation.state);
  const showRecovery = () => {
    recovery.recovering = true; entry.state = 'sending'; entry.error = undefined; entry.operationQueryError = false;
    if (entry.transfer) updateImageTransfer(entry.transfer, 'processing', null);
    refreshOutgoing();
  };
  let write = true, backoff = 1000;
  try {
    while (current()) {
      if (Date.now() >= recovery.deadline) break;
      if (write) {
        // Recheck permission and the latest receipt at the actual write point,
        // including after every backoff. Never turn an accepted task into POST.
        if (recovery.posts >= 6 || !current()
          || entry.operation!.version > 0 && entry.operation!.state !== 'prepared') break;
        recovery.posts++;
        const controller = new AbortController(); imageOperationRequests.add(controller);
        // Preserve the existing upload transport's 120s allowance: this timer
        // includes transmitting the image, not just waiting for a reply.
        const timeout = setTimeout(() => controller.abort(), Math.min(120000, recovery.deadline - Date.now()));
        let idleTimeout: ReturnType<typeof setTimeout> | undefined;
        const progress = () => {
          if (idleTimeout !== undefined) clearTimeout(idleTimeout);
          idleTimeout = setTimeout(() => controller.abort(), Math.max(1,
            Math.min(networkDeadlineMs, recovery.deadline - Date.now())));
        };
        progress();
        try {
          const result = await api('/api/send-operations/upload', { method: 'POST', body, signal: controller.signal }, percent => {
            if (current()) {
              progress();
              if (entry.transfer) updateImageTransfer(entry.transfer,
                percent === 100 ? 'processing' : 'uploading', percent === 100 ? null : percent);
            }
          });
          if (applyImageOperation(entry, result) && entry.operation!.state !== 'prepared') return;
        } catch (error) {
          if (!current()) return;
          if (isRecord(error) && isRecord(error.operation)) applyImageOperation(entry, error.operation);
          if (!current()) return;
          if (isRecord(error) && [400, 401, 403, 409, 413, 415, 422].includes(Number(error.status))) {
            entry.uploadRejection = errorMessage(error); entry.error = entry.uploadRejection; entry.state = 'failed';
            recovery.stopped = true;
            if (entry.transfer) updateImageTransfer(entry.transfer, 'failed', null, entry.error);
            refreshOutgoing(); saveImageOperationMetadata();
            return;
          }
        } finally {
          clearTimeout(timeout);
          if (idleTimeout !== undefined) clearTimeout(idleTimeout);
          imageOperationRequests.delete(controller);
        }
        if (!current()) return;
        showRecovery();
      }
      // A timeout, proxy error, or lost reply only grants permission to GET.
      // The server's durable intent lookup is the only authority for replay.
      const result = await queryImageOperation(entry, true, true);
      if (!current() || result === 'observed') return;
      if (recovery.posts >= 6 || Date.now() >= recovery.deadline) break;
      await new Promise<void>(resolve => setTimeout(resolve, Math.min(backoff, recovery.deadline - Date.now())));
      backoff = Math.min(8000, backoff * 2);
      if (!current()) return;
      if (entry.operation!.version > 0 && entry.operation!.state !== 'prepared') return;
      write = result === 'prepared' || result === 'missing';
    }
    if (current()) {
      recovery.exhausted = true; recovery.stopped = true; entry.state = 'unknown'; entry.error = undefined;
      entry.operationMissing = false;
      if (entry.transfer) updateImageTransfer(entry.transfer, 'unknown', null);
      saveImageOperationMetadata();
    }
  } finally {
    recovery.recovering = false;
    if (entry.context === chatContext() && outgoingMessages.has(entry.localId)) refreshOutgoing();
    // The regular poller remains read-only after the write budget/deadline.
  }
}

function updateImageTransfer(transfer: ImageTransfer, stage: ImageTransferStage, percent: number | null = null, error?: string) {
  if (!imageTransfers.has(transfer.id)) return;
  transfer.stage = stage; transfer.percent = percent; transfer.error = error;
  renderImageTransfers();
  if (stage === 'sent') setTimeout(() => {
    if (imageTransfers.get(transfer.id)?.stage === 'sent') { imageTransfers.delete(transfer.id); renderImageTransfers(); }
  }, 5000);
}

function renderImageTransfers(container = document.querySelector<HTMLElement>('#imageTransfers')) {
  if (!container) return;
  const transfers = [...imageTransfers.values()].filter(item => item.context === chatContext() && item.peerId === state.activeId);
  clear(container);
  container.hidden = !transfers.length;
  const labels: Record<ImageTransferStage, string> = { reading: '读取图片', uploading: '上传到服务器', processing: '等待 Steam 处理', sent: '已发送', failed: '发送失败', cancelled: '已取消读取', unknown: '结果未确认' };
  for (const transfer of transfers) {
    const row = create('div', 'image-transfer');
    row.dataset.transferId = String(transfer.id);
    row.dataset.stage = transfer.stage;
    const name = create('span', 'image-transfer-name', transfer.name);
    name.title = transfer.name;
    const determinate = transfer.percent !== null && ['reading', 'uploading', 'sent'].includes(transfer.stage);
    const status = create('span', 'image-transfer-status', labels[transfer.stage] + (determinate && transfer.stage !== 'sent' ? ` ${transfer.percent}%` : ''));
    const progress = create('progress', 'image-transfer-progress');
    progress.max = 100;
    progress.setAttribute('aria-label', `${transfer.name}：${labels[transfer.stage]}`);
    if (determinate) progress.value = transfer.percent;
    else progress.removeAttribute('value');
    const finished = ['sent', 'failed', 'cancelled', 'unknown'].includes(transfer.stage);
    if (finished && transfer.stage !== 'sent') progress.hidden = true;
    const dismiss = chatIconButton('x', '关闭发送状态', 'image-transfer-dismiss');
    dismiss.hidden = !finished;
    dismiss.addEventListener('click', () => { imageTransfers.delete(transfer.id); renderImageTransfers(); });
    row.append(name, status, progress, dismiss);
    if (transfer.error) row.append(create('span', 'image-transfer-error', transfer.error));
    container.append(row);
  }
}

async function sendImage(payload: Record<string, string>, existing?: ImageTransfer, previousOperationId?: string) {
  const id = activeIdOrWarn();
  if (!id) return;
  const steamAccountId = state.steam.activeAccount?.steamId || state.steam.steamId;
  const emote = payload.emoteId ? imageEmoteCatalog.images.find(item => item.id === payload.emoteId) : undefined;
  const transfer = existing || createImageTransfer(emote?.name || (payload.url ? '图片 URL' : '图片'), payload.img ? 'uploading' : 'processing');
  updateImageTransfer(transfer, payload.img ? 'uploading' : 'processing', payload.img ? 0 : null);
  const outgoing = beginOutgoing(id, payload.emoteId ? emoteFileUrl(payload.emoteId) : payload.img || payload.url || '', 'image');
  if (state.sendOperations) { await startImageOperation(outgoing, payload, transfer, previousOperationId); return; }
  let response: unknown;
  try {
    response = await api('/image', jsonBody({ id, ...payload, ...(steamAccountId ? { steamAccountId } : {}) }), (percent) => {
      if (payload.img && percent !== 100) updateImageTransfer(transfer, 'uploading', percent);
      else updateImageTransfer(transfer, 'processing');
    });
    if (!isRecord(response) || response.ok !== true) throw Object.assign(new Error('发送结果未确认，请先检查聊天记录。'), { uncertain: true });
  } catch (error) {
    const message = errorMessage(error);
    finishOutgoing(outgoing, outgoingFailure(error), undefined, message);
    updateImageTransfer(transfer, outgoingFailure(error), null, message);
    return;
  }
  updateImageTransfer(transfer, 'sent', 100);
  finishOutgoing(outgoing, 'sent', response);
}

function canSendImages() {
  return Boolean(state.me && state.view === 'chat' && steamOnline() && grantAtLeast('full') && state.activeId && !isCommunityGroup());
}

function handleImagePaste(event: ClipboardEvent) {
  if (!canSendImages() || !event.clipboardData) return;
  const clipboard = event.clipboardData;
  const images = Array.from(clipboard.items || [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
  // Some browsers expose pasted files only through files, not items.
  const files = images.length ? images : Array.from(clipboard.files || []).filter((file) => file.type.startsWith('image/'));
  if (!files.length) return;
  event.preventDefault();
  queueImageDrafts(files);
}

function sendFiles(files: FileList | File[] | null): boolean | Promise<boolean> {
  if (!files || !canSendImages()) return false;
  const context = chatContext();
  const target = state.activeId;
  const current = () => context === chatContext() && target === state.activeId && canSendImages();
  const images = Array.from(files).filter(file => file.type.startsWith('image/'));
  if (!images.length) return false;
  if (images.length > 1) {
    if (!state.sendOperations || !/^[a-f0-9]{32}$/.test(state.imageBatchEpoch)) {
      setFeedback('服务器尚不支持按序发送多张图片，请刷新页面或逐张发送。', 'warn');
      return false;
    }
    if (images.length > 10 || images.reduce((bytes, file) => bytes + file.size, 0) > 32 * 1024 * 1024) {
      setFeedback('每批最多发送 10 张图片，总大小不能超过 32 MiB。', 'warn');
      return false;
    }
    if (images.some(file => !file.size || file.size > 7 * 1024 * 1024)) {
      setFeedback('图片必须非空，且每张不能超过 7 MiB。', 'warn');
      return false;
    }
    return sendImageBatch(images, current);
  }
  readImageFile(images[0], createImageTransfer(images[0].name || '剪贴板图片', 'reading'), current);
  return true;
}

async function sendImageBatch(files: File[], current: () => boolean): Promise<boolean> {
  const peerId = state.activeId;
  const steamAccountId = state.steam.activeAccount?.steamId || state.steam.steamId;
  const instanceId = state.imageBatchEpoch;
  const metadataKey = imageOperationKey();
  // Capture input order before any FileReader or per-image request can finish.
  const entries = files.map(file => {
    const entry = beginOutgoing(peerId, '[图片]', 'image') as ImageOperationEntry;
    entry.transfer = createImageTransfer(file.name || '剪贴板图片', 'reading');
    entry.imageReading = true;
    return entry;
  });
  try {
    const response = await api('/api/send-operations/batch', jsonBody({ kind: 'image', id: peerId,
      names: files.map(file => file.name || '剪贴板图片'), steamAccountId, instanceId }));
    if (!isRecord(response) || typeof response.batchId !== 'string' || !/^[a-f0-9]{32}$/.test(response.batchId)
      || !Array.isArray(response.operations) || response.operations.length !== entries.length) throw new Error('服务器未登记完整的图片批次。');
    const operations = response.operations;
    const ids = new Set<string>();
    for (let index = 0; index < entries.length; index++) {
      const op: unknown = operations[index];
      if (!isRecord(op) || typeof op.id !== 'string' || !/^[a-f0-9]{32}$/.test(op.id) || ids.has(op.id)
        || op.peerId !== peerId || op.steamAccountId !== steamAccountId || op.batchId !== response.batchId
        || op.batchIndex !== index || op.batchSize !== entries.length || op.state !== 'prepared'
        || typeof op.version !== 'number' || op.version < 1) throw new Error('服务器返回的图片顺序无效。');
      ids.add(op.id);
    }
    if (!current()) {
      // Keep the received identities under the original account even if the
      // current account no longer has permission to cancel them immediately.
      try {
        let stored: unknown;
        try { stored = JSON.parse(sessionStorage.getItem(metadataKey) || '[]'); } catch { stored = []; }
        const retained = (Array.isArray(stored) ? stored : []).filter(value => !isRecord(value) || !ids.has(String(value.operationId)));
        sessionStorage.setItem(metadataKey, JSON.stringify([...retained, ...operations.map((op, index) => ({
          operationId: op.id, peerId, createdAt: entries[index].item.sentAt, pendingReservation: true
        }))].slice(-100)));
      } catch { /* Cancellation still proceeds when browser storage is disabled. */ }
      await Promise.all(operations.map(async (op, index) => {
        const entry = entries[index];
        applyImageOperation(entry, op);
        entry.imageReading = false;
        try { applyImageOperation(entry, await api(`/api/send-operations/${op.id}/cancel`, jsonBody({}))); }
        catch { /* Retained IDs allow a later status check under the original account. */ }
        finishOutgoing(entry, 'failed', undefined, '会话已改变，图片批次未开始。');
        updateImageTransfer(entry.transfer!, 'cancelled');
      }));
      if (metadataKey === imageOperationKey()) restoreImageOperations();
      startImageOperationPolling();
      return false;
    }
    for (let index = 0; index < entries.length; index++) applyImageOperation(entries[index], operations[index]);
    saveImageOperationMetadata();
    startImageOperationPolling();
    for (let index = 0; index < entries.length; index++) readImageFile(files[index], entries[index].transfer!, current, entries[index]);
    return true;
  } catch (error) {
    if (!current()) {
      for (const entry of entries) {
        entry.imageReading = false;
        finishOutgoing(entry, 'failed', undefined, '会话已改变，图片批次未开始。');
        updateImageTransfer(entry.transfer!, 'cancelled');
      }
      return false;
    }
    for (const entry of entries) {
      entry.imageReading = false;
      finishOutgoing(entry, 'failed', undefined, errorMessage(error));
      updateImageTransfer(entry.transfer!, 'failed', null, errorMessage(error));
    }
    setFeedback(`图片批次未开始：${errorMessage(error)}`, 'error');
    return false;
  }
}

function readImageFile(file: File, transfer: ImageTransfer, current: () => boolean, entry?: ImageOperationEntry) {
  const failed = (message: string) => {
    updateImageTransfer(transfer, 'failed', null, message);
    if (entry && entry.context === chatContext() && outgoingMessages.has(entry.localId)) {
      entry.imageReading = false;
      entry.uploadRejection = message;
      entry.state = 'failed'; entry.error = message;
      refreshOutgoing(); saveImageOperationMetadata();
    }
    if (current()) setFeedback(message, 'error');
  };
  if (!file.size || file.size > 7 * 1024 * 1024) {
    failed(file.size ? '图片不能超过 7 MiB。' : '不能发送空图片。');
    return;
  }
  const reader = new FileReader();
  updateImageTransfer(transfer, 'reading', 0);
  pendingImageReaders.add(reader);
  reader.onprogress = event => {
    if (pendingImageReaders.has(reader)) updateImageTransfer(transfer, 'reading', event.lengthComputable && event.total > 0 ? Math.floor(event.loaded / event.total * 100) : null);
  };
  reader.onload = () => {
    if (!pendingImageReaders.delete(reader)) return;
    if (entry) entry.imageReading = false;
    if (!current() || typeof reader.result !== 'string') {
      updateImageTransfer(transfer, 'cancelled');
      if (entry && entry.context === chatContext() && outgoingMessages.has(entry.localId)) void imageOperationAction(entry, 'cancel');
      return;
    }
    const payload = { img: reader.result };
    if (entry) {
      if (!outgoingMessages.has(entry.localId) || entry.operation?.state !== 'prepared') { updateImageTransfer(transfer, 'cancelled'); return; }
      entry.imagePayload = payload;
      updateImageTransfer(transfer, 'uploading', 0);
      void activateImageOperation(entry, payload);
    } else void sendImage(payload, transfer);
  };
  reader.onerror = () => { if (pendingImageReaders.delete(reader)) failed('读取图片失败'); };
  reader.onabort = () => {
    if (entry) entry.imageReading = false;
    pendingImageReaders.delete(reader); updateImageTransfer(transfer, 'cancelled');
    if (entry && entry.context === chatContext() && outgoingMessages.has(entry.localId)) void imageOperationAction(entry, 'cancel');
  };
  try { reader.readAsDataURL(file); }
  catch (_) { pendingImageReaders.delete(reader); failed('读取图片失败'); }
}

async function loadImageEmotes() {
  if (!state.me || !hasPermission('chat.use') || imageEmoteBusy) return;
  const context = chatContext();
  const request = ++imageEmoteRequest;
  imageEmoteLoading = true;
  imageEmoteError = '';
  try {
    const data = await api('/api/image-emotes');
    if (request !== imageEmoteRequest || context !== chatContext()) return;
    if (!isRecord(data) || !Array.isArray(data.groups) || !Array.isArray(data.images) || typeof data.version !== 'number') throw new Error('素材库响应无效');
    if (data.version >= imageEmoteCatalog.version) imageEmoteCatalog = data as ImageEmoteCatalog;
  } catch (error) {
    if (request === imageEmoteRequest && context === chatContext()) imageEmoteError = errorMessage(error);
  } finally {
    if (request === imageEmoteRequest && context === chatContext()) {
      imageEmoteLoading = false;
      refreshImageEmoteViews();
    }
  }
}

function refreshImageEmoteViews() {
  const manager = document.querySelector<HTMLElement>('#imageEmoteManager');
  if (manager) renderImageEmoteManager(manager);
  const picker = document.querySelector<HTMLElement>('#picker');
  if (picker && !picker.hidden && picker.dataset.inventoryType === 'custom') renderPicker(picker);
}

async function mutateImageEmotes(changes: Record<string, unknown>) {
  const data = await api('/api/image-emotes', jsonBody({ ...changes, version: imageEmoteCatalog.version }));
  if (!isRecord(data) || !Array.isArray(data.groups) || !Array.isArray(data.images) || typeof data.version !== 'number') throw new Error('素材库响应无效');
  return data as ImageEmoteCatalog;
}

async function editImageEmotes(changes: Record<string, unknown>) {
  if (imageEmoteBusy) return;
  const context = chatContext();
  imageEmoteBusy = true;
  imageEmoteLoading = false;
  imageEmoteRequest++;
  document.querySelector<HTMLElement>('#imageEmoteManager')?.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input,button,select').forEach(node => node.disabled = true);
  try {
    const catalog = await mutateImageEmotes(changes);
    if (context !== chatContext()) return;
    if (catalog.version >= imageEmoteCatalog.version) imageEmoteCatalog = catalog;
    imageEmoteError = '';
    setFeedback('素材库已更新', 'ok');
  } catch (error) {
    if (context === chatContext()) { imageEmoteError = errorMessage(error); setFeedback(imageEmoteError, 'error'); }
  } finally { imageEmoteBusy = false; if (context === chatContext()) refreshImageEmoteViews(); }
}

function imageGroupSelect(value: string, includeAll = false) {
  const select = create('select');
  select.setAttribute('aria-label', '图片分组');
  if (includeAll) { const option = create('option', '', '全部分组'); option.value = ''; select.append(option); }
  for (const group of imageEmoteCatalog.groups) {
    const option = create('option', '', group.name); option.value = group.id; select.append(option);
  }
  select.value = value;
  return select;
}

function renderImageEmotesView() {
  const container = create('div', 'image-emote-manager');
  container.id = 'imageEmoteManager';
  renderImageEmoteManager(container);
  return container;
}

function renderImageEmoteManager(container: HTMLElement) {
  clear(container);
  container.classList.add('emote-layout');
  container.dataset.mobileDetail = String(imageEmoteMobileDetail);
  const tools = panel('图片表情分组', 'emote-groups');
  const groupForm = create('form', 'image-emote-tools');
  const newName = create('input'); newName.placeholder = '新分组名称'; newName.maxLength = 80; newName.required = true;
  newName.setAttribute('aria-label', '新分组名称');
  const add = create('button', 'primary-btn', '新建分组'); add.type = 'submit';
  const refresh = create('button', 'ghost-btn', '刷新'); refresh.type = 'button';
  refresh.addEventListener('click', () => { if (!imageEmoteBusy) void loadImageEmotes(); });
  groupForm.append(newName, add, refresh);
  groupForm.addEventListener('submit', event => { event.preventDefault(); void editImageEmotes({ action: 'createGroup', name: newName.value }); });
  tools.append(groupForm);
  for (const group of imageEmoteCatalog.groups) {
    const button = create('button', `list-item${group.id === imageEmoteGroup ? ' is-active' : ''}`, `${group.name} · ${imageEmoteCatalog.images.filter(item => item.groupId === group.id).length}`);
    button.addEventListener('click', () => { imageEmoteGroup = group.id; imageEmoteMobileDetail = true; renderImageEmoteManager(container); }); tools.append(button);
  }
  if (imageEmoteError) tools.append(create('p', 'warn-text', imageEmoteError));
  if (imageEmoteLoading) tools.append(create('p', 'muted', '加载素材库…'));
  container.append(tools);
  if (!imageEmoteCatalog.groups.length) {
    container.append(create('p', 'empty', '先创建分组，再上传图片表情。管理员维护的素材可供聊天用户使用。'));
    return;
  }
  if (!imageEmoteCatalog.groups.some(group => group.id === imageEmoteGroup)) imageEmoteGroup = imageEmoteCatalog.groups[0].id;
  const activeGroup = imageEmoteCatalog.groups.find(group => group.id === imageEmoteGroup)!;
  const section = panel('分组内容');
  const back = create('button', 'btn mobile-only', '返回分组'); back.addEventListener('click', () => { imageEmoteMobileDetail = false; renderImageEmoteManager(container); }); section.prepend(back);
  const controls = create('form', 'image-emote-tools');
  const groups = imageGroupSelect(imageEmoteGroup);
  groups.addEventListener('change', () => { imageEmoteGroup = groups.value; renderImageEmoteManager(container); });
  const rename = create('input'); rename.value = activeGroup.name; rename.maxLength = 80; rename.required = true;
  rename.setAttribute('aria-label', '分组名称');
  const saveGroup = create('button', 'ghost-btn', '保存分组名称'); saveGroup.type = 'submit';
  const deleteGroup = create('button', 'danger-btn', '删除空分组'); deleteGroup.type = 'button';
  deleteGroup.disabled = imageEmoteCatalog.images.some(item => item.groupId === imageEmoteGroup);
  deleteGroup.title = deleteGroup.disabled ? '分组内仍有图片，移除所有图片后才能删除' : '删除空分组';
  deleteGroup.addEventListener('click', async () => { if (await confirmDialog(`删除分组「${activeGroup.name}」？`)) void editImageEmotes({ action: 'deleteGroup', id: activeGroup.id }); });
  controls.append(groups, rename, saveGroup, deleteGroup);
  controls.addEventListener('submit', event => { event.preventDefault(); void editImageEmotes({ action: 'renameGroup', id: activeGroup.id, name: rename.value }); });
  const upload = create('input'); upload.type = 'file'; upload.multiple = true; upload.accept = 'image/png,image/jpeg,image/gif,image/webp';
  upload.setAttribute('aria-label', '上传图片表情');
  upload.addEventListener('change', () => { void uploadImageEmotes(Array.from(upload.files || []), activeGroup.id); });
  section.append(controls, create('p', 'muted', '支持 PNG、JPEG、GIF、WebP，每张最多 7 MiB。相同图片共用原文件，动画保留。'));
  const grid = create('div', 'image-emote-grid');
  const uploadCell = create('label', 'dropzone emote-upload', '＋ 拖入或选择图片'); uploadCell.append(upload); upload.multiple = true;
  uploadCell.addEventListener('dragover', event => { event.preventDefault(); event.stopPropagation(); });
  uploadCell.addEventListener('drop', event => { event.preventDefault(); event.stopPropagation(); void uploadImageEmotes(Array.from(event.dataTransfer?.files || []), activeGroup.id); });
  grid.append(uploadCell);
  for (const item of imageEmoteCatalog.images.filter(item => item.groupId === imageEmoteGroup)) {
    const form = create('article', 'image-emote-card');
    const preview = create('button', 'image-emote-preview'); preview.type = 'button'; preview.title = '查看图片';
    const img = create('img'); img.src = emoteFileUrl(item.id); img.alt = item.name; img.loading = 'lazy'; preview.append(img);
    preview.addEventListener('click', () => openLightbox(emoteFileUrl(item.id)));
    const title = create('input'); title.value = item.name; title.required = true; title.maxLength = 80; title.setAttribute('aria-label', '图片名称');
    const destination = imageGroupSelect(item.groupId);
    const save = create('button', 'ghost-btn', '编辑名称与分组'); save.type = 'button';
    const remove = create('button', 'danger-btn', '删除图片'); remove.type = 'button';
    remove.addEventListener('click', async () => { if (await confirmDialog(`从素材库删除「${item.name}」？已发送消息不受影响。`)) void editImageEmotes({ action: 'deleteImage', id: item.id }); });
    form.append(preview, create('strong', '', item.name), create('small', 'muted', `${item.width} × ${item.height} · ${Math.ceil(item.bytes / 1024)} KiB`), save, remove);
    save.addEventListener('click', () => {
      const fields = create('form', 'stack-form'); const label = create('label', '', '图片名称'); label.append(title);
      const groupLabel = create('label', '', '分组'); groupLabel.append(destination); fields.append(label, groupLabel);
      openDialog('编辑图片表情', fields, async () => { await editImageEmotes({ action: 'updateImage', id: item.id, groupId: destination.value, name: title.value }); });
    });
    grid.append(form);
  }
  if (!grid.childElementCount) grid.append(create('p', 'empty', '此分组暂无图片，请选择文件上传。'));
  section.append(grid);
  container.append(section);
  if (imageEmoteBusy) container.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input,button,select').forEach(node => node.disabled = true);
}

async function uploadImageEmotes(files: File[], groupId: string) {
  if (imageEmoteBusy || !files.length) return;
  const context = chatContext();
  imageEmoteBusy = true; imageEmoteLoading = false; imageEmoteRequest++;
  refreshImageEmoteViews();
  let count = 0;
  try {
    for (const file of files) {
      if (context !== chatContext() || state.view !== 'emotes') break;
      if (!file.size || file.size > 7 * 1024 * 1024) throw new Error(`${file.name}：图片必须小于 7 MiB 且不能为空`);
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('无法读取图片'));
        reader.onerror = () => reject(new Error('无法读取图片')); reader.onabort = () => reject(new Error('图片读取已取消'));
        reader.readAsDataURL(file);
      });
      if (context !== chatContext() || state.view !== 'emotes') break;
      setFeedback(`正在保存 ${count + 1}/${files.length}：${file.name}`, 'muted');
      const catalog = await mutateImageEmotes({ action: 'addImage', groupId, name: file.name.slice(0, 80), data });
      if (context !== chatContext()) return;
      if (catalog.version >= imageEmoteCatalog.version) imageEmoteCatalog = catalog;
      count++;
    }
    if (context === chatContext()) { imageEmoteError = ''; setFeedback(`已保存 ${count} 张图片表情`, 'ok'); }
  } catch (error) {
    if (context === chatContext()) { imageEmoteError = `已保存 ${count} 张；${errorMessage(error)}`; setFeedback(imageEmoteError, 'error'); }
  } finally { imageEmoteBusy = false; if (context === chatContext()) refreshImageEmoteViews(); }
}

function renderCustomImagePicker(container: HTMLElement) {
  const tools = create('div', 'custom-emote-tools');
  const chosenGroup = imageEmoteCatalog.groups.some(group => group.id === customImageEmoteGroup) ? customImageEmoteGroup : '';
  const group = imageGroupSelect(chosenGroup, true);
  const search = create('input'); search.type = 'search'; search.placeholder = '搜索图片表情'; search.setAttribute('aria-label', '搜索图片表情');
  const grid = create('div', 'picker-grid');
  const fill = () => {
    clear(grid);
    const query = search.value.trim().toLocaleLowerCase();
    for (const item of imageEmoteCatalog.images.filter(item => (!group.value || item.groupId === group.value) && item.name.toLocaleLowerCase().includes(query))) {
      const button = create('button'); button.type = 'button'; button.title = `发送 ${item.name}`;
      const image = create('img'); image.src = emoteFileUrl(item.id); image.alt = item.name; image.loading = 'lazy';
      button.append(image, create('span', '', item.name));
      button.addEventListener('click', () => { if (canSendImages()) void sendImage({ emoteId: item.id }); });
      grid.append(button);
    }
    if (!grid.childElementCount) grid.append(create('p', 'empty small', imageEmoteLoading ? '加载中…' : imageEmoteError || '暂无匹配的图片表情'));
  };
  group.addEventListener('change', () => { customImageEmoteGroup = group.value; fill(); });
  search.addEventListener('input', fill);
  tools.append(group, search); container.append(tools, grid); fill();
}

function usesTouchInput(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

function focusComposerAfterPickerSelection(input: HTMLTextAreaElement) {
  if (usesTouchInput()) input.blur();
  else input.focus();
}

function renderPicker(container: HTMLElement) {
  restoreChatInventory();
  clear(container);
  const tabs = create('div', 'picker-tabs');
  const emoticons = create('button', '', '表情');
  const stickers = create('button', '', '贴纸');
  const effects = create('button', '', '效果'); effects.type = 'button';
  const custom = create('button', '', '自定义'); custom.type = 'button';
  const grid = create('div', 'picker-grid');
  const customPanel = create('div', 'custom-emote-picker');
  const status = create('div', 'notice inventory-status'); status.setAttribute('role', 'status');
  function fill(type: 'emoticons' | 'stickers' | 'effects' | 'custom') {
    container.dataset.inventoryType = type;
    status.hidden = type === 'custom' || !inventoryFailedCategories.has(type);
    const hasSaved = type !== 'custom' && state[type].length > 0;
    status.textContent = hasSaved ? '此类 Steam 素材暂时刷新失败，已保留缓存，稍后自动重试。' : '此类 Steam 素材暂时加载失败，稍后自动重试。';
    grid.hidden = type === 'custom'; customPanel.hidden = type !== 'custom';
    for (const [button, selected] of [[emoticons, type === 'emoticons'], [stickers, type === 'stickers'], [effects, type === 'effects'], [custom, type === 'custom']] as const) button.setAttribute('aria-pressed', String(selected));
    if (type !== 'emoticons' && !grantAtLeast('full')) {
      grid.hidden = false; customPanel.hidden = true; clear(grid); grid.append(create('p', 'notice', '图片、贴纸和效果需要「完整」授权。')); return;
    }
    if (type === 'custom') { clear(customPanel); renderCustomImagePicker(customPanel); return; }
    clear(grid);
    const source = type === 'emoticons' ? state.emoticons : type === 'effects' ? state.effects : state.stickers;
    if (!source.length && type !== 'emoticons') {
      grid.append(create('div', 'empty small', inventoryFailedCategories.has(type) ? '尚未加载成功，请稍后重试' : '暂无素材'));
      return;
    }
    for (const item of source) {
      const rawName = String(item.name || '');
      const name = type === 'emoticons' ? normalizeEmoticonName(rawName) : rawName;
      if (!name || (type !== 'emoticons' && /[\[\]"\\\x00-\x1f]/.test(name))) continue;
      const title = typeof item.title === 'string' && item.title ? item.title : name;
      const button = create('button');
      button.type = 'button';
      const image = document.createElement('img');
      image.src = type === 'emoticons'
        ? emoticonImageUrl(name)
        : httpUrl(item.imageUrl) ? proxiedImageUrl(httpUrl(item.imageUrl)) : `/proxy/sticker/${encodeURIComponent(name)}`;
      image.alt = title;
      image.loading = 'lazy';
      button.append(image, create('span', '', title));
      button.addEventListener('click', () => {
        const input = document.querySelector<HTMLTextAreaElement>('#messageInput');
        if (!input) return;
        // Steam accepts a sticker command here; BBCode is the server's rendered reply.
        if (type === 'effects') {
          if (!canSendImages()) return;
          void sendText(`/roomeffect ${name}`, `聊天效果：${title}`);
        } else if (type === 'stickers') {
          if (!canSendImages()) return;
          void sendText(`/sticker ${name}`, `[sticker type="${name}" limit="0"][/sticker]`);
        } else {
          input.value += `:${name}:`;
          resizeComposerInput(input);
        }
        focusComposerAfterPickerSelection(input);
      });
      grid.append(button);
    }
    if (type === 'emoticons') for (const emoji of ['😀', '😊', '😂', '🥰', '😎', '🥲', '🤔', '😭', '👍', '👋', '🎉', '❤️']) {
      const button = create('button', 'unicode-emote', emoji); button.type = 'button'; button.title = emoji; button.setAttribute('aria-label', emoji);
      button.addEventListener('click', () => { const input = document.querySelector<HTMLTextAreaElement>('#messageInput'); if (input) { input.value += emoji; resizeComposerInput(input); focusComposerAfterPickerSelection(input); } }); grid.append(button);
    }
  }
  emoticons.type = 'button';
  stickers.type = 'button';
  emoticons.addEventListener('click', () => fill('emoticons'));
  stickers.addEventListener('click', () => fill('stickers'));
  custom.addEventListener('click', () => fill('custom'));
  effects.addEventListener('click', () => fill('effects'));
  tabs.append(emoticons, stickers, effects, custom);
  container.append(tabs, status, grid, customPanel);
  fill(container.dataset.inventoryType === 'effects' ? 'effects' : container.dataset.inventoryType === 'custom' ? 'custom' : container.dataset.inventoryType === 'stickers' ? 'stickers' : 'emoticons');
}

let durableSyncCursor = '';
let durableSyncSeed: Record<string, unknown> | null = null;
let durableSyncTask: Promise<void> | null = null;
let durableSyncAbort: AbortController | null = null;
let durableSyncQueued = false;
let durableSyncGeneration = 0;
let durableSyncLastPoll = 0;
let wsHeartbeat: ReturnType<typeof setInterval> | null = null;
let statusPollGeneration = 0;
let statusPollAbort: AbortController | null = null;
let resumeSetup = false;
let durableHintTimer: ReturnType<typeof setTimeout> | null = null;
let wsProbe: (() => void) | null = null;
let wsConnectedAt = 0;
const networkDeadlineMs = 30000;
const heartbeatDeadlineMs = 45000;

function scheduleDurableSync() {
  if (durableHintTimer) return;
  durableHintTimer = setTimeout(() => { durableHintTimer = null; requestDurableSync(); }, 250);
}

function resetDurableSync() {
  if (durableHintTimer) clearTimeout(durableHintTimer);
  durableHintTimer = null;
  durableSyncGeneration++;
  durableSyncAbort?.abort();
  durableSyncAbort = null;
  durableSyncTask = null;
  durableSyncCursor = '';
  durableSyncSeed = null;
  durableSyncQueued = false;
  durableSyncLastPoll = 0;
}

function sortHistoryItems(items: MessageItem[]) {
  return uniqueMessages(items).sort((left, right) => {
    const difference = Date.parse(left.sentAt || left.date || '') - Date.parse(right.sentAt || right.date || '');
    return (Number.isFinite(difference) ? difference : 0) || Number(left.ordinal || 0) - Number(right.ordinal || 0);
  });
}

function applyDurableMessages(items: MessageItem[]) {
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  const accepted = items.filter(item => item.id && item.eventId && item.steamAccountId === account);
  let outgoingEvidenceChanged = false;
  for (const item of accepted) {
    if (reconcileOutgoingText(item) && item.id === state.activeId) outgoingEvidenceChanged = true;
  }
  for (const item of accepted) { updateRecentConversation(item, false); updateCachedMessage(item); }
  if (accepted.length) { updateChatLists(); scheduleChatCache(); }
  const current = accepted.filter(item => item.id === state.activeId);
  if (!current.length) return;
  historyLive = sortHistoryItems([...historyLive, ...current]).slice(-500);
  if (historyDetached) { updateHistoryControls(); return; }
  const before = new Set(historyItems.map(item => item.eventId));
  if (!current.some(item => !before.has(item.eventId))) {
    if (outgoingEvidenceChanged) refreshOutgoing();
    return;
  }
  const messages = document.querySelector<HTMLElement>('#messages');
  const top = messages?.scrollTop || 0;
  const following = historyScroll?.following() ?? Boolean(messages && messages.scrollHeight - top - messages.clientHeight < 48);
  historyItems = sortHistoryItems([...historyItems, ...current]);
  renderHistory(historyItems);
  if (messages && !following) { messages.scrollTop = top; watchHistoryLayout(messages, false); }
}

async function refreshDurableBaseline(context: string, signal: AbortSignal) {
  const conversationsRequest = loadConversations(false, signal);
  const refreshHistory = state.activeId && Boolean(document.querySelector('#chatLayout')) && !historyBrowsingRequest && !isCommunityGroup();
  const history = refreshHistory && (!historyDetached || historyCacheRebase)
    ? loadHistory(historyDetached ? 'date' : 'latest', historyDetached ? historyAt : '',
      { signal, preserve: !historyDetached, cacheRefresh: historyFromCache }) : Promise.resolve(true);
  const [conversations, messages] = await Promise.all([conversationsRequest, history]);
  return Boolean(conversations && messages && !signal.aborted && context === chatContext());
}

function invalidateHistoryBoundaries() {
  // A reset durable cursor can mean a new storage generation or a missing replay
  // window. Realtime tail overlap cannot prove continuity with cached old pages.
  historyRequest++;
  historyBusy = historyBrowsingRequest = false;
  historyCacheRebase = true;
  historyBefore = historyAfter = '';
  for (const cached of threadCache.values()) {
    cached.rebase = true;
    cached.before = cached.after = '';
  }
  updateHistoryControls();
  scheduleChatCache();
}

function requestDurableSync() {
  const account = state.steam.activeAccount?.steamId || state.steam.steamId;
  if (!state.me || !steamAccessAllowed() || !account) return;
  durableSyncQueued = true;
  if (durableSyncTask) return;
  const context = chatContext(), generation = durableSyncGeneration;
  const current = () => context === chatContext() && generation === durableSyncGeneration && Boolean(state.me) && steamAccessAllowed();
  const task = (async () => {
    let rebased = false;
    while (durableSyncQueued && current()) {
      durableSyncQueued = false;
      let more = true;
      while (more && current()) {
        const initializing = !durableSyncCursor;
        const params = new URLSearchParams({ steamAccountId: account, limit: initializing ? '1' : '100' });
        if (initializing) params.set('mode', 'history');
        else params.set('cursor', durableSyncCursor);
        const controller = new AbortController();
        durableSyncAbort = controller;
        const deadline = setTimeout(() => controller.abort(), networkDeadlineMs);
        try {
          const page = initializing && durableSyncSeed ? durableSyncSeed : await api(`/api/messages/sync?${params}`, { signal: controller.signal });
          if (!current() || controller.signal.aborted) return;
          if (!isRecord(page) || page.steamAccountId !== account || !Array.isArray(page.items) || typeof page.hasMore !== 'boolean') {
            throw new Error('Invalid durable message sync response');
          }
          const cursor = initializing ? page.liveCursor : page.nextCursor;
          if (typeof cursor !== 'string' || !cursor || (!initializing && page.hasMore && cursor === durableSyncCursor)) {
            throw new Error('Invalid durable message sync cursor');
          }
          if (initializing) {
            // Retain the first snapshot while baseline reads retry; a later seed
            // would skip arrivals committed between the two snapshots.
            durableSyncSeed = page;
            if (!await refreshDurableBaseline(context, controller.signal)) throw new Error('Message sync baseline unavailable');
          }
          if (!current() || controller.signal.aborted) return;
          applyDurableMessages(asMessages(page.items));
          durableSyncCursor = cursor;
          durableSyncSeed = null;
          durableSyncLastPoll = Date.now();
          more = initializing || page.hasMore;
        } catch (error) {
          if (current() && isRecord(error) && error.status === 409 && !rebased) {
            invalidateHistoryBoundaries();
            durableSyncCursor = ''; durableSyncSeed = null; rebased = true; continue;
          }
          throw error;
        } finally {
          clearTimeout(deadline);
          if (durableSyncAbort === controller) durableSyncAbort = null;
        }
      }
    }
  })();
  durableSyncTask = task;
  void task.catch(() => {
    // Keep the last committed cursor. A later hint, wake event or poll retries from it.
  }).finally(() => {
    if (durableSyncTask !== task) return;
    durableSyncTask = null;
    if (durableSyncQueued && current()) requestDurableSync();
  });
}

function recoverRealtimeConnection(force = false) {
  if (!state.me || !steamAccessAllowed()) return;
  const ws = state.ws;
  if (force || (ws && (ws.readyState > WebSocket.OPEN || (ws.readyState === WebSocket.CONNECTING && Date.now() - wsConnectedAt > heartbeatDeadlineMs)))) {
    stopWebSocket();
  }
  ensureWebSocket();
  wsProbe?.();
  startStatusPolling();
  requestDurableSync();
}

function setupRealtimeResume() {
  if (resumeSetup) return;
  resumeSetup = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') recoverRealtimeConnection();
    else { rememberThread(); scheduleChatCache(); }
  });
  window.addEventListener('online', () => recoverRealtimeConnection());
  window.addEventListener('pageshow', event => { if (event.persisted) recoverRealtimeConnection(); });
}

function ensureWebSocket() {
  if (!state.me || !steamAccessAllowed() || state.ws || state.reconnectTimer) return;
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}${state.wsPath}`);
  state.ws = ws;
  wsConnectedAt = Date.now();
  const context = chatContext();
  let pingSentAt = 0;
  ws.addEventListener('open', () => {
    if (state.ws !== ws || context !== chatContext()) return;
    requestDurableSync();
    if (wsHeartbeat) clearInterval(wsHeartbeat);
    wsProbe = () => {
      if (state.ws !== ws || context !== chatContext()) return;
      if (pingSentAt && Date.now() - pingSentAt >= heartbeatDeadlineMs) { recoverRealtimeConnection(true); return; }
      if (!pingSentAt && ws.readyState === WebSocket.OPEN) {
        pingSentAt = Date.now();
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    };
    wsHeartbeat = setInterval(() => wsProbe?.(), 5000);
  });
  ws.addEventListener('message', (event) => {
    if (state.ws !== ws || context !== chatContext()) return;
    let payload: WsPayload;
    try {
      const parsed: unknown = JSON.parse(String(event.data));
      payload = isRecord(parsed) ? parsed : {};
    } catch {
      return;
    }
    if (payload.type === 'pong') { pingSentAt = 0; return; }
    if (payload.type === 'text_send_operation' && isRecord(payload.operation)) {
      const op = payload.operation;
      const entry = [...outgoingMessages.values()].find(item => item.textOperation?.id === op.id);
      if (entry) applyTextOperation(entry, op);
      return;
    }
    if (payload.type === 'send_operation' && isRecord(payload.operation)) {
      const op = payload.operation;
      const entry = [...outgoingMessages.values()].find(item => (item as ImageOperationEntry).operation?.id === op.id);
      if (entry) applyImageOperation(entry as ImageOperationEntry, op);
      return;
    }
    if (payload.type === 'sync_available') {
      if (payload.steamAccountId === (state.steam.activeAccount?.steamId || state.steam.steamId)) scheduleDurableSync();
      return;
    }
    if (payload.type === 'storage_status') {
      healthRequest += 1;
      storageHealth = isRecord(payload.status) ? payload.status : payload;
      updateStorageHealth();
      return;
    }
    if (payload.type === 'message' || payload.type === 'image') {
      const item: MessageItem = {
        ...payload,
        id: String(payload.id || ''),
        name: typeof payload.name === 'string' ? payload.name : undefined,
        message: typeof payload.message === 'string' ? payload.message : undefined,
        ordinal: typeof payload.ordinal === 'string' || typeof payload.ordinal === 'number' ? payload.ordinal : 0,
        echo: Boolean(payload.echo),
        date: typeof payload.date === 'string' ? payload.date : undefined,
        sentAt: typeof payload.sentAt === 'string' ? payload.sentAt : undefined
      };
      receiveHistoryMessage(item);
    }
  });
  ws.addEventListener('close', () => {
    if (state.ws !== ws) return;
    if (wsHeartbeat) clearInterval(wsHeartbeat);
    wsHeartbeat = null;
    wsProbe = null;
    state.ws = null;
    if (state.me) {
      state.reconnectTimer = setTimeout(() => {
        state.reconnectTimer = null;
        ensureWebSocket();
      }, 1500);
    }
  });
}

function stopWebSocket() {
  wsProbe = null;
  if (wsHeartbeat) clearInterval(wsHeartbeat);
  wsHeartbeat = null;
  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  const ws = state.ws;
  state.ws = null;
  ws?.close();
}

function startStatusPolling() {
  if (state.statusTimer || !state.me) return;
  const generation = ++statusPollGeneration;
  let lastStatus = 0;
  let lastHealth = 0;
  let polling = false;
  state.statusTimer = setInterval(async () => {
    const now = Date.now();
    if (state.steam.status === 'waiting_qr') syncSteamLoginUi();
    const visible = document.visibilityState === 'visible';
    const connected = state.ws?.readyState === WebSocket.OPEN;
    if (now - durableSyncLastPoll >= (visible ? (connected ? 60000 : 15000) : 120000)) requestDurableSync();
    const statusInterval = visible ? (state.steam.status === 'waiting_qr' ? 5000 : connected && steamOnline() ? 30000 : 10000) : 120000;
    if (polling || now - lastStatus < statusInterval) return;
    lastStatus = now;
    polling = true;
    const context = chatContext();
    const loginRevision = steamLoginRevision;
    const controller = new AbortController();
    statusPollAbort = controller;
    const deadline = setTimeout(() => controller.abort(), networkDeadlineMs);
    try {
      const statusRequest = api('/api/steam/status', { signal: controller.signal });
      let healthRequest: Promise<void> = Promise.resolve();
      if (visible && now - lastHealth >= 60000) {
        lastHealth = now;
        healthRequest = loadStorageHealth(controller.signal);
      }
      const [status] = await Promise.all([statusRequest, healthRequest]);
      if (context !== chatContext() || !state.me || generation !== statusPollGeneration) return;
      if (steamLoginRequest !== null || loginRevision !== steamLoginRevision) return;
      const previousSignature = steamStatusSignature();
      const wasOnline = steamOnline();
      updateSteamStatus(status as SteamStatus);
      if (controller.signal.aborted || context !== chatContext() || !state.me || generation !== statusPollGeneration) return;
      if (state.view === 'chat') void loadReactionSnapshots();
      ensureWebSocket();
      if (steamOnline() !== wasOnline || steamStatusSignature() !== previousSignature) void refreshChatData();
    } catch (_) {
      // Authentication errors are handled by api().
    } finally {
      controller.abort();
      clearTimeout(deadline);
      if (statusPollAbort === controller) statusPollAbort = null;
      polling = false;
    }
  }, 5000);
}

function stopStatusPolling() {
  statusPollGeneration++;
  statusPollAbort?.abort();
  statusPollAbort = null;
  if (state.statusTimer) clearInterval(state.statusTimer);
  state.statusTimer = null;
}

async function logoutApp() {
  clearChatCache();
  try { sessionStorage.removeItem(imageOperationKey()); } catch { /* Browser storage may be disabled. */ }
  try { sessionStorage.removeItem(textOperationKey()); } catch { /* Browser storage may be disabled. */ }
  await api('/api/auth/logout', { method: 'POST' }).catch((): null => null);
  stopStatusPolling();
  stopWebSocket();
  state.me = null;
  state.permissions = [];
  renderLogin();
}

async function bootstrap() {
  shellBootstrapDone = false;
  setupRealtimeResume();
  setupAppInstallation();
  const mePayload = await api('/api/auth/me') as MeResponse;
  state.needsSetup = Boolean(mePayload.needsSetup);
  state.me = mePayload.user || null;
  state.permissions = Array.isArray(mePayload.permissions) ? mePayload.permissions : [];
  state.permissionDetails = mePayload.permissionDetails || [];
  applyTextCapabilities(mePayload.config);
  updateSteamStatus(mePayload.steam || defaultSteamStatus);
  if (state.needsSetup) {
    renderSetup();
    return;
  }
  if (!state.me) {
    renderLogin();
    return;
  }
  const config = mePayload.config || await api('/api/config').then(value => {
    applyTextCapabilities(value, true);
    return value;
  }).catch(() => ({ wsPath: '/ws', sendOperations: true }));
  if (isRecord(config) && typeof config.wsPath === 'string') state.wsPath = config.wsPath;
  state.sendOperations = isRecord(config) && config.sendOperations === true;
  state.imageOperationUpload = isRecord(config) && config.imageOperationUpload === true;
  state.imageUploadRecovery = isRecord(config) && config.imageUploadRecovery === true;
  state.imageBatchEpoch = isRecord(config) && typeof config.imageBatchEpoch === 'string' ? config.imageBatchEpoch : '';
  renderShell();
  const cacheRestore = restoreChatCache();
  if (grantAtLeast('full')) restoreImageOperations();
  restoreTextOperations();
  await cacheRestore;
  shellBootstrapDone = true;
}

let lightboxOpener: HTMLElement | null = null;
let lightboxFocusDispose: (() => void) | null = null;
function openLightbox(src: string) {
  const box = document.querySelector<HTMLElement>('#lightbox');
  const image = document.querySelector<HTMLImageElement>('#lightboxImage');
  if (!box || !image) return;
  lightboxOpener = document.activeElement as HTMLElement | null;
  image.src = src;
  image.alt = '聊天图片';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', '查看图片');
  box.hidden = false;
  lightboxFocusDispose?.(); lightboxFocusDispose = trapDialogFocus(box, closeLightbox);
}

function closeLightbox() {
  const box = document.querySelector<HTMLElement>('#lightbox');
  const image = document.querySelector<HTMLImageElement>('#lightboxImage');
  if (box) box.hidden = true;
  if (image) image.src = '';
  lightboxFocusDispose?.(); lightboxFocusDispose = null;
  lightboxOpener?.focus();
}
document.querySelector('#lightboxClose')?.addEventListener('click', closeLightbox);
document.querySelector('#lightbox')?.addEventListener('click', event => { if (event.target === event.currentTarget) closeLightbox(); });

document.addEventListener('dragover', (event) => {
  if (!canSendImages() || !event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  const overlay = document.querySelector<HTMLElement>('.drop-overlay');
  if (overlay) { overlay.hidden = false; overlay.textContent = `释放发送图片 · 发送给 ${state.activeName || state.activeId}`; }
});

document.addEventListener('dragleave', event => { if (!event.relatedTarget) { const overlay = document.querySelector<HTMLElement>('.drop-overlay'); if (overlay) overlay.hidden = true; } });

document.addEventListener('drop', (event) => {
  const overlay = document.querySelector<HTMLElement>('.drop-overlay'); if (overlay) overlay.hidden = true;
  if (!canSendImages()) return;
  const files = event.dataTransfer?.files || null;
  if (files && files.length) {
    event.preventDefault();
    sendFiles(files);
  }
});

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && state.me) { event.preventDefault(); openPalette(); return; }
  if (state.view !== 'chat' || !state.friendDetailsOpen) return;
  if (event.key === 'Escape') {
    setFriendDetailsOpen(false);
  }
  if (event.key === 'Tab' && typeof matchMedia === 'function' && matchMedia('(max-width: 1100px)').matches) {
    const controls = document.querySelector<HTMLElement>('#friendDetails')?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]');
    if (!controls?.length) return;
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
});

bootstrap().catch((error) => {
  // A network outage is not a logout. Keep the disk snapshot for the next authenticated opening.
  const retry = create('button', 'primary-btn', '重试'); retry.addEventListener('click', () => { void bootstrap().catch(error => setFeedback(errorMessage(error), 'error')); });
  authPage('启动失败', errorMessage(error), retry, false);
});
