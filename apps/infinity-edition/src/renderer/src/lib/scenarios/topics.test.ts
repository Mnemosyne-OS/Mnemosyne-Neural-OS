// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { parseTopics, foldTopic, MAX_TOPICS } from './topics';

describe('parseTopics', () => {
  it('splits on « et » and commas, in the order she wrote', () => {
    expect(parseTopics('droit constitutionnel et stats')).toEqual(['droit constitutionnel', 'stats']);
    expect(parseTopics('histoire, géo ; philo')).toEqual(['histoire', 'géo', 'philo']);
  });

  it('knows « and » in the languages the app speaks', () => {
    expect(parseTopics('math and physics')).toEqual(['math', 'physics']);
    expect(parseTopics('historia y arte')).toEqual(['historia', 'arte']);
    expect(parseTopics('Mathe und Physik')).toEqual(['Mathe', 'Physik']);
    expect(parseTopics('история и право')).toEqual(['история', 'право']);
    expect(parseTopics('数学和物理')).toEqual(['数学', '物理']);
  });

  it('keeps a quoted phrase whole, where she wrote it', () => {
    expect(parseTopics('stats, « droit et culture », philo')).toEqual(['stats', 'droit et culture', 'philo']);
  });

  it('never splits inside a word that merely contains « et »', () => {
    expect(parseTopics('éthique, alphabet')).toEqual(['éthique', 'alphabet']);
  });

  it('dedupes by folding (case, accents, spaces), the first spelling wins', () => {
    expect(parseTopics('Méthodologie, methodologie,  MÉTHODOLOGIE ')).toEqual(['Méthodologie']);
    expect(foldTopic('  Droit   Constitutionnel ')).toBe('droit constitutionnel');
  });

  it('trims punctuation and caps the count', () => {
    expect(parseTopics('  stats.  ')).toEqual(['stats']);
    const many = Array.from({ length: 12 }, (_, i) => `sujet${i}`).join(', ');
    expect(parseTopics(many)).toHaveLength(MAX_TOPICS);
  });

  it('returns nothing for nothing', () => {
    expect(parseTopics('')).toEqual([]);
    expect(parseTopics(' , ; et ')).toEqual([]);
  });
});
