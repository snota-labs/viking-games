import { de } from './de.ts';
import { en, type I18nKey } from './en.ts';
import { nb } from './nb.ts';

export type Locale = 'en' | 'nb' | 'de';
export type { I18nKey };

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'nb', 'de'] as const;

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'EN',
  nb: 'NO',
  de: 'DE',
};

const DICTIONARIES: Record<Locale, Record<I18nKey, string>> = {
  en,
  nb,
  de,
};

const STORAGE_KEY = 'viking_games_locale_v1';

export function normalizeLocale(raw: string | null | undefined): Locale {
  if (!raw) return 'en';
  const lower = raw.trim().toLowerCase();
  if (lower.startsWith('nb') || lower.startsWith('nn') || lower.startsWith('no')) {
    return 'nb';
  }
  if (lower.startsWith('de')) {
    return 'de';
  }
  return 'en';
}

export function detectInitialLocale(): Locale {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (saved === 'en' || saved === 'nb' || saved === 'de') {
      return saved;
    }
  } catch {
    // Ignore restricted storage environments.
  }

  if (typeof navigator !== 'undefined') {
    const langs =
      Array.isArray(navigator.languages) && navigator.languages.length > 0
        ? navigator.languages
        : [navigator.language];
    for (const lang of langs) {
      if (!lang) continue;
      const lower = lang.trim().toLowerCase();
      if (lower.startsWith('nb') || lower.startsWith('nn') || lower.startsWith('no')) {
        return 'nb';
      }
      if (lower.startsWith('de')) {
        return 'de';
      }
      if (lower.startsWith('en')) {
        return 'en';
      }
    }
  }
  return 'en';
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
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage errors.
    }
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
