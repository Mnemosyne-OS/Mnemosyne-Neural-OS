// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * navTour.test — what an interactive tour may ask of the rail (doc 247 §3).
 *
 * The tour drives the rail through `mnemo:tour-rail` only: hold it out while
 * folded, open and close its right-click menu. And the bubble that explains
 * the menu must not close it when pressed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import NavBar from './NavBar';
import { TOUR_RAIL_EVENT, type TourRailCommand } from '../../lib/tours/tourEvents';

function renderRail() {
  return render(
    <NavBar
      activeWidgets={[]}
      onToggleWidget={vi.fn()}
      onOpenSettings={vi.fn()}
      onOpenGovernance={vi.fn()}
      onOrganizeGrid={vi.fn()}
      onToggleSolo={vi.fn()}
      soloActive={false}
    />,
  );
}

function send(cmd: TourRailCommand) {
  act(() => { window.dispatchEvent(new CustomEvent(TOUR_RAIL_EVENT, { detail: cmd })); });
}

function firstAppId(): string {
  const el = document.querySelector('[data-tour="rail-dock"] [data-nav-item][draggable="true"]');
  const id = el?.getAttribute('data-nav-item');
  if (!id) throw new Error('the default dock has no app');
  return id;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.mnemo.governance.getDuplicateClusters = vi.fn().mockResolvedValue({ success: true, data: { clusters: [] } });
});
afterEach(cleanup);

describe('the rail under a tour', () => {
  it('carries the handles the menu tours aim at', () => {
    renderRail();
    expect(document.querySelector('[data-tour="rail-orb"]')).not.toBeNull();
    expect(document.querySelector('[data-tour="rail-dock"]')).not.toBeNull();
    expect(document.querySelector('[data-nav-item="sys-tools"]')).not.toBeNull();
    expect(document.querySelector('[data-nav-item="sys-collapse"]')).not.toBeNull();
  });

  it('stays out while held, even folded, and folds back when released', () => {
    localStorage.setItem('mnemo:nav-collapsed', 'true');
    renderRail();
    expect(screen.getByTestId('nav').hasAttribute('inert')).toBe(true);
    send({ type: 'hold', on: true });
    expect(screen.getByTestId('nav').hasAttribute('inert')).toBe(false);
    send({ type: 'hold', on: false });
    expect(screen.getByTestId('nav').hasAttribute('inert')).toBe(true);
  });

  it('opens an app menu and closes it on request', () => {
    renderRail();
    send({ type: 'open-menu', kind: 'item', itemId: firstAppId(), x: 40, y: 120 });
    expect(document.querySelector('[data-dock-ctx]')).not.toBeNull();
    send({ type: 'close-menu' });
    expect(document.querySelector('[data-dock-ctx]')).toBeNull();
  });

  it('opens the empty-dock menu', () => {
    renderRail();
    send({ type: 'open-menu', kind: 'dock', x: 40, y: 300 });
    expect(document.querySelector('[data-dock-ctx]')).not.toBeNull();
  });

  it('refuses an app menu with no app named', () => {
    renderRail();
    send({ type: 'open-menu', kind: 'item', x: 40, y: 120 });
    expect(document.querySelector('[data-dock-ctx]')).toBeNull();
  });

  it('keeps its menu open when the tour bubble is pressed, closes it on any other press', () => {
    renderRail();
    const bubble = document.createElement('div');
    bubble.setAttribute('data-tour-ui', '');
    document.body.appendChild(bubble);
    const elsewhere = document.createElement('div');
    document.body.appendChild(elsewhere);
    try {
      send({ type: 'open-menu', kind: 'item', itemId: firstAppId(), x: 40, y: 120 });
      fireEvent.pointerDown(bubble);
      expect(document.querySelector('[data-dock-ctx]')).not.toBeNull();
      fireEvent.pointerDown(elsewhere);
      expect(document.querySelector('[data-dock-ctx]')).toBeNull();
    } finally {
      bubble.remove();
      elsewhere.remove();
    }
  });
});
