// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.packs.test.tsx — the two shelves of the store (doc 135).
 *
 * A Memory cartridge (public data turned into memory) is listed in the Memory
 * Packs tab and never in Apps; a category this client does not know moves the
 * app to the fallback category, it never makes it disappear. Both rules live in
 * the wiring of the widget, so they are exercised on the mounted widget.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';

function catalogApp(id: string, displayName: string, category: string) {
  return {
    id, name: id.split('/')[1], displayName, developer: 'yaka', version: '1.0.0', icon: '◆',
    description: `${displayName} description.`, category, type: 'widget', gitUrl: `https://github.com/yaka/${id}`,
  };
}

const APP = catalogApp('@mnemo/demo', 'Demo App', 'Productivity');
const PACK = catalogApp('@mnemo/law', 'Law Pack', 'Memory');
const ODD = catalogApp('@mnemo/odd', 'Odd App', 'Astrology');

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
  serveCatalog([APP, PACK, ODD]);
  mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 0, allowed: true } });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  // A knowledge root is already chosen here: the first-pack question has its
  // own file (MnemohubWidget.knowledgeRoot.test.tsx).
  mockMnemo.knowledge.getRoot.mockResolvedValue({ success: true, data: { reading: { state: 'set', path: '/k' }, suggested: '/k' } });
});
afterEach(() => { cleanup(); });

async function renderHub() {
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
  await screen.findByText('Demo App');
}

async function openPacks() {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^memory packs$/i })); });
}

describe('the Memory Packs tab', () => {
  it('🚨 a linked pack stays on screen when the catalog lands (no « no pack » flash)', async () => {
    // The installed sync builds the local card first; then the catalog arrives.
    // The next sync never answers, so only the catalog's own merge can keep it.
    let landCatalog: (v: unknown) => void = () => {};
    mockMnemo.catalog.get.mockReturnValue(new Promise(r => { landCatalog = r; }));
    mockMnemo.plugins.getInstalled
      .mockResolvedValueOnce({ success: true, plugins: [
        { id: '@me/mind', linked: true, dev: true, manifest: { displayName: 'Mind Pack', version: '0.1.0', category: 'Memory' } },
      ] })
      .mockReturnValue(new Promise(() => {}));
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
    await openPacks();
    expect(await screen.findByText('Mind Pack')).toBeInTheDocument();
    await act(async () => {
      landCatalog({ success: true, data: { apps: [APP], version: '1', verified: true, source: 'network' } });
    });
    expect(screen.getByText('Mind Pack')).toBeInTheDocument();
    expect(screen.queryByText(/no pack listed yet/i)).not.toBeInTheDocument();
  });

  it('🎭 while the catalog is slow, the tab counts the real seconds', async () => {
    mockMnemo.catalog.get.mockReturnValue(new Promise(() => {}));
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
    await openPacks();
    expect(await screen.findByText(/^\d+ s$/, {}, { timeout: 5000 })).toBeInTheDocument();
  }, 10000);

  it('🚨 a Memory cartridge is listed in Memory Packs, with the install button of any card', async () => {
    await renderHub();
    await openPacks();
    const card = screen.getByText('Law Pack').closest('.hub-app-card') as HTMLElement;
    expect(card).toBeInTheDocument();
    // The ordinary cards stay on their own shelf.
    expect(screen.queryByText('Demo App')).not.toBeInTheDocument();
    expect(screen.queryByText('Odd App')).not.toBeInTheDocument();
    // A listed pack replaces the empty-state panel.
    expect(screen.queryByText(/no pack listed yet/i)).not.toBeInTheDocument();
  });

  it('🚨 its Get button installs it, through the same door as an app', async () => {
    await renderHub();
    await openPacks();
    const card = screen.getByText('Law Pack').closest('.hub-app-card') as HTMLElement;
    await act(async () => { fireEvent.click(within(card).getByRole('button', { name: /get app/i })); });
    expect(mockMnemo.plugins.install).toHaveBeenCalledWith('@mnemo/law', PACK.gitUrl);
  });

  it('🚨 the header search filters the packs too', async () => {
    await renderHub();
    await openPacks();
    const search = screen.getByPlaceholderText(/search/i);
    await act(async () => { fireEvent.change(search, { target: { value: 'zzz' } }); });
    expect(screen.queryByText('Law Pack')).not.toBeInTheDocument();
    await act(async () => { fireEvent.change(search, { target: { value: 'law' } }); });
    expect(screen.getByText('Law Pack')).toBeInTheDocument();
  });

  it('🚨 a Memory cartridge is NOT in the Apps tab', async () => {
    await renderHub();
    expect(screen.getByText('Demo App')).toBeInTheDocument();
    expect(screen.queryByText('Law Pack')).not.toBeInTheDocument();
  });

  it('the Apps tab offers no Memory pill: the tab is the filter', async () => {
    await renderHub();
    expect(screen.getByRole('button', { name: /^research$/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^memory$/i })).not.toBeInTheDocument();
  });

  it('with no Memory cartridge in the catalog, the explaining panel stays', async () => {
    serveCatalog([APP]);
    await renderHub();
    await openPacks();
    expect(screen.getByText(/no pack listed yet/i)).toBeInTheDocument();
  });
});

describe('a category this client does not know', () => {
  it('🚨 reclassifies the app, it never hides it', async () => {
    // An older client meeting a newer category must still list the app.
    await renderHub();
    expect(screen.getByText('Odd App')).toBeInTheDocument();
    // … under the fallback category.
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^system$/i })); });
    expect(screen.getByText('Odd App')).toBeInTheDocument();
  });
});
