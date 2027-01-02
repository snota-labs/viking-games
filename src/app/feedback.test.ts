import { describe, expect, it, vi } from 'vitest';
import {
  buildFeedbackPayload,
  enqueueFeedback,
  FEEDBACK_QUEUE_STORAGE_KEY,
  flushFeedbackQueue,
  getFeedbackEndpoint,
  getQueuedFeedbackCount,
  MAX_CONTEXT_BYTES,
  MAX_MESSAGE_CHARS,
  MAX_QUEUED_FEEDBACK,
  readQueuedFeedback,
  submitFeedback,
  submitFeedbackWithQueue,
  utf8ByteLength,
  type FeedbackStorageLike,
} from './feedback.ts';

function createMemoryStorage(opts?: { quotaOnBytes?: number }): FeedbackStorageLike & {
  map: Map<string, string>;
} {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (opts?.quotaOnBytes !== undefined && value.length > opts.quotaOnBytes) {
        throw new Error('QuotaExceededError');
      }
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

describe('Feedback API contract (ops/collector.py)', () => {
  it('enforces strictly 4 allowed keys and caps message/context/screenshot', () => {
    const longMsg = 'x'.repeat(500);
    const payload = buildFeedbackPayload({
      category: 'bug',
      message: `  ${longMsg}  `,
      context: {
        screen: 'paused',
        gameId: 'shield-bash',
        badNan: Number.NaN,
        badInf: Number.POSITIVE_INFINITY,
        okNum: 42,
      },
      screenshotPngB64: 'data:image/png;base64,iVBORw0KGgo=',
    });

    expect(Object.keys(payload).sort()).toEqual([
      'category',
      'context',
      'message',
      'screenshot_png_b64',
    ]);
    expect(payload.message.length).toBeLessThanOrEqual(MAX_MESSAGE_CHARS);
    expect(payload.screenshot_png_b64).toBe('iVBORw0KGgo=');
    expect(payload.context).toEqual({
      screen: 'paused',
      gameId: 'shield-bash',
      okNum: 42,
    });
  });

  it('drops oversized context down to safe minimal context <= 4096 bytes', () => {
    const hugeContext: Record<string, string> = { screen: 'podium', gameId: 'axe-toss', locale: 'de' };
    for (let i = 0; i < 100; i++) {
      hugeContext[`k${i}`] = 'a'.repeat(120);
    }
    const payload = buildFeedbackPayload({
      category: 'visuals',
      message: 'Looks good',
      context: hugeContext,
      screenshotPngB64: '',
    });
    expect(utf8ByteLength(JSON.stringify(payload.context))).toBeLessThanOrEqual(MAX_CONTEXT_BYTES);
    expect(payload.context.screen).toBe('podium');
  });

  it('drops oversized screenshot_png_b64 > 490KB decoded', () => {
    const oversized = 'A'.repeat(690_000);
    const payload = buildFeedbackPayload({
      category: 'controls',
      message: '',
      context: {},
      screenshotPngB64: oversized,
    });
    expect(payload.screenshot_png_b64).toBe('');
  });

  it('POSTs strictly JSON with Content-Type header only to web endpoint', async () => {
    expect(getFeedbackEndpoint()).toBe('/viking-games/api/feedback');
    const mockFetch = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    const payload = buildFeedbackPayload({
      category: 'idea',
      message: 'More snowballs!',
      context: { screen: 'podium', locale: 'en' },
      screenshotPngB64: '',
    });

    const res = await submitFeedback(payload, mockFetch as unknown as typeof fetch);
    expect(res).toEqual({ ok: true, status: 200 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/viking-games/api/feedback');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual([
      'category',
      'context',
      'message',
      'screenshot_png_b64',
    ]);
  });

  it('queues feedback locally on network failure and flushes FIFO when back online', async () => {
    const store = createMemoryStorage();
    const payload1 = buildFeedbackPayload({
      category: 'other',
      message: 'First offline observation',
      context: { screen: 'hub', locale: 'nb' },
      screenshotPngB64: '',
    });
    const payload2 = buildFeedbackPayload({
      category: 'other',
      message: 'Second offline observation',
      context: { screen: 'podium', locale: 'en' },
      screenshotPngB64: 'iVBORw0KGgo=',
    });

    const failingFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const r1 = await submitFeedbackWithQueue(payload1, {
      fetchImpl: failingFetch as unknown as typeof fetch,
      storage: store,
      nowMs: 1_000_000,
    });
    const r2 = await submitFeedbackWithQueue(payload2, {
      fetchImpl: failingFetch as unknown as typeof fetch,
      storage: store,
      nowMs: 1_001_000,
    });

    expect(r1.outcome).toBe('queued');
    expect(r2.outcome).toBe('queued');
    expect(readQueuedFeedback(store, 1_002_000)).toHaveLength(2);

    // Online HTTP 500 should return retryable error without duplicating into queue
    const errFetch = vi.fn().mockResolvedValue(new Response('err', { status: 500 }));
    const rErr = await submitFeedbackWithQueue(payload1, {
      fetchImpl: errFetch as unknown as typeof fetch,
      storage: store,
      nowMs: 1_002_000,
    });
    expect(rErr).toEqual({ outcome: 'error', status: 500 });
    expect(readQueuedFeedback(store, 1_002_000)).toHaveLength(2);

    // Flush sends both queued items in FIFO order and clears storage
    const sentMessages: string[] = [];
    const okFetch = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      const parsed = JSON.parse(String(init.body)) as { message: string };
      sentMessages.push(parsed.message);
      return Promise.resolve(new Response('{"ok":true}', { status: 200 }));
    });
    const flushed = await flushFeedbackQueue({
      fetchImpl: okFetch as unknown as typeof fetch,
      storage: store,
      nowMs: 1_005_000,
    });
    expect(flushed).toBe(2);
    expect(sentMessages).toEqual(['First offline observation', 'Second offline observation']);
    expect(store.getItem(FEEDBACK_QUEUE_STORAGE_KEY)).toBeNull();
  });

  it('caps queued items and strips screenshots on storage quota error so text is preserved', () => {
    const tightStore = createMemoryStorage({ quotaOnBytes: 400 });
    const bigShot = 'A'.repeat(600);
    const saved = enqueueFeedback(
      buildFeedbackPayload({
        category: 'other',
        message: 'Preserve my text note!',
        context: { screen: 'paused' },
        screenshotPngB64: bigShot,
      }),
      tightStore,
      5000,
    );
    expect(saved).toBe(true);
    const queued = readQueuedFeedback(tightStore, 5000);
    expect(queued).toHaveLength(1);
    expect(queued[0]!.payload.message).toBe('Preserve my text note!');
    expect(queued[0]!.payload.screenshot_png_b64).toBe('');

    const fullStore = createMemoryStorage();
    expect(MAX_QUEUED_FEEDBACK).toBe(20);
    for (let i = 0; i < MAX_QUEUED_FEEDBACK + 3; i++) {
      enqueueFeedback(
        buildFeedbackPayload({
          category: 'other',
          message: `Note ${i}`,
          context: {},
          screenshotPngB64: '',
        }),
        fullStore,
        10_000 + i * 100,
      );
    }
    const capped = readQueuedFeedback(fullStore, 20_000);
    expect(capped).toHaveLength(MAX_QUEUED_FEEDBACK);
    expect(getQueuedFeedbackCount(fullStore, 20_000)).toBe(MAX_QUEUED_FEEDBACK);
    expect(capped[0]!.payload.message).toBe('Note 3');
  });

  it('strips oldest screenshots first on quota pressure and retains queued items on HTTP 429', async () => {
    const partialQuotaStore = createMemoryStorage({ quotaOnBytes: 950 });
    const shot = 'B'.repeat(420);
    expect(
      enqueueFeedback(
        buildFeedbackPayload({
          category: 'other',
          message: 'Older entry',
          context: { screen: 'paused' },
          screenshotPngB64: shot,
        }),
        partialQuotaStore,
        10_000,
      ),
    ).toBe(true);
    expect(
      enqueueFeedback(
        buildFeedbackPayload({
          category: 'other',
          message: 'Newer entry',
          context: { screen: 'podium' },
          screenshotPngB64: shot,
        }),
        partialQuotaStore,
        11_000,
      ),
    ).toBe(true);

    const stored = readQueuedFeedback(partialQuotaStore, 12_000);
    expect(stored).toHaveLength(2);
    expect(stored[0]!.payload.message).toBe('Older entry');
    expect(stored[0]!.payload.screenshot_png_b64).toBe('');
    expect(stored[1]!.payload.message).toBe('Newer entry');
    expect(stored[1]!.payload.screenshot_png_b64).toBe(shot);

    // Rate-limit (429) during flush must keep remaining entries queued for later retry
    const rateLimitFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }))
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }));

    const sent = await flushFeedbackQueue({
      fetchImpl: rateLimitFetch as unknown as typeof fetch,
      storage: partialQuotaStore,
      nowMs: 13_000,
    });
    expect(sent).toBe(1);
    expect(getQueuedFeedbackCount(partialQuotaStore, 13_000)).toBe(1);
    expect(readQueuedFeedback(partialQuotaStore, 13_000)[0]!.payload.message).toBe('Newer entry');
  });

  it('persists each delivered item immediately and preserves concurrent enqueues during flush', async () => {
    const store = createMemoryStorage();
    enqueueFeedback(
      buildFeedbackPayload({
        category: 'other',
        message: 'Queued 1',
        context: { screen: 'podium' },
        screenshotPngB64: '',
      }),
      store,
      20_000,
    );
    enqueueFeedback(
      buildFeedbackPayload({
        category: 'other',
        message: 'Queued 2',
        context: { screen: 'hub' },
        screenshotPngB64: '',
      }),
      store,
      21_000,
    );

    const observedCountsDuringFlush: number[] = [];
    let callIdx = 0;
    const stepFetch = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      callIdx += 1;
      // Wire payload must never leak internal queue ids
      const wire = JSON.parse(String(init.body)) as Record<string, unknown>;
      expect(Object.keys(wire).sort()).toEqual([
        'category',
        'context',
        'message',
        'screenshot_png_b64',
      ]);

      if (callIdx === 1) {
        // Simulate user queueing a 3rd note while item 1 is still in flight
        enqueueFeedback(
          buildFeedbackPayload({
            category: 'other',
            message: 'Concurrent 3',
            context: { screen: 'paused' },
            screenshotPngB64: '',
          }),
          store,
          22_000,
        );
        return Promise.resolve(new Response('{"ok":true}', { status: 200 }));
      }
      // Before item 2 even resolves, item 1 must already be removed from storage!
      observedCountsDuringFlush.push(getQueuedFeedbackCount(store, 23_000));
      return Promise.reject(new TypeError('offline mid-flush'));
    });

    const sent = await flushFeedbackQueue({
      fetchImpl: stepFetch as unknown as typeof fetch,
      storage: store,
      nowMs: 23_000,
    });
    expect(sent).toBe(1);
    // When call 2 started, Queued 1 was already removed, leaving Queued 2 + Concurrent 3
    expect(observedCountsDuringFlush).toEqual([2]);
    const remaining = readQueuedFeedback(store, 24_000).map((e) => e.payload.message);
    expect(remaining).toEqual(['Queued 2', 'Concurrent 3']);
  });
});
