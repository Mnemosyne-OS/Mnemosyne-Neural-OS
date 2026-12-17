// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PluginStandaloneHost.test.tsx — the standalone cartridge window's own chrome.
 *
 * This host had no test at all, and three of the four strings it can put on
 * screen were hardcoded English literals ("⚠️ Standalone Plugin Error",
 * "Booting dev server for X...", "Loading interface...") in a file that already
 * used `t()` one line below. In a standalone window those ARE the whole screen:
 * the only thing a Spanish user reads while a cartridge boots, and the only
 * thing they read when it refuses to.
 *
 * What is asserted here is the wiring, not the wording: the strings come out of
 * the locale bundle and the name is interpolated into the boot line.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
import { StrictMode } from 'react';
import { resetDevServerLeasesForTests, STOP_GRACE_MS } from '../../lib/devServerLease';
import PluginStandaloneHost from './PluginStandaloneHost';
import en from '../../i18n/locales/en.json';

const getInstalled = vi.mocked(window.mnemo.plugins.getInstalled);
const startDevServer = vi.mocked(window.mnemo.plugins.startDevServer);

/** One installed cartridge, in the shape `plugins.getInstalled` answers with. */
type InstalledRow = NonNullable<Awaited<ReturnType<typeof window.mnemo.plugins.getInstalled>>['plugins']>[number];
const installed = (id: string, displayName: string): InstalledRow => ({
  id,
  absolutePath: `C:/carts/${id}`,
  manifest: {
    name: id, displayName, version: '1.0.0', permissions: [],
    updateStrategy: 'manual', entrypoints: { renderer: 'index.html' },
  },
} as unknown as InstalledRow);

beforeEach(() => {
  getInstalled.mockResolvedValue({ success: true, plugins: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('PluginStandaloneHost — the window says it in the user\'s language', () => {
  it('a cartridge that cannot be found shows the LOCALISED error, with the reason', async () => {
    render(<PluginStandaloneHost pluginId="@acme/ghost" />);
    // The warning glyph sits in its own text node beside the t() string, so the
    // span carries two children and only a regex over textContent matches it.
    await screen.findByText(new RegExp(en.plugins.standaloneError));
    // The reason underneath is the raw failure, deliberately not translated.
    expect(screen.getByText('Plugin @acme/ghost not found')).toBeTruthy();
  });

  it('a dev server that refuses to start shows ITS error, never a blank loader', async () => {
    getInstalled.mockResolvedValue({ success: true, plugins: [installed('@acme/pheme', 'Pheme')] });
    startDevServer.mockResolvedValue({ success: false, portReady: false, error: 'PORT_IN_USE' });
    render(<PluginStandaloneHost pluginId="@acme/pheme" />);
    // The warning glyph sits in its own text node beside the t() string, so the
    // span carries two children and only a regex over textContent matches it.
    await screen.findByText(new RegExp(en.plugins.standaloneError));
    expect(screen.getByText('PORT_IN_USE')).toBeTruthy();
  });

  it('while the dev server boots, the line NAMES the cartridge', async () => {
    getInstalled.mockResolvedValue({ success: true, plugins: [installed('@acme/pheme', 'Pheme')] });
    // Never resolves: the boot line is the whole screen for as long as this hangs.
    startDevServer.mockImplementation(() => new Promise(() => {}));
    render(<PluginStandaloneHost pluginId="@acme/pheme" />);
    await screen.findByText(en.plugins.bootingDevServer.replace('{name}', 'Pheme'));
  });

  it('before the cartridge is even known, the loader uses the locale string', async () => {
    // getInstalled hanging: no plugin yet, so the generic line is what shows.
    getInstalled.mockImplementation(() => new Promise(() => {}));
    render(<PluginStandaloneHost pluginId="@acme/pheme" />);
    await screen.findByText(en.plugins.loadingInterface);
  });

  it('the standalone window names the cartridge in the OS title bar', async () => {
    getInstalled.mockResolvedValue({ success: true, plugins: [installed('@acme/pheme', 'Pheme')] });
    startDevServer.mockResolvedValue({ success: true, portReady: true });
    const before = document.title;
    const view = render(<PluginStandaloneHost pluginId="@acme/pheme" />);
    await waitFor(() => expect(document.title).toBe('Pheme — Mnemosyne OS'));
    view.unmount();
    expect(document.title).toBe(before);
  });
});

describe('PluginStandaloneHost — the dev server survives a remount', () => {
  const stopDevServer = vi.mocked(window.mnemo.plugins.stopDevServer);
  beforeEach(() => {
    vi.useFakeTimers();
    resetDevServerLeasesForTests();
    getInstalled.mockResolvedValue({ success: true, plugins: [installed('@acme/pheme', 'Pheme')] });
    startDevServer.mockResolvedValue({ success: true, portReady: true });
  });
  afterEach(() => {
    cleanup();
    resetDevServerLeasesForTests();
    vi.useRealTimers();
  });

  async function settle() {
    await act(async () => { await vi.advanceTimersByTimeAsync(STOP_GRACE_MS * 3); });
  }

  it('StrictMode mount → unmount → mount never stops the server', async () => {
    render(<StrictMode><PluginStandaloneHost pluginId="@acme/pheme" /></StrictMode>);
    await settle();
    expect(startDevServer).toHaveBeenCalledWith('@acme/pheme');
    expect(stopDevServer).not.toHaveBeenCalled();
  });

  it('closing the main window stops it, after the grace', async () => {
    const view = render(<StrictMode><PluginStandaloneHost pluginId="@acme/pheme" /></StrictMode>);
    await settle();
    act(() => view.unmount());
    await settle();
    expect(stopDevServer).toHaveBeenCalledTimes(1);
  });

  it('closing an EXTRA window never stops the server the others use', async () => {
    const view = render(<StrictMode><PluginStandaloneHost pluginId="@acme/pheme" instance="2" /></StrictMode>);
    await settle();
    act(() => view.unmount());
    await settle();
    expect(stopDevServer).not.toHaveBeenCalled();
  });
});
