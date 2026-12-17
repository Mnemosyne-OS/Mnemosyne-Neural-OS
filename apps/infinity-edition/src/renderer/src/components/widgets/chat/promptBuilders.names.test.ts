// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Who is who in the typed chat. On a fresh macOS install (2026-11-05) LFM3
 * called the user by the assistant's name: the profile had no usable name,
 * the persona read « au service de . », and the assistant's was the only name
 * in the prompt. The orb's fix (both names right before the sentence) now
 * reaches the typed chat for the same compact models, and a blank name falls
 * back like a missing one.
 */
import { describe, it, expect } from 'vitest';
import { buildSystemPrompt, compactNamesLine, compactTurnText, profileUserName } from './promptBuilders';

describe('the names a small local model reads in the typed chat', () => {
  it('writes both names right before the question for a compact model', () => {
    expect(compactTurnText('comment tu peux m aider', { compact: true, assistantName: 'Irina', profile: { userName: ' Tony ' } }))
      .toBe('You are Irina, in an ongoing conversation with Tony.\ncomment tu peux m aider');
  });

  it('names only the assistant when the profile has no name, never giving it to the user', () => {
    expect(compactTurnText('salut', { compact: true, assistantName: 'Irina', profile: { userName: '   ' } }))
      .toBe('You are Irina.\nsalut');
    expect(compactNamesLine('Irina', '')).toBe('You are Irina.\n');
  });

  it('leaves the question untouched for any other model', () => {
    expect(compactTurnText('salut', { compact: false, assistantName: 'Irina', profile: { userName: 'Tony' } })).toBe('salut');
  });
});

describe('the persona with a blank profile', () => {
  it('reads a blank name as no name, so the sentence never ends on « au service de . »', () => {
    expect(profileUserName({ userName: '' })).toBe('');
    expect(profileUserName(null)).toBe('');
    const prompt = buildSystemPrompt({ userName: '  ', ai: { name: ' ' } }, 'fr');
    expect(prompt).not.toContain('au service de .');
    expect(prompt).toContain('Tu es Mnemosyne, une IA de mémoire personnelle au service de User.');
  });
});
