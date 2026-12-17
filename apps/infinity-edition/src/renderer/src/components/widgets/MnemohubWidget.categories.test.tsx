// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.categories.test.tsx — an app filed under several categories,
 * and a Memory Pack shown under its subject (2026-12-04).
 *
 * The signed catalog keeps `category` in the five names released clients know;
 * `categories` carries the finer filing. Exercised on the mounted widget,
 * where the rail, the filter and the grid meet.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';
import { OFF_CATALOG_APPS } from './mnemohub/offCatalog';

function catalogApp(id: string, displayName: string, over: Record<string, unknown> = {}) {
  return {
    id, name: id.split('/')[1], displayName, developer: 'yaka', version: '2.0.0', icon: '◆',
    description: `${displayName} description.`, category: 'Productivity', target: 'widget',
    tier: 'free', gitUrl: `https://github.com/yaka/${id}`, ...over,
  };
}

const CRM = catalogApp('@mnemo/crm', 'Crm App', { categories: ['Business', 'Productivity'] });
const PLAIN = catalogApp('@mnemo/plain', 'Plain App');
const LAW_PACK = catalogApp('@mnemo/law', 'Law Pack', { category: 'Memory', categories: ['Legal'] });
const BARE_PACK = catalogApp('@mnemo/bare', 'Bare Pack', { category: 'Memory' });

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  mockMnemo.catalog.get.mockResolvedValue({
    success: true,
    data: { apps: [CRM, PLAIN, LAW_PACK, BARE_PACK], version: '1', verified: true, source: 'network' },
  });
  mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 0, allowed: true } });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  mockMnemo.license.getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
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
  await screen.findByText('Crm App');
}

/** The Widgets pill of the filter row (the rail has a « Widgets » entry too). */
const widgetsPill = () => within(screen.getByTestId('hub-store-toolbar')).getByRole('button', { name: /^widgets$/i });

const pick = async (name: RegExp) => {
  const rail = screen.getByTestId('hub-category-rail');
  await act(async () => { fireEvent.click(within(rail).getByRole('button', { name })); });
};

describe('an app in several categories', () => {
  it('🚨 shows under each of them, and under its legacy category too', async () => {
    await renderHub();
    await pick(/^business$/i);
    expect(screen.getByText('Crm App')).toBeInTheDocument();
    expect(screen.queryByText('Plain App')).not.toBeInTheDocument();
    await pick(/^productivity$/i);
    expect(screen.getByText('Crm App')).toBeInTheDocument();
    expect(screen.getByText('Plain App')).toBeInTheDocument();
  });

  it('the rail counts it in each', async () => {
    await renderHub();
    const rail = screen.getByTestId('hub-category-rail');
    expect(within(rail).getByRole('button', { name: /^business$/i })).toHaveTextContent('1');
    // The two catalog apps, plus the announced cartridges filed there.
    const announced = OFF_CATALOG_APPS.filter(a => a.category === 'Productivity' || a.categories?.includes('Productivity')).length;
    expect(within(rail).getByRole('button', { name: /^productivity$/i })).toHaveTextContent(String(2 + announced));
  });
});

describe('a Memory Pack under its subject', () => {
  it('🚨 joins the grid under Legal, wearing its Memory Pack badge', async () => {
    await renderHub();
    // « All » stays the apps: the packs keep their own tab.
    expect(screen.queryByText('Law Pack')).not.toBeInTheDocument();
    await pick(/^legal$/i);
    const card = screen.getByText('Law Pack').closest('.hub-app-card') as HTMLElement;
    expect(within(card).getByTestId('hub-pack-badge')).toHaveTextContent('Memory Pack');
    expect(screen.queryByText('Crm App')).not.toBeInTheDocument();
  });

  it('a pack with no subject never leaves the Memory Packs tab', async () => {
    await renderHub();
    for (const name of [/^legal$/i, /^productivity$/i, /^system$/i]) {
      await pick(name);
      expect(screen.queryByText('Bare Pack')).not.toBeInTheDocument();
    }
  });
});

describe('the Widgets pill', () => {
  it('🚨 shows the built-in windows, never the store apps', async () => {
    await renderHub();
    await act(async () => { fireEvent.click(widgetsPill()); });
    expect(screen.getByTestId('hub-builtin-grid')).toBeInTheDocument();
    expect(screen.getByText('Review')).toBeInTheDocument();
    expect(screen.queryByText('Crm App')).not.toBeInTheDocument();
  });

  it('🚨 lists the house cartridges installed here, after the OS windows', async () => {
    mockMnemo.plugins.getInstalled.mockResolvedValue({
      success: true,
      plugins: [
        { id: '@mnemo/crm', version: '2.0.0', manifest: { vendor: 'Mnemosyne Labs' } },
        { id: '@mnemo/plain', version: '2.0.0', manifest: { vendor: 'Someone Else' } },
        // A folder loaded by hand that claims the house's name is still not one.
        { id: '@x/claims', version: '1.0.0', linked: true, manifest: { vendor: 'Mnemosyne OS', displayName: 'Claims House' } },
      ],
    });
    mockMnemo.catalog.get.mockResolvedValue({
      success: true,
      data: { apps: [CRM, { ...PLAIN, developer: 'someone' }], version: '1', verified: true, source: 'network' },
    });
    await renderHub();
    await act(async () => { fireEvent.click(widgetsPill()); });
    expect(screen.getByTestId('hub-builtin-grid')).toBeInTheDocument();
    expect(await screen.findByText('Crm App')).toBeInTheDocument();
    expect(screen.queryByText('Plain App')).not.toBeInTheDocument();
    expect(screen.queryByText('Claims House')).not.toBeInTheDocument();
  });

  it('a house cartridge with no vendor, listed by the house, is one', async () => {
    mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [{ id: '@mnemo/crm', version: '2.0.0', manifest: {} }] });
    await renderHub();
    await act(async () => { fireEvent.click(widgetsPill()); });
    expect(await screen.findByTestId('hub-house-grid')).toHaveTextContent('Crm App');
  });

  it('🚨 picking a category while Widgets is on leaves Widgets', async () => {
    await renderHub();
    await act(async () => { fireEvent.click(widgetsPill()); });
    expect(screen.getByTestId('hub-builtin-grid')).toBeInTheDocument();
    await pick(/^productivity$/i);
    expect(screen.queryByTestId('hub-builtin-grid')).not.toBeInTheDocument();
    expect(screen.queryByTestId('hub-house-grid')).not.toBeInTheDocument();
    expect(screen.getByText('Plain App')).toBeInTheDocument();
  });
});

describe('a house cartridge not yet published', () => {
  it('🚨 shows under Widgets with its badge, and nowhere else', async () => {
    mockMnemo.plugins.getInstalled.mockResolvedValue({
      success: true,
      plugins: [{ id: '@mnemo/loop', version: '0.1.0', dev: true, manifest: { displayName: 'Loop Draft', category: 'Productivity' } }],
    });
    await renderHub();
    // Not in the store grid, under All or under its category.
    expect(screen.queryByText('Loop Draft')).not.toBeInTheDocument();
    await pick(/^productivity$/i);
    expect(screen.queryByText('Loop Draft')).not.toBeInTheDocument();
    await pick(/^widgets$/i);
    const grid = await screen.findByTestId('hub-house-grid');
    const card = within(grid).getByText('Loop Draft').closest('.hub-app-card') as HTMLElement;
    expect(within(card).getByTestId('hub-unpublished-badge')).toBeInTheDocument();
  });
});

describe('the Widgets entry of the rail', () => {
  it('🚨 opens the Widgets view and is marked while it is on', async () => {
    await renderHub();
    await pick(/^widgets$/i);
    expect(screen.getByTestId('hub-builtin-grid')).toBeInTheDocument();
    const rail = screen.getByTestId('hub-category-rail');
    expect(within(rail).getByRole('button', { name: /^widgets$/i })).toHaveAttribute('aria-pressed', 'true');
    await pick(/^productivity$/i);
    expect(screen.queryByTestId('hub-builtin-grid')).not.toBeInTheDocument();
  });
});
