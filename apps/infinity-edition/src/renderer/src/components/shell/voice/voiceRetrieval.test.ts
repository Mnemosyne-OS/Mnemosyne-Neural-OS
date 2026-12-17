// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceRetrieval.test.ts — the memory half of a spoken request (doc 31 §12.5).
 * The prefetch runs BEFORE the sentence is recorded, the turn after: the
 * previous sentence must be the same one on both sides.
 */
import { describe, it, expect } from 'vitest';
import { previousUserLine, voiceRetrievalFields } from './voiceRetrieval';

const history = [
  { role: 'user', content: 'Je prépare un voyage au Japon' },
  { role: 'assistant', content: 'Belle idée.' },
];

describe('previousUserLine', () => {
  it('before the sentence is recorded (prefetch): the last user line', () => {
    expect(previousUserLine(history, false, 'Irina')).toBe('Je prépare un voyage au Japon');
  });
  it('after it is recorded (turn): the one before it — the same sentence', () => {
    const recorded = [...history, { role: 'user', content: 'C’est cher ?' }];
    expect(previousUserLine(recorded, true, 'Irina')).toBe(previousUserLine(history, false, 'Irina'));
  });
  it('none before the first sentence', () => {
    expect(previousUserLine([], false, 'Irina')).toBeUndefined();
    expect(previousUserLine([{ role: 'user', content: 'Bonjour' }], true, 'Irina')).toBeUndefined();
  });
});

describe('voiceRetrievalFields', () => {
  it('a short follow-up carries the previous sentence into the search, never into the question', () => {
    const f = voiceRetrievalFields('C’est cher ?', 'Je prépare un voyage au Japon', 'fr');
    expect(f.ragQuery).toContain('Japon');
    expect(f.ragQuery).toContain('C’est cher ?');
  });
  // A short sentence searched memory only when « short replies in local » was
  // off. The switch is gone: « Salut » and a long question are searched alike.
  it('every spoken sentence searches memory, spoken, with no route pinned', () => {
    for (const text of ['Salut', 'Explique la photosynthèse']) {
      const f = voiceRetrievalFields(text, undefined, 'fr');
      expect(f, text).toMatchObject({ disableRAG: false, maxTokens: 900, spoken: true });
      expect(f, text).not.toHaveProperty('forceMode');
      expect(f, text).not.toHaveProperty('localModelId');
    }
  });
  // [DOC-159 B1] The orb read no manual page: « comment je fais X » was answered
  // from general knowledge. The language travels with every spoken request.
  it('every spoken request names the manual to read, in the language the orb answers in', () => {
    expect(voiceRetrievalFields('Comment marchent les coffres ?', undefined, 'fr')).toMatchObject({ manualLocale: 'fr' });
    expect(voiceRetrievalFields('How do vaults work?', undefined, 'en')).toMatchObject({ manualLocale: 'en' });
  });
});
