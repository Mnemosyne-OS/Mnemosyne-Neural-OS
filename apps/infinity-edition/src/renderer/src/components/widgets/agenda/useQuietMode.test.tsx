// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « Do not disturb » on the canvas (doc 154 lot 4): an appointment under way
 * silences the app's sounds — and only the sounds. Mounted alone, with no
 * Agenda window: the agenda file is read the way the canvas reads it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, render, screen } from '@testing-library/react';
import { useQuietMode } from './useQuietMode';
import { resetAgendaStore } from './agendaStore';
import { resetDailyPrefs, writeDailyPrefs } from './dailyPrefs';
import { followQuietFromMain, isQuietNow, quietUntil, resetQuietFollow, setQuietUntil } from '../../../lib/notificationPrefs';
import { isRinging, playArrival, playCheerChime, playRing, playStageChime, resetChime } from '../todo/todoChime';
import QuietIndicator from './QuietIndicator';

const MIN = 60_000;

function seed(events: unknown[]): void {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events }) } as never);
}

beforeEach(() => {
  localStorage.clear();
  resetAgendaStore();
  resetDailyPrefs();
  setQuietUntil(null);
  vi.clearAllMocks();
});

describe('useQuietMode', () => {
  it('🚨 a meeting under way makes the app quiet until its end, and tells main', async () => {
    const start = Date.now() - 5 * MIN;
    seed([{ id: 'm', title: 'Point', startAt: start, endAt: start + 30 * MIN, attendees: [{ name: 'Léa' }] }]);
    const { result, unmount } = renderHook(() => useQuietMode({ enabled: true }));
    await waitFor(() => expect(result.current?.until).toBe(start + 30 * MIN));
    expect(quietUntil()).toBe(start + 30 * MIN);
    expect(isQuietNow()).toBe(true);
    expect(window.mnemo.daily.setQuiet).toHaveBeenCalledWith({ until: start + 30 * MIN });
    // The canvas going lifts its quiet: nobody else would.
    unmount();
    expect(quietUntil()).toBeNull();
    expect(window.mnemo.daily.setQuiet).toHaveBeenLastCalledWith({ until: null });
  });

  it('a dentist reminder by default keeps nothing quiet; « all » does', async () => {
    const start = Date.now() - 5 * MIN;
    seed([{ id: 'd', title: 'Dentiste', startAt: start, endAt: start + 30 * MIN }]);
    const { result, unmount } = renderHook(() => useQuietMode({ enabled: true }));
    await new Promise((r) => setTimeout(r, 40));
    expect(result.current).toBeNull();
    expect(isQuietNow()).toBe(false);
    writeDailyPrefs({ quietMode: 'all' });
    await waitFor(() => expect(isQuietNow()).toBe(true));
    // Switched off from Settings: lifted at once.
    writeDailyPrefs({ quietMode: 'off' });
    await waitFor(() => expect(isQuietNow()).toBe(false));
    unmount();
  });

  it('a secondary window decides nothing', async () => {
    const start = Date.now() - 5 * MIN;
    seed([{ id: 'm', title: 'Point', startAt: start, endAt: start + 30 * MIN, meetUrl: 'https://meet.google.com/a-b-c' }]);
    const { result, unmount } = renderHook(() => useQuietMode({ enabled: false }));
    await new Promise((r) => setTimeout(r, 40));
    expect(result.current).toBeNull();
    expect(isQuietNow()).toBe(false);
    expect(window.mnemo.daily.setQuiet).not.toHaveBeenCalled();
    unmount();
  });
});

describe('the sounds during the quiet', () => {
  let started = 0;
  beforeEach(() => {
    started = 0;
    resetChime();
    class FakeCtx {
      currentTime = 0;
      destination = {};
      resume() { return Promise.resolve(); }
      close() { return Promise.resolve(); }
      createOscillator() { return { type: 'sine', frequency: { setValueAtTime() {} }, connect() {}, start() { started++; }, stop() {}, onended: null }; }
      createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, value: 1 }, connect() {} }; }
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeCtx;
  });
  afterEach(() => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    resetChime();
  });

  it('🚨 every sound the app makes on its own is silenced', () => {
    setQuietUntil(Date.now() + 10 * MIN);
    expect(playRing({ ring: 'chime', volume: 0.7, ringSeconds: 1 })).toBe(false);
    expect(playArrival('bell')).toBe(false);
    expect(playCheerChime()).toBe(false);
    expect(playStageChime()).toBe(false);
    expect(started).toBe(0);
  });

  it('a sound the person asked to hear (a preview) still plays', () => {
    setQuietUntil(Date.now() + 10 * MIN);
    expect(playRing({ ring: 'chime', volume: 0.7, ringSeconds: 1 }, 0, { gesture: true })).toBe(true);
    expect(playArrival('bell', { gesture: true })).toBe(true);
    expect(started).toBeGreaterThan(0);
  });

  it('a ring already sounding as the meeting starts is cut (its card stays)', async () => {
    expect(playRing({ ring: 'chime', volume: 0.7, ringSeconds: 5 })).toBe(true);
    expect(isRinging()).toBe(true);
    const start = Date.now() - MIN;
    seed([{ id: 'm', title: 'Point', startAt: start, endAt: start + 30 * MIN, attendees: [{ name: 'Léa' }] }]);
    const { unmount } = renderHook(() => useQuietMode({ enabled: true }));
    await waitFor(() => expect(isQuietNow()).toBe(true));
    expect(isRinging()).toBe(false);
    unmount();
  });

  it('outside the quiet, and past its end, the sounds play', () => {
    expect(playCheerChime()).toBe(true);
    setQuietUntil(Date.now() - 1);
    expect(playStageChime()).toBe(true);
  });
});

describe('QuietIndicator', () => {
  it('says the quiet is on and until when, as a status, not a button', () => {
    const until = new Date(2026, 9, 14, 11, 30).getTime();
    render(<QuietIndicator quiet={{ until, title: 'Point devis' }} />);
    const el = screen.getByTestId('quiet-indicator');
    expect(el.getAttribute('role')).toBe('status');
    expect(el.tagName).not.toBe('BUTTON');
    expect(el.textContent).toMatch(/11.*30/);
    expect(el.getAttribute('title')).toContain('Point devis');
  });
});

describe('every window follows the quiet main holds (a second display)', () => {
  it('🚨 a window that never computed the quiet is silenced by main\'s push, and reads it on opening', async () => {
    resetQuietFollow();
    const until = Date.now() + 10 * MIN;
    vi.mocked(window.mnemo.daily.getQuiet).mockResolvedValueOnce({ success: true, data: { until } });
    followQuietFromMain();
    // Opening mid-meeting: asked once.
    await waitFor(() => expect(isQuietNow()).toBe(true));
    const listener = vi.mocked(window.mnemo.daily.onQuietChanged).mock.calls.at(-1)![0];
    listener({ until: null });
    expect(isQuietNow()).toBe(false);
    listener({ until });
    expect(quietUntil()).toBe(until);
    // TodoArrivalCard and TodoCelebration play through todoChime, which reads this.
    expect(playCheerChime()).toBe(false);
    resetQuietFollow();
  });
});

describe('QuietIndicator says the day when the end is not today', () => {
  it('a window that ends tomorrow names the day', () => {
    const until = Date.now() + 26 * 60 * MIN;
    render(<QuietIndicator quiet={{ until, title: 'Nuit' }} />);
    const text = screen.getByTestId('quiet-indicator').textContent ?? '';
    // The sentence itself carries no digit: once the hour is taken out, a digit left is the day.
    expect(text.replace(/\d{1,2}[:.h]\d{2}/, '')).toMatch(/\d/);
  });
});
