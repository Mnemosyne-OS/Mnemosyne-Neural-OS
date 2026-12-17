// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The help card in all seven languages (doc 31 §14.14, Tony 2026-10-16:
 * « traduire le texte actuel », examples the router understands in each
 * language). Doc 159 §8: every sentence the card quotes is one the router
 * really answers, so each locale's examples go through the REAL router, on
 * that locale's built-in catalogue.
 *
 * The router has command words in all seven languages (voiceCommands,
 * EXIT_RE, doc 121 §10): every locale quotes native sentences, and one the
 * router would hand to the chat fails here.
 */
import { describe, it, expect } from 'vitest';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';
import { builtinEntries } from '../../../lib/intentCatalogue';
import type { LangCode } from '../../../i18n/useI18n';
import { interpretVoice, closingIntent } from './voiceCommands';
import { EXIT_RE } from './voiceTurnText';

const LOCALES = { en, fr, es, de, pt, ru, zh } as const;
const notesOpen = [{ id: 'notes', label: 'Notes' }];
const ENTRIES = Object.entries(LOCALES) as Array<[LangCode, (typeof LOCALES)[keyof typeof LOCALES]]>;

describe.each(ENTRIES)('the help card in « %s »', (lang, locale) => {
  const help = locale.voice.help as Record<string, string>;
  const catalogue = builtinEntries(lang);

  it('is translated (not the French text), the right-click line included', () => {
    if (lang === 'fr') return;
    for (const key of ['title', 'start', 'startTyped', 'openLabel', 'askLabel', 'askNote', 'endOr', 'rightClick', 'rightClickNoMic', 'never', 'menuShow', 'menuHide', 'drag']) {
      expect(help[key], `${lang} voice.help.${key}`).not.toBe((fr.voice.help as Record<string, string>)[key]);
    }
  });

  it('« open my notes » opens Notes', () => {
    expect(interpretVoice(help.openNotes as string, [], undefined, catalogue)).toMatchObject({ kind: 'action', id: 'notes' });
  });

  it('« close the notes », « full screen », « normal size » act on the window', () => {
    expect(interpretVoice(help.windowClose as string, notesOpen, undefined, catalogue)).toMatchObject({ kind: 'window', op: 'close' });
    expect(interpretVoice(help.windowFull as string, notesOpen, undefined, catalogue)).toMatchObject({ kind: 'window', op: 'fullscreen' });
    expect(interpretVoice(help.windowNormal as string, notesOpen, undefined, catalogue)).toMatchObject({ kind: 'window', op: 'restore' });
  });

  it('the goodbye ends the conversation, and the question stays a question', () => {
    expect(closingIntent(help.endExample as string, false, EXIT_RE)).toBe('close-orb');
    expect(interpretVoice(help.askExample as string, notesOpen, undefined, catalogue).kind).toBe('ask');
  });
});
