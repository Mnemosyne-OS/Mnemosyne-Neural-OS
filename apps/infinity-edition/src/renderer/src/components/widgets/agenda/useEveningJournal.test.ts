// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The evening journal's trigger (doc 154 lot 6), mounted alone on the canvas
 * path: off by default, due at the hour with the briefing's rule and its OWN
 * marks, recorded only once the card is on the board, never before the hour,
 * and it only PROPOSES (a card; nothing is written, nothing is spoken).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useEveningJournal, gatherJournal, type JournalDeps } from './useEveningJournal';
import { resetAgendaStore } from './agendaStore';
import { resetTodoStore } from '../todo/todoStore';
import { readGivenDay, readSkippedDay, resetDailyPrefs, writeDailyPrefs, writeSkippedDay } from './dailyPrefs';
import { emptyTodoData } from '../todo/todoShared';
import type { JournalOutcome } from './journalPublish';
import { STORE_WAIT_MS } from './useMorningBriefing';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);
const NOW = new Date(2026, 9, 14, 21, 1).getTime();
const DAY = '2026-10-14';

function seed(): void {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (path: string) => {
    if (path.endsWith('agenda_widget.json')) return { success: true, content: JSON.stringify({ events: [] }) } as never;
    if (path.endsWith('todo_widget.json')) return { success: true, content: JSON.stringify(emptyTodoData()) } as never;
    return { success: false, error: 'File does not exist' } as never;
  });
}

function fakeDeps(outcome: JournalOutcome = 'placed') {
  const publish = vi.fn((_day: string, _card: Record<string, unknown>): JournalOutcome => outcome);
  const retireOld = vi.fn();
  const recordings = vi.fn(async () => ({ status: 'ready' as const, data: [] }));
  const deps = async (): Promise<JournalDeps> => ({
    agents: () => [],
    recordings,
    card: (j, lines, status) => ({ id: j.day, title: j.title, lines, status }),
    publish, retireOld,
  });
  return { publish, retireOld, recordings, deps };
}

beforeEach(() => {
  localStorage.clear();
  resetAgendaStore();
  resetTodoStore();
  resetDailyPrefs();
  vi.clearAllMocks();
});

describe('useEveningJournal', () => {
  it('🚨 off by default: nothing is proposed', async () => {
    seed();
    const d = fakeDeps();
    renderHook(() => useEveningJournal({ enabled: true, t, lang: 'fr', deps: d.deps, now: () => NOW }));
    await new Promise((r) => setTimeout(r, 30));
    expect(d.publish).not.toHaveBeenCalled();
  });

  it('proposes the day once the hour is reached, and records its OWN mark (never the briefing\'s)', async () => {
    seed();
    writeDailyPrefs({ journalTime: '21:00' });
    const d = fakeDeps();
    renderHook(() => useEveningJournal({ enabled: true, t, lang: 'fr', deps: d.deps, now: () => NOW }));
    await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
    const [day, card] = d.publish.mock.calls[0]!;
    expect(day).toBe(DAY);
    expect(card).toMatchObject({ lines: ['journal.empty'], status: 'journal.status.proposed' });
    await waitFor(() => expect(readGivenDay('journal')).toBe(DAY));
    expect(readGivenDay()).toBeNull();
    expect(d.retireOld).toHaveBeenCalledWith(DAY);
  });

  it('not before the hour, and not twice the same day', async () => {
    seed();
    writeDailyPrefs({ journalTime: '22:00' });
    const early = fakeDeps();
    renderHook(() => useEveningJournal({ enabled: true, t, lang: 'fr', deps: early.deps, now: () => NOW }));
    await new Promise((r) => setTimeout(r, 30));
    expect(early.publish).not.toHaveBeenCalled();

    writeDailyPrefs({ journalTime: '21:00' });
    localStorage.setItem('mnemo:journal-given-day', DAY);
    const again = fakeDeps();
    renderHook(() => useEveningJournal({ enabled: true, t, lang: 'fr', deps: again.deps, now: () => NOW }));
    await new Promise((r) => setTimeout(r, 30));
    expect(again.publish).not.toHaveBeenCalled();
  });

  it('a day the SETTING skipped is not proposed, and the two moments\' skips are apart', async () => {
    seed();
    writeDailyPrefs({ journalTime: '21:00' });
    writeSkippedDay(DAY, 'journal');
    expect(readSkippedDay()).toBeNull();
    const d = fakeDeps();
    renderHook(() => useEveningJournal({ enabled: true, t, lang: 'fr', deps: d.deps, now: () => NOW }));
    await new Promise((r) => setTimeout(r, 30));
    expect(d.publish).not.toHaveBeenCalled();
  });

  it('a card the store refused leaves the day free; one the person removed records it', async () => {
    seed();
    writeDailyPrefs({ journalTime: '21:00' });
    const refused = fakeDeps('refused');
    const { unmount } = renderHook(() => useEveningJournal({ enabled: true, t, lang: 'fr', deps: refused.deps, now: () => NOW }));
    await waitFor(() => expect(refused.publish).toHaveBeenCalled());
    expect(readGivenDay('journal')).toBeNull();
    unmount();
    const dismissed = fakeDeps('dismissed');
    renderHook(() => useEveningJournal({ enabled: true, t, lang: 'fr', deps: dismissed.deps, now: () => NOW }));
    await waitFor(() => expect(readGivenDay('journal')).toBe(DAY));
  });

  it('a secondary window proposes nothing', async () => {
    seed();
    writeDailyPrefs({ journalTime: '21:00' });
    const d = fakeDeps();
    renderHook(() => useEveningJournal({ enabled: false, t, lang: 'fr', deps: d.deps, now: () => NOW }));
    await new Promise((r) => setTimeout(r, 30));
    expect(d.publish).not.toHaveBeenCalled();
  });
});

describe('gatherJournal', () => {
  const ready = { status: 'ready' as const, data: [] };
  it('waits while a store loads, then says it unread — never empty', () => {
    const loading = { status: 'loading', events: [] };
    const todo = { status: 'ready', data: emptyTodoData() };
    expect(gatherJournal(loading, todo, ready, [], NOW, 'fr', 1_000)).toBeNull();
    expect(gatherJournal(loading, todo, ready, [], NOW, 'fr', STORE_WAIT_MS)?.agenda).toEqual({ status: 'unread' });
  });

  it('V6 the 30 s tick stops with the canvas (rule 10)', async () => {
    seed();
    const set = vi.spyOn(window, 'setInterval');
    const clear = vi.spyOn(window, 'clearInterval');
    const d = fakeDeps();
    const { unmount } = renderHook(() => useEveningJournal({ enabled: true, t, lang: 'fr', deps: d.deps, now: () => NOW }));
    const id = set.mock.results.find((r, i) => set.mock.calls[i]![1] === 30_000)?.value;
    expect(id).toBeDefined();
    unmount();
    expect(clear).toHaveBeenCalledWith(id);
    set.mockRestore();
    clear.mockRestore();
  });
});
