// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The My Day row of the vocabulary (doc 282 lot 1), on the REAL built-in
 * catalogue: the screen is found by the words that name it, and it never takes
 * an everyday sentence from another window.
 *
 * Measured on 2026-12-01 with a first row that held « overview », « aperçu »,
 * « récapitulatif », « panorama », « обзор », « итоги »: « un récapitulatif de
 * mes tâches » opened My Day before the To-do, and « un aperçu de mes notes »
 * proposed it beside the Notes. These sentences hold the row to what it names.
 */
import { describe, it, expect } from 'vitest';
import { builtinEntries } from './intentCatalogue';
import { matchIntent } from './intentMatch';
import type { LangCode } from '../i18n/useI18n';

function ids(query: string, lang: LangCode): string[] {
  const out = matchIntent(query, builtinEntries(lang));
  return out.state === 'searched' ? out.matches.map((m) => m.entry.id) : [];
}

describe('the My Day row', () => {
  it('is found by the words that name the screen', () => {
    expect(ids('show the briefing', 'en')[0]).toBe('my-day');
    expect(ids('ouvre ma journée', 'fr')[0]).toBe('my-day');
    expect(ids('abre mi jornada', 'es')[0]).toBe('my-day');
    expect(ids('открой брифинг', 'ru')[0]).toBe('my-day');
  });

  it('takes no everyday sentence from another window', () => {
    const cases: Array<[string, LangCode, string]> = [
      ['give me an overview of my notes', 'en', 'notes'],
      ['be brief about my notes', 'en', 'notes'],
      ['a digest of my mail', 'en', 'mail'],
      ['donne-moi un aperçu de mes notes', 'fr', 'notes'],
      ['un récapitulatif de mes tâches', 'fr', 'todo'],
      ['un panorama de mis notas', 'es', 'notes'],
      ['um panorama das minhas notas', 'pt', 'notes'],
      ['обзор моих заметок', 'ru', 'notes'],
    ];
    for (const [query, lang, owner] of cases) {
      const found = ids(query, lang);
      expect(found[0], query).toBe(owner);
      expect(found, query).not.toContain('my-day');
    }
  });
});
