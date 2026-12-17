// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * historyTimeline.test.ts — the written list and the voice timeline.
 *
 * Dates are built from LOCAL components (new Date(y, m, d, h)) so the days
 * asserted here are the reader's days whatever zone the suite runs in.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  splitHistory, groupByDay, dayLabel, timeLabel, readHistoryView, writeHistoryView,
  HISTORY_VIEW_KEY, UNKNOWN_DAY,
} from './historyTimeline';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const iso = (ms: number) => new Date(ms).toISOString();

const conv = (id: string, over: Partial<ConversationMeta> = {}): ConversationMeta => ({
  id, title: id, createdAt: iso(at(2026, 10, 14)), updatedAt: iso(at(2026, 10, 14)),
  messageCount: 2, vectorizationMode: 'disabled', ...over,
});

describe('splitHistory', () => {
  it('sends each conversation to its own half and nowhere else', () => {
    const { written, voice, commands } = splitHistory([
      conv('a', { kind: 'text' }), conv('v', { kind: 'voice' }), conv('c', { kind: 'commands' }), conv('b', { kind: 'text' }),
    ]);
    expect(written.map(c => c.id)).toEqual(['a', 'b']);
    expect(voice.map(c => c.id)).toEqual(['v']);
    expect(commands.map(c => c.id)).toEqual(['c']);
  });

  it('keeps an unmarked conversation in the written list', () => {
    // A main older than the renderer never split anything.
    expect(splitHistory([conv('x')]).written.map(c => c.id)).toEqual(['x']);
  });
});

describe('groupByDay', () => {
  it('one group per local day, latest day first, latest exchange first', () => {
    const days = groupByDay([
      conv('mon-morning', { createdAt: iso(at(2026, 10, 13, 5, 19)) }),
      conv('tue-early', { createdAt: iso(at(2026, 10, 14, 4, 45)) }),
      conv('mon-evening', { createdAt: iso(at(2026, 10, 13, 19, 39)) }),
      conv('tue-late', { createdAt: iso(at(2026, 10, 14, 19, 36)) }),
    ]);
    expect(days.map(d => d.key)).toEqual(['2026-10-14', '2026-10-13']);
    expect(days[0]!.entries.map(e => e.conv.id)).toEqual(['tue-late', 'tue-early']);
    expect(days[1]!.entries.map(e => e.conv.id)).toEqual(['mon-evening', 'mon-morning']);
    expect(days[0]!.dayStart).toBe(at(2026, 10, 14, 0, 0));
  });

  it('places an exchange on the day it STARTED, whatever was added after midnight', () => {
    const days = groupByDay([
      conv('across', { createdAt: iso(at(2026, 10, 13, 23, 36)), updatedAt: iso(at(2026, 10, 14, 0, 25)) }),
    ]);
    expect(days.map(d => d.key)).toEqual(['2026-10-13']);
  });

  it('is pure time: a pin does not lift an exchange out of its place', () => {
    const days = groupByDay([
      conv('pinned-old', { pinned: true, createdAt: iso(at(2026, 10, 13, 9)) }),
      conv('recent', { createdAt: iso(at(2026, 10, 14, 9)) }),
    ]);
    expect(days.flatMap(d => d.entries.map(e => e.conv.id))).toEqual(['recent', 'pinned-old']);
  });

  it('falls back to updatedAt, and gives no day at all to an exchange with no readable date', () => {
    const days = groupByDay([
      conv('lost', { createdAt: 'nonsense', updatedAt: '' }),
      conv('fallback', { createdAt: 'nonsense', updatedAt: iso(at(2026, 10, 12, 8)) }),
      conv('fine', { createdAt: iso(at(2026, 10, 14, 8)) }),
    ]);
    expect(days.map(d => d.key)).toEqual(['2026-10-14', '2026-10-12', UNKNOWN_DAY]);
    const unknown = days[2]!;
    expect(unknown.dayStart).toBeNull();
    expect(unknown.entries.map(e => [e.conv.id, e.at])).toEqual([['lost', null]]);
  });

  it('an empty timeline is no days, not a day with nothing in it', () => {
    expect(groupByDay([])).toEqual([]);
  });
});

describe('labels', () => {
  const now = at(2026, 10, 14, 21, 0);

  it('today and yesterday come from Intl in the reader’s language', () => {
    expect(dayLabel(at(2026, 10, 14, 0, 0), now, 'en')).toBe('today');
    expect(dayLabel(at(2026, 10, 13, 0, 0), now, 'en')).toBe('yesterday');
    expect(dayLabel(at(2026, 10, 13, 0, 0), now, 'fr')).toBe('hier');
  });

  it('an older day is its date, with the year only when it is another year', () => {
    const thisYear = dayLabel(at(2026, 10, 7, 0, 0), now, 'en');
    expect(thisYear).toContain('October');
    expect(thisYear).toContain('7');
    expect(thisYear).not.toContain('2026');
    expect(dayLabel(at(2025, 12, 30, 0, 0), now, 'en')).toContain('2025');
  });

  it('a row shows its start time, and a dash when the date was unreadable', () => {
    expect(timeLabel(at(2026, 10, 14, 4, 45), 'fr')).toBe('04:45');
    expect(timeLabel(null, 'fr')).toBe('—');
  });
});

describe('the remembered half', () => {
  beforeEach(() => { localStorage.removeItem(HISTORY_VIEW_KEY); });

  it('defaults to the written list, and remembers the voice and command ones', () => {
    expect(readHistoryView()).toBe('text');
    writeHistoryView('voice');
    expect(readHistoryView()).toBe('voice');
    writeHistoryView('commands');
    expect(readHistoryView()).toBe('commands');
    writeHistoryView('text');
    expect(readHistoryView()).toBe('text');
  });

  it('reads anything unknown as the written list', () => {
    localStorage.setItem(HISTORY_VIEW_KEY, 'both');
    expect(readHistoryView()).toBe('text');
  });
});
