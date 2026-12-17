// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultTile.test.tsx — the click/double-click gesture on a Pad tile.
 *
 * This exists because the first cut used onDoubleClick and could NEVER fire: the
 * panel opened by the first click is a full-cover overlay, so the second click
 * landed on the panel and dblclick needs both clicks on the same element. These
 * tests pin the hand-rolled disambiguation that replaced it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import VaultTile from './VaultTile';
import type { VaultNode } from './vaultTypes';

const appNode = (): VaultNode => ({
  manifest: {
    id: 'uuid-1',
    displayName: 'mnemo-reader',
    type: 'CUSTOM',
    absolutePath: 'C:/vaults/mnemo-reader',
    permissions: { protection: 'NORMAL' },
    appSandbox: { appId: '@mnemosyne-plugins/mnemo-reader' },
    docWatchTargets: [],
  },
  children: [],
  depth: 0,
});

const humanNode = (): VaultNode => ({
  manifest: {
    id: 'uuid-2',
    displayName: 'Notes',
    type: 'CUSTOM',
    absolutePath: 'C:/vaults/notes',
    permissions: { protection: 'NORMAL' },
    docWatchTargets: [],
  },
  children: [],
  depth: 0,
});

const onOpen = vi.fn();
const onLaunch = vi.fn();

const renderTile = (node: VaultNode, launch?: () => void) =>
  render(
    <VaultTile
      node={node}
      weight={100}
      parentMuted={false}
      isSelected={false}
      isExpanded={false}
      appNames={{ '@mnemosyne-plugins/mnemo-reader': 'MnemoReader' }}
      onOpen={onOpen}
      onLaunch={launch}
      onToggleExpand={vi.fn()}
      onToggleMute={vi.fn()}
    />,
  );

/** The tile itself — the clickable card, not a button inside it. */
const tile = () => {
  const el = document.querySelector('[data-tile]');
  if (!el) throw new Error('tile root not rendered');
  return el as HTMLElement;
};

/** Hovers the tile and advances past the themed tooltip's show delay. */
const hoverTile = () => {
  fireEvent.mouseEnter(tile());
  act(() => { vi.advanceTimersByTime(400); });
  return screen.getByRole('tooltip');
};

beforeEach(() => {
  vi.useFakeTimers();
  onOpen.mockReset();
  onLaunch.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('VaultTile gestures', () => {
  it('launches the app on a double-click, without opening the panel', () => {
    renderTile(appNode(), onLaunch);

    fireEvent.click(tile());
    fireEvent.click(tile());

    expect(onLaunch).toHaveBeenCalledTimes(1);
    // The panel must not appear behind the app it just launched — and the held
    // open must be CANCELLED, not merely deferred.
    act(() => { vi.advanceTimersByTime(2000); });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('still opens the panel on a single click, once the window has passed', () => {
    renderTile(appNode(), onLaunch);

    fireEvent.click(tile());
    expect(onOpen).not.toHaveBeenCalled(); // held, waiting for a possible second click

    act(() => { vi.advanceTimersByTime(300); });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onLaunch).not.toHaveBeenCalled();
  });

  it('makes a plain vault tile open instantly — it has no second gesture to wait for', () => {
    renderTile(humanNode(), undefined);

    fireEvent.click(tile());

    expect(onOpen).toHaveBeenCalledTimes(1); // no timer advance
  });

  it('does not launch when the two clicks are too far apart', () => {
    renderTile(appNode(), onLaunch);

    fireEvent.click(tile());
    act(() => { vi.advanceTimersByTime(400) });
    fireEvent.click(tile());
    act(() => { vi.advanceTimersByTime(400) });

    expect(onLaunch).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('advertises the shortcut in the tooltip — the only thing that makes it findable', () => {
    renderTile(appNode(), onLaunch);
    // Themed hover tooltip (doc 59) replaced the native title attribute.
    expect(hoverTile().textContent).toContain('Double-click to launch the app');
  });

  it('offers no launch gesture when the tile has no app behind it', () => {
    renderTile(humanNode(), undefined);
    expect(hoverTile().textContent).not.toContain('Double-click');
  });
});

describe('the sub-vaults chip (audit VLT-04, 2026-11-14)', () => {
  const parent = (): VaultNode => ({
    ...humanNode(),
    children: [
      { manifest: { ...humanNode().manifest, id: 'uuid-c1', displayName: 'Inbox' }, children: [], depth: 1 },
      { manifest: { ...humanNode().manifest, id: 'uuid-c2', displayName: 'Archive' }, children: [], depth: 1 },
    ],
  });

  it('🚨 a MINI tile keeps the way to its sub-vaults: the chip moves to the top row', () => {
    // The mini tile dropped its bottom row, chip included, and the panel does
    // not list children: the sub-vaults had no way in at all.
    const onToggleExpand = vi.fn();
    render(
      <VaultTile
        node={parent()} weight={100} parentMuted={false} isSelected={false} isExpanded={false}
        appNames={{}} mini onOpen={onOpen} onToggleExpand={onToggleExpand} onToggleMute={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '2 sub-vaults' }));
    expect(onToggleExpand).toHaveBeenCalledTimes(1);
    expect(onOpen, 'the chip opened the panel too').not.toHaveBeenCalled();
  });

  it('a full tile keeps it in its bottom row, once; a tile with no child shows none', () => {
    const { unmount } = render(
      <VaultTile
        node={parent()} weight={100} parentMuted={false} isSelected={false} isExpanded={false}
        appNames={{}} onOpen={onOpen} onToggleExpand={vi.fn()} onToggleMute={vi.fn()}
      />,
    );
    expect(screen.getAllByRole('button', { name: '2 sub-vaults' })).toHaveLength(1);
    unmount();
    renderTile(humanNode(), undefined);
    expect(screen.queryByRole('button', { name: /sub-vaults/ })).toBeNull();
  });
});

describe('VaultTile — pick mode (the orb\'s vault choice)', () => {
  const parent = (): VaultNode => ({
    ...humanNode(),
    children: [
      { manifest: { ...humanNode().manifest, id: 'uuid-c1', displayName: 'Inbox' }, children: [], depth: 1 },
      { manifest: { ...humanNode().manifest, id: 'uuid-c2', displayName: 'Archive' }, children: [], depth: 1 },
    ],
  });

  it('is a checkbox: no ◎ mute, its sub-vault chip in the top row, a click toggles', () => {
    const open = vi.fn();
    render(
      <VaultTile
        node={parent()} weight={100} parentMuted={false} isSelected={false} isExpanded={false}
        appNames={{}} onOpen={open} onToggleExpand={vi.fn()} checked={false}
      />,
    );
    const box = screen.getByRole('checkbox');
    expect(box.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('button', { name: /mute/i })).toBeNull();
    expect(screen.getAllByRole('button', { name: '2 sub-vaults' })).toHaveLength(1);
    // Enter on the chip unfolds; it does not tick the parent.
    fireEvent.keyDown(screen.getByRole('button', { name: '2 sub-vaults' }), { key: 'Enter' });
    expect(open).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(open).toHaveBeenCalledTimes(1);
    fireEvent.click(box);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('shows its ✓ when ticked', () => {
    render(
      <VaultTile
        node={humanNode()} weight={100} parentMuted={false} isSelected={false} isExpanded={false}
        appNames={{}} onOpen={vi.fn()} onToggleExpand={vi.fn()} checked
      />,
    );
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('vault-tile-check').textContent).toBe('✓');
  });
});
