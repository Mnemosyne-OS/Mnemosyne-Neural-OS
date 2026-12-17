// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { tourAiPatch, tourPatch, tourStart } from './onboardingTour';

describe('onboardingTour — what the tour writes back', () => {
  it('keeps the person name, the usages and note sources only, never the rest of the wizard', () => {
    const patch = tourPatch({
      userName: 'Tony', identity: ['student'], obsidianUser: true, aiName: 'Irina', llmModel: 'gemini',
      voiceEngine: 'local', vaultName: 'X', spinePreferences: { primary: [] },
    });
    expect(patch).toEqual({ userName: 'Tony', identity: ['student'], obsidianUser: true });
  });

  it('writes nothing for a field the walk never held', () => {
    expect(tourPatch({})).toEqual({});
  });
});

describe('onboardingTour — where the tour starts', () => {
  it('reads the saved usages, names and sources', () => {
    expect(tourStart({ identity: ['dev'], userName: 'Tony', ai: { name: 'Irina' }, notionUser: true, ui: { skin: 'x' } }))
      .toEqual({ identity: ['dev'], userName: 'Tony', aiName: 'Irina', notionUser: true });
  });

  it('starts empty on an unreadable profile', () => {
    expect(tourStart(null)).toEqual({});
    expect(tourStart('nope')).toEqual({});
  });
});

describe('onboardingTour — the assistant name typed on the last screen', () => {
  it('replaces ai.name only, keeping everything else under ai', () => {
    expect(tourAiPatch('Calliope', { ai: { name: 'Irina', llm: 'gemini', persona: 'calm' }, userName: 'Tony' }))
      .toEqual({ ai: { name: 'Calliope', llm: 'gemini', persona: 'calm' } });
  });

  it('writes nothing when the name is unchanged, empty, or not a string', () => {
    expect(tourAiPatch('Irina', { ai: { name: 'Irina' } })).toEqual({});
    expect(tourAiPatch('  ', { ai: { name: 'Irina' } })).toEqual({});
    expect(tourAiPatch(undefined, { ai: { name: 'Irina' } })).toEqual({});
  });

  it('trims, and starts an ai object on a profile that had none', () => {
    expect(tourAiPatch(' Calliope ', {})).toEqual({ ai: { name: 'Calliope' } });
    expect(tourAiPatch('Calliope', null)).toEqual({ ai: { name: 'Calliope' } });
  });
});
