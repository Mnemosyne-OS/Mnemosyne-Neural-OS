// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The briefing's publisher (doc 154 lot 3, doc 282 lot 1), on the REAL cockpit
 * store: no card any more, the status line goes to the My Day screen, the old
 * briefing cards leave the cockpit, and the board is READ (agents waiting,
 * MnemoClima's card) and never asked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  briefingCard, isClimaSource, publishBriefing, readBoard, restatusBriefing, retireBriefingCards, sendBriefingTelegram,
} from './briefingPublish';
import { buildBriefing, briefingLines, type BriefingInput } from './briefingModel';
import { COCKPIT_PINS_KEY, getCockpitState, pinCard, publishCards, resetCockpitForTests } from '../../canvas/cockpit/cockpitStore';
import { readBriefingStatus, resetBriefingStatusForTests } from './briefingStatus';
import { __resetRetire } from '../../canvas/cockpit/cockpitRetire';
import { emptyTodoData } from '../todo/todoShared';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);
const NOW = new Date(2026, 9, 14, 8, 0).getTime();

function card(): { day: string; payload: Record<string, unknown> } {
  const input: BriefingInput = {
    now: NOW, lang: 'fr',
    agenda: { status: 'ready', data: [{ id: 'a', title: 'Point', startAt: NOW + 3_600_000 }] },
    todo: { status: 'ready', data: emptyTodoData() },
    agents: [], clima: null,
  };
  const b = buildBriefing(input, t);
  return { day: b.day, payload: briefingCard(b, briefingLines(b, t), 'status', (n) => `+${n}`, NOW) };
}

beforeEach(() => {
  localStorage.clear();
  resetCockpitForTests();
  resetBriefingStatusForTests();
  __resetRetire();
  vi.clearAllMocks();
});

describe('publishBriefing (doc 282: no card, a status line for the My Day screen)', () => {
  it('puts no card on the cockpit, and hands the status line to the screen', () => {
    const { day, payload } = card();
    expect(publishBriefing(day, payload)).toBe('placed');
    expect(Object.keys(getCockpitState().sources)).toEqual([]);
    expect(Object.keys(getCockpitState().pins)).toEqual([]);
    expect(readBriefingStatus()).toEqual({ day, line: 'status' });
  });

  it('a new status replaces the line of the same day', () => {
    const { day, payload } = card();
    publishBriefing(day, payload);
    restatusBriefing(day, payload, 'Read aloud at 08:02');
    expect(readBriefingStatus()).toEqual({ day, line: 'Read aloud at 08:02' });
  });

  it("takes every old briefing card off the cockpit, today's included", () => {
    publishCards('host:briefing:2026-10-13', [{ id: '2026-10-13', title: 'old' }]);
    pinCard('host:briefing:2026-10-13', '2026-10-13', { level: 'plane' });
    publishCards('host:briefing:2026-10-14', [{ id: '2026-10-14', title: 'today' }]);
    publishCards('agent:s1', [{ id: 's1', title: 'Claude main', state: 'waiting' }]);
    expect(retireBriefingCards()).toBe(2);
    const s = getCockpitState();
    expect(Object.keys(s.sources)).toEqual(['agent:s1']);
    expect(Object.keys(s.pins).filter((k) => k.startsWith('host:briefing:'))).toEqual([]);
  });

  it('a pin kept on disk after a restart, its source gone, is still taken off', async () => {
    publishCards('host:briefing:2026-10-13', [{ id: '2026-10-13', title: 'old' }]);
    pinCard('host:briefing:2026-10-13', '2026-10-13', { level: 'plane' });
    expect(localStorage.getItem(COCKPIT_PINS_KEY)).toContain('host:briefing:2026-10-13');
    // A restart: the snapshot is not restored, the person's pin is.
    localStorage.removeItem('mnemo_cockpit_sources_v1');
    vi.resetModules();
    const store = await import('../../canvas/cockpit/cockpitStore');
    const fresh = await import('./briefingPublish');
    expect(Object.keys(store.getCockpitState().sources)).toEqual([]);
    expect(Object.keys(store.getCockpitState().pins)).toHaveLength(1);
    expect(fresh.retireBriefingCards()).toBe(1);
    expect(Object.keys(store.getCockpitState().pins)).toEqual([]);
  });

  it('a module whose id only looks alike is left alone', () => {
    publishCards('host:briefing-notes', [{ id: 'x', title: 'not a briefing' }]);
    expect(retireBriefingCards()).toBe(0);
    expect(getCockpitState().sources['host:briefing-notes']).toBeDefined();
  });
});

describe('readBoard', () => {
  it('reads the agents waiting on the human from their pinned cards', () => {
    publishCards('agent:s1', [{ id: 's1', title: 'Claude main', state: 'waiting' }, { id: 's2', title: 'Busy', state: 'working' }]);
    publishCards('agent:s3', [{ id: 's3', title: 'Stuck', state: 'blocked' }]);
    pinCard('agent:s1', 's1', { level: 'plane' });
    pinCard('agent:s1', 's2', { level: 'plane' });
    pinCard('agent:s3', 's3', { level: 'hud' });
    const agents = [...readBoard().agents].sort((a, b) => a.title.localeCompare(b.title));
    // A working agent is not waiting on anyone; an unpinned card is not on the board.
    expect(agents).toEqual([{ title: 'Claude main', state: 'waiting' }, { title: 'Stuck', state: 'blocked' }]);
  });

  it('MnemoClima: only its card already on the board, never an action asked', () => {
    expect(readBoard().clima).toBeNull();
    publishCards('mnemo-clima', [{ id: 'enso', title: 'El Niño', status: 'El Niño · 8 oct.', seenAt: new Date(NOW).toISOString() }]);
    expect(readBoard().clima).toEqual({ status: 'El Niño · 8 oct.', seenAt: new Date(NOW).toISOString() });
    expect(isClimaSource('@mnemosyne-plugins/mnemo-clima')).toBe(true);
    expect(isClimaSource('mnemo-climax')).toBe(false);
  });
});

describe('sendBriefingTelegram', () => {
  it('returns main\'s named refusal, null when sent', async () => {
    vi.mocked(window.mnemo.daily.briefingTelegram).mockResolvedValueOnce({ success: false, error: 'NO_TELEGRAM' });
    expect(await sendBriefingTelegram('x')).toBe('NO_TELEGRAM');
    vi.mocked(window.mnemo.daily.briefingTelegram).mockResolvedValueOnce({ success: true });
    expect(await sendBriefingTelegram('x')).toBeNull();
    // A bridge that threw is not a timeout.
    vi.mocked(window.mnemo.daily.briefingTelegram).mockRejectedValueOnce(new Error('bridge gone'));
    expect(await sendBriefingTelegram('x')).toBe('IPC_FAILED');
  });
});
