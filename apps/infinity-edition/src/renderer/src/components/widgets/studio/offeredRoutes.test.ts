// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { offeredRoutes, firstRoute } from './offeredRoutes';

type R = { route: string; available: boolean; reason?: string };
const ok = (route: string): R => ({ route, available: true });
const noKey = (route: string): R => ({ route, available: false, reason: 'NO_API_KEY' });
const broken = (route: string): R => ({ route, available: false, reason: 'MODEL_NOT_AVAILABLE' });

describe('offeredRoutes', () => {
  it('hides a door never set up, but always lists OpenRouter', () => {
    const shown = offeredRoutes([ok('mnemo'), noKey('openai'), noKey('openrouter'), broken('vertex')]);
    expect(shown.map(r => r.route)).toEqual(['mnemo', 'openrouter', 'vertex']);
  });

  it('gives the whole list back when nothing else is set up, OpenRouter included', () => {
    const rows = [noKey('gemini'), noKey('openai'), noKey('openrouter')];
    expect(offeredRoutes(rows)).toEqual(rows);
  });
});

describe('firstRoute', () => {
  it('never opens the studio on a door that cannot draw when another can', () => {
    expect(firstRoute([noKey('openrouter'), ok('mnemo')])?.route).toBe('mnemo');
  });

  it('prefers any other listed door over an unset OpenRouter', () => {
    expect(firstRoute([noKey('openrouter'), broken('vertex')])?.route).toBe('vertex');
  });

  it('opens on OpenRouter when it is the only door', () => {
    expect(firstRoute([noKey('openrouter')])?.route).toBe('openrouter');
    expect(firstRoute([])).toBeUndefined();
  });
});
