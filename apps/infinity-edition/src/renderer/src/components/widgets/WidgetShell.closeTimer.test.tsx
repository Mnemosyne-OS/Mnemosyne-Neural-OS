// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.closeTimer.test.tsx — the power-down timer does not outlive the
 * window that armed it.
 *
 * 🚨 The mechanism this pins is not cosmetic. `onClose` asks the canvas to hide
 * the widget carrying THIS id, and the canvas answers against whatever board it
 * is showing when the call lands. A shell is keyed `${worldKey}:${id}`, so
 * switching desktop unmounts every one of them and mounts the other world's —
 * and ids are unique WITHIN a desktop, never between them (doc 95). Pressing ✕
 * on the pro board and switching to perso inside the 520 ms power-down therefore
 * closed the perso window of the same name as well, and `markDirty` wrote that
 * down.
 *
 * The press itself must still close the window it was aimed at, so both
 * directions are pinned here.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(onClose: () => void) {
  const view = render(
    <WidgetShell
      id="notes"
      title="NOTES"
      initialX={0}
      initialY={0}
      zIndex={1}
      canvasRef={stubCanvas()}
      others={[]}
      onFocus={() => {}}
      onClose={onClose}
      onDragEnd={() => {}}
      onResizeEnd={() => {}}
      onGuide={() => {}}
    >
      <div>body</div>
    </WidgetShell>,
  );
  // The shell reports its restored size from a mount effect.
  await act(async () => {});
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  // jsdom has no matchMedia; the shell reads reduced-motion through it and the
  // whole animation (and therefore the timer) exists only when it says no.
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('the power-down timer', () => {
  it('closes the window it was armed on', async () => {
    const onClose = vi.fn();
    await mount(onClose);
    fireEvent.click(screen.getByTitle('Close'));
    expect(onClose).not.toHaveBeenCalled(); // the animation plays first
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is cancelled when the window goes away first (a desktop switch)', async () => {
    const onClose = vi.fn();
    await mount(onClose);
    fireEvent.click(screen.getByTitle('Close'));
    // The board is swapped under it before the animation is over.
    cleanup();
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(onClose).not.toHaveBeenCalled();
  });
});
