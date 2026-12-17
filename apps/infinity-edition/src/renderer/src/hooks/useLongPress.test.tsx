// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useLongPress, LONG_PRESS_MS } from './useLongPress';

function Button({ onShort, onLong, disabled }: { onShort: () => void; onLong: () => void; disabled?: boolean }) {
  const press = useLongPress({ onShort, onLong, disabled });
  return <button data-testid="b" {...press}>x</button>;
}

function setup(disabled = false) {
  const onShort = vi.fn();
  const onLong = vi.fn();
  const utils = render(<Button onShort={onShort} onLong={onLong} disabled={disabled} />);
  return { onShort, onLong, b: screen.getByTestId('b'), ...utils };
}

describe('useLongPress', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('gives a long press enough room to be deliberate', () => {
    expect(LONG_PRESS_MS).toBeGreaterThan(250);
    expect(LONG_PRESS_MS).toBeLessThan(700);
  });

  it('a press released before the threshold is a short press', () => {
    const { onShort, onLong, b } = setup();
    fireEvent.pointerDown(b, { button: 0 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS - 1); });
    fireEvent.pointerUp(b, { button: 0 });
    expect(onShort).toHaveBeenCalledTimes(1);
    expect(onLong).not.toHaveBeenCalled();
  });

  it('a press held to the threshold is a long press, and its release fires nothing more', () => {
    const { onShort, onLong, b } = setup();
    fireEvent.pointerDown(b, { button: 0 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    expect(onLong).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(b, { button: 0 });
    expect(onShort).not.toHaveBeenCalled();
  });

  it('leaving the button cancels the press: neither fires', () => {
    const { onShort, onLong, b } = setup();
    fireEvent.pointerDown(b, { button: 0 });
    fireEvent.pointerLeave(b);
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS * 2); });
    fireEvent.pointerUp(b, { button: 0 });
    expect(onLong).not.toHaveBeenCalled();
    expect(onShort).not.toHaveBeenCalled();
  });

  it('a release with no press on this button (a drag that ended here) is not a press', () => {
    const { onShort, b } = setup();
    fireEvent.pointerUp(b, { button: 0 });
    expect(onShort).not.toHaveBeenCalled();
  });

  it('unmounting mid-press leaves no timer that fires later', () => {
    const { onLong, b, unmount } = setup();
    fireEvent.pointerDown(b, { button: 0 });
    unmount();
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS * 2); });
    expect(onLong).not.toHaveBeenCalled();
  });

  it('the keyboard: Enter (a click with no pointer) is short, the menu key is long', () => {
    const { onShort, onLong, b } = setup();
    fireEvent.click(b, { detail: 0 });
    expect(onShort).toHaveBeenCalledTimes(1);
    fireEvent.click(b, { detail: 1 });
    expect(onShort).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(b, { key: 'ContextMenu' });
    expect(onLong).toHaveBeenCalledTimes(1);
  });

  it('disabled: nothing starts', () => {
    const { onShort, onLong, b } = setup(true);
    fireEvent.pointerDown(b, { button: 0 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    fireEvent.pointerUp(b, { button: 0 });
    fireEvent.click(b, { detail: 0 });
    expect(onShort).not.toHaveBeenCalled();
    expect(onLong).not.toHaveBeenCalled();
  });
});
