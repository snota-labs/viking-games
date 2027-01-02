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
const SUBMIT_TIMEOUT_MS = 12_000;

export interface QueuedFeedbackEntry {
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
const DOWNSCALE_STEPS = [640, 480, 320] as const;

let flushInFlight: Promise<number> | null = null;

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

  for (const maxDim of DOWNSCALE_STEPS) {
    try {
      const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
      const targetW = Math.max(1, Math.round(canvas.width * scale));
      const targetH = Math.max(1, Math.round(canvas.height * scale));

      const offscreen = document.createElement('canvas');
      offscreen.width = targetW;
      offscreen.height = targetH;
      const octx = offscreen.getContext('2d', { alpha: false });
      if (!octx) return '';

      octx.fillStyle = '#2B6CB0';
      octx.fillRect(0, 0, targetW, targetH);
      octx.drawImage(canvas, 0, 0, targetW, targetH);

      const dataUrl = offscreen.toDataURL('image/png');
      const rawB64 = stripPngDataUrlPrefix(dataUrl);
      if (
        rawB64.length > 0 &&
        rawB64.length <= MAX_PNG_B64_CHARS &&
        estimateBase64DecodedBytes(rawB64) <= MAX_DECODED_PNG_BYTES
      ) {
        return rawB64;
      }
    } catch {
      return '';
    }
  }
  return '';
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
      const rec = item as { payload?: unknown; queuedAt?: unknown };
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
      valid.push({ payload, queuedAt });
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
  current.push({ payload: sanitized, queuedAt: nowMs });
  return writeQueuedFeedback(current, storage);
}

/**
 * Attempts to send feedback immediately. If the device is offline or the network request
 * fails (e.g., airplane mode / timeout), queues the sanitized payload locally for automatic
 * delivery once connectivity returns.
 */
export async function submitFeedbackWithQueue(
  payload: FeedbackPayload,
  opts?: {
    fetchImpl?: typeof fetch;
    storage?: FeedbackStorageLike | null;
    nowMs?: number;
  },
): Promise<FeedbackSubmitOutcome> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const nowMs = opts?.nowMs ?? Date.now();

  if (isBrowserOffline()) {
    const saved = enqueueFeedback(payload, opts?.storage, nowMs);
    return saved ? { outcome: 'queued', status: 0 } : { outcome: 'error', status: 0 };
  }

  try {
    const res = await submitFeedback(payload, fetchImpl);
    if (res.ok) {
      return { outcome: 'sent', status: res.status };
    }
    return { outcome: 'error', status: res.status };
  } catch {
    const saved = enqueueFeedback(payload, opts?.storage, nowMs);
    return saved ? { outcome: 'queued', status: 0 } : { outcome: 'error', status: 0 };
  }
}

/**
 * Flushes any offline-queued feedback entries in FIFO order when online.
 * Serialized so concurrent `online` / `visibilitychange` triggers never duplicate submissions.
 */
export function flushFeedbackQueue(opts?: {
  fetchImpl?: typeof fetch;
  storage?: FeedbackStorageLike | null;
  nowMs?: number;
}): Promise<number> {
  if (flushInFlight && !opts?.storage && !opts?.fetchImpl) {
    return flushInFlight;
  }

  const run = async (): Promise<number> => {
    if (isBrowserOffline()) return 0;
    const fetchImpl = opts?.fetchImpl ?? fetch;
    const nowMs = opts?.nowMs ?? Date.now();
    const queue = readQueuedFeedback(opts?.storage, nowMs);
    if (queue.length === 0) return 0;

    let sentCount = 0;
    const remaining: QueuedFeedbackEntry[] = [];
    let stopSending = false;

    for (const entry of queue) {
      if (stopSending) {
        remaining.push(entry);
        continue;
      }
      try {
        const res = await submitFeedback(entry.payload, fetchImpl);
        if (res.ok) {
          sentCount += 1;
        } else if (
          res.status >= 400 &&
          res.status < 500 &&
          res.status !== 408 &&
          res.status !== 429
        ) {
          // Drop permanently rejected payloads so they never retry forever.
        } else {
          remaining.push(entry);
          stopSending = true;
        }
      } catch {
        remaining.push(entry);
        stopSending = true;
      }
    }

    writeQueuedFeedback(remaining, opts?.storage);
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
