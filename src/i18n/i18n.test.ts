import { describe, expect, it } from 'vitest';
import { de } from './de.ts';
import { en, type I18nKey } from './en.ts';
import { I18n, normalizeLocale } from './index.ts';
import { nb } from './nb.ts';

describe('i18n dictionaries & switcher', () => {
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

  it('normalizes browser locale strings and interpolates placeholders', () => {
    expect(normalizeLocale('nb-NO')).toBe('nb');
    expect(normalizeLocale('nn')).toBe('nb');
    expect(normalizeLocale('no')).toBe('nb');
    expect(normalizeLocale('de-AT')).toBe('de');
    expect(normalizeLocale('fr-FR')).toBe('en');

    const i18n = new I18n('nb');
    expect(i18n.t('roundOf', { current: 2, total: 6 })).toBe('Runde 2 / 6');
    i18n.setLocale('de');
    expect(i18n.t('appTitle')).toBe('Wikingerspiele');
  });
});
