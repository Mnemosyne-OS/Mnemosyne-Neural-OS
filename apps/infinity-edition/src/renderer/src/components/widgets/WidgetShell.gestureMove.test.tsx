// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.gestureMove — a window carried by hand (gesture/windowGrip.ts):
 * taken (brought to front), moved by the hand's deltas, put down and saved
 * like a title-bar drag. Another window's request moves nothing.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { requestWindowMove } from '../canvas/canvasPan';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount() {
  const onFocus = vi.fn();
  const onDragEnd = vi.fn();
  render(
    <WidgetShell
      id="notes" title="NOTES" initialX={100} initialY={80} zIndex={1}
      canvasRef={stubCanvas()} others={[]}
      onFocus={onFocus} onClose={() => {}} onDragEnd={onDragEnd} onResizeEnd={() => {}} onGuide={() => {}}
    >
      <div>body</div>
    </WidgetShell>,
  );
  await act(async () => {});
  return { onFocus, onDragEnd };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
});
afterEach(() => cleanup());

describe('WidgetShell — carried by hand', () => {
  it('taken: brought to front; moved by the deltas; put down: saved where it is', async () => {
    const { onFocus, onDragEnd } = await mount();
    act(() => requestWindowMove({ id: 'notes', phase: 'start', dx: 0, dy: 0 }));
    expect(onFocus).toHaveBeenCalledTimes(1);
    act(() => requestWindowMove({ id: 'notes', phase: 'move', dx: 30, dy: 20 }));
    act(() => requestWindowMove({ id: 'notes', phase: 'move', dx: 10, dy: -5 }));
    act(() => requestWindowMove({ id: 'notes', phase: 'end', dx: 0, dy: 0 }));
    expect(onDragEnd).toHaveBeenLastCalledWith(140, 95);
  });

  it('says its mode in the DOM, which the spread gesture reads', async () => {
    await mount();
    expect(document.querySelector('[data-widget-id="notes"]')?.getAttribute('data-widget-mode')).toBe('normal');
  });

  it('a request for another window moves nothing', async () => {
    const { onFocus, onDragEnd } = await mount();
    act(() => requestWindowMove({ id: 'chat', phase: 'start', dx: 0, dy: 0 }));
    act(() => requestWindowMove({ id: 'chat', phase: 'move', dx: 30, dy: 20 }));
    act(() => requestWindowMove({ id: 'chat', phase: 'end', dx: 0, dy: 0 }));
    expect(onFocus).not.toHaveBeenCalled();
    expect(onDragEnd).not.toHaveBeenCalled();
  });
});
