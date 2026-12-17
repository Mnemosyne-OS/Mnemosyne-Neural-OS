// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Every provider the key store can hold has a name on the key transfer card
 * (doc 155 §4): field 2026-10-14 showed "anthropic" and "mnemo" raw.
 */
import { describe, it, expect } from 'vitest';
import { UI_TO_PROVIDER } from '../../../../../shared/models/modelProviderMap';
import { keyProviderName } from './keyProviderNames';

describe('keyProviderName', () => {
  it('names the providers that showed raw, through the catalog', () => {
    expect(keyProviderName('anthropic')).toBe('Anthropic');
    expect(keyProviderName('openai')).toBe('OpenAI');
    expect(keyProviderName('mnemo')).toBe('Mnemosyne Cloud');
    expect(keyProviderName('gemini')).toBe('Google AI Studio');
    expect(keyProviderName('elevenlabs')).toBe('ElevenLabs');
  });

  it('every provider main routes to has a name, never its raw id', () => {
    for (const provider of new Set(Object.values(UI_TO_PROVIDER))) {
      expect(keyProviderName(provider), provider).not.toBe(provider);
    }
  });

  it('an id nobody declared stays as it is, never a guessed name', () => {
    expect(keyProviderName('someday-provider')).toBe('someday-provider');
  });
});
