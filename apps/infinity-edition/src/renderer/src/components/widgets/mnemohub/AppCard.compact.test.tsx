// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppCard — the compact row used when the store window is narrow.
 *
 * The row trades the description, tags and labelled pill for one tap, so what it
 * MUST keep is pinned here: the app's name stays readable, the row performs the
 * same primary action the full card's pill would, and installed apps keep their ⋯
 * menu (uninstall/pin must not vanish with the density).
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
  description: 'A description the compact row must not spend space on.',
  category: 'Productivity',
  type: 'widget',
  status: 'available',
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

describe('AppCard — the security marker on the full card', () => {
  it('wears theme tokens, never a literal colour that ignores the light theme', () => {
    render(
      <AppCard
        app={app({ status: 'installed', installedVersion: '1.2.0', criticalSince: '1.3.0' })}
        licensed={false} isFavorite={false} {...handlers()}
      />,
    );
    // `t` resolves to real English here, so the marker is found by its hint.
    const badge = screen.getByTitle(/fix a security problem/i);
    const style = badge.getAttribute('style') ?? '';
    expect(style).toContain('var(--accent-danger-bg)');
    expect(style).toContain('var(--accent-danger-border)');
    expect(style).not.toMatch(/rgba\(\s*248/);
  });
});

describe('AppCard — versions and license it could not read', () => {
  it('🎭 a dev install whose version is unread prints no version, not the catalog one', () => {
    render(<AppCard app={app({ status: 'installed', isDev: true, installedVersion: '', version: '9.9.9' })} licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.queryByText(/9\.9\.9/)).not.toBeInTheDocument();
  });

  it('a LOCAL app the host locks says it on its card, lock included without a license (doc 140 §24)', () => {
    // A linked cartridge is not in the signed catalog; its premium flag comes
    // from main's own list. The card used to show nothing for a local app.
    render(<AppCard app={app({ local: true, status: 'installed', requiresLicense: true })} licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.getByText(/🔒/)).toBeInTheDocument();
  });

  it('a premium card wears no lock while the license is unread', () => {
    render(<AppCard app={app({ requiresLicense: true })} licensed={null} isFavorite={false} {...handlers()} />);
    expect(screen.queryByText(/🔒/)).not.toBeInTheDocument();
  });
});

describe('AppCard — compact row', () => {
  it('keeps the name and drops the description', () => {
    render(<AppCard app={app()} compact licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.getByText('Demo App')).toBeInTheDocument();
    expect(screen.queryByText(/must not spend space on/)).not.toBeInTheDocument();
  });

  it('installs an available app when the row is clicked', () => {
    const h = handlers();
    render(<AppCard app={app()} compact licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByText('Demo App'));
    expect(h.onInstall).toHaveBeenCalledTimes(1);
    expect(h.onRunWidget).not.toHaveBeenCalled();
  });

  it('launches an installed widget on the canvas', () => {
    const h = handlers();
    render(<AppCard app={app({ status: 'installed' })} compact licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByText('Demo App'));
    expect(h.onRunWidget).toHaveBeenCalledTimes(1);
  });

  it('updates instead of launching when an update is pending', () => {
    const h = handlers();
    render(<AppCard
      app={app({ status: 'installed', updateAvailable: true, installedVersion: '1.1.0' })}
      compact licensed={false} isFavorite={false} {...h}
    />);
    fireEvent.click(screen.getByText('Demo App'));
    expect(h.onUpdate).toHaveBeenCalledTimes(1);
    expect(h.onRunWidget).not.toHaveBeenCalled();
  });

  it('sends a premium app without a license to the license prompt, never to install', () => {
    const h = handlers();
    render(<AppCard app={app({ requiresLicense: true })} compact licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByText('Demo App'));
    expect(h.onLocked).toHaveBeenCalledTimes(1);
    expect(h.onInstall).not.toHaveBeenCalled();
  });

  it('does nothing while the app is being cloned', () => {
    const h = handlers();
    render(<AppCard app={app({ status: 'installing' })} compact licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByText('Demo App'));
    expect(h.onInstall).not.toHaveBeenCalled();
    expect(h.onRunWidget).not.toHaveBeenCalled();
  });

  it('still offers uninstall through the ⋯ menu', () => {
    const h = handlers();
    render(<AppCard app={app({ status: 'installed' })} compact licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    fireEvent.click(screen.getByText(/uninstall/i));
    expect(h.onUninstall).toHaveBeenCalledTimes(1);
  });

  it('closes the ⋯ menu on a POINTER press anywhere else', () => {
    // 🪤 The bug this replaces: the listener was on `mousedown`, and the canvas
    // pan calls preventDefault() on its pointerdown — which suppresses the
    // compatibility mouse events. Pressing the plane, the one place you press
    // to dismiss something, never reached it (doc 59 §6.8).
    const h = handlers();
    render(<AppCard app={app({ status: 'installed' })} compact licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByText(/uninstall/i)).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByText(/uninstall/i)).not.toBeInTheDocument();
    expect(h.onUninstall).not.toHaveBeenCalled();
  });

  it('does not close the ⋯ menu on a press inside it', () => {
    const h = handlers();
    render(<AppCard app={app({ status: 'installed' })} compact licensed={false} isFavorite={false} {...h} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    fireEvent.pointerDown(screen.getByText(/uninstall/i));
    expect(screen.getByText(/uninstall/i)).toBeInTheDocument();
  });
});

describe('AppCard — an announced premium cartridge', () => {
  it('wears BOTH chips: off-catalog and the lock', () => {
    render(<AppCard app={app({ offCatalog: true, requiresLicense: true })} licensed={false} isFavorite={false} {...handlers()} />);
    expect(screen.getByText(/🔗/)).toBeInTheDocument();
    // The premium chip itself (the action button carries its own lock).
    // In English the chip reads "🔒 License".
    expect(screen.getByText((_text, el) => el?.tagName === 'SPAN' && /^🔒\s*License$/.test(el.textContent ?? ''))).toBeInTheDocument();
  });
});
