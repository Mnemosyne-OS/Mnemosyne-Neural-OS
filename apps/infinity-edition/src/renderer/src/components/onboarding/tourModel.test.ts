// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { tourLlmModel } from './tourModel';

describe('tourLlmModel — the intelligence step opens on the route that runs now', () => {
  it('Mnemosyne credits open the credits tile, whatever the tier', () => {
    expect(tourLlmModel({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.5-flash' } })).toBe('mnemo-cloud');
  });

  it('an own key opens on the id the provider was last activated with', () => {
    expect(tourLlmModel({ mode: 'cloud', cloud: { provider: 'anthropic' }, lastCloudUiIds: { anthropic: 'claude' } })).toBe('claude');
  });

  it('an older config without that memory opens on the provider tab all the same', () => {
    expect(tourLlmModel({ mode: 'cloud', cloud: { provider: 'gemini', model: 'gemini-3.6-flash' } })).toBe('gemini-2.5-pro');
  });

  it('a local model is handed back as it is', () => {
    expect(tourLlmModel({ mode: 'local', local: { activeModel: 'qwen3-4b' } })).toBe('qwen3-4b');
  });

  it('their own server opens its tile', () => {
    expect(tourLlmModel({ mode: 'cloud', cloud: { provider: 'selfhosted' } })).toBe('selfhosted');
  });

  it('a config naming no route leaves the step as on a first run', () => {
    expect(tourLlmModel({ mode: 'local', local: {} })).toBeUndefined();
    expect(tourLlmModel({ mode: 'cloud', cloud: {} })).toBeUndefined();
    expect(tourLlmModel(null)).toBeUndefined();
  });
});
