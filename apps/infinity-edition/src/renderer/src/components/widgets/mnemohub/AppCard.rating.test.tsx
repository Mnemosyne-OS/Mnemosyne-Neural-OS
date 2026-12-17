// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppCard — the rating line and the "Rate this app" entry (doc 70).
 *
 * The entry is an icon button on the card's action row, which only an installed
 * app has, and only when the store passes `onRate` (it does so for catalog apps, never for a
 * cartridge added by hand). A single vote reads "1 rating", not "1 ratings".
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { AppCard } from './AppCard';
import type { AppItem } from './appCatalog';

afterEach(() => { cleanup(); });

const app = (over: Partial<AppItem> = {}): AppItem => ({
  id: 'demo.app',
  name: 'demo',
  displayName: 'Demo App',
  developer: 'yaka0007',
  version: '1.2.0',
  icon: '🧩',
  description: 'A demo.',
  category: 'Productivity',
  type: 'widget',
  status: 'installed',
  installedVersion: '1.2.0',
  gitUrl: 'https://example.invalid/demo.git',
  ...over,
});

const handlers = () => ({
  onInstall: vi.fn(),
  onUpdate: vi.fn(),
  onUninstall: vi.fn(),
  onLaunchWindow: vi.fn(),
  onRunWidget: vi.fn(),
  onLocked: vi.fn(),
  onToggleFavorite: vi.fn(),
});

describe('AppCard — the name and the rating line', () => {
  it('🚨 the name is not on the same row as the version and DEV badges', () => {
    // They never shrink, so sharing a row cut a DEV card's name to « MnemoRe… ».
    render(<AppCard app={app({ displayName: 'MnemoReader Long Name', isDev: true })} licensed={false} isFavorite={false} {...handlers()} onOpenDetail={vi.fn()} />);
    const name = screen.getByTitle('MnemoReader Long Name');
    const nameRow = name.parentElement as HTMLElement;
    expect(nameRow).not.toHaveTextContent('v1.2.0');
    expect(nameRow).not.toHaveTextContent(/dev/i);
  });

  it('🚨 pressing the rating opens the app page on its reviews', () => {
    const onOpenDetail = vi.fn();
    render(<AppCard app={app({ rating: 4, ratingCount: 1 })} licensed={false} isFavorite={false} {...handlers()} onOpenDetail={onOpenDetail} />);
    fireEvent.click(screen.getByText(/1 rating$/));
    expect(onOpenDetail).toHaveBeenCalledWith(expect.objectContaining({ id: 'demo.app' }), 'reviews');
  });
});

describe('AppCard — rating', () => {
  it('offers "Rate this app" on the action row of an installed catalog app, and calls onRate', () => {
    const onRate = vi.fn();
    render(<AppCard app={app()} licensed={false} isFavorite={false} {...handlers()} onRate={onRate} />);
    fireEvent.click(screen.getByRole('button', { name: /Rate this app/ }));
    expect(onRate).toHaveBeenCalledWith(expect.objectContaining({ id: 'demo.app' }));
  });

  it('has no "Rate this app" when the store does not pass onRate', () => {
    render(<AppCard app={app()} licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.queryByRole('button', { name: /Rate this app/ })).toBeNull();
  });

  it('reads "1 rating" for a single vote', () => {
    render(<AppCard app={app({ rating: 5, ratingCount: 1 })} licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.getByText(/1 rating$/)).toBeTruthy();
    expect(screen.queryByText(/1 ratings/)).toBeNull();
  });
});
