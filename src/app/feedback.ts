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

const WEB_FEEDBACK_ENDPOINT = '/viking-games/api/feedback';
const NATIVE_FEEDBACK_ENDPOINT = 'https://snotalabs.com/viking-games/api/feedback';
const DOWNSCALE_STEPS = [640, 480, 320] as const;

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
): Promise<{ ok: boolean; status: number }> {
  const endpoint = getFeedbackEndpoint();
  const body = JSON.stringify({
    category: payload.category,
    message: payload.message,
    context: payload.context,
    screenshot_png_b64: payload.screenshot_png_b64,
  });

  const resp = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body,
  });

  return { ok: resp.ok, status: resp.status };
}
