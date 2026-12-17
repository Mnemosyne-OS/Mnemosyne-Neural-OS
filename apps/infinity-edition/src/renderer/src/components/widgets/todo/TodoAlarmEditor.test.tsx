// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoAlarmEditor.test.tsx — the popover is the only place these rules are
 * WIRED, not just proven in the arithmetic: todoAlarm.test.ts holds the rule
 * that changing the cadence re-arms the schedule, but nothing exercised that
 * the button which changes the cadence actually calls {@link rearm} and not a
 * bare field swap — the exact regression the header comment warns about.
 *
 * So this file holds the four things the panel promises and the pure module
 * cannot check on its own: the on/off switch is a plain flip and never touches
 * the schedule, a fresh reminder starts on the sound this person chose last,
 * the sound controls disappear the instant sound is off, and the next-ring
 * line is a real time or nothing — never a countdown under a dead switch.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import TodoAlarmEditor from './TodoAlarmEditor';
import { makeAlarm } from './todoAlarm';
import { UNIT_MS, type Task, type TaskAlarm } from './todoShared';

vi.mock('./todoChime', async () => {
  const actual = await vi.importActual<typeof import('./todoChime')>('./todoChime');
  return { ...actual, playRing: vi.fn(() => true), stopRing: vi.fn() };
});

import { playRing, stopRing } from './todoChime';

const T0 = 1_700_000_000_000;

function task(alarm?: TaskAlarm): Task {
  return { id: 't1', text: 'Water the plants', completed: false, ...(alarm ? { alarm } : {}) };
}

function view(alarm: TaskAlarm | undefined, onChange = vi.fn(), onClose = vi.fn()) {
  render(
    <TodoAlarmEditor task={task(alarm)} anchor={{ x: 0, y: 0 }} onChange={onChange} onClose={onClose} />,
  );
  return { onChange, onClose };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TodoAlarmEditor — the cadence presets', () => {
  it('🚨 RE-ARMS an existing alarm on a new cadence — it does not keep the old anchor', () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    // An alarm that already rang once, is snoozed, and is switched off: every
    // one of those must be gone the instant the cadence changes.
    const stale: TaskAlarm = {
      ...makeAlarm(30, 'minute', T0 - 999_000),
      lastFiredAt: T0 - 500_000,
      snoozedUntil: T0 + 200_000,
      enabled: false,
    };
    const { onChange } = view(stale);
    fireEvent.click(screen.getByText('10m'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      every: 10, unit: 'minute',
      anchor: T0, lastFiredAt: null, snoozedUntil: null, enabled: true,
    }));
  });

  it('creates a fresh reminder from a preset when the task has none, on the sound chosen last', () => {
    localStorage.setItem(
      'mnemo_todo_ring_defaults',
      JSON.stringify({ ring: 'klaxon', volume: 0.5, ringSeconds: 8 }),
    );
    const { onChange } = view(undefined);
    fireEvent.click(screen.getByText('15m'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      every: 15, unit: 'minute', enabled: true,
      ring: 'klaxon', volume: 0.5, ringSeconds: 8,
    }));
  });
});

describe('TodoAlarmEditor — the on/off switch', () => {
  it('flips the flag alone — the schedule underneath is untouched', () => {
    const a: TaskAlarm = { ...makeAlarm(30, 'minute', T0 - 999_000), lastFiredAt: T0 - 500_000 };
    const { onChange } = view(a);
    fireEvent.click(screen.getByText('Reminder on'));
    expect(onChange).toHaveBeenCalledWith({ ...a, enabled: false });
  });
});

describe('TodoAlarmEditor — the next-ring line', () => {
  it('is a real time while the alarm is on', () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0 + 5 * UNIT_MS.minute);
    view(makeAlarm(30, 'minute', T0));
    expect(screen.getByText(/^Next ring in 25m 00s/)).toBeTruthy();
  });

  it('says there is none while the alarm is off — never a countdown under a dead switch', () => {
    const a: TaskAlarm = { ...makeAlarm(30, 'minute', T0), enabled: false };
    view(a);
    expect(screen.getByText('No next ring while it is off')).toBeTruthy();
    expect(screen.queryByText(/^Next ring in/)).toBeNull();
  });
});

describe('TodoAlarmEditor — the sound block', () => {
  it('is hidden the instant sound is off', () => {
    const a: TaskAlarm = { ...makeAlarm(30, 'minute', T0), sound: false };
    view(a);
    // Section labels render upper-cased.
    expect(screen.queryByText('RING')).toBeNull();
    expect(screen.queryByText('VOLUME')).toBeNull();
    expect(screen.getByText('Sound off')).toBeTruthy();
  });

  it('shows the ring, length and volume controls while sound is on', () => {
    view(makeAlarm(30, 'minute', T0));
    expect(screen.getByText('RING')).toBeTruthy();
    expect(screen.getByText('VOLUME')).toBeTruthy();
    expect(screen.getByText('Bell')).toBeTruthy();
  });
});

describe('TodoAlarmEditor — choosing a sound', () => {
  it('remembers the choice for the NEXT reminder and previews one short figure', () => {
    const { onChange } = view(makeAlarm(30, 'minute', T0));
    fireEvent.click(screen.getByText('Bell'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ ring: 'bell' }));
    // A chip previews ONE figure — half a second — never the whole ring.
    // A preview is a gesture: it plays through « do not disturb » (doc 154 lot 4).
    expect(playRing).toHaveBeenCalledWith(expect.objectContaining({ ring: 'bell', ringSeconds: 0.5 }), 0, { gesture: true });
    const stored = JSON.parse(localStorage.getItem('mnemo_todo_ring_defaults') ?? '{}');
    expect(stored.ring).toBe('bell');
  });
});

describe('TodoAlarmEditor — the full-length test button', () => {
  it('plays the REAL length, flips to Stop, and returns to "Hear it" on its own', () => {
    vi.useFakeTimers();
    view(makeAlarm(30, 'minute', T0, { ring: 'chime', volume: 0.7, ringSeconds: 4 }));
    fireEvent.click(screen.getByText('Hear it'));
    // The full tone, not the chip's half-second preview.
    expect(playRing).toHaveBeenCalledWith(expect.objectContaining({ ring: 'chime', ringSeconds: 4 }), 0, { gesture: true });
    expect(screen.getByText('Stop')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(screen.getByText('Hear it')).toBeTruthy();
  });

  it('a press on Stop ends the preview immediately, without waiting for it to finish', () => {
    vi.useFakeTimers();
    view(makeAlarm(30, 'minute', T0));
    fireEvent.click(screen.getByText('Hear it'));
    expect(screen.getByText('Stop')).toBeTruthy();
    fireEvent.click(screen.getByText('Stop'));
    expect(stopRing).toHaveBeenCalled();
    expect(screen.getByText('Hear it')).toBeTruthy();
  });

  it('🚨 a preview does not outlive the panel — closing it stops the sound', () => {
    const { unmount } = render(
      <TodoAlarmEditor
        task={task(makeAlarm(30, 'minute', T0))}
        anchor={{ x: 0, y: 0 }}
        onChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText('Hear it'));
    expect(vi.mocked(stopRing)).not.toHaveBeenCalled();
    unmount();
    expect(stopRing).toHaveBeenCalled();
  });
});

describe('TodoAlarmEditor — removing the reminder', () => {
  it('clears the alarm and closes the panel in the same gesture', () => {
    const { onChange, onClose } = view(makeAlarm(30, 'minute', T0));
    fireEvent.click(screen.getByText('Remove the reminder'));
    expect(onChange).toHaveBeenCalledWith(null);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
