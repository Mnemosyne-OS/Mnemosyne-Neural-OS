// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppCard — the full card's action row.
 *
 * The full card has the width for its secondary actions, so they are icon
 * buttons in plain sight, never behind a ⋯ menu. A hybrid's primary pill runs
 * it on the CANVAS (how people use them); its own window is one icon away.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { AppCard } from './AppCard';
import type { AppItem } from './appCatalog';

afterEach(() => { cleanup(); localStorage.clear(); });

const app = (over: Partial<AppItem> = {}): AppItem => ({
  id: 'demo.app',
  name: 'demo',
  displayName: 'Demo App',
  developer: 'yaka0007',
  version: '1.2.0',
  icon: '🧩',
  description: 'A demo.',
  category: 'Productivity',
  type: 'both',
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

describe('AppCard — action row', () => {
  it('has no ⋯ menu on the full card', () => {
    render(<AppCard app={app()} licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.queryByTitle(/more actions/i)).toBeNull();
  });

  it('runs a hybrid on the canvas from the primary pill', () => {
    const h = handlers();
    render(<AppCard app={app()} licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByText(/run on canvas/i));
    expect(h.onRunWidget).toHaveBeenCalledTimes(1);
    expect(h.onLaunchWindow).not.toHaveBeenCalled();
  });

  it('opens a hybrid in its own window from the window icon', () => {
    const h = handlers();
    render(<AppCard app={app()} licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByRole('button', { name: /launch app/i }));
    expect(h.onLaunchWindow).toHaveBeenCalledTimes(1);
    expect(h.onRunWidget).not.toHaveBeenCalled();
  });

  it('a standalone app launches its window from the pill and offers no canvas icon', () => {
    const h = handlers();
    render(<AppCard app={app({ type: 'standalone' })} licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByText(/launch app/i));
    expect(h.onLaunchWindow).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/run on canvas/i)).toBeNull();
  });

  it('keeps both launch targets as icons while the pill says Update', () => {
    const h = handlers();
    render(<AppCard app={app({ updateAvailable: true, installedVersion: '1.1.0' })} licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByRole('button', { name: /run on canvas/i }));
    fireEvent.click(screen.getByRole('button', { name: /launch app/i }));
    expect(h.onRunWidget).toHaveBeenCalledTimes(1);
    expect(h.onLaunchWindow).toHaveBeenCalledTimes(1);
    expect(h.onUpdate).not.toHaveBeenCalled();
  });

  it('uninstall is a visible icon that hands off to the store (which confirms)', () => {
    const h = handlers();
    render(<AppCard app={app()} licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByRole('button', { name: /uninstall/i }));
    expect(h.onUninstall).toHaveBeenCalledTimes(1);
  });

  it('pin toggles to unpin in one press', () => {
    render(<AppCard app={app({ type: 'widget' })} licensed={false} isFavorite={false} {...handlers()} />);
    fireEvent.click(screen.getByRole('button', { name: /pin to dock/i }));
    expect(screen.getByRole('button', { name: /unpin/i })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('AppCard — look', () => {
  it('a running app wears a dot on its icon, not a tinted card', () => {
    render(<AppCard app={app()} running licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.getByRole('status', { name: /already running/i })).toBeInTheDocument();
    const card = screen.getByText('Demo App').closest('.hub-app-card') as HTMLElement;
    expect(card.style.boxShadow).toBe('');
  });

  it('no dot when the app is not running', () => {
    render(<AppCard app={app()} licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.queryByRole('status', { name: /already running/i })).toBeNull();
  });

  it('category, target and tier share one line', () => {
    render(<AppCard app={app()} licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.getByText(/Productivity · Hybrid · Free/i)).toBeInTheDocument();
  });

  it('a locked premium app keeps its coloured chip with the lock, and never says Free', () => {
    render(<AppCard app={app({ requiresLicense: true, status: 'available' })} licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.getAllByText(/🔒/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/· Free/i)).toBeNull();
  });
});
