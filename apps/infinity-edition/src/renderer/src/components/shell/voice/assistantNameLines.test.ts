// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * assistantNameLines.test.ts — doc 123 §10: the orb IS the assistant the
 * person named, so what it says about a task is in the first person («J'ai
 * terminé», never «Irina a terminé» — field 2026-10-02). Only the on-screen
 * status names her. A bare « Hermes » left anywhere would say the engine's
 * name to someone who called their assistant Irina.
 */
import { describe, it, expect } from 'vitest';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';

const LOCALES = { en, fr, es, de, pt, ru, zh } as Record<string, { voiceAgent: { hermes: Record<string, string> } }>;
/** Read on screen, under the orb: names the assistant. */
const NAMED = ['working'];
/** Spoken BY the assistant: first person, so never her own name. */
const SPOKEN = ['started', 'refused', 'waiting', 'done', 'doneWith', 'failed', 'lost', 'failedWith'];

describe('the orb names the chosen assistant, never the engine', () => {
  for (const [lang, j] of Object.entries(LOCALES)) {
    it(`${lang}: no bare « Hermes » in a spoken task line`, () => {
      for (const [key, line] of Object.entries(j.voiceAgent.hermes)) {
        expect(line.replace(/MnemoHermes/g, ''), `${lang}.voiceAgent.hermes.${key}`).not.toMatch(/Herm[eè]s/);
      }
    });
    it(`${lang}: the on-screen status carries {{name}}`, () => {
      for (const key of NAMED) expect(j.voiceAgent.hermes[key], `${lang}.${key}`).toContain('{{name}}');
    });
    it(`${lang}: the assistant never says her own name about her own task`, () => {
      for (const key of SPOKEN) expect(j.voiceAgent.hermes[key], `${lang}.${key}`).not.toContain('{{name}}');
    });
  }
});
