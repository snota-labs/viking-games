import { Capacitor } from '@capacitor/core';
import { Device } from '@capacitor/device';
import { de } from './de.ts';
import { en, type I18nKey } from './en.ts';
import { nb } from './nb.ts';

export type Locale = 'en' | 'nb' | 'de';
export type { I18nKey };

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'nb', 'de'] as const;

const DICTIONARIES: Record<Locale, Record<I18nKey, string>> = {
  en,
  nb,
  de,
};

/** Maps a BCP-47 language tag to a supported locale, or null if unsupported. */
export function matchSupportedLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower.startsWith('nb') || lower.startsWith('nn') || lower.startsWith('no')) {
    return 'nb';
  }
  if (lower.startsWith('de')) {
    return 'de';
  }
  if (lower.startsWith('en')) {
    return 'en';
  }
  return null;
}

export function normalizeLocale(raw: string | null | undefined): Locale {
  return matchSupportedLocale(raw) ?? 'en';
}

export function getExplicitUrlLocale(search?: string): Locale | null {
  const rawSearch =
    search ?? (typeof window !== 'undefined' && window.location ? window.location.search : '');
  if (!rawSearch) return null;
  try {
    const params = new URLSearchParams(rawSearch);
    return matchSupportedLocale(params.get('lang'));
  } catch {
    return null;
  }
}

export function detectDeviceLocale(opts?: {
  languages?: readonly string[];
  language?: string;
  intlLocale?: string;
}): Locale {
  const candidates: string[] = [];

  if (opts) {
    if (opts.languages && opts.languages.length > 0) {
      candidates.push(...opts.languages);
    }
    if (opts.language) {
      candidates.push(opts.language);
    }
    if (opts.intlLocale) {
      candidates.push(opts.intlLocale);
    }
  } else {
    if (typeof navigator !== 'undefined') {
      if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
        candidates.push(...navigator.languages);
      }
      if (navigator.language) {
        candidates.push(navigator.language);
      }
    }
    try {
      const resolved = Intl.DateTimeFormat().resolvedOptions().locale;
      if (resolved) candidates.push(resolved);
    } catch {
      // Ignore Intl errors in minimal environments.
    }
  }

  for (const tag of candidates) {
    const match = matchSupportedLocale(tag);
    if (match) return match;
  }
  return 'en';
}

export function detectInitialLocale(): Locale {
  return getExplicitUrlLocale() ?? detectDeviceLocale();
}

/**
 * Queries native iOS/Android preferred system language via Capacitor Device plugin
 * so native builds respect device language even when WKWebView defaults to English.
 */
export async function detectNativeDeviceLocale(): Promise<Locale | null> {
  try {
    if (!Capacitor.isNativePlatform()) {
      return null;
    }
    const tagRes = await Device.getLanguageTag();
    const tagMatch = matchSupportedLocale(tagRes?.value);
    if (tagMatch) return tagMatch;

    const codeRes = await Device.getLanguageCode();
    return matchSupportedLocale(codeRes?.value);
  } catch {
    return null;
  }
}

export class I18n {
  private locale: Locale;
  private listeners = new Set<(locale: Locale) => void>();

  constructor(initial?: Locale) {
    this.locale = initial ?? detectInitialLocale();
  }

  getLocale(): Locale {
    return this.locale;
  }

  setLocale(next: Locale): void {
    if (this.locale === next) return;
    this.locale = next;
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
    }
    for (const fn of this.listeners) {
      fn(next);
    }
  }

  onChange(fn: (locale: Locale) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  t(key: I18nKey, vars?: Record<string, string | number>): string {
    const template = DICTIONARIES[this.locale][key] ?? DICTIONARIES.en[key];
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
      const value = vars[name];
      return value !== undefined ? String(value) : `{${name}}`;
    });
  }
}
