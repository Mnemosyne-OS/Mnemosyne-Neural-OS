// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SnoozeWheel.test.tsx — the "later" chip and its picker: two visible wheels
 * for a length, or a date and a time, and nothing applied before "confirm".
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import SnoozeWheel from './SnoozeWheel';
import { toDateTimeLocal } from './todoAlarm';

const NOW = new Date(2026, 9, 27, 17, 0, 0, 0).getTime();

beforeEach(() => {
  cleanup();
  localStorage.setItem('mnemo_lang', 'en');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => { vi.useRealTimers(); });

function open(onSnooze = vi.fn()) {
  render(<SnoozeWheel onSnooze={onSnooze} style={{}} />);
  fireEvent.click(screen.getByTestId('snooze-wheel'));
  return onSnooze;
}

describe('SnoozeWheel picker', () => {
  it('a click opens the picker without snoozing; a second click closes it', () => {
    const onSnooze = open();
    expect(screen.getByTestId('snooze-picker')).toBeTruthy();
    expect(onSnooze).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByTestId('snooze-wheel'));
    fireEvent.click(screen.getByTestId('snooze-wheel'));
    expect(screen.queryByTestId('snooze-picker')).toBeNull();
  });

  it('the hour and minute wheels set the length that confirm applies', () => {
    const onSnooze = open();
    const hours = screen.getByTestId('snooze-pick-hours');
    const minutes = screen.getByTestId('snooze-pick-minutes');
    fireEvent.wheel(hours, { deltaY: -100 });
    fireEvent.wheel(hours, { deltaY: -100 });
    fireEvent.keyDown(minutes, { key: 'ArrowDown' });
    // 1h00 → 3h00, then the minutes wrap below zero to 55.
    expect(hours.getAttribute('aria-valuenow')).toBe('3');
    expect(minutes.getAttribute('aria-valuenow')).toBe('55');
    fireEvent.click(screen.getByTestId('snooze-pick-confirm'));
    expect(onSnooze).toHaveBeenCalledWith(3 * 60 + 55);
    expect(screen.queryByTestId('snooze-picker')).toBeNull();
  });

  it('a date and a time on another day snooze until that moment', () => {
    const onSnooze = open();
    const tomorrow9 = new Date(2026, 9, 28, 9, 0, 0, 0).getTime();
    fireEvent.change(screen.getByTestId('snooze-pick-date'), { target: { value: toDateTimeLocal(tomorrow9) } });
    fireEvent.click(screen.getByTestId('snooze-pick-confirm'));
    expect(onSnooze).toHaveBeenCalledWith(16 * 60);
  });

  it('a date already passed is refused, never rung now', () => {
    const onSnooze = open();
    fireEvent.change(screen.getByTestId('snooze-pick-date'), { target: { value: toDateTimeLocal(NOW - 60_000) } });
    const confirm = screen.getByTestId('snooze-pick-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(onSnooze).not.toHaveBeenCalled();
  });

  it('a length of zero is refused', () => {
    const onSnooze = open();
    fireEvent.keyDown(screen.getByTestId('snooze-pick-hours'), { key: 'ArrowDown' });
    expect((screen.getByTestId('snooze-pick-confirm') as HTMLButtonElement).disabled).toBe(true);
    expect(onSnooze).not.toHaveBeenCalled();
  });

  it('Escape closes the picker without snoozing', () => {
    const onSnooze = open();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('snooze-picker')).toBeNull();
    expect(onSnooze).not.toHaveBeenCalled();
  });
});
