// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.showUpdate — a cartridge's « open the Hub » on its update
 * line lands on ITS page (doc 142 §4.2), and the bridge action says whether a
 * Hub heard it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';
import { openHubAt, OPEN_HUB_EVENT, takePendingHubApp } from '../../lib/hubDeepLink';
import { cartridgeActions } from '../../hooks/pluginBridge/pluginCartridgeActions';

const APP = {
  id: '@mnemo/demo', name: 'demo', displayName: 'Demo App', developer: 'yaka', version: '2.0.0', icon: '◆',
  description: 'Demo App description.', category: 'Productivity', target: 'widget', tier: 'free',
  gitUrl: 'https://github.com/yaka/demo',
};

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [APP], version: '1', verified: true, source: 'network' } });
  mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 0, allowed: true } });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  mockMnemo.license.getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
  takePendingHubApp();
});
afterEach(() => { cleanup(); });

describe('hub.showUpdate', () => {
  it('opens the page of the cartridge that asked, by the id the bridge gives', async () => {
    const canvasRef = createRef<HTMLDivElement>();
    await act(async () => {
      render(<MnemohubWidget id={'mnemohub' as never} initialX={0} initialY={0} zIndex={1} canvasRef={canvasRef} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />);
    });
    await screen.findByText('Demo App');
    await act(async () => { openHubAt('@mnemo/demo'); });
    expect(await screen.findByRole('dialog', { name: 'Demo App' })).toBeInTheDocument();
  });

  it('a cartridge installed from a repository, off the catalog, gets its page too (MnemoLingua is one)', async () => {
    mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [
      { id: '@mnemosyne-plugins/mnemo-lingua', version: '0.2.3', manifest: { displayName: 'MnemoLingua', version: '0.2.3' } },
    ] });
    const canvasRef = createRef<HTMLDivElement>();
    await act(async () => {
      render(<MnemohubWidget id={'mnemohub' as never} initialX={0} initialY={0} zIndex={1} canvasRef={canvasRef} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />);
    });
    await screen.findByText('Demo App');
    await act(async () => { openHubAt('@mnemosyne-plugins/mnemo-lingua'); });
    expect(await screen.findByRole('dialog', { name: 'MnemoLingua' })).toBeInTheDocument();
  });

  it('says « opened » only when the canvas answered, and clears what nobody took', () => {
    expect(openHubAt('@x/y')).toBe('unheard');
    expect(takePendingHubApp()).toBeNull();
    const answer = (e: Event) => { (e as CustomEvent<{ outcome?: string }>).detail.outcome = 'opened'; };
    window.addEventListener(OPEN_HUB_EVENT, answer);
    try {
      expect(openHubAt('@x/y')).toBe('opened');
      expect(takePendingHubApp()).toBe('@x/y');
    } finally {
      window.removeEventListener(OPEN_HUB_EVENT, answer);
    }
  });

  it('the bridge action is ungated, uses the caller id, and reports what happened', async () => {
    const action = cartridgeActions['hub.showUpdate']!;
    expect(action.permission).toBeUndefined();
    const seen: string[] = [];
    const answer = (e: Event) => { seen.push(takePendingHubApp() ?? ''); (e as CustomEvent<{ outcome?: string }>).detail.outcome = 'opened'; };
    window.addEventListener(OPEN_HUB_EVENT, answer);
    try {
      expect(await action.handler({ pluginId: '@me/cart', payload: { appId: '@someone/else' }, fromFocusedFrame: true } as never)).toEqual({ opened: true });
      expect(seen).toEqual(['@me/cart']);
    } finally {
      window.removeEventListener(OPEN_HUB_EVENT, answer);
    }
    expect(await action.handler({ pluginId: '@me/cart', payload: {}, fromFocusedFrame: true } as never)).toEqual({ opened: false });
  });
});
