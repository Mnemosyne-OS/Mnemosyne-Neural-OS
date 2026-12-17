// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell `beforeClose` — the window asks its content before the ✕ closes
 * it (Settings with unsaved changes, doc 154 §8.1). The gate runs BEFORE the
 * power-down: a window that plays its closing animation and then stays open
 * would read as broken.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';

function stubCanvas() {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: 1280 });
  Object.defineProperty(el, 'clientHeight', { value: 800 });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(onClose: () => void, beforeClose: (proceed: () => void) => void) {
  render(
    <WidgetShell
      id="settings" title="SETTINGS" initialX={0} initialY={0} zIndex={1}
      canvasRef={stubCanvas()} others={[]}
      onFocus={() => {}} onClose={onClose} onDragEnd={() => {}} onResizeEnd={() => {}} onGuide={() => {}}
      beforeClose={beforeClose}
    >
      <div>body</div>
    </WidgetShell>,
  );
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('WidgetShell beforeClose', () => {
  it('a gate that never proceeds keeps the window open, with no power-down', async () => {
    const onClose = vi.fn();
    const gate = vi.fn();
    await mount(onClose, gate);
    fireEvent.click(screen.getByTitle('Close'));
    expect(gate).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a gate that proceeds later closes the window then', async () => {
    const onClose = vi.fn();
    let proceed: (() => void) | null = null;
    await mount(onClose, (p) => { proceed = p; });
    fireEvent.click(screen.getByTitle('Close'));
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { proceed!(); vi.advanceTimersByTime(1000); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
