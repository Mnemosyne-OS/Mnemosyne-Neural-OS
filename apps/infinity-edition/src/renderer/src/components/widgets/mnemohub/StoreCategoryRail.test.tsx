// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { StoreCategoryRail } from './StoreCategoryRail';
import { RAIL_CATEGORIES } from './storeFilters';

const t = (k: string) => k;

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); });

describe('StoreCategoryRail', () => {
  it('lists every category, marks the one in force, and prints the counts', () => {
    render(<StoreCategoryRail t={t} category="Science" onCategory={vi.fn()} countFor={c => (c === 'Science' ? 3 : 0)} />);
    expect(screen.getAllByRole('button', { name: /^hub\.cat\./ })).toHaveLength(RAIL_CATEGORIES.length);
    const science = screen.getByRole('button', { name: 'hub.cat.science' });
    expect(science).toHaveAttribute('aria-pressed', 'true');
    expect(science).toHaveTextContent('3');
    expect(screen.getByRole('button', { name: 'hub.cat.health' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('prints no count while countFor has none (catalog loading)', () => {
    render(<StoreCategoryRail t={t} category="All" onCategory={vi.fn()} countFor={() => undefined} />);
    expect(screen.getByRole('button', { name: 'hub.cat.science' })).not.toHaveTextContent(/\d/);
  });

  it('a press picks the category', () => {
    const onCategory = vi.fn();
    render(<StoreCategoryRail t={t} category="All" onCategory={onCategory} countFor={() => 1} />);
    fireEvent.click(screen.getByRole('button', { name: 'hub.cat.development' }));
    expect(onCategory).toHaveBeenCalledWith('Development');
  });

  it('🚨 folds to icons and remembers the fold on this machine', () => {
    render(<StoreCategoryRail t={t} category="All" onCategory={vi.fn()} countFor={() => 2} />);
    fireEvent.click(screen.getByRole('button', { name: 'hub.catRail.collapse' }));
    expect(screen.getByTestId('hub-category-rail')).toHaveAttribute('data-folded', 'true');
    // Folded: the name leaves the screen but stays the button's name.
    expect(screen.getByRole('button', { name: 'hub.cat.science' })).not.toHaveTextContent('hub.cat.science');
    cleanup();
    render(<StoreCategoryRail t={t} category="All" onCategory={vi.fn()} countFor={() => 2} />);
    expect(screen.getByTestId('hub-category-rail')).toHaveAttribute('data-folded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'hub.catRail.expand' }));
    expect(screen.getByTestId('hub-category-rail')).toHaveAttribute('data-folded', 'false');
  });
});
