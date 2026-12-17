// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbAuraLayer — the light's own boundary (doc 31 §11.1). Pinned: a chunk that
 * never arrives takes down the light and nothing else (the orb beside it stays
 * on screen); the light at rest exists only when the person asked for it, and
 * paints at 30 frames a second unless the host says otherwise.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const load = { fail: false, props: null as null | Record<string, unknown> };
vi.mock('./OrbAura', () => {
  if (load.fail) return Promise.reject(new TypeError('Failed to fetch dynamically imported module: OrbAura.tsx'));
  return { default: (p: Record<string, unknown>) => { load.props = p; return <canvas data-testid="aura" />; } };
});

beforeEach(() => {
  load.fail = false;
  load.props = null;
  localStorage.removeItem('mnemo:orb_face');
});

describe('OrbAuraLayer', () => {
  it('a chunk that never arrives takes down the light, never the orb beside it', async () => {
    vi.resetModules();
    load.fail = true;
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { OrbAuraLayer } = await import('./OrbAuraLayer');
    render(<div><OrbAuraLayer phase="idle" color="#8b7bff" /><button data-testid="orb">orb</button></div>);
    // lazyWithRetry gives up only after its retries (400 + 800 ms): wait for the
    // failure to actually reach React. A check made before that sees a chunk
    // still loading, which takes nothing down with or without the boundary.
    await waitFor(() => expect(err).toHaveBeenCalled(), { timeout: 4000 });
    await new Promise(r => setTimeout(r, 20));
    expect(screen.getByTestId('orb')).toBeTruthy();
    expect(screen.queryByTestId('aura')).toBeNull();
    err.mockRestore();
  }, 8000);

  it('shows nothing at rest unless « also at rest » is on, then paints at 30 frames a second', async () => {
    vi.resetModules();
    const { OrbAuraLayer } = await import('./OrbAuraLayer');
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'warp' }));
    const { unmount } = render(<OrbAuraLayer rest phase="idle" color="#8b7bff" />);
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByTestId('aura')).toBeNull();
    unmount();
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'warp', auraAtRest: true }));
    render(<OrbAuraLayer rest phase="idle" color="#8b7bff" />);
    await waitFor(() => expect(screen.getByTestId('aura')).toBeTruthy());
    expect(load.props?.maxFps).toBe(30);
    expect(load.props?.skin).toBe('warp');
  });

  it('paints every frame in a conversation', async () => {
    vi.resetModules();
    const { OrbAuraLayer } = await import('./OrbAuraLayer');
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'warp' }));
    render(<OrbAuraLayer phase="speaking" color="#a78bff" />);
    await waitFor(() => expect(screen.getByTestId('aura')).toBeTruthy());
    expect(load.props?.maxFps).toBeUndefined();
  });
});
