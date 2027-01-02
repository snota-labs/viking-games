import { Capacitor } from '@capacitor/core';

export const FEEDBACK_CATEGORIES = [
  'bug',
  'difficulty',
  'controls',
  'visuals',
  'idea',
  'other',
] as const;

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export interface FeedbackPayload {
  category: FeedbackCategory;
  message: string;
  context: Record<string, string | number | boolean | null>;
  screenshot_png_b64: string;
}

export const MAX_MESSAGE_CHARS = 300;
export const MAX_CONTEXT_BYTES = 4096;
export const MAX_DECODED_PNG_BYTES = 490 * 1024; // Buffer below collector's 500 KB limit
export const MAX_PNG_B64_CHARS = 700_000;
export const MAX_BODY_BYTES = 750 * 1024;
export const FEEDBACK_QUEUE_STORAGE_KEY = 'viking_games_feedback_queue_v1';
export const MAX_QUEUED_FEEDBACK = 20;
const MAX_QUEUE_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const SUBMIT_TIMEOUT_MS = 25_000;
export const FLUSH_TIMEOUT_MS = 60_000;
export const FEEDBACK_RETRY_BACKOFF_MS = [
  15_000,
  30_000,
  60_000,
  120_000,
  300_000,
] as const;

export interface QueuedFeedbackEntry {
  id?: string;
  payload: FeedbackPayload;
  queuedAt: number;
}

export interface FeedbackStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type FeedbackSubmitOutcome =
  | { outcome: 'sent'; status: number }
  | { outcome: 'queued'; status: number }
  | { outcome: 'error'; status: number };

const WEB_FEEDBACK_ENDPOINT = '/viking-games/api/feedback';
const NATIVE_FEEDBACK_ENDPOINT = 'https://snotalabs.com/viking-games/api/feedback';
const DOWNSCALE_TARGETS: ReadonlyArray<{ maxDim: number; preferredMaxBytes: number }> = [
  { maxDim: 640, preferredMaxBytes: 180 * 1024 },
  { maxDim: 480, preferredMaxBytes: 280 * 1024 },
  { maxDim: 384, preferredMaxBytes: MAX_DECODED_PNG_BYTES },
  { maxDim: 320, preferredMaxBytes: MAX_DECODED_PNG_BYTES },
];

let flushInFlight: Promise<number> | null = null;
let nextQueueEntrySeq = 0;

function createQueueEntryId(nowMs: number): string {
  nextQueueEntrySeq += 1;
  return `${nowMs}_${nextQueueEntrySeq}`;
}

export function getFeedbackEndpoint(): string {
  try {
    if (Capacitor.isNativePlatform()) {
      return NATIVE_FEEDBACK_ENDPOINT;
    }
  } catch {
    // Fallback to relative web path in non-browser/test environments.
  }
  return WEB_FEEDBACK_ENDPOINT;
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function estimateBase64DecodedBytes(b64: string): number {
  if (!b64) return 0;
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function stripPngDataUrlPrefix(input: string): string {
  const trimmed = input.trim();
  const prefix = 'data:image/png;base64,';
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}

export function captureCanvasSnapshot(canvas: HTMLCanvasElement | null): string {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0 || typeof document === 'undefined') {
    return '';
  }

  let fallbackB64 = '';
  let fallbackBytes = Number.POSITIVE_INFINITY;

  for (const { maxDim, preferredMaxBytes } of DOWNSCALE_TARGETS) {
    try {
      const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
      const targetW = Math.max(1, Math.round(canvas.width * scale));
      const targetH = Math.max(1, Math.round(canvas.height * scale));

      const offscreen = document.createElement('canvas');
      offscreen.width = targetW;
      offscreen.height = targetH;
      const octx = offscreen.getContext('2d', { alpha: false });
      if (!octx) return fallbackB64;

      octx.fillStyle = '#2B6CB0';
      octx.fillRect(0, 0, targetW, targetH);
      octx.drawImage(canvas, 0, 0, targetW, targetH);

      const dataUrl = offscreen.toDataURL('image/png');
      const rawB64 = stripPngDataUrlPrefix(dataUrl);
      const decodedBytes = estimateBase64DecodedBytes(rawB64);
      if (
        rawB64.length > 0 &&
        rawB64.length <= MAX_PNG_B64_CHARS &&
        decodedBytes <= MAX_DECODED_PNG_BYTES
      ) {
        if (decodedBytes <= preferredMaxBytes) {
          return rawB64;
        }
        if (decodedBytes < fallbackBytes) {
          fallbackB64 = rawB64;
          fallbackBytes = decodedBytes;
        }
      }
    } catch {
      return fallbackB64;
    }
  }
  return fallbackB64;
}

function sanitizeContext(
  raw: Record<string, unknown>,
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === null || typeof v === 'boolean' || typeof v === 'string') {
      out[k] = typeof v === 'string' ? v.slice(0, 120) : v;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
    }
  }
  if (utf8ByteLength(JSON.stringify(out)) <= MAX_CONTEXT_BYTES) {
    return out;
  }
  // Fallback minimal context guaranteed well below 4 KB
  return {
    screen: typeof out.screen === 'string' ? out.screen : 'unknown',
    gameId: typeof out.gameId === 'string' ? out.gameId : 'none',
    locale: typeof out.locale === 'string' ? out.locale : 'en',
  };
}

export function buildFeedbackPayload(input: {
  category: FeedbackCategory;
  message: string;
  context: Record<string, unknown>;
  screenshotPngB64: string;
}): FeedbackPayload {
  const message = input.message.trim().slice(0, MAX_MESSAGE_CHARS);
  const context = sanitizeContext(input.context);
  let screenshot = stripPngDataUrlPrefix(input.screenshotPngB64);

  if (
    screenshot.length > MAX_PNG_B64_CHARS ||
    estimateBase64DecodedBytes(screenshot) > MAX_DECODED_PNG_BYTES
  ) {
    screenshot = '';
  }

  // Strictly 4 keys matching ops/collector.py ALLOWED_PAYLOAD_KEYS
  const payload: FeedbackPayload = {
    category: input.category,
    message,
    context,
    screenshot_png_b64: screenshot,
  };

  if (utf8ByteLength(JSON.stringify(payload)) > MAX_BODY_BYTES) {
    payload.screenshot_png_b64 = '';
  }
  return payload;
}

export async function submitFeedback(
  payload: FeedbackPayload,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = SUBMIT_TIMEOUT_MS,
): Promise<{ ok: boolean; status: number }> {
  const endpoint = getFeedbackEndpoint();
  const body = JSON.stringify({
    category: payload.category,
    message: payload.message,
    context: payload.context,
    screenshot_png_b64: payload.screenshot_png_b64,
  });

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId =
    controller && timeoutMs > 0
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const init: RequestInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body,
    };
    if (controller) {
      init.signal = controller.signal;
    }
    const resp = await fetchImpl(endpoint, init);
    return { ok: resp.ok, status: resp.status };
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

function resolveStorage(storage?: FeedbackStorageLike | null): FeedbackStorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    // Ignore restricted storage environments.
  }
  return null;
}

function isBrowserOffline(): boolean {
  try {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  } catch {
    return false;
  }
}

function isValidCategory(val: unknown): val is FeedbackCategory {
  return typeof val === 'string' && (FEEDBACK_CATEGORIES as readonly string[]).includes(val);
}

export function readQueuedFeedback(
  storage?: FeedbackStorageLike | null,
  nowMs = Date.now(),
): QueuedFeedbackEntry[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(FEEDBACK_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const valid: QueuedFeedbackEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as { id?: unknown; payload?: unknown; queuedAt?: unknown };
      const queuedAt = typeof rec.queuedAt === 'number' && Number.isFinite(rec.queuedAt) ? rec.queuedAt : nowMs;
      if (nowMs - queuedAt > MAX_QUEUE_AGE_MS) continue;
      if (!rec.payload || typeof rec.payload !== 'object') continue;
      const p = rec.payload as Record<string, unknown>;
      const payload = buildFeedbackPayload({
        category: isValidCategory(p.category) ? p.category : 'other',
        message: typeof p.message === 'string' ? p.message : '',
        context: p.context && typeof p.context === 'object' ? (p.context as Record<string, unknown>) : {},
        screenshotPngB64: typeof p.screenshot_png_b64 === 'string' ? p.screenshot_png_b64 : '',
      });
      const entry: QueuedFeedbackEntry = { payload, queuedAt };
      if (typeof rec.id === 'string' && rec.id.length > 0) {
        entry.id = rec.id;
      }
      valid.push(entry);
    }
    return valid.slice(-MAX_QUEUED_FEEDBACK);
  } catch {
    return [];
  }
}

export function getQueuedFeedbackCount(
  storage?: FeedbackStorageLike | null,
  nowMs = Date.now(),
): number {
  return readQueuedFeedback(storage, nowMs).length;
}

function writeQueuedFeedback(
  entries: QueuedFeedbackEntry[],
  storage?: FeedbackStorageLike | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  if (entries.length === 0) {
    try {
      store.removeItem(FEEDBACK_QUEUE_STORAGE_KEY);
      return true;
    } catch {
      return false;
    }
  }

  const trimmed = entries.slice(-MAX_QUEUED_FEEDBACK);
  try {
    store.setItem(FEEDBACK_QUEUE_STORAGE_KEY, JSON.stringify(trimmed));
    return true;
  } catch {
    // Fallback on storage quota error: strip screenshots from oldest entries first
    // so recent screenshots and all queued feedback text notes are preserved.
    const working = trimmed.map((entry) => ({
      ...(entry.id ? { id: entry.id } : {}),
      queuedAt: entry.queuedAt,
      payload: { ...entry.payload },
    }));
    for (let i = 0; i < working.length; i++) {
      if (!working[i]!.payload.screenshot_png_b64) continue;
      working[i]!.payload.screenshot_png_b64 = '';
      try {
        store.setItem(FEEDBACK_QUEUE_STORAGE_KEY, JSON.stringify(working));
        return true;
      } catch {
        // Keep stripping older screenshots until it fits.
      }
    }
    return false;
  }
}

export function enqueueFeedback(
  payload: FeedbackPayload,
  storage?: FeedbackStorageLike | null,
  nowMs = Date.now(),
): boolean {
  const sanitized = buildFeedbackPayload({
    category: payload.category,
    message: payload.message,
    context: payload.context,
    screenshotPngB64: payload.screenshot_png_b64,
  });
  const current = readQueuedFeedback(storage, nowMs);
  current.push({ id: createQueueEntryId(nowMs), payload: sanitized, queuedAt: nowMs });
  return writeQueuedFeedback(current, storage);
}

export function isRetryableFeedbackStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

/**
 * Attempts to send feedback immediately. If the device is offline, the network request
 * fails (e.g., airplane mode / timeout), or the server returns a transient status
 * (5xx, 408, 429), queues the sanitized payload locally for automatic delivery.
 */
export async function submitFeedbackWithQueue(
  payload: FeedbackPayload,
  opts?: {
    fetchImpl?: typeof fetch;
    storage?: FeedbackStorageLike | null;
    nowMs?: number;
    timeoutMs?: number;
  },
): Promise<FeedbackSubmitOutcome> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const nowMs = opts?.nowMs ?? Date.now();
  const timeoutMs = opts?.timeoutMs ?? SUBMIT_TIMEOUT_MS;

  if (isBrowserOffline()) {
    const saved = enqueueFeedback(payload, opts?.storage, nowMs);
    return saved ? { outcome: 'queued', status: 0 } : { outcome: 'error', status: 0 };
  }

  try {
    const res = await submitFeedback(payload, fetchImpl, timeoutMs);
    if (res.ok) {
      return { outcome: 'sent', status: res.status };
    }
    if (isRetryableFeedbackStatus(res.status)) {
      const saved = enqueueFeedback(payload, opts?.storage, nowMs);
      return saved
        ? { outcome: 'queued', status: res.status }
        : { outcome: 'error', status: res.status };
    }
    return { outcome: 'error', status: res.status };
  } catch {
    const saved = enqueueFeedback(payload, opts?.storage, nowMs);
    return saved ? { outcome: 'queued', status: 0 } : { outcome: 'error', status: 0 };
  }
}

function removeQueuedEntry(
  target: QueuedFeedbackEntry,
  storage?: FeedbackStorageLike | null,
  nowMs = Date.now(),
): void {
  const live = readQueuedFeedback(storage, nowMs);
  if (live.length === 0) return;
  let removeIdx = -1;
  if (target.id) {
    removeIdx = live.findIndex((item) => item.id === target.id);
  }
  if (removeIdx === -1) {
    removeIdx = live.findIndex(
      (item) =>
        item.queuedAt === target.queuedAt &&
        item.payload.category === target.payload.category &&
        item.payload.message === target.payload.message &&
        item.payload.screenshot_png_b64 === target.payload.screenshot_png_b64,
    );
  }
  if (removeIdx === -1) return;
  live.splice(removeIdx, 1);
  writeQueuedFeedback(live, storage);
}

/**
 * Flushes any offline-queued feedback entries in FIFO order when online.
 * Removes each delivered (or permanently rejected) item from storage immediately so
 * mobile app suspension mid-flush never re-sends already-delivered tickets and any
 * items enqueued concurrently during a flush are preserved.
 * Serialized so concurrent `online` / `visibilitychange` triggers never duplicate submissions.
 */
export function flushFeedbackQueue(opts?: {
  fetchImpl?: typeof fetch;
  storage?: FeedbackStorageLike | null;
  nowMs?: number;
  timeoutMs?: number;
  onProgress?: () => void;
}): Promise<number> {
  if (flushInFlight && !opts?.storage && !opts?.fetchImpl) {
    return flushInFlight;
  }

  const run = async (): Promise<number> => {
    if (isBrowserOffline()) return 0;
    const fetchImpl = opts?.fetchImpl ?? fetch;
    const nowMs = opts?.nowMs ?? Date.now();
    const timeoutMs = opts?.timeoutMs ?? FLUSH_TIMEOUT_MS;

    let sentCount = 0;
    let attempts = 0;

    while (attempts < MAX_QUEUED_FEEDBACK) {
      const snapshot = readQueuedFeedback(opts?.storage, nowMs);
      if (snapshot.length === 0) break;

      let stopped = false;
      for (const entry of snapshot) {
        if (attempts >= MAX_QUEUED_FEEDBACK) {
          stopped = true;
          break;
        }
        attempts += 1;
        try {
          const res = await submitFeedback(entry.payload, fetchImpl, timeoutMs);
          if (res.ok) {
            sentCount += 1;
            removeQueuedEntry(entry, opts?.storage, nowMs);
            opts?.onProgress?.();
          } else if (
            res.status >= 400 &&
            res.status < 500 &&
            !isRetryableFeedbackStatus(res.status)
          ) {
            // Drop permanently rejected payloads immediately so they never retry forever.
            removeQueuedEntry(entry, opts?.storage, nowMs);
            opts?.onProgress?.();
          } else {
            stopped = true;
            break;
          }
        } catch {
          stopped = true;
          break;
        }
      }
      if (stopped) break;
    }

    return sentCount;
  };

  const promise = run();
  if (!opts?.storage && !opts?.fetchImpl) {
    flushInFlight = promise.finally(() => {
      flushInFlight = null;
    });
    return flushInFlight;
  }
  return promise;
}

export interface FeedbackRetrySchedulerOptions {
  getQueuedCount: () => number;
  flush: () => Promise<number>;
  onFlushed?: (sentCount: number, notifyUser: boolean) => void;
  isOffline?: () => boolean;
  backoffMs?: readonly number[];
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

/**
 * Coordinates automatic background flushing of queued feedback with exponential retry
 * backoff while items remain queued, plus immediate flush triggers on connectivity,
 * foreground resume, Hub transitions, and Feedback modal opens.
 */
export class FeedbackRetryScheduler {
  private readonly getQueuedCount: () => number;
  private readonly flush: () => Promise<number>;
  private readonly onFlushed?: (sentCount: number, notifyUser: boolean) => void;
  private readonly isOffline: () => boolean;
  private readonly backoffMs: readonly number[];
  private readonly setTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimer: (id: ReturnType<typeof setTimeout>) => void;

  private timerId: ReturnType<typeof setTimeout> | null = null;
  private backoffIndex = 0;
  private visible = true;
  private flushing = false;
  private pendingRerun = false;
  private pendingNotify = false;
  private destroyed = false;

  constructor(opts: FeedbackRetrySchedulerOptions) {
    this.getQueuedCount = opts.getQueuedCount;
    this.flush = opts.flush;
    this.onFlushed = opts.onFlushed;
    this.isOffline = opts.isOffline ?? isBrowserOffline;
    this.backoffMs =
      opts.backoffMs && opts.backoffMs.length > 0 ? opts.backoffMs : FEEDBACK_RETRY_BACKOFF_MS;
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((id) => clearTimeout(id));
  }

  private clearScheduledTimer(): void {
    if (this.timerId !== null) {
      this.clearTimer(this.timerId);
      this.timerId = null;
    }
  }

  private scheduleRetry(): void {
    this.clearScheduledTimer();
    if (this.destroyed || !this.visible || this.flushing) return;
    if (this.getQueuedCount() <= 0) {
      this.backoffIndex = 0;
      return;
    }
    if (this.isOffline()) return;

    const idx = Math.min(this.backoffIndex, this.backoffMs.length - 1);
    const delayMs = this.backoffMs[idx] ?? 15_000;
    this.backoffIndex = Math.min(this.backoffIndex + 1, this.backoffMs.length - 1);
    this.timerId = this.setTimer(() => {
      this.timerId = null;
      void this.triggerFlush({ notifyUser: true, resetBackoff: false });
    }, delayMs);
  }

  notifyEnqueued(): void {
    if (this.destroyed) return;
    this.backoffIndex = 0;
    if (!this.flushing) {
      this.scheduleRetry();
    }
  }

  setVisible(visible: boolean): void {
    if (this.destroyed) return;
    this.visible = visible;
    if (!visible) {
      this.clearScheduledTimer();
    } else if (!this.flushing && this.getQueuedCount() > 0 && this.timerId === null) {
      this.scheduleRetry();
    }
  }

  async triggerFlush(opts?: {
    notifyUser?: boolean;
    resetBackoff?: boolean;
  }): Promise<number> {
    if (this.destroyed) return 0;
    const notifyUser = opts?.notifyUser ?? false;
    const resetBackoff = opts?.resetBackoff ?? false;

    if (resetBackoff) {
      this.backoffIndex = 0;
    }

    if (this.getQueuedCount() <= 0) {
      this.clearScheduledTimer();
      this.backoffIndex = 0;
      return 0;
    }

    if (this.isOffline()) {
      this.clearScheduledTimer();
      return 0;
    }

    if (this.flushing) {
      if (resetBackoff) {
        this.pendingRerun = true;
        this.pendingNotify = this.pendingNotify || notifyUser;
      }
      return 0;
    }

    this.clearScheduledTimer();
    this.flushing = true;
    let totalSent = 0;
    let effectiveNotify = notifyUser;

    try {
      for (;;) {
        let sent = 0;
        try {
          sent = await this.flush();
        } catch {
          sent = 0;
        }
        totalSent += sent;
        if (sent > 0) {
          this.backoffIndex = 0;
          this.onFlushed?.(sent, effectiveNotify);
        }

        const shouldRerun =
          this.pendingRerun &&
          !this.destroyed &&
          this.getQueuedCount() > 0 &&
          !this.isOffline();
        const nextNotify = this.pendingNotify;
        this.pendingRerun = false;
        this.pendingNotify = false;

        if (!shouldRerun) {
          break;
        }
        effectiveNotify = nextNotify;
      }
    } finally {
      this.flushing = false;
      if (!this.destroyed) {
        if (this.getQueuedCount() > 0) {
          this.scheduleRetry();
        } else {
          this.clearScheduledTimer();
          this.backoffIndex = 0;
        }
      }
    }

    return totalSent;
  }

  destroy(): void {
    this.destroyed = true;
    this.clearScheduledTimer();
  }
}
