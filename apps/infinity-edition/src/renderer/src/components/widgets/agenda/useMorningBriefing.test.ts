// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The briefing's trigger, on the canvas (doc 154 lot 3).
 *
 * Mounted alone, with no Agenda or To-do window: the stores read their files
 * the way the canvas reads them. Once a day; recorded only once the card is
 * on the board; spoken only on time; Telegram only with the switch AND the
 * confirmation; the voice waits for the orb's conversation; « Écouter » is
 * always served.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useMorningBriefing, storeRead, telegramStatus, voiceStatus, type BriefingDeps, type BriefingVoice, type VoiceOutcome } from './useMorningBriefing';
import { resetAgendaStore } from './agendaStore';
import { resetTodoStore } from '../todo/todoStore';
import { readGivenDay, resetDailyPrefs, writeDailyPrefs } from './dailyPrefs';
import { setOrbConversationOpen } from '../../../lib/notificationPrefs';
import { requestBriefingSpeech } from '../../../lib/briefingSpeech';
import { OPEN_MY_DAY_EVENT } from '../../../lib/plannerDeepLink';
import type { BriefingOutcome } from './briefingPublish';
import { emptyTodoData } from '../todo/todoShared';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);
const NOW = new Date(2026, 9, 14, 8, 1).getTime();
const DAY = '2026-10-14';

function seed(files: { agenda?: unknown; todo?: unknown } = {}): void {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (path: string) => {
    if (path.endsWith('agenda_widget.json')) return { success: true, content: JSON.stringify(files.agenda ?? { events: [] }) } as never;
    if (path.endsWith('todo_widget.json')) return { success: true, content: JSON.stringify(files.todo ?? emptyTodoData()) } as never;
    return { success: false, error: 'File does not exist' } as never;
  });
}

function fakeDeps(outcome: BriefingOutcome = 'placed') {
  const publish = vi.fn((_day: string, _card: Record<string, unknown>): BriefingOutcome => outcome);
  const restatus = vi.fn();
  const telegram = vi.fn(async (_text: string): Promise<string | null> => null);
  const retireOld = vi.fn();
  const deps = async (): Promise<BriefingDeps> => ({
    readBoard: () => ({ agents: [], clima: null }),
    card: (b, lines, status) => ({ id: b.day, title: b.title, lines, status }),
    publish, restatus, retireOld, telegram,
  });
  return { publish, restatus, telegram, retireOld, deps };
}

function fakeVoice(available = true, outcome: VoiceOutcome = 'spoken') {
  const speak = vi.fn(async (_key: string, _text: string): Promise<VoiceOutcome> => outcome);
  const voice: BriefingVoice = { available: () => available, speak };
  return { voice, speak };
}

beforeEach(() => {
  localStorage.clear();
  resetAgendaStore();
  resetTodoStore();
  resetDailyPrefs();
  setOrbConversationOpen(false);
  vi.clearAllMocks();
});

describe('useMorningBriefing', () => {
  it('🚨 gives the briefing from the canvas, once, spoken on time, and records the day', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps();
    const v = fakeVoice();
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await waitFor(() => expect(v.speak).toHaveBeenCalledTimes(1));
    expect(d.publish).toHaveBeenCalledTimes(1);
    expect(d.publish.mock.calls[0]![0]).toBe(DAY);
    expect(readGivenDay()).toBe(DAY);
    expect(v.speak.mock.calls[0]![0]).toBe(`briefing:${DAY}`);
    // Nothing planned: one sentence, no « 0 ».
    expect(v.speak.mock.calls[0]![1]).toContain('briefing.empty');
    // Yesterday's card leaves when today's goes up.
    expect(d.retireOld).toHaveBeenCalledWith(DAY);
    // The status says what the voice did.
    await waitFor(() => expect(d.restatus).toHaveBeenCalled());
    expect(String(d.restatus.mock.calls.at(-1)![2])).toMatch(/^briefing\.status\.spoken/);
    unmount();
  });

  it('🎭 a voice that never started is said « silent », never « read aloud »', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps();
    const v = fakeVoice(true, 'silent');
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await waitFor(() => expect(d.restatus).toHaveBeenCalled());
    expect(String(d.restatus.mock.calls.at(-1)![2])).toBe('briefing.status.voiceSilent');
    unmount();
  });

  it('nothing before the hour, nothing when switched off', async () => {
    seed();
    const d = fakeDeps();
    const v = fakeVoice();
    const a = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await new Promise((r) => setTimeout(r, 40));
    expect(d.publish).not.toHaveBeenCalled();
    a.unmount();
    writeDailyPrefs({ briefingTime: '09:00' });
    const b = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await new Promise((r) => setTimeout(r, 40));
    expect(d.publish).not.toHaveBeenCalled();
    b.unmount();
  });

  it('never twice the same day, also across a reload', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const first = fakeDeps();
    const v = fakeVoice();
    const a = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: first.deps, now: () => NOW }));
    await waitFor(() => expect(first.publish).toHaveBeenCalledTimes(1));
    a.unmount();
    const second = fakeDeps();
    const b = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: second.deps, now: () => NOW + 60_000 }));
    await new Promise((r) => setTimeout(r, 40));
    expect(second.publish).not.toHaveBeenCalled();
    b.unmount();
  });

  it('a card the store refused is NOT recorded: tried again', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps('refused');
    const v = fakeVoice();
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await waitFor(() => expect(d.publish).toHaveBeenCalled());
    expect(readGivenDay()).toBeNull();
    expect(v.speak).not.toHaveBeenCalled();
    unmount();
  });

  it('a card the person removed today is recorded and not spoken', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps('dismissed');
    const v = fakeVoice();
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await waitFor(() => expect(readGivenDay()).toBe(DAY));
    await new Promise((r) => setTimeout(r, 30));
    expect(v.speak).not.toHaveBeenCalled();
    unmount();
  });

  it('🚨 LATE (app opened at 11:00): proposed on the card, never spoken unasked', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps();
    const v = fakeVoice();
    const late = new Date(2026, 9, 14, 11, 0).getTime();
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => late }));
    await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
    expect(String(d.publish.mock.calls[0]![1].status)).toBe('briefing.status.proposed');
    await new Promise((r) => setTimeout(r, 30));
    expect(v.speak).not.toHaveBeenCalled();
    // « Écouter » is the person asking: served.
    requestBriefingSpeech(DAY);
    await waitFor(() => expect(v.speak).toHaveBeenCalledTimes(1));
    unmount();
  });

  it('no voice: the card says so and is the briefing', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps();
    const v = fakeVoice(false);
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
    expect(String(d.publish.mock.calls[0]![1].status)).toBe('briefing.status.noVoice');
    expect(v.speak).not.toHaveBeenCalled();
    unmount();
  });

  it('doc 282: no voice reads it (late, or no voice), so the My Day screen opens; a voice that reads it opens nothing', async () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_MY_DAY_EVENT, opened);
    try {
      seed();
      writeDailyPrefs({ briefingTime: '08:00' });
      const d = fakeDeps();
      const silent = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: fakeVoice(false).voice, deps: d.deps, now: () => NOW }));
      await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
      expect(opened).toHaveBeenCalledTimes(1);
      silent.unmount();

      opened.mockClear();
      localStorage.clear();
      resetDailyPrefs();
      seed();
      writeDailyPrefs({ briefingTime: '08:00' });
      const d2 = fakeDeps();
      const v = fakeVoice();
      const spoken = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d2.deps, now: () => NOW }));
      await waitFor(() => expect(v.speak).toHaveBeenCalled());
      expect(opened).not.toHaveBeenCalled();
      spoken.unmount();
    } finally {
      window.removeEventListener(OPEN_MY_DAY_EVENT, opened);
    }
  });

  it('the voice waits while the orb\'s conversation is open', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    setOrbConversationOpen(true);
    const d = fakeDeps();
    const v = fakeVoice();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
      await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
      expect(String(d.publish.mock.calls[0]![1].status)).toBe('briefing.status.waitingOrb');
      await vi.advanceTimersByTimeAsync(6_000);
      expect(v.speak).not.toHaveBeenCalled();
      setOrbConversationOpen(false);
      await vi.advanceTimersByTimeAsync(6_000);
      await waitFor(() => expect(v.speak).toHaveBeenCalledTimes(1));
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('🚨 Telegram only with the switch AND the confirmation, and its outcome on the card', async () => {
    seed();
    // The switch alone is refused by the preferences themselves.
    writeDailyPrefs({ briefingTime: '08:00', briefingTelegram: true });
    const a = fakeDeps();
    const v = fakeVoice();
    const r1 = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: a.deps, now: () => NOW }));
    await waitFor(() => expect(a.publish).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(a.telegram).not.toHaveBeenCalled();
    r1.unmount();

    localStorage.removeItem('mnemo:briefing-given-day');
    writeDailyPrefs({ telegramConsentAt: new Date(NOW).toISOString(), briefingTelegram: true });
    const b = fakeDeps();
    b.telegram.mockResolvedValue('GATEWAY_NOT_RUNNING');
    const r2 = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: b.deps, now: () => NOW }));
    await waitFor(() => expect(b.telegram).toHaveBeenCalledTimes(1));
    expect(b.telegram.mock.calls[0]![0]).toContain('briefing.empty');
    await waitFor(() => expect(b.restatus.mock.calls.some((c) => String(c[2]).includes('briefing.telegram.GATEWAY_NOT_RUNNING'))).toBe(true));
    r2.unmount();
  });

  it('🎭 an unreadable To-do is SAID in the briefing, never read as an empty day', async () => {
    seed({ todo: { not: 'a todo file' } });
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps();
    const v = fakeVoice();
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await waitFor(() => expect(v.speak).toHaveBeenCalledTimes(1));
    expect(v.speak.mock.calls[0]![1]).toContain('briefing.src.todo. briefing.unread');
    expect(v.speak.mock.calls[0]![1]).not.toContain('briefing.empty');
    unmount();
  });

  it('🚨 lot 4: a briefing that falls during a meeting waits for its end, and is spoken there (it was on time)', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps();
    const v = fakeVoice();
    let quiet = true;
    let now = NOW;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, quiet: () => quiet, now: () => now }));
      await vi.advanceTimersByTimeAsync(31_000);
      expect(d.publish).not.toHaveBeenCalled();
      expect(readGivenDay()).toBeNull();
      // The meeting ends at 9:30, long past the grace: it was on time, so it is SPOKEN.
      now = NOW + 90 * 60_000;
      quiet = false;
      await vi.advanceTimersByTimeAsync(31_000);
      await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
      // Due at 8:00, held by the meeting: still spoken at its end (it was on time).
      await waitFor(() => expect(v.speak).toHaveBeenCalledTimes(1));
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('X17: the Telegram result reaches the card even when nothing else restates it', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00', telegramConsentAt: new Date(NOW).toISOString(), briefingTelegram: true });
    const d = fakeDeps();
    d.telegram.mockResolvedValue('NO_TELEGRAM');
    const v = fakeVoice(false);
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await waitFor(() => expect(d.restatus).toHaveBeenCalled());
    expect(String(d.restatus.mock.calls.at(-1)![2])).toBe('briefing.status.noVoice · briefing.telegram.NO_TELEGRAM');
    unmount();
  });

  it('X18: « Écouter » on another day\'s card reads nothing', async () => {
    seed();
    const d = fakeDeps();
    const v = fakeVoice();
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    requestBriefingSpeech('2026-10-13');
    await new Promise((r) => setTimeout(r, 40));
    expect(v.speak).not.toHaveBeenCalled();
    requestBriefingSpeech(DAY);
    await waitFor(() => expect(v.speak).toHaveBeenCalledTimes(1));
    unmount();
  });

  it('⚖️ heard through « Écouter » during the meeting: the reading at its end does not read it again', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps();
    const v = fakeVoice();
    let quiet = true;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, quiet: () => quiet, now: () => NOW }));
      requestBriefingSpeech(DAY);
      await waitFor(() => expect(v.speak).toHaveBeenCalledTimes(1));
      quiet = false;
      await vi.advanceTimersByTimeAsync(31_000);
      await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
      await vi.advanceTimersByTimeAsync(6_000);
      expect(v.speak).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(String(d.restatus.mock.calls.at(-1)?.[2])).toMatch(/^briefing\.status\.spoken/));
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('🚨 recomposed right before it is read: what ended during the wait is gone from the voice AND the card', async () => {
    const at = (h: number, m = 0) => new Date(2026, 9, 14, h, m).getTime();
    seed({ agenda: { events: [{ id: 'c', title: 'Café', startAt: at(8), endAt: at(8, 30), attendees: [{ name: 'Léa' }] }, { id: 'p', title: 'Point', startAt: at(11), endAt: at(12), attendees: [{ name: 'Marc' }] }] } });
    writeDailyPrefs({ briefingTime: '08:00' });
    setOrbConversationOpen(true);
    const d = fakeDeps();
    const v = fakeVoice();
    let now = NOW;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => now }));
      await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
      expect(JSON.stringify(d.publish.mock.calls[0]![1].lines)).toContain('Café');
      now = at(9);
      setOrbConversationOpen(false);
      await vi.advanceTimersByTimeAsync(6_000);
      await waitFor(() => expect(v.speak).toHaveBeenCalledTimes(1));
      expect(v.speak.mock.calls[0]![1]).not.toContain('Café');
      expect(v.speak.mock.calls[0]![1]).toContain('Point');
      const lastCard = d.restatus.mock.calls.at(-1)![1] as { lines: string[] };
      expect(JSON.stringify(lastCard.lines)).not.toContain('Café');
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('🚨 switched on at 15:00 (08:00 offered, past), then 15:02 typed: given TODAY at 15:02', async () => {
    seed();
    const { writeSkippedDay } = await import('./dailyPrefs');
    const { skippedDayWhenSet } = await import('./briefingModel');
    const at15 = new Date(2026, 9, 14, 15, 0).getTime();
    writeDailyPrefs({ briefingTime: '08:00' });
    writeSkippedDay(skippedDayWhenSet(at15, '08:00'));
    writeDailyPrefs({ briefingTime: '15:02' });
    writeSkippedDay(skippedDayWhenSet(at15, '15:02'));
    const d = fakeDeps();
    const v = fakeVoice();
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => at15 + 3 * 60_000 }));
    await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
    unmount();
  });

  it('a day the setting SKIPPED (hour already past when set) gives nothing today', async () => {
    seed();
    const { writeSkippedDay } = await import('./dailyPrefs');
    writeDailyPrefs({ briefingTime: '08:00' });
    writeSkippedDay(DAY);
    const d = fakeDeps();
    const v = fakeVoice();
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await new Promise((r) => setTimeout(r, 60));
    expect(d.publish).not.toHaveBeenCalled();
    unmount();
  });

  it('a secondary window gives nothing', async () => {
    seed();
    writeDailyPrefs({ briefingTime: '08:00' });
    const d = fakeDeps();
    const v = fakeVoice();
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: false, t, lang: 'fr', voice: v.voice, deps: d.deps, now: () => NOW }));
    await new Promise((r) => setTimeout(r, 40));
    expect(d.publish).not.toHaveBeenCalled();
    unmount();
  });
});

describe('status words', () => {
  it('a store still loading is null, an error is unread, no vault is absent', () => {
    expect(storeRead('loading', 1)).toBeNull();
    expect(storeRead('idle', 1)).toBeNull();
    expect(storeRead('error', 1)).toEqual({ status: 'unread' });
    expect(storeRead('noVault', 1)).toEqual({ status: 'absent' });
    expect(storeRead('ready', 1)).toEqual({ status: 'ready', data: 1 });
  });

  it('Telegram: off says nothing; a known refusal has its own sentence', () => {
    expect(telegramStatus(undefined, t)).toBeNull();
    expect(telegramStatus(null, t)).toBe('briefing.telegram.sent');
    expect(telegramStatus('NO_TELEGRAM', t)).toBe('briefing.telegram.NO_TELEGRAM');
    expect(telegramStatus('WEIRD', t)).toBe('briefing.telegram.failed(WEIRD)');
    expect(voiceStatus('silent', t, NOW, 'fr')).toBe('briefing.status.voiceSilent');
  });
});

describe('the screen at the briefing hour (cold review)', () => {
  it('not when the automatic opening is off, nor when the screen was already shown today', async () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_MY_DAY_EVENT, opened);
    try {
      localStorage.clear(); resetDailyPrefs(); seed();
      writeDailyPrefs({ briefingTime: '08:00', myDayAutoOpen: false });
      const d = fakeDeps();
      const a = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: fakeVoice(false).voice, deps: d.deps, now: () => NOW }));
      await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
      expect(opened).not.toHaveBeenCalled();
      a.unmount();

      localStorage.clear(); resetDailyPrefs(); seed();
      writeDailyPrefs({ briefingTime: '08:00' });
      localStorage.setItem('mnemo:my-day-shown-day', DAY);
      const d2 = fakeDeps();
      const b = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: fakeVoice(false).voice, deps: d2.deps, now: () => NOW }));
      await waitFor(() => expect(d2.publish).toHaveBeenCalledTimes(1));
      expect(opened).not.toHaveBeenCalled();
      b.unmount();
    } finally {
      window.removeEventListener(OPEN_MY_DAY_EVENT, opened);
    }
  });
});
