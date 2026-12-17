// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GesturePad.test.tsx — the launch pad: absent until opened, one tile per dock
 * app plus a close tile, each reachable by the engine's aim, and usable with
 * the mouse too (doc 106 §29.3).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, fireEvent, cleanup, waitFor } from '@testing-library/react';
import GesturePad from './GesturePad';
import { setGesturePadOpen, isGesturePadOpen, PAD_CLOSE_ID } from './gesturePadStatus';
import { setGestureCursor, hideGestureCursor } from './gestureCursorStatus';
import { CANVAS_LAUNCH_EVENT } from '../canvasPan';
import { loadDockConfig } from '../../../lib/dockConfig';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

beforeEach(() => { cleanup(); setLang('en'); hideGestureCursor(); });
afterEach(() => act(() => setGesturePadOpen(false)));

const firstDockId = (): string => {
  for (const entry of loadDockConfig().entries) {
    if (entry.kind === 'item') return entry.item.id;
    const inFolder = entry.folder.items[0];
    if (inFolder) return inFolder.id;
  }
  throw new Error('the default dock has no item');
};
const tiles = () => [...document.querySelectorAll('[data-gesture-pad-item]')].map(el => el.getAttribute('data-gesture-pad-item'));

describe('the pad', () => {
  it('renders nothing until it is opened', () => {
    render(<GesturePad />);
    expect(screen.queryByTestId('gesture-pad')).toBeNull();
    act(() => setGesturePadOpen(true));
    expect(screen.getByTestId('gesture-pad')).toBeTruthy();
    expect(screen.getByText(en.gestures.pad.title)).toBeTruthy();
  });

  it('shows the dock apps and a close tile, every one aimable by the engine', () => {
    render(<GesturePad />);
    act(() => setGesturePadOpen(true));
    const ids = tiles();
    expect(ids).toContain(firstDockId());
    expect(ids.at(-1)).toBe(PAD_CLOSE_ID);
    // pointer events stay on: elementFromPoint skips an element without them
    const tile = document.querySelector(`[data-gesture-pad-item="${firstDockId()}"]`) as HTMLElement;
    expect(tile.style.pointerEvents).not.toBe('none');
  });

  it('a click on a tile launches it and closes the pad', () => {
    render(<GesturePad />);
    act(() => setGesturePadOpen(true));
    const launched: unknown[] = [];
    const on = (e: Event) => launched.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, on);
    try {
      fireEvent.click(document.querySelector(`[data-gesture-pad-item="${firstDockId()}"]`) as HTMLElement);
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, on);
    }
    expect(launched).toEqual([firstDockId()]);
    expect(isGesturePadOpen()).toBe(false);
  });

  it('the close tile and Escape close it without launching', () => {
    render(<GesturePad />);
    act(() => setGesturePadOpen(true));
    const launched: unknown[] = [];
    const on = (e: Event) => launched.push((e as CustomEvent).detail);
    window.addEventListener(CANVAS_LAUNCH_EVENT, on);
    try {
      fireEvent.click(document.querySelector(`[data-gesture-pad-item="${PAD_CLOSE_ID}"]`) as HTMLElement);
      expect(isGesturePadOpen()).toBe(false);
      act(() => setGesturePadOpen(true));
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(isGesturePadOpen()).toBe(false);
    } finally {
      window.removeEventListener(CANVAS_LAUNCH_EVENT, on);
    }
    expect(launched).toEqual([]);
  });

  it('fills the ring of the tile the hand rests on', () => {
    render(<GesturePad />);
    act(() => setGesturePadOpen(true));
    const id = firstDockId();
    act(() => setGestureCursor({ visible: true, screenX: 10, screenY: 10, hoverTargetId: id, holdProgress: 0.5 }));
    const circle = document.querySelector(`[data-gesture-pad-item="${id}"] circle`) as SVGCircleElement;
    const full = Number(circle.getAttribute('stroke-dasharray'));
    expect(Number(circle.getAttribute('stroke-dashoffset'))).toBeCloseTo(full / 2);
    const other = document.querySelector(`[data-gesture-pad-item="${PAD_CLOSE_ID}"] circle`) as SVGCircleElement;
    expect(Number(other.getAttribute('stroke-dashoffset'))).toBeCloseTo(full);
  });
});

describe('the pad closes from the backdrop, and fits the window', () => {
  it('a click on the backdrop closes it without launching', () => {
    render(<GesturePad />);
    act(() => setGesturePadOpen(true));
    fireEvent.click(screen.getByTestId('gesture-pad'));
    expect(isGesturePadOpen()).toBe(false);
  });

  it('Escape closes the pad and nobody else hears it', () => {
    render(<GesturePad />);
    act(() => setGesturePadOpen(true));
    const other = vi.fn();
    window.addEventListener('keydown', other);
    try {
      fireEvent.keyDown(window, { key: 'Escape' });
    } finally {
      window.removeEventListener('keydown', other);
    }
    expect(isGesturePadOpen()).toBe(false);
    expect(other).not.toHaveBeenCalled();
  });
});

describe('apps taken off the pad in Settings', () => {
  const base = () => ({
    enabled: true, cameraId: null, sensitivity: 1, calibration: null, quickButton: false, hud: true,
    assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' }, padHoldMs: 1400, padHidden: [] as string[],
  } as GestureSettings);
  afterEach(() => {
    vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: base() });
    vi.mocked(window.mnemo.gesture.onSettingsChanged).mockReturnValue(() => {});
  });

  it('are not on the pad, and come back when the setting is pushed again', async () => {
    const id = firstDockId();
    vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: { ...base(), padHidden: [id] } });
    let push: ((s: GestureSettings) => void) | null = null;
    vi.mocked(window.mnemo.gesture.onSettingsChanged).mockImplementation(cb => { push = cb; return () => { push = null; }; });
    render(<GesturePad />);
    act(() => setGesturePadOpen(true));
    await waitFor(() => expect(tiles()).not.toContain(id));
    expect(tiles().at(-1)).toBe(PAD_CLOSE_ID);
    act(() => push?.(base()));
    expect(tiles()).toContain(id);
  });
});
