// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.honesty.test.tsx — what the store says when it does not know.
 *
 * Each case is a screen that used to state something nobody measured: an empty
 * store over a refused catalog, "up to date" over a failed read, a free slot
 * over an unread quota, a lock over an unread license, counts over cards that
 * were not on screen. Exercised on the mounted widget, where the wiring lives.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';

function catalogApp(id: string, displayName: string, over: Record<string, unknown> = {}) {
  return {
    id, name: id.split('/')[1], displayName, developer: 'yaka', version: '2.0.0', icon: '◆',
    description: `${displayName} description.`, category: 'Productivity', target: 'widget',
    tier: 'free', gitUrl: `https://github.com/yaka/${id}`, ...over,
  };
}

const APP = catalogApp('@mnemo/demo', 'Demo App');
const PREMIUM = catalogApp('@mnemo/pro', 'Pro App', { tier: 'premium' });
const PACK = catalogApp('@mnemo/law', 'Law Pack', { category: 'Memory' });

function serveCatalog(apps: unknown[]) {
  mockMnemo.catalog.get.mockResolvedValue({
    success: true,
    data: { apps, version: '1', verified: true, source: 'network' },
  });
}

beforeEach(() => {
  // 🪤 `clearAllMocks` forgets CALLS, not implementations: every mock this
  // file steers is put back to its default here, by hand.
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  serveCatalog([APP, PREMIUM, PACK]);
  mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 0, allowed: true } });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  mockMnemo.license.getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
});
afterEach(() => { cleanup(); });

async function renderHub(waitFor: string | null = 'Demo App') {
  const canvasRef = createRef<HTMLDivElement>();
  await act(async () => {
    render(
      <MnemohubWidget
        id={'mnemohub' as never}
        initialX={0} initialY={0} zIndex={1}
        canvasRef={canvasRef} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()}
        onResizeEnd={vi.fn()} onGuide={vi.fn()}
      />,
    );
  });
  if (waitFor) await screen.findByText(waitFor);
}

const openTab = async (name: RegExp) => {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
};

describe('a refused catalog read', () => {
  it('🚨 says the store is unreachable, on Apps and on Memory Packs, never "empty" or "coming soon"', async () => {
    mockMnemo.catalog.get.mockResolvedValue({ success: false, error: 'GATE_DOWN' });
    await renderHub(null);
    expect(await screen.findByText(/can't reach the mnemohub store/i)).toBeInTheDocument();
    await openTab(/^memory packs$/i);
    expect(screen.getByText(/can't reach the mnemohub store/i)).toBeInTheDocument();
    expect(screen.queryByText(/no pack listed yet/i)).not.toBeInTheDocument();
  });
});

describe('the update check', () => {
  it('🚨 a catalog that fails during the check is a failed check, never "up to date"', async () => {
    await renderHub();
    mockMnemo.catalog.get.mockResolvedValue({ success: false, error: 'GATE_DOWN' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /check updates/i })); });
    expect(await screen.findByText(/update check failed/i)).toBeInTheDocument();
    expect(screen.queryByText(/everything is up to date/i)).not.toBeInTheDocument();
  });
});

describe('an unread license', () => {
  it('🚨 locks nothing while main has not answered', async () => {
    mockMnemo.license.getStatus.mockReturnValue(new Promise(() => { /* never answers */ }));
    await renderHub();
    const card = screen.getByText('Pro App').closest('.hub-app-card') as HTMLElement;
    expect(within(card).queryByText(/🔒/)).not.toBeInTheDocument();
  });

  it('a license READ as absent still locks the premium card', async () => {
    await renderHub();
    const card = screen.getByText('Pro App').closest('.hub-app-card') as HTMLElement;
    expect(await within(card).findAllByText(/🔒/)).not.toHaveLength(0);
  });
});

describe('the free external slot', () => {
  it('🚨 an unread quota states the rule and offers the press, never "used"', async () => {
    mockMnemo.plugins.externalStatus.mockResolvedValue({ success: false, error: 'IPC' });
    mockMnemo.license.getStatus.mockResolvedValue({ success: true, data: { licensed: true, source: 'NFT' } });
    await renderHub();
    expect(screen.getByText(/1 free without a license/i)).toBeInTheDocument();
    expect(screen.queryByText(/the free one is used/i)).not.toBeInTheDocument();
  });

  it('a slot main reports as taken says so', async () => {
    mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 1, allowed: false } });
    await renderHub();
    expect(await screen.findByText(/the free one is used/i)).toBeInTheDocument();
  });
});

describe('counts', () => {
  it('🚨 a status pill counts the cards it would show under the filters in force', async () => {
    mockMnemo.plugins.getInstalled.mockResolvedValue({
      success: true,
      plugins: [
        { id: '@mnemo/demo', version: '2.0.0', dev: false, linked: false },
        // Linked by hand: installed, but no signed catalog vouches for it.
        { id: '@me/mine', version: '0.1.0', dev: true, linked: true, manifest: { displayName: 'Mine' } },
      ],
    });
    await renderHub();
    const pill = () => within(screen.getByTestId('hub-store-toolbar')).getByRole('button', { name: /^installed/i });
    await screen.findByText('Mine');
    expect(within(pill()).getByText('2')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /official/i })); });
    expect(within(pill()).getByText('1')).toBeInTheDocument();
  });

  it('« Not installed » is no longer a pill: « All » already shows those apps', async () => {
    await renderHub();
    expect(within(screen.getByTestId('hub-store-toolbar')).queryByRole('button', { name: /^not installed/i })).not.toBeInTheDocument();
  });

  it('🚨 a pack waiting for an update is announced on Memory Packs, not on Apps', async () => {
    mockMnemo.plugins.getInstalled.mockResolvedValue({
      success: true,
      plugins: [{ id: '@mnemo/law', version: '1.0.0', dev: false, linked: false, manifest: { displayName: 'Law Pack' } }],
    });
    await renderHub();
    expect(screen.queryByText(/update\(s\) available/i)).not.toBeInTheDocument();
    await openTab(/^memory packs$/i);
    expect(screen.getByText(/update\(s\) available/i)).toBeInTheDocument();
  });
});
