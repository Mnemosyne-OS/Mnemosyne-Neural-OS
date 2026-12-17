// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PluginWidget.codeChange.test.tsx — a cartridge widget on the canvas follows
 * its code: reloaded after an update, closed after an uninstall.
 *
 * Field report 2026-09-25: after MnemoHermes was uninstalled its open surface
 * kept calling the bridge with an id main no longer knew, every 2 s.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { createRef } from 'react';
import { PluginWidget } from './PluginWidget';
import { mockMnemo } from '../../../../test/setup';
import { requestCartridgeReload } from '../../lib/cartridgeReload';

type Changed = (e: { pluginId: string; kind: 'updated' | 'uninstalled' }) => void;
let emit: Changed = () => {};
const unsubscribe = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.plugins.onChanged.mockImplementation((cb: Changed) => { emit = cb; return unsubscribe; });
});
afterEach(() => {
  cleanup();
  mockMnemo.plugins.onChanged.mockImplementation(() => () => {});
});

async function mount(onClose = vi.fn()) {
  await act(async () => {
    render(
      <PluginWidget
        id={'plugin-@x/hermes-main' as never}
        pluginId="@x/hermes" pluginName="Hermes" widgetName="main"
        entrypointUrl="mnemo-plugin://hermes/index.html"
        initialX={0} initialY={0} zIndex={1}
        canvasRef={createRef<HTMLDivElement>()} others={[]}
        onClose={onClose} onFocus={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
      />,
    );
  });
  return onClose;
}

describe('PluginWidget — its code changed on disk', () => {
  it('closes when ITS cartridge is uninstalled, and only then', async () => {
    const onClose = await mount();
    act(() => emit({ pluginId: '@x/other', kind: 'uninstalled' }));
    expect(onClose).not.toHaveBeenCalled();
    act(() => emit({ pluginId: '@x/hermes', kind: 'uninstalled' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('remounts its frame onto the new files after an update', async () => {
    await mount();
    const before = screen.getByTitle('Hermes');
    await act(async () => emit({ pluginId: '@x/hermes', kind: 'updated' }));
    const after = await screen.findByTitle('Hermes');
    expect(after).not.toBe(before);
  });

  // doc 201: « Allow » / « Withdraw » in the store send `updated`. The tile
  // asks main again what to serve, so it follows the new answer.
  it('after an update it asks main again and loads what main now serves', async () => {
    mockMnemo.plugins.startDevServer.mockResolvedValueOnce({ success: true, portReady: true });
    await mount();
    expect(screen.getByTitle('Hermes').getAttribute('src')).toMatch(/^mnemo-plugin:\/\/hermes\/index\.html/);
    mockMnemo.plugins.startDevServer.mockResolvedValueOnce({ success: true, portReady: true, url: 'http://localhost:6100/index.html' });
    await act(async () => emit({ pluginId: '@x/hermes', kind: 'updated' }));
    const served = await screen.findByTitle('Hermes');
    expect(mockMnemo.plugins.startDevServer).toHaveBeenCalledTimes(2);
    expect(served.getAttribute('src')).toMatch(/^http:\/\/localhost:6100\/index\.html\?/);
    // Withdrawn: back to the static files, never the dead server's address.
    mockMnemo.plugins.startDevServer.mockResolvedValueOnce({ success: true, portReady: true });
    await act(async () => emit({ pluginId: '@x/hermes', kind: 'updated' }));
    await screen.findByTitle('Hermes');
    expect(screen.getByTitle('Hermes').getAttribute('src')).toMatch(/^mnemo-plugin:\/\/hermes\/index\.html/);
  });

  it('unsubscribes when it leaves the canvas', async () => {
    await mount();
    cleanup();
    expect(unsubscribe).toHaveBeenCalled();
  });
});

describe('PluginWidget — « Reload » from the Dev station (doc 131)', () => {
  it('remounts ITS frame on a reload request, and ignores a request for another cartridge', async () => {
    await mount();
    const before = screen.getByTitle('Hermes');
    let heard: boolean | undefined;
    act(() => { heard = requestCartridgeReload('@x/other'); });
    expect(screen.getByTitle('Hermes')).toBe(before);
    expect(heard).toBe(false);
    await act(async () => { heard = requestCartridgeReload('@x/hermes'); });
    // The window says it heard: the Dev station's « nothing is open » stays silent.
    expect(heard).toBe(true);
    expect(await screen.findByTitle('Hermes')).not.toBe(before);
  });
});
