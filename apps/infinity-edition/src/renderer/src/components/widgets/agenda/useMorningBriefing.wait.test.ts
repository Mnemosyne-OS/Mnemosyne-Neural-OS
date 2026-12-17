// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * X15 (doc 154 lot 3): an Agenda that never finishes loading holds the
 * briefing two minutes at most, then the briefing goes out with the Agenda
 * said « lecture impossible » — never held forever, never read as empty.
 *
 * Its own file: the agenda store is mocked to stay « loading » for ever,
 * which the real store (bounded at 15 s) never does.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { emptyTodoData } from '../todo/todoShared';

vi.mock('./agendaStore', () => ({
  useAgendaStore: () => ({ data: { events: [] }, status: 'loading', error: null, save: null, path: null, reload: async () => {} }),
}));

import { useMorningBriefing, STORE_WAIT_MS, type BriefingDeps } from './useMorningBriefing';
import { resetTodoStore } from '../todo/todoStore';
import { resetDailyPrefs, writeDailyPrefs } from './dailyPrefs';

const t = (k: string) => k;
const NOW = new Date(2026, 9, 14, 8, 1).getTime();

beforeEach(() => {
  localStorage.clear();
  resetTodoStore();
  resetDailyPrefs();
  vi.clearAllMocks();
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(emptyTodoData()) } as never);
});

describe('a store that never finishes loading', () => {
  it('holds the briefing two minutes, then says the Agenda unread', async () => {
    writeDailyPrefs({ briefingTime: '08:00' });
    const publish = vi.fn((): 'placed' => 'placed');
    let lines: string[] = [];
    const deps = async (): Promise<BriefingDeps> => ({
      readBoard: () => ({ agents: [], clima: null }),
      card: (b, l) => { lines = l; return { id: b.day }; },
      publish, restatus: vi.fn(), retireOld: vi.fn(), telegram: vi.fn(async () => null),
    });
    let now = NOW;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: { available: () => false, speak: async () => 'unavailable' }, deps, now: () => now }));
      await vi.advanceTimersByTimeAsync(61_000);
      expect(publish).not.toHaveBeenCalled();
      now = NOW + STORE_WAIT_MS + 1_000;
      await vi.advanceTimersByTimeAsync(31_000);
      await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
      expect(lines.join()).toContain('briefing.src.agenda');
      expect(lines.join()).toContain('briefing.unread');
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
