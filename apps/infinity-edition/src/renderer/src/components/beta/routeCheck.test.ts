// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resolveRouteFromConfig, interpretListResult, hasUsableRoute, checkRoute } from './routeCheck';

describe('resolveRouteFromConfig', () => {
  it('settles a local install without touching the network', () => {
    expect(resolveRouteFromConfig({ mode: 'local', local: { activeModel: 'llama3-8b-q4' } }))
      .toEqual({ state: 'local' });
  });

  it('does not call "local" a local mode with no model chosen', () => {
    expect(resolveRouteFromConfig({ mode: 'local', local: {} })).toEqual({ state: 'none' });
  });

  it('settles the sponsored rail — it works, but it is not the user own key', () => {
    expect(resolveRouteFromConfig({ mode: 'cloud', cloud: { provider: 'mnemo' } }))
      .toEqual({ state: 'sponsored' });
  });

  it('asks the provider catalogue for a BYOK route', () => {
    expect(resolveRouteFromConfig({ mode: 'cloud', cloud: { provider: 'openai' } }))
      .toEqual({ ask: 'openai' });
  });

  it('reports nothing configured for an empty or missing config', () => {
    expect(resolveRouteFromConfig({})).toEqual({ state: 'none' });
    expect(resolveRouteFromConfig(null)).toEqual({ state: 'none' });
    expect(resolveRouteFromConfig(undefined)).toEqual({ state: 'none' });
  });
});

describe('interpretListResult', () => {
  it('proves the credential when the catalogue answers', () => {
    expect(interpretListResult('openai', { success: true }))
      .toEqual({ state: 'verified', provider: 'openai' });
  });

  it('calls a rejected key what it is', () => {
    expect(interpretListResult('openai', { success: false, code: 'AUTH' }))
      .toEqual({ state: 'refused', provider: 'openai' });
  });

  it('reports a missing key as nothing configured', () => {
    expect(interpretListResult('openai', { success: false, code: 'NO_KEY' }))
      .toEqual({ state: 'none' });
  });

  // Doc 97 §4.1: a self-hosted route with no address is nothing configured, the
  // same as a missing key — never a server that said no.
  it('reports a missing self-hosted address as nothing configured', () => {
    expect(interpretListResult('selfhosted', { success: false, code: 'NO_BASE_URL' }))
      .toEqual({ state: 'none' });
  });

  // The trap: a walled endpoint is an UNKNOWN, never a zero. minimax and vertex
  // have no catalogue to ask, and being offline says nothing about the key —
  // rendering either as "you have no API" invents a failure the user does not have.
  it('keeps a provider without a catalogue out of the failure bucket', () => {
    expect(interpretListResult('minimax', { success: false, code: 'UNSUPPORTED' }))
      .toEqual({ state: 'unverifiable', provider: 'minimax' });
  });

  it('keeps an unreachable host out of the failure bucket', () => {
    for (const code of ['NETWORK', 'HTTP'] as const) {
      expect(interpretListResult('openai', { success: false, code }))
        .toEqual({ state: 'unreachable', provider: 'openai' });
    }
  });
});

describe('hasUsableRoute', () => {
  it('says yes to everything that is not an absence or a refusal', () => {
    expect(hasUsableRoute({ state: 'local' })).toBe(true);
    expect(hasUsableRoute({ state: 'sponsored' })).toBe(true);
    expect(hasUsableRoute({ state: 'verified', provider: 'openai' })).toBe(true);
    expect(hasUsableRoute({ state: 'unverifiable', provider: 'minimax' })).toBe(true);
    expect(hasUsableRoute({ state: 'unreachable', provider: 'openai' })).toBe(true);
  });

  it('says no only where the app truly cannot think', () => {
    expect(hasUsableRoute({ state: 'none' })).toBe(false);
    expect(hasUsableRoute({ state: 'refused', provider: 'openai' })).toBe(false);
  });
});

describe('checkRoute — the orchestrator, never throws', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('settles a local install without ever calling the catalogue', async () => {
    window.mnemo.model.getConfig = vi.fn().mockResolvedValue({ mode: 'local', local: { activeModel: 'llama3-8b-q4' } });
    const listCloudModels = vi.fn();
    window.mnemo.model.listCloudModels = listCloudModels;
    await expect(checkRoute()).resolves.toEqual({ state: 'local' });
    expect(listCloudModels).not.toHaveBeenCalled();
  });

  it('asks the catalogue for a BYOK provider and reports what it answers', async () => {
    window.mnemo.model.getConfig = vi.fn().mockResolvedValue({ mode: 'cloud', cloud: { provider: 'openai' } });
    window.mnemo.model.listCloudModels = vi.fn().mockResolvedValue({ success: true });
    await expect(checkRoute()).resolves.toEqual({ state: 'verified', provider: 'openai' });
    expect(window.mnemo.model.listCloudModels).toHaveBeenCalledWith('openai');
  });

  it('reports the catalogue refusal, not a made-up unreachable', async () => {
    window.mnemo.model.getConfig = vi.fn().mockResolvedValue({ mode: 'cloud', cloud: { provider: 'openai' } });
    window.mnemo.model.listCloudModels = vi.fn().mockResolvedValue({ success: false, code: 'AUTH' });
    await expect(checkRoute()).resolves.toEqual({ state: 'refused', provider: 'openai' });
  });

  it('treats a catalogue call that rejects outright as unreachable, not refused', async () => {
    window.mnemo.model.getConfig = vi.fn().mockResolvedValue({ mode: 'cloud', cloud: { provider: 'openai' } });
    window.mnemo.model.listCloudModels = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(checkRoute()).resolves.toEqual({ state: 'unreachable', provider: 'openai' });
  });

  it('never throws when the config bridge itself is unreadable', async () => {
    window.mnemo.model.getConfig = vi.fn().mockRejectedValue(new Error('bridge dead'));
    const listCloudModels = vi.fn();
    window.mnemo.model.listCloudModels = listCloudModels;
    await expect(checkRoute()).resolves.toEqual({ state: 'none' });
    // Never reaches the network on a config it could not even read.
    expect(listCloudModels).not.toHaveBeenCalled();
  });
});
