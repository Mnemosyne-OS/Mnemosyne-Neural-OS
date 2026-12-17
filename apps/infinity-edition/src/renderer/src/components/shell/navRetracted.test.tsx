// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * navRetracted.test — a retracted rail is out of reach, not just out of sight.
 *
 * Retracted, the rail slides 56px past its own edge. Docked on top, that puts
 * it right over the title bar: an inline `no-drag` on it erased the whole drag
 * region and the window could not be moved (field, 2026-10-27; held by
 * titleBarDragRegion.test.ts). The same hidden rail was still reached by Tab.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import NavBar from './NavBar';

function rail(forceCollapse = false) {
  return (
    <NavBar
      activeWidgets={[]}
      onToggleWidget={vi.fn()}
      onOpenSettings={vi.fn()}
      onOpenGovernance={vi.fn()}
      onOrganizeGrid={vi.fn()}
      onToggleSolo={vi.fn()}
      soloActive={false}
      forceCollapse={forceCollapse}
    />
  );
}

function renderRail() {
  return render(rail());
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.mnemo.governance.getDuplicateClusters = vi.fn().mockResolvedValue({ success: true, data: { clusters: [] } });
});
afterEach(cleanup);

describe('the retracted rail', () => {
  it('is inert while hidden, so Tab and screen readers skip its buttons', () => {
    localStorage.setItem('mnemo:nav-collapsed', 'true');
    renderRail();
    expect(screen.getByTestId('nav').hasAttribute('inert')).toBe(true);
  });

  it('is not inert when it is docked open', () => {
    renderRail();
    expect(screen.getByTestId('nav').hasAttribute('inert')).toBe(false);
  });
});

describe('the rail folded by a fullscreen window', () => {
  it('offers to expand, never to collapse, a rail that is already folded', () => {
    render(rail(true));
    expect(screen.getByRole('button', { name: 'Expand dock' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Collapse dock' })).toBeNull();
  });

  it('comes back open when the window leaves, even if its switch was pressed meanwhile', () => {
    const { rerender } = render(rail(true));
    fireEvent.click(screen.getByRole('button', { name: 'Expand dock' }));
    expect(localStorage.getItem('mnemo:nav-collapsed')).toBe('false');

    rerender(rail(false));
    expect(screen.getByTestId('nav').hasAttribute('inert')).toBe(false);
    expect(screen.getByRole('button', { name: 'Collapse dock' })).toBeTruthy();
  });
});
