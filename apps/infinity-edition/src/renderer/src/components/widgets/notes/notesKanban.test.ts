// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The spine board: a card's column is choice > engine classification > Auto,
 * columns never hide a note, and the summary is what the human wrote.
 */
import { describe, it, expect } from 'vitest';
import {
  AUTO_COLUMN, buildColumns, effectiveColumn, engineSpineByPath, filterCards,
  isAutoClassified, kanbanSummary, type KanbanCardMeta,
} from './notesKanban';

const card = (over: Partial<KanbanCardMeta>): KanbanCardMeta => ({
  path: 'C:/notes/x.md', name: 'x', chosenSpine: '', engineSpine: '',
  tags: [], summary: '', rawContent: '', ...over,
});

describe('effectiveColumn', () => {
  it('the human choice wins over the engine, the engine over the inbox', () => {
    expect(effectiveColumn(card({ chosenSpine: 'EPIPHANY', engineSpine: 'DOCUMENT' }))).toBe('EPIPHANY');
    expect(effectiveColumn(card({ engineSpine: 'DOCUMENT' }))).toBe('DOCUMENT');
    expect(effectiveColumn(card({}))).toBe(AUTO_COLUMN);
  });

  it('isAutoClassified marks engine-placed cards only', () => {
    expect(isAutoClassified(card({ engineSpine: 'DOCUMENT' }))).toBe(true);
    expect(isAutoClassified(card({ chosenSpine: 'DOCUMENT', engineSpine: 'DOCUMENT' }))).toBe(false);
    expect(isAutoClassified(card({}))).toBe(false);
  });
});

describe('engineSpineByPath', () => {
  it('maps normalized paths to uppercased engine spines', () => {
    const m = engineSpineByPath([
      { filePath: 'C:\\Notes\\A.md', spineType: 'document' },
      { filePath: undefined, spineType: 'NOTE' },
      { filePath: 'C:/notes/b.md', spineType: undefined },
    ]);
    expect(m.get('c:/notes/a.md')).toBe('DOCUMENT');
    expect(m.size).toBe(1);
  });
});

describe('buildColumns', () => {
  it('only columns holding cards, Auto inbox first, then busiest first', () => {
    const cards = [
      card({ path: 'a', engineSpine: 'DOCUMENT' }),
      card({ path: 'b', engineSpine: 'DOCUMENT' }),
      card({ path: 'c', engineSpine: 'RESEARCH_PAPER' }),
      card({ path: 'd', chosenSpine: 'EPIPHANY' }),
      card({ path: 'e' }),
    ];
    // No empty picker column ever appears; ties break alphabetically.
    expect(buildColumns(cards)).toEqual([AUTO_COLUMN, 'DOCUMENT', 'EPIPHANY', 'RESEARCH_PAPER']);
  });

  it('omits the Auto inbox itself when nothing is unclassified', () => {
    const cards = [card({ path: 'a', chosenSpine: 'EPIPHANY' })];
    expect(buildColumns(cards)).toEqual(['EPIPHANY']);
  });

  it('an empty board has no columns at all', () => {
    expect(buildColumns([])).toEqual([]);
  });
});

describe('filterCards', () => {
  const cards = [
    card({ path: 'a', name: 'Prime clustering', tags: ['research'] }),
    card({ path: 'b', name: 'Journal du jour', tags: ['perso'] }),
  ];
  it('matches on title or tag, #query on tags only', () => {
    expect(filterCards(cards, 'prime')).toHaveLength(1);
    expect(filterCards(cards, 'perso')).toHaveLength(1);
    expect(filterCards(cards, '#research')).toHaveLength(1);
    expect(filterCards(cards, '#prime')).toHaveLength(0);
    expect(filterCards(cards, '')).toHaveLength(2);
  });
});

describe('kanbanSummary', () => {
  it('drops highlight markup and markdown noise', () => {
    const out = kanbanSummary('# Titre\nDu <mark class="hl-pink" data-remark="voir">texte</mark> propre.');
    expect(out).toBe('Titre Du texte propre.');
  });

  it('truncates long bodies with an ellipsis', () => {
    expect(kanbanSummary('mot '.repeat(60)).endsWith('...')).toBe(true);
  });
});
