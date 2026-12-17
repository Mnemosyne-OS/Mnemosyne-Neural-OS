// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GOV-1 (2026-11-14): Settings › Governance › Duplicates opens « Memory
 * health », the window where duplicate groups are ruled on. The button and the
 * board's listener share an event name written in two files: this clicks the
 * real button against the real listener, so the two cannot drift apart. The
 * window is created when the board has none, and fronted (never doubled) when
 * it is there, closed or open.
 */
import { describe, it, expect } from 'vitest';
import { render, renderHook, screen, fireEvent } from '@testing-library/react';
import type { WidgetState } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import GovernanceSettings from '../settings/pages/GovernanceSettings';

/** Mounts the board's listeners over `existing`, clicks the settings button, and returns what the canvas would render. */
async function clickOnto(existing: WidgetState[]): Promise<WidgetState[]> {
  let list = existing;
  const setWidgets = ((updater: unknown) => {
    list = typeof updater === 'function'
      ? (updater as (prev: WidgetState[]) => WidgetState[])(list)
      : (updater as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const { unmount } = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  render(<GovernanceSettings />);
  fireEvent.click(await screen.findByTestId('governance-open-duplicates'));
  unmount();
  return list;
}

describe('the duplicates door of Settings › Governance (GOV-1)', () => {
  it('opens the Memory health window when the board has none', async () => {
    const after = await clickOnto([]);
    const opened = after.filter((w) => w.id === 'governance');
    expect(opened).toHaveLength(1);
    expect(opened[0]?.visible).toBe(true);
  });

  it('fronts the closed window instead of opening a second one', async () => {
    const closed: WidgetState = { id: 'governance', x: 10, y: 10, w: 780, h: 600, visible: false, zIndex: 2 };
    const after = await clickOnto([closed]);
    expect(after).toHaveLength(1);
    expect(after[0]?.visible).toBe(true);
    expect(after[0]?.zIndex).toBeGreaterThan(2);
  });
});
