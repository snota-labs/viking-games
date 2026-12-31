import { describe, expect, it } from 'vitest';
import { VIKING_CHARACTERS } from '../art/palette.ts';
import { de } from './de.ts';
import { en, type I18nKey } from './en.ts';
import {
  detectDeviceLocale,
  getExplicitUrlLocale,
  I18n,
  matchSupportedLocale,
  normalizeLocale,
} from './index.ts';
import { nb } from './nb.ts';

describe('i18n dictionaries & automatic device locale', () => {
  const keys = Object.keys(en) as I18nKey[];

  it('contains non-empty translations for every key in en, nb, and de', () => {
    for (const key of keys) {
      expect(en[key].trim().length, `en.${key}`).toBeGreaterThan(0);
      expect(nb[key].trim().length, `nb.${key}`).toBeGreaterThan(0);
      expect(de[key].trim().length, `de.${key}`).toBeGreaterThan(0);
    }
  });

  it('keeps all UI copy 4+ family-friendly (zero alcohol/Easy/Baby labels)', () => {
    const forbidden = /\b(beer|mead|ale|wine|alcohol|drunk|blood|kill|murder|easy mode|baby mode)\b/i;
    for (const dict of [en, nb, de]) {
      for (const [k, v] of Object.entries(dict)) {
        expect(forbidden.test(v), `${k}: ${v}`).toBe(false);
      }
    }
  });

  it('detects device locale automatically across languages, navigator.language, Intl, and URL param', () => {
    expect(matchSupportedLocale('nb-NO')).toBe('nb');
    expect(matchSupportedLocale('nn')).toBe('nb');
    expect(matchSupportedLocale('no')).toBe('nb');
    expect(matchSupportedLocale('de-AT')).toBe('de');
    expect(matchSupportedLocale('en-GB')).toBe('en');
    expect(matchSupportedLocale('fr-FR')).toBeNull();
    expect(normalizeLocale('fr-FR')).toBe('en');

    expect(detectDeviceLocale({ languages: ['nb-NO', 'en-US'] })).toBe('nb');
    expect(detectDeviceLocale({ languages: ['fr-FR', 'de-CH'] })).toBe('de');
    expect(detectDeviceLocale({ languages: ['ja-JP'], intlLocale: 'nb-NO' })).toBe('nb');
    expect(detectDeviceLocale({ language: 'de-DE' })).toBe('de');
    expect(detectDeviceLocale({ languages: ['es-ES'], language: 'es-ES', intlLocale: 'es-ES' })).toBe('en');

    expect(getExplicitUrlLocale('?lang=nb')).toBe('nb');
    expect(getExplicitUrlLocale('?lang=de-DE')).toBe('de');
    expect(getExplicitUrlLocale('?lang=fr')).toBeNull();
    expect(getExplicitUrlLocale('')).toBeNull();

    const i18n = new I18n('nb');
    expect(i18n.t('roundOf', { current: 2, total: 6 })).toBe('Runde 2 / 6');
    i18n.setLocale('de');
    expect(i18n.t('appTitle')).toBe('Wikingerspiele');
  });

  it('uses neutral non-gendered seat labels with 4 distinct colorblind-safe badges & helmets', () => {
    expect(VIKING_CHARACTERS.map((v) => v.name)).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect(new Set(VIKING_CHARACTERS.map((v) => v.color)).size).toBe(4);
    expect(new Set(VIKING_CHARACTERS.map((v) => v.helmet)).size).toBe(4);
    expect(new Set(VIKING_CHARACTERS.map((v) => v.emblem)).size).toBe(4);
    expect(new Set(VIKING_CHARACTERS.map((v) => v.emblemSymbol)).size).toBe(4);
  });
});
