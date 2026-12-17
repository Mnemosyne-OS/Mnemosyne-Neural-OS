// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * navAttention.test — the rail's icons sit on the rail's centre line.
 *
 * The defect was reported as "the bottom icons are not centred, it's
 * frustrating", and the cause was not the icons: two buttons carried a
 * duplicate-count badge, the badge needed a positioning context, and the
 * `position:relative; width:100%` wrapper added for it stretched across the rail
 * while the 36px button inside stayed at its left edge. Every other button, a
 * direct child of a column with `align-items:center`, was centred.
 *
 * So the badge is gone: the signal is a ring on the button itself (no layout at
 * all) and the number moved into the tooltip. These tests pin both halves —
 * nothing may wrap a rail button in a stretching box again, and a pending count
 * must still be readable somewhere.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import NavBar from './NavBar';
import { DEFAULT_DOCK_CONFIG } from '../../lib/dockConfig';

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

/** The two buttons that used to carry a badge. */
const SYSTEM_BUTTONS = ['sys-tools', 'governance'];

const withClusters = (n: number) =>
  vi.fn().mockResolvedValue({ success: true, data: { clusters: Array.from({ length: n }, (_, i) => ({ id: `c${i}` })) } });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.mnemo.governance.getDuplicateClusters = withClusters(0);
});
afterEach(cleanup);

describe('rail buttons stay on the centre line', () => {
  it.each(SYSTEM_BUTTONS)('%s is a direct child of a centring column', async id => {
    // The shield only exists while something is pending (2026-10-12).
    window.mnemo.governance.getDuplicateClusters = withClusters(1);
    renderRail();
    const btn = await screen.findByRole('button', { name: (_n, el) => el.getAttribute('data-nav-item') === id });
    const parent = btn.parentElement as HTMLElement | null;
    if (!parent) throw new Error(`${id} has no parent element`);
    // The old wrapper was `position:relative; width:100%` with no alignment —
    // that is what pushed the icon left of every other one.
    expect(parent.style.alignItems, `${id} sits in a box that does not centre it`).toBe('center');
    expect(parent.style.position).not.toBe('relative');
  });

  it('no count badge is rendered over any rail button', async () => {
    window.mnemo.governance.getDuplicateClusters = withClusters(3);
    const { container } = renderRail();
    await waitFor(() => expect(container.querySelector('.nav-attention')).toBeTruthy());
    const absolute = [...container.querySelectorAll<HTMLElement>('span')]
      .filter(el => el.style.position === 'absolute' && /^\d+$/.test(el.textContent ?? ''));
    expect(absolute).toEqual([]);
  });
});

describe('the tools arrow points the way the tools will move', () => {
  /** The tools sit at the rail's end: they open toward the start, fold back toward the end. */
  const toolsArrow = (container: HTMLElement) =>
    container.querySelector('[data-nav-item="sys-tools"] [data-fold-dir]')?.getAttribute('data-fold-dir');

  it.each([
    ['top', 'false', 'left'],
    ['top', 'true', 'right'],
    ['bottom', 'false', 'left'],
    ['bottom', 'true', 'right'],
    ['left', 'false', 'up'],
    ['left', 'true', 'down'],
    ['right', 'false', 'up'],
    ['right', 'true', 'down'],
  ])('rail on %s, tools open=%s → %s', (side, open, dir) => {
    localStorage.setItem('mnemo_nav_side', side);
    localStorage.setItem('mnemo:nav-system-open', open);
    const { container } = renderRail();
    expect(toolsArrow(container)).toBe(dir);
  });

  it('turns when the tools are toggled', () => {
    localStorage.setItem('mnemo_nav_side', 'top');
    const { container } = renderRail();
    const toggle = container.querySelector<HTMLElement>('[data-nav-item="sys-tools"]');
    if (!toggle) throw new Error('no tools toggle');
    expect(toolsArrow(container)).toBe('right');   // open by default
    fireEvent.click(toggle);
    expect(toolsArrow(container)).toBe('left');
  });

  it.each([
    ['top', 'false', 'up', '90'],
    ['top', 'true', 'down', '90'],
    ['bottom', 'false', 'down', '-90'],
    ['bottom', 'true', 'up', '-90'],
    ['left', 'false', 'left', '0'],
    ['left', 'true', 'right', '0'],
    ['right', 'false', 'right', '180'],
    ['right', 'true', 'left', '180'],
  ])('the rail collapse button on %s, collapsed=%s, points %s (icon turned %s°)', (side, collapsed, dir, angle) => {
    localStorage.setItem('mnemo_nav_side', side);
    localStorage.setItem('mnemo:nav-collapsed', collapsed);
    const { container } = renderRail();
    const name = collapsed === 'true' ? 'Expand dock' : 'Collapse dock';
    const arrow = container.querySelector<HTMLElement>(`button[aria-label="${name}"] [data-fold-dir]`);
    expect(arrow?.getAttribute('data-fold-dir')).toBe(dir);
    expect(arrow?.style.transform).toBe(`rotate(${angle}deg)`);
  });

  it('draws the same arrow as the desktop pager switch, not a pack icon', () => {
    localStorage.setItem('mnemo_nav_side', 'top');
    localStorage.setItem('mnemo:nav-system-open', 'false');
    const { container } = renderRail();
    const toggle = container.querySelector('[data-nav-item="sys-tools"]');
    expect(toggle?.textContent).not.toContain('⋯');
    expect(toggle?.querySelector('[data-fold-dir] svg')).toBeTruthy();
  });
});

describe('the pending count is still reachable', () => {
  it('rings the governance button and says how many, in its label', async () => {
    window.mnemo.governance.getDuplicateClusters = withClusters(3);
    const { container } = renderRail();
    await waitFor(() => {
      const btn = container.querySelector<HTMLElement>('[data-nav-item="governance"]');
      expect(btn?.className).toContain('nav-attention');
      expect(btn?.getAttribute('aria-label')).toContain('3');
    });
  });

  it('pulses only for a moment, then holds the ring', async () => {
    vi.useFakeTimers();
    try {
      window.mnemo.governance.getDuplicateClusters = withClusters(2);
      const { container } = renderRail();
      await vi.waitFor(() => {
        expect(container.querySelector('[data-nav-item="governance"]')?.className).toContain('is-pulsing');
      });
      await vi.advanceTimersByTimeAsync(3000);
      const btn = container.querySelector<HTMLElement>('[data-nav-item="governance"]');
      expect(btn?.className).toContain('nav-attention');
      expect(btn?.className).not.toContain('is-pulsing');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says nothing at all when there is nothing pending: no ring, and no shield', async () => {
    const { container } = renderRail();
    await waitFor(() => expect(window.mnemo.governance.getDuplicateClusters).toHaveBeenCalled());
    expect(container.querySelector('.nav-attention')).toBeNull();
    expect(container.querySelector('[data-nav-item="governance"]')).toBeNull();
  });

  it('keeps no badge markup behind', () => {
    // The "99+" cap only ever existed to keep a badge from growing wider than
    // the button — its presence would mean a badge came back.
    expect(readFileSync(resolve(__dirname, 'NavBar.tsx'), 'utf8')).not.toContain('99+');
  });

  it('a failed initial fetch is logged, never swallowed (rule 7)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    window.mnemo.governance.getDuplicateClusters = vi.fn().mockRejectedValue(new Error('offline'));
    const { container } = renderRail();
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(warn.mock.calls[0]?.[0]).toContain('[NavBar]');
    // No count was ever learned — the ring stays off, not a crash and not a
    // fabricated number.
    expect(container.querySelector('.nav-attention')).toBeNull();
    warn.mockRestore();
  });
});

/** A dock that holds Memory health at the top level, as a right-click puts it. */
function dockGovernance(): void {
  localStorage.setItem('mnemo:dock-config', JSON.stringify({
    ...DEFAULT_DOCK_CONFIG,
    entries: [
      ...DEFAULT_DOCK_CONFIG.entries,
      { kind: 'item', item: { id: 'governance', icon: '⛨', label: 'Memory health', type: 'builtin' } },
    ],
  }));
}

describe('Memory health is a catalogue widget (2026-10-12)', () => {
  it('is not in the rail when nothing is pending and it is not docked', async () => {
    const { container } = renderRail();
    await waitFor(() => expect(window.mnemo.governance.getDuplicateClusters).toHaveBeenCalled());
    expect(container.querySelector('[data-nav-item="governance"]')).toBeNull();
  });

  it('docked, its own dock button carries the ring and the count', async () => {
    dockGovernance();
    window.mnemo.governance.getDuplicateClusters = withClusters(4);
    const { container } = renderRail();
    await waitFor(() => {
      const btns = container.querySelectorAll<HTMLElement>('[data-nav-item="governance"]');
      // One button, the dock's: the system-tools shield must not double it.
      expect(btns.length).toBe(1);
      expect(btns[0]?.getAttribute('draggable')).toBe('true');
      expect(btns[0]?.className).toContain('nav-attention');
      expect(btns[0]?.getAttribute('aria-label')).toContain('4');
    });
    // The ⋯ toggle does not ring for something the dock already shows.
    expect(container.querySelector('[data-nav-item="sys-tools"]')?.className ?? '').not.toContain('nav-attention');
  });

  it('docked with nothing pending: a plain dock button, no ring', async () => {
    dockGovernance();
    const { container } = renderRail();
    await waitFor(() => expect(container.querySelector('[data-nav-item="governance"]')).toBeTruthy());
    expect(container.querySelector('.nav-attention')).toBeNull();
  });
});

describe('Messages is a system button (doc 101 §14)', () => {
  const unread = (n: number) => vi.fn().mockResolvedValue({
    success: true, data: { listening: true, threads: [], unread: n, checkedAt: null, error: null },
  });

  it('is always in the system tools, with no ring when nothing waits', async () => {
    window.mnemo.feedback.threads = unread(0);
    const { container } = renderRail();
    await waitFor(() => expect(window.mnemo.feedback.threads).toHaveBeenCalled());
    const btn = container.querySelector<HTMLElement>('[data-nav-item="founder-messages"]');
    expect(btn).toBeTruthy();
    expect(btn?.getAttribute('draggable')).not.toBe('true');
    expect(btn?.className).not.toContain('nav-attention');
  });

  it('rings and says how many while an answer waits unread', async () => {
    window.mnemo.feedback.threads = unread(2);
    const { container } = renderRail();
    await waitFor(() => {
      const btn = container.querySelector<HTMLElement>('[data-nav-item="founder-messages"]');
      expect(btn?.className).toContain('nav-attention');
      expect(btn?.getAttribute('aria-label')).toContain('2');
    });
  });

  it('opens the Messages window', async () => {
    const onToggleWidget = vi.fn();
    const { container } = render(
      <NavBar
        activeWidgets={[]}
        onToggleWidget={onToggleWidget}
        onOpenSettings={vi.fn()}
        onOpenGovernance={vi.fn()}
        onOrganizeGrid={vi.fn()}
        onToggleSolo={vi.fn()}
        soloActive={false}
      />,
    );
    container.querySelector<HTMLElement>('[data-nav-item="founder-messages"]')?.click();
    expect(onToggleWidget).toHaveBeenCalledWith('founder-messages');
  });

  it('a dock that received it as an item drops that copy', () => {
    localStorage.setItem('mnemo:dock-config', JSON.stringify({
      ...DEFAULT_DOCK_CONFIG,
      entries: [
        ...DEFAULT_DOCK_CONFIG.entries,
        { kind: 'item', item: { id: 'founder-messages', icon: '✉', label: 'Messages', type: 'builtin' } },
      ],
    }));
    const { container } = renderRail();
    expect(container.querySelectorAll('[data-nav-item="founder-messages"]').length).toBe(1);
    expect(container.querySelector('[data-nav-item="founder-messages"]')?.getAttribute('draggable')).not.toBe('true');
  });

  it('folded, the ⋯ toggle carries the ring while an answer waits', async () => {
    localStorage.setItem('mnemo:nav-system-open', 'false');
    window.mnemo.feedback.threads = unread(1);
    const { container } = renderRail();
    await waitFor(() => {
      const toggle = container.querySelector<HTMLElement>('[data-nav-item="sys-tools"]');
      expect(toggle?.className).toContain('nav-attention');
      expect(toggle?.getAttribute('aria-label')).toContain('1');
    });
  });

  it('no ring anywhere before main has answered (not read is not "nothing")', async () => {
    window.mnemo.feedback.threads = vi.fn(() => new Promise<{ success: boolean; data?: FounderThreadsView }>(() => {}));
    const { container } = renderRail();
    await waitFor(() => expect(container.querySelector('[data-nav-item="founder-messages"]')).toBeTruthy());
    expect(container.querySelector('[data-nav-item="founder-messages"]')?.className).not.toContain('nav-attention');
  });
});
