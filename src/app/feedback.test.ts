import { describe, expect, it, vi } from 'vitest';
import {
  buildFeedbackPayload,
  getFeedbackEndpoint,
  MAX_CONTEXT_BYTES,
  MAX_MESSAGE_CHARS,
  submitFeedback,
  utf8ByteLength,
} from './feedback.ts';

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
});
