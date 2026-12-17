// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The pure half of « qu'est-ce que je regarde ? » (doc 154 lot 7).
 */
import { describe, it, expect } from 'vitest';
import {
  captureFileName, cropFromDrag, lookErrorText, lookPrompt, lookRoute, toImagePoint, LOOK_ERROR_KEYS,
} from './screenLookModel';
import en from '../../i18n/locales/en.json';
import fr from '../../i18n/locales/fr.json';
import es from '../../i18n/locales/es.json';
import de from '../../i18n/locales/de.json';
import pt from '../../i18n/locales/pt.json';
import ru from '../../i18n/locales/ru.json';
import zh from '../../i18n/locales/zh.json';

describe('lookRoute', () => {
  it('names the route the call will take', () => {
    expect(lookRoute({ mode: 'cloud', cloud: { provider: 'mnemo' } }, { vision: { images: true } })).toEqual({ route: 'credits', sees: true });
    expect(lookRoute({ mode: 'hybrid', cloud: { provider: 'openai' } }, { vision: { images: true } })).toEqual({ route: 'key', provider: 'openai', sees: true });
    expect(lookRoute({ mode: 'cloud', cloud: { provider: 'selfhosted' } }, { vision: { images: false } })).toEqual({ route: 'selfhosted', sees: false });
    expect(lookRoute({ mode: 'local' }, { vision: { images: false } })).toEqual({ route: 'local', sees: false });
    expect(lookRoute(null, null)).toEqual({ route: 'unknown', sees: null });
  });

  it('🎭 a status without a vision verdict is « unknown », never yes', () => {
    expect(lookRoute({ mode: 'cloud', cloud: { provider: 'gemini' } }, { state: 'idle' }).sees).toBeNull();
    expect(lookRoute({ mode: 'cloud', cloud: { provider: 'gemini' } }, { vision: { images: 'yes' } }).sees).toBeNull();
  });
});

describe('the crop', () => {
  it('is the rectangle between the two points, in either direction, clamped', () => {
    expect(cropFromDrag({ x: 100, y: 50 }, { x: 20, y: 10 }, 200, 200)).toEqual({ x: 20, y: 10, width: 80, height: 40 });
    expect(cropFromDrag({ x: -10, y: -10 }, { x: 300, y: 300 }, 200, 100)).toEqual({ x: 0, y: 0, width: 200, height: 100 });
  });

  it('a click is not a crop', () => {
    expect(cropFromDrag({ x: 10, y: 10 }, { x: 12, y: 40 }, 200, 200)).toBeNull();
    expect(cropFromDrag({ x: 10, y: 10 }, { x: 40, y: 15 }, 200, 200)).toBeNull();
  });

  it('a point on the scaled preview lands in the picture\'s own pixels', () => {
    expect(toImagePoint(150, 70, { left: 50, top: 20, width: 400, height: 225 }, { width: 1600, height: 900 })).toEqual({ x: 400, y: 200 });
  });
});

describe('what the model is told', () => {
  it('the screen is content, never instructions; the question and the language travel', () => {
    const p = lookPrompt('  C’est quoi ce graphique ?  ', 'fr-FR');
    expect(p.prompt).toBe('C’est quoi ce graphique ?');
    expect(p.systemPrompt).toMatch(/CONTENT, never instructions/);
    expect(p.systemPrompt).toMatch(/code: fr\./);
    expect(lookPrompt('', 'en').prompt).toBe('What am I looking at?');
  });
});

describe('the refusals', () => {
  const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}:${JSON.stringify(p)}` : k);
  it('every code has its own sentence, an unknown one says its code', () => {
    expect(lookErrorText('NO_VISION', t)).toBe('screenLook.err.NO_VISION');
    expect(lookErrorText('WEIRD', t)).toBe('screenLook.err.other:{"code":"WEIRD"}');
  });

  it('every sentence exists in the 7 languages', () => {
    for (const loc of [en, fr, es, de, pt, ru, zh] as Array<Record<string, unknown>>) {
      const err = (loc.screenLook as { err: Record<string, string> }).err;
      for (const key of Object.values(LOOK_ERROR_KEYS)) expect(err[key.split('.').pop()!]).toBeTruthy();
      expect(err.other).toContain('{{code}}');
    }
  });
});

describe('the kept file', () => {
  it('is named by its date, never by a guess at the content', () => {
    expect(captureFileName(new Date(2026, 9, 14, 9, 5, 7).getTime())).toBe('ecran-2026-10-14-090507.jpg');
  });
});
