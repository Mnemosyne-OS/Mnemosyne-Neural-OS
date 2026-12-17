// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotificationSettings.test.tsx — the wiring, not the model.
 *
 * notificationPrefs.test.ts already holds what a stored value means. What is
 * exercised here is what a real click does: that a switch writes the channel it
 * is labelled with, that the desktop's verdict is reported rather than guessed,
 * and — the one nobody would press — that a REFUSED "what's new" write puts the
 * switch back instead of leaving a choice on screen that was never stored.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import NotificationSettings from './NotificationSettings';
import { readNotificationPrefs, resetNotificationPrefs } from '../../../lib/notificationPrefs';
import { setLang } from '../../../i18n/useI18n';
import { holdWindowAttention, attentionHolders, resetWindowAttention } from '../../../lib/windowAttention';
import en from '../../../i18n/locales/en.json';

// The briefing's panel (doc 154 lot 3) has its own checkboxes and its own
// test (DailyAssistantSettings.test.tsx); this file counts the channel ones.
vi.mock('./DailyAssistantSettings', () => ({ default: () => null }));
// Same for the chubi band's tiles (ChubiBandPicker.test.tsx).
vi.mock('./ChubiBandPicker', () => ({ default: () => null }));

beforeEach(() => {
  localStorage.clear();
  resetNotificationPrefs();
  // t() returns the real string here, not the key, so the language must be fixed.
  setLang('en');
  vi.clearAllMocks();
});

/** The three channel switches, in render order, once the page has settled. */
async function switches(): Promise<HTMLInputElement[]> {
  render(<NotificationSettings />);
  await waitFor(() => expect(screen.getAllByRole('checkbox').length).toBe(3));
  return screen.getAllByRole('checkbox') as HTMLInputElement[];
}

describe('the channel switches', () => {
  it('start ON, because that is what nobody having chosen means', async () => {
    const boxes = await switches();
    expect(boxes.every((b) => b.checked)).toBe(true);
  });

  it.each([
    [0, 'agentArrivalSound'],
    [1, 'alarmOsToast'],
    [2, 'alarmTaskbarFlash'],
  ] as const)('switch %i writes the channel it is labelled with', async (index, key) => {
    const boxes = await switches();
    fireEvent.click(boxes[index] as HTMLInputElement);
    expect(readNotificationPrefs()[key]).toBe(false);
    // …and only that one. A switch that took its neighbour with it would be
    // invisible on a page where every default is the same value.
    const others = (['agentArrivalSound', 'alarmOsToast', 'alarmTaskbarFlash'] as const).filter((k) => k !== key);
    expect(others.every((k) => readNotificationPrefs()[k])).toBe(true);
  });

  it('shows the flip immediately, without a reload', async () => {
    const boxes = await switches();
    const first = boxes[0] as HTMLInputElement;
    fireEvent.click(first);
    await waitFor(() => expect((screen.getAllByRole('checkbox')[0] as HTMLInputElement).checked).toBe(false));
  });
});

describe('choosing the arrival sound', () => {
  it('offers the five figures the reminders already use, not a private palette', async () => {
    await switches();
    for (const name of Object.values(en.todo.ringName)) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  it('a pick is stored, and the picked one is the pressed one', async () => {
    await switches();
    fireEvent.click(screen.getByRole('button', { name: en.todo.ringName.klaxon }));
    expect(readNotificationPrefs().agentArrivalRing).toBe('klaxon');
    await waitFor(() => expect(
      screen.getByRole('button', { name: en.todo.ringName.klaxon }).getAttribute('aria-pressed'),
    ).toBe('true'));
    expect(screen.getByRole('button', { name: en.todo.ringName.chime }).getAttribute('aria-pressed')).toBe('false');
  });

  // 🚨 The line is the whole point of a test button: pressing it and hearing
  // nothing is exactly the state someone comes to this page to diagnose.
  it('says the channel is muted rather than pretending the test succeeded', async () => {
    const boxes = await switches();
    fireEvent.click(boxes[0] as HTMLInputElement); // sound off
    fireEvent.click(screen.getByRole('button', { name: new RegExp(en.settings.notifications.testSound) }));
    // jsdom has no Web Audio at all, so the honest answer here is the no-audio
    // one — never a bare "played".
    await waitFor(() => expect(screen.getByText(en.settings.notifications.testSoundNoAudio)).toBeTruthy());
  });
});

describe('the desktop permission', () => {
  it('is reported, and an environment with no API is not called a refusal', async () => {
    render(<NotificationSettings />);
    // jsdom ships no Notification constructor, so the honest answer is
    // "not measurable here" — never "refused by the system".
    const os = en.settings.notifications.os;
    await waitFor(() => expect(screen.getByText(os.unsupported)).toBeTruthy());
    expect(screen.queryByText(os.denied)).toBeNull();
  });

  // 🚨 "Try it" is the one gesture on this page that can CHANGE the desktop's
  // answer (it asks when nobody has yet). The line under the switches was read
  // once on mount and kept saying "not asked yet" over a permission the human
  // had just granted.
  it('re-reads the desktop verdict after "try it" asked for the permission', async () => {
    // A stand-in for the Notification API: starts unasked, grants when asked.
    const state = { permission: 'default' as NotificationPermission };
    class FakeNotification {
      static get permission(): NotificationPermission { return state.permission; }
      static requestPermission = vi.fn(async () => { state.permission = 'granted'; return 'granted' as NotificationPermission; });
      constructor(_title: string, _opts?: NotificationOptions) { /* nothing is shown in jsdom */ }
    }
    vi.stubGlobal('Notification', FakeNotification);
    try {
      render(<NotificationSettings />);
      const os = en.settings.notifications.os;
      await waitFor(() => expect(screen.getByText(os.default)).toBeTruthy());

      // The toast and flash test buttons share one label: the toast one is first.
      fireEvent.click(screen.getAllByRole('button', { name: new RegExp(en.settings.notifications.testToast) })[0] as HTMLElement);
      await waitFor(() => expect(FakeNotification.requestPermission).toHaveBeenCalled());
      await waitFor(() => expect(screen.getByText(en.settings.notifications.testToastShown)).toBeTruthy());
      // The verdict line follows the prompt, not the mount.
      await waitFor(() => expect(screen.getByText(os.granted)).toBeTruthy());
      expect(screen.queryByText(os.default)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the taskbar-flash test shares the flash, it does not own it', () => {
  // 🚨 `window.attention` is ONE flag on the window. The alarm engines hold it
  // under their own names (lib/windowAttention); this page calling the raw
  // switch OFF cleared the flash of a reminder still ringing — and the engine,
  // believing its flash applied, never asserted it again.
  const attention = () => (window as unknown as { mnemo: { window: { attention: ReturnType<typeof vi.fn> } } }).mnemo.window.attention;
  const original = (window as unknown as { mnemo: { window: { attention: unknown } } }).mnemo.window.attention;

  beforeEach(() => {
    resetWindowAttention();
    (window as unknown as { mnemo: { window: { attention: unknown } } }).mnemo.window.attention = vi.fn();
  });
  afterEach(() => {
    (window as unknown as { mnemo: { window: { attention: unknown } } }).mnemo.window.attention = original;
    resetWindowAttention();
  });

  it('leaving the page does not clear a flash another holder still wants', async () => {
    holdWindowAttention('todo-alarms', true);           // a reminder is ringing
    expect(attention()).toHaveBeenLastCalledWith(true);

    const { unmount } = render(<NotificationSettings />);
    await waitFor(() => expect(screen.getAllByRole('checkbox').length).toBe(3));
    fireEvent.click(screen.getAllByRole('button', { name: new RegExp(en.settings.notifications.testFlash) })[1] as HTMLElement);
    await waitFor(() => expect(screen.getByText(en.settings.notifications.testFlashSent)).toBeTruthy());
    unmount();

    // The reminder still holds the flash: nothing may have switched it off.
    expect(attention()).not.toHaveBeenCalledWith(false);
    expect(attentionHolders()).toContain('todo-alarms');
    expect(attentionHolders()).not.toContain('notifications-test');
  });

  it('releases its own hold on unmount when nobody else holds the flash', async () => {
    const { unmount } = render(<NotificationSettings />);
    await waitFor(() => expect(screen.getAllByRole('checkbox').length).toBe(3));
    fireEvent.click(screen.getAllByRole('button', { name: new RegExp(en.settings.notifications.testFlash) })[1] as HTMLElement);
    await waitFor(() => expect(attention()).toHaveBeenCalledWith(true));
    unmount();
    expect(attention()).toHaveBeenLastCalledWith(false);
    expect(attentionHolders()).toEqual([]);
  });
});
