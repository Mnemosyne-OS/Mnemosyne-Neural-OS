// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PhoneBoxWidget.test.tsx — the PhoneBox window (doc 263 lot 1): its three
 * states, the computer without PhoneBox, and the remotes with broken calls.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import PhoneBoxWidget from '../PhoneBoxWidget';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));
const props = {} as ComponentProps<typeof PhoneBoxWidget>;
const overview = () => window.mnemo.phonebox.overview as unknown as ReturnType<typeof vi.fn>;
const openExternal = () => window.mnemo.openExternal as unknown as ReturnType<typeof vi.fn>;

const READY = {
  reachable: true, port: 8765, version: '0.9.30', link: 'ready', followApp: true, homePage: 'mn-bureau', checked: true,
  phone: { connected: true, via: 'USB', model: 'samsung SM-T555' },
  remotes: [
    { pageId: 'mnemo', title: 'Atlas', shown: true, inSwipe: false, apps: [{ cartridgeId: '@x/atlas', name: 'Atlas' }], calls: 9, broken: [] },
    { pageId: 'gev', title: 'Cockpit', shown: true, inSwipe: false, apps: [{ cartridgeId: '@x/gev', name: 'GEV' }], calls: 12,
      broken: [{ where: 'Radar', cartridgeId: '@x/gev', action: 'radar', problem: 'action-missing' }] },
  ],
};

beforeEach(() => {
  overview().mockReset();
  if (!vi.isMockFunction(window.mnemo.openExternal)) (window.mnemo as unknown as Record<string, unknown>).openExternal = vi.fn();
  openExternal().mockReset().mockResolvedValue({ success: true });
});

describe('PhoneBoxWidget', () => {
  it('shows the phone, the link and each remote, and names the command that no longer exists', async () => {
    overview().mockResolvedValue({ success: true, data: READY });
    render(<PhoneBoxWidget {...props} />);
    expect(await screen.findByText('Cockpit')).toBeTruthy();
    expect(screen.getByText('samsung SM-T555 connected · USB')).toBeTruthy();
    expect(screen.getByText('Linked to Mnemosyne OS')).toBeTruthy();
    expect(screen.getByText('1 commands no longer match an app.')).toBeTruthy();
    expect(screen.getByText('Radar: radar no longer exists')).toBeTruthy();
    expect(screen.getAllByText('Opened by a button')).toHaveLength(2);
  });

  it('opens PhoneBox own settings on its port for everything this window does not set', async () => {
    overview().mockResolvedValue({ success: true, data: READY });
    render(<PhoneBoxWidget {...props} />);
    fireEvent.click(await screen.findByText('Advanced settings'));
    expect(openExternal()).toHaveBeenCalledWith('http://127.0.0.1:8765/');
  });

  it('says what PhoneBox is on a computer where it does not answer', async () => {
    overview().mockResolvedValue({ success: true, data: { reachable: false, port: 8765 } });
    render(<PhoneBoxWidget {...props} />);
    expect(await screen.findByText('PhoneBox does not answer on this computer (port 8765).')).toBeTruthy();
    fireEvent.click(screen.getByText('Get PhoneBox'));
    expect(openExternal()).toHaveBeenCalledWith('https://github.com/ersinkoc/phonebox');
  });

  it('shows the error and reads again on Refresh', async () => {
    overview().mockResolvedValueOnce({ success: false, error: 'PHONEBOX_HTTP_500: /api/settings' }).mockResolvedValueOnce({ success: true, data: READY });
    render(<PhoneBoxWidget {...props} />);
    expect(await screen.findByText('PHONEBOX_HTTP_500: /api/settings')).toBeTruthy();
    fireEvent.click(screen.getByText('Refresh'));
    expect(await screen.findByText('Cockpit')).toBeTruthy();
    expect(overview()).toHaveBeenCalledTimes(2);
  });
});
