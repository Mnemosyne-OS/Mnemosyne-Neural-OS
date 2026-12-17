// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevStationWidget — who is connected, and the app in development shown live
 * (doc 131 lot 0). The two kinds of « nothing » stay two sentences.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));

import DevStationWidget from './DevStationWidget';
import { publishCards } from '../../canvas/cockpit/cockpitStore';
import { RELOAD_CARTRIDGE_EVENT, markReloadHeard } from '../../../lib/cartridgeReload';

const shell = {
  id: 'dev-station', initialX: 0, initialY: 0, zIndex: 1, canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
} as unknown as React.ComponentProps<typeof DevStationWidget>;
const sdk = () => window.mnemo.sdkApps.list as unknown as ReturnType<typeof vi.fn>;
const installed = () => window.mnemo.plugins.getInstalled as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  sdk().mockReset();
  installed().mockReset();
  installed().mockResolvedValue({ success: true, plugins: [] });
});

describe('DevStationWidget', () => {
  it('lists every registered app, live or not, with its permissions', async () => {
    sdk().mockResolvedValue({ success: true, data: [
      { id: 'mnemosyne-mcp', name: 'Mnemosyne MCP', version: '2', scopes: ['vault:read:DEV', 'todo:write'], connections: 2, firstParty: true },
      { id: 'widget-party', name: 'Widget Party', version: '0.1', scopes: ['widget:create'], connections: 0, firstParty: false },
    ] });
    render(<DevStationWidget {...shell} />);
    const rows = await screen.findAllByTestId('dev-station-app');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toMatch(/Mnemosyne MCP.*Permissions: 2.*2 live/);
    // A registered app with no live connection is still LISTED (its token may work).
    expect(rows[1]?.textContent).toMatch(/Widget Party.*not connected/);
  });

  it('« could not read » and « no app » are two sentences', async () => {
    sdk().mockResolvedValueOnce({ success: false, error: 'REGISTRY_DOWN' });
    const a = render(<DevStationWidget {...shell} />);
    expect(await screen.findByText('REGISTRY_DOWN')).toBeTruthy();
    expect(screen.queryByText('No app has registered yet.')).toBeNull();
    a.unmount();
    sdk().mockResolvedValue({ success: true, data: [] });
    render(<DevStationWidget {...shell} />);
    expect(await screen.findByText('No app has registered yet.')).toBeTruthy();
  });

  it('shows the agent sessions that published a card, with the host\x27s last sign of life', async () => {
    sdk().mockResolvedValue({ success: true, data: [] });
    publishCards('agent:s-42', [{ id: 's-42', title: 'Refonte du bureau Dev', state: 'working' }]);
    render(<DevStationWidget {...shell} />);
    const s = await screen.findAllByTestId('dev-station-session');
    expect(s.some((el) => /Refonte du bureau Dev.*last sign of life/.test(el.textContent ?? ''))).toBe(true);
  });

  it('lists only cartridges in DEVELOPMENT, launches one on the board and reloads its frame', async () => {
    sdk().mockResolvedValue({ success: true, data: [] });
    installed().mockResolvedValue({ success: true, plugins: [
      { id: 'mnemo-crm', name: 'mnemo-crm', dev: true, version: '0.3.0', manifest: { displayName: 'CRM pro', widgets: [{ id: 'main', name: 'CRM' }], entrypoints: { renderer: 'http://localhost:5230' } } },
      { id: 'hub-app', name: 'hub-app', dev: false },
    ] });
    const launched: unknown[] = [];
    const reloads: unknown[] = [];
    const onLaunch = (e: Event) => launched.push((e as CustomEvent).detail);
    const onReload = (e: Event) => { reloads.push((e as CustomEvent).detail.pluginId); markReloadHeard(e); };
    window.addEventListener('mnemo:launch-cartridge', onLaunch);
    window.addEventListener(RELOAD_CARTRIDGE_EVENT, onReload);
    try {
      render(<DevStationWidget {...shell} />);
      const rows = await screen.findAllByTestId('dev-station-cartridge');
      expect(rows).toHaveLength(1);
      expect(rows[0]?.textContent).toMatch(/CRM pro · 0\.3\.0/);
      fireEvent.click(screen.getByText('Launch'));
      await waitFor(() => expect(launched).toHaveLength(1));
      fireEvent.click(screen.getByText('Reload'));
      expect(reloads).toEqual(['mnemo-crm']);
      // A window heard it: nothing to say.
      expect(screen.queryByText(/nothing to reload/)).toBeNull();
    } finally {
      window.removeEventListener('mnemo:launch-cartridge', onLaunch);
      window.removeEventListener(RELOAD_CARTRIDGE_EVENT, onReload);
    }
  });

  it('a cartridge list that could not be read says so, and « none » says where to link one', async () => {
    sdk().mockResolvedValue({ success: true, data: [] });
    installed().mockResolvedValueOnce({ success: false, error: 'PLUGINS_DOWN' });
    const a = render(<DevStationWidget {...shell} />);
    expect(await screen.findByText('PLUGINS_DOWN')).toBeTruthy();
    a.unmount();
    render(<DevStationWidget {...shell} />);
    expect(await screen.findByText(/No cartridge in development/)).toBeTruthy();
  });

  it('« Reload » with no window of that cartridge open SAYS so (the agent door answers NOT_OPEN)', async () => {
    sdk().mockResolvedValue({ success: true, data: [] });
    installed().mockResolvedValue({ success: true, plugins: [
      { id: 'mnemo-crm', name: 'mnemo-crm', dev: true, manifest: { displayName: 'CRM pro', entrypoints: { renderer: 'http://localhost:5230' } } },
    ] });
    render(<DevStationWidget {...shell} />);
    await screen.findAllByTestId('dev-station-cartridge');
    fireEvent.click(screen.getByText('Reload'));
    expect(await screen.findByText(/nothing to reload/)).toBeTruthy();
  });

  it('a cartridge whose renderer is a built file is marked: « Launch » shows the build, not a dev server', async () => {
    sdk().mockResolvedValue({ success: true, data: [] });
    installed().mockResolvedValue({ success: true, plugins: [
      { id: 'atlas', name: 'atlas', dev: true, manifest: { displayName: 'Atlas', entrypoints: { renderer: 'index.html' } } },
      { id: 'mnemo-crm', name: 'mnemo-crm', dev: true, manifest: { displayName: 'CRM pro', entrypoints: { renderer: 'http://localhost:5230' } } },
    ] });
    render(<DevStationWidget {...shell} />);
    const rows = await screen.findAllByTestId('dev-station-cartridge');
    expect(rows[0]?.textContent).toMatch(/Atlas.*Built file/);
    expect(rows[1]?.textContent).not.toMatch(/Built file/);
  });

  it('the « last sign of life » moves with the host clock even when the SDK bridge rejects', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const T0 = 1_760_000_000_000;
    let clock = T0;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      sdk().mockRejectedValue(new Error('BRIDGE_DOWN'));
      publishCards('agent:s-clock', [{ id: 's-clock', title: 'Clock session', state: 'working' }]);
      render(<DevStationWidget {...shell} />);
      const find = () => screen.getAllByTestId('dev-station-session').find((r) => /Clock session/.test(r.textContent ?? ''));
      await waitFor(() => expect(find()).toBeTruthy());
      const before = find()?.textContent;
      clock = T0 + 12 * 60_000;
      await act(async () => { vi.advanceTimersByTime(5_000); });
      expect(find()?.textContent).not.toBe(before);
      expect(find()?.textContent).toMatch(/12/);
    } finally {
      now.mockRestore();
      vi.useRealTimers();
    }
  });
});
