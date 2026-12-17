// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * launchApp.test.ts — the vault tile's double-click launch.
 *
 * Pins the two things that are easy to get wrong: the mode is decided by the
 * INSTALLED manifest (not the store catalog), and an uninstalled app is refused
 * here rather than handed to plugins:launchWindow — which does not check
 * installation and would open an empty window.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { launchAppById, topLaunchedIds } from './launchApp';

const getInstalled = vi.fn();
const launchWindow = vi.fn();

beforeEach(() => {
  vi.restoreAllMocks();
  getInstalled.mockReset();
  launchWindow.mockReset();
  (window as unknown as { mnemo: unknown }).mnemo = { plugins: { getInstalled, launchWindow } };
});

const installed = (id: string, manifest?: Record<string, unknown>) =>
  getInstalled.mockResolvedValue({ success: true, plugins: [{ id, manifest }] });

/** Captures the mnemo:launch-cartridge event a canvas launch is supposed to emit. */
function captureCartridge(): { detail: unknown | null } {
  const box: { detail: unknown | null } = { detail: null };
  window.addEventListener('mnemo:launch-cartridge', e => {
    box.detail = (e as CustomEvent).detail;
  }, { once: true });
  return box;
}

describe('launchAppById', () => {
  it('mounts a widget-declaring cartridge on the canvas, with its real manifest', async () => {
    const manifest = { displayName: 'MnemoReader', widgets: [{ id: 'main', name: 'MnemoReader' }] };
    installed('@mnemosyne-plugins/mnemo-reader', manifest);
    const box = captureCartridge();

    const res = await launchAppById('@mnemosyne-plugins/mnemo-reader');

    expect(res.success).toBe(true);
    // The canvas derives the entrypoint URL off the manifest, so a synthesized
    // stand-in would point the widget at the wrong place.
    expect(box.detail).toEqual({ id: '@mnemosyne-plugins/mnemo-reader', manifest });
    expect(launchWindow).not.toHaveBeenCalled();
  });

  it("an orb's launch says so on the event, so the canvas lands it beside her (doc 159 §7)", async () => {
    const manifest = { displayName: 'Atlas', widgets: [{ id: 'main', name: 'Atlas' }] };
    installed('mnemo-atlas', manifest);
    const box = captureCartridge();

    await launchAppById('mnemo-atlas', { besideOrb: true });

    expect(box.detail).toEqual({ id: 'mnemo-atlas', manifest, besideOrb: true });
  });

  it('opens a standalone window when the manifest declares no widgets', async () => {
    // The canvas path would mount zero widgets — a launch that silently does nothing.
    installed('@mnemosyne-plugins/solo', { displayName: 'Solo', entrypoints: { renderer: 'index.html' } });
    launchWindow.mockResolvedValue({ success: true });

    const res = await launchAppById('@mnemosyne-plugins/solo');

    expect(res.success).toBe(true);
    expect(launchWindow).toHaveBeenCalledWith('@mnemosyne-plugins/solo');
  });

  it('treats an empty widgets array as standalone, not as a canvas cartridge', async () => {
    installed('@mnemosyne-plugins/empty', { widgets: [] });
    launchWindow.mockResolvedValue({ success: true });

    await launchAppById('@mnemosyne-plugins/empty');

    expect(launchWindow).toHaveBeenCalledWith('@mnemosyne-plugins/empty');
  });

  it('refuses an uninstalled app instead of opening an empty window', async () => {
    // A sandbox vault outlives its app by design (doc 58 §4), so its tile
    // pointing at a gone app is an ordinary state.
    getInstalled.mockResolvedValue({ success: true, plugins: [{ id: '@mnemosyne-plugins/other' }] });

    const res = await launchAppById('@mnemosyne-plugins/uninstalled');

    expect(res).toEqual({ success: false, error: 'NOT_INSTALLED' });
    expect(launchWindow).not.toHaveBeenCalled();
  });

  it('passes the license verdicts through untranslated, for the caller to word', async () => {
    installed('@mnemosyne-plugins/premium', {});
    launchWindow.mockResolvedValue({ success: false, error: 'LICENSE_REQUIRED' });
    expect(await launchAppById('@mnemosyne-plugins/premium')).toMatchObject({ error: 'LICENSE_REQUIRED' });

    launchWindow.mockResolvedValue({ success: false, error: 'FOUNDERS_REQUIRED' });
    expect(await launchAppById('@mnemosyne-plugins/premium')).toMatchObject({ error: 'FOUNDERS_REQUIRED' });
  });

  it('reports a thrown launch as FAILED rather than swallowing it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    installed('@mnemosyne-plugins/solo', {});
    launchWindow.mockRejectedValue(new Error('ipc down'));

    const res = await launchAppById('@mnemosyne-plugins/solo');

    expect(res.success).toBe(false);
    expect(res.error).toBe('FAILED');
    expect(console.error).toHaveBeenCalled();
  });

  it('reports a failed plugin read as FAILED, never as "not installed"', async () => {
    // Mapping a dead IPC to NOT_INSTALLED would tell the human their app is gone.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getInstalled.mockRejectedValue(new Error('boom'));

    expect(await launchAppById('@mnemosyne-plugins/whatever')).toMatchObject({ error: 'FAILED' });
  });

  it('reports a REFUSED plugin read as FAILED too, and carries the reason', async () => {
    // 🪤 The case above only covered a read that THROWS. `plugins:getInstalled`
    // is an IPC handler, and rule 8 says those return `{ success, error }` and
    // never throw — so the shape that actually happens fell straight through to
    // the `NOT_INSTALLED` below it. The intent was already written in the
    // comment above; only the throwing half of it was ever exercised.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getInstalled.mockResolvedValue({ success: false, error: 'PLUGIN_DIR_UNREADABLE' });

    const res = await launchAppById('@mnemosyne-plugins/whatever');

    expect(res.error, 'a read we could not make is not a verdict on their disk').toBe('FAILED');
    expect(res.detail).toContain('PLUGIN_DIR_UNREADABLE');
  });

  it('still says NOT_INSTALLED when the list was read and the app is absent', async () => {
    // The other half of the same rule: a successful read that finds nothing IS
    // a verdict, and must keep saying so.
    getInstalled.mockResolvedValue({ success: true, plugins: [{ id: '@other/app' }] });

    expect(await launchAppById('@mnemosyne-plugins/whatever'))
      .toEqual({ success: false, error: 'NOT_INSTALLED' });
  });
});

describe('a launch an agent asked for (doc 149 §9)', () => {
  it('opens the app but never counts as the person choosing it', async () => {
    localStorage.clear();
    installed('@x/crm', { displayName: 'CRM', widgets: [{ id: 'main', name: 'CRM' }] });
    expect((await launchAppById('@x/crm', { byAgent: true })).success).toBe(true);
    expect(topLaunchedIds(5)).toEqual([]);
    await launchAppById('@x/crm');
    expect(topLaunchedIds(5)).toEqual(['@x/crm']);
  });
});
