// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { StoreToolbar } from './StoreToolbar';

afterEach(() => { cleanup(); });

const t = (k: string) => k;

function renderBar(over: Partial<Parameters<typeof StoreToolbar>[0]> = {}) {
  render(
    <StoreToolbar
      t={t} compact={false}
      category="All" onCategory={vi.fn()}
      statusFilter="installed" onStatus={vi.fn()} statusCount={() => 3}
      officialOnly={false} onToggleOfficial={vi.fn()}
      typeFilter="widget" onType={vi.fn()}
      checking={false} checkProgress={null} onCheckUpdates={vi.fn()}
      favoritesOnly={false} onToggleFavorites={vi.fn()}
      {...over}
    />,
  );
}

describe('StoreToolbar', () => {
  it('🚨 marks the status pill in force as pressed, and only that one', () => {
    renderBar();
    expect(screen.getByRole('button', { name: /hub\.filter\.installed/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /hub\.filter\.all/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('prints a count only where statusCount gives one', () => {
    renderBar({ statusCount: (id) => (id === 'installed' ? 3 : undefined) });
    expect(screen.getByRole('button', { name: /hub\.filter\.installed/ })).toHaveTextContent('3');
    expect(screen.getByRole('button', { name: /hub\.filter\.all/ })).not.toHaveTextContent(/\d/);
  });

  it('🚨 favourites are a heart, first in the row; help and search come last', () => {
    renderBar({ trailing: <input placeholder="search" /> });
    const [heart] = screen.getAllByRole('button') as [HTMLElement, ...HTMLElement[]];
    expect(heart).toHaveAccessibleName('hub.favorites');
    expect(heart).not.toHaveTextContent('hub.favorites');
    const row = heart.parentElement as HTMLElement;
    expect(row.lastElementChild).toBe(screen.getByPlaceholderText('search'));
  });
});
