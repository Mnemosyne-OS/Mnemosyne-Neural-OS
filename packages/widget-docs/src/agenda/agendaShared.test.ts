// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaShared.test.ts — every reader must turn a value it cannot trust into
 * ABSENT, never a plausible number (same discipline as todoShared).
 */
import { describe, it, expect } from 'vitest';
import {
  normalizeEvent, normalizeAgendaData, normalizeAlarm, normalizeRecurrence,
  clampMinutesBefore, defaultAlarm, httpsUrl, isOccurrenceDone, withOccurrenceDone, dayKey,
} from './agendaShared';

describe('doneDays — an occurrence marked as done', () => {
  it('survives a read, without doubles or unreadable days', () => {
    const e = normalizeEvent({ id: 'e', title: 't', startAt: 1, doneDays: ['2026-01-01', '2026-01-01', 'soon', 7, '2026-01-02'] });
    expect(e?.doneDays).toEqual(['2026-01-01', '2026-01-02']);
    expect(normalizeEvent({ id: 'e', title: 't', startAt: 1, doneDays: ['soon'] })).toEqual({ id: 'e', title: 't', startAt: 1 });
  });
  it('is read per occurrence, by its day', () => {
    const start = new Date(2026, 0, 1, 15, 0).getTime();
    const e = withOccurrenceDone({ id: 'e', title: 't', startAt: start }, dayKey(start), true);
    expect(isOccurrenceDone(e, start)).toBe(true);
    expect(isOccurrenceDone(e, start + 24 * 3_600_000)).toBe(false);
    expect(isOccurrenceDone({ }, start)).toBe(false);
  });
  it('returns the same object when nothing changes', () => {
    const e = { id: 'e', title: 't', startAt: 1 };
    expect(withOccurrenceDone(e, '2026-01-01', false)).toBe(e);
    expect(withOccurrenceDone(e, 'not-a-day', true)).toBe(e);
  });
});

describe('normalizeEvent — an imported appointment (doc 153)', () => {
  it('keeps where it came from, its links and its missing mark', () => {
    const e = normalizeEvent({
      id: 'e', title: 't', startAt: 1, sourceId: ' google:primary:abc ', sourceUrl: 'https://calendar.google.com/e',
      meetUrl: 'https://meet.google.com/a-b-c', upstreamMissingAt: 5,
    });
    expect(e).toMatchObject({
      sourceId: 'google:primary:abc', sourceUrl: 'https://calendar.google.com/e',
      meetUrl: 'https://meet.google.com/a-b-c', upstreamMissingAt: 5,
    });
  });
  it('a link that is not https is dropped, and a missing mark without a source means nothing', () => {
    const e = normalizeEvent({ id: 'e', title: 't', startAt: 1, meetUrl: 'javascript:alert(1)', sourceUrl: 'http://x.y', upstreamMissingAt: 5 });
    expect(e).toEqual({ id: 'e', title: 't', startAt: 1 });
    expect(httpsUrl('https://meet.google.com/a b')).toBeNull();
  });
});

describe('normalizeEvent', () => {
  it('reads a well-formed event', () => {
    const event = normalizeEvent({ id: 'e1', title: 'Standup', startAt: 1000 });
    expect(event).toEqual({ id: 'e1', title: 'Standup', startAt: 1000 });
  });

  it('refuses a record with no id', () => {
    expect(normalizeEvent({ title: 'x', startAt: 1000 })).toBeNull();
  });

  it('refuses a record with no title', () => {
    expect(normalizeEvent({ id: 'e1', startAt: 1000 })).toBeNull();
  });

  it('refuses a record with no readable start', () => {
    expect(normalizeEvent({ id: 'e1', title: 'x', startAt: 'soon' })).toBeNull();
    expect(normalizeEvent({ id: 'e1', title: 'x', startAt: NaN })).toBeNull();
  });

  it('drops an endAt that does not postdate startAt — an inverted span is not a block', () => {
    const event = normalizeEvent({ id: 'e1', title: 'x', startAt: 1000, endAt: 500 });
    expect(event?.endAt).toBeUndefined();
    const equal = normalizeEvent({ id: 'e1', title: 'x', startAt: 1000, endAt: 1000 });
    expect(equal?.endAt).toBeUndefined();
  });

  it('keeps a valid endAt', () => {
    const event = normalizeEvent({ id: 'e1', title: 'x', startAt: 1000, endAt: 2000 });
    expect(event?.endAt).toBe(2000);
  });

  it('dedupes linkedTaskIds and drops an empty list entirely', () => {
    const event = normalizeEvent({ id: 'e1', title: 'x', startAt: 1000, linkedTaskIds: ['a', 'a', 'b'] });
    expect(event?.linkedTaskIds).toEqual(['a', 'b']);
    const empty = normalizeEvent({ id: 'e1', title: 'x', startAt: 1000, linkedTaskIds: [] });
    expect(empty?.linkedTaskIds).toBeUndefined();
  });

  it('caps title/description/location length rather than storing a document', () => {
    const long = 'x'.repeat(500);
    const event = normalizeEvent({ id: 'e1', title: long, startAt: 1000 });
    expect(event?.title.length).toBe(200);
  });
});

describe('normalizeRecurrence', () => {
  it('reads none as absent — a one-off event, not a recurrence object', () => {
    expect(normalizeRecurrence({ kind: 'none' })).toBeNull();
  });

  it('reads a garbage kind as absent, never a guessed cadence', () => {
    expect(normalizeRecurrence({ kind: 'fortnightly' })).toBeNull();
    expect(normalizeRecurrence('daily')).toBeNull();
    expect(normalizeRecurrence(null)).toBeNull();
  });

  it('reads weekly with a corrupted weekday list as an EMPTY list, not a crash', () => {
    const rec = normalizeRecurrence({ kind: 'weekly', weekdays: ['mon', 8, -1, 3] });
    expect(rec).toEqual({ kind: 'weekly', weekdays: [3] });
  });

  it('reads daily/monthly/yearly straight', () => {
    expect(normalizeRecurrence({ kind: 'daily' })).toEqual({ kind: 'daily' });
    expect(normalizeRecurrence({ kind: 'monthly' })).toEqual({ kind: 'monthly' });
    expect(normalizeRecurrence({ kind: 'yearly' })).toEqual({ kind: 'yearly' });
  });
});

describe('clampMinutesBefore', () => {
  it('a corrupted value becomes 0 (fires at the event, not "immediately" or NaN)', () => {
    expect(clampMinutesBefore(NaN)).toBe(0);
    expect(clampMinutesBefore('soon')).toBe(0);
    expect(clampMinutesBefore(undefined)).toBe(0);
  });

  it('clamps to the [0, one week] range', () => {
    expect(clampMinutesBefore(-5)).toBe(0);
    expect(clampMinutesBefore(999_999)).toBe(10_080);
  });
});

describe('normalizeAlarm', () => {
  it('refuses a record with no readable minutesBefore — no alarm, not a fabricated one', () => {
    expect(normalizeAlarm({ enabled: true })).toBeNull();
    expect(normalizeAlarm({ minutesBefore: 'soon' })).toBeNull();
  });

  it('falls back the sound fields, but not the cadence — an alarm with an unreadable volume must still ring', () => {
    const alarm = normalizeAlarm({ minutesBefore: 15, volume: 'loud', ring: 'not-a-sound' });
    expect(alarm).not.toBeNull();
    expect(alarm?.minutesBefore).toBe(15);
    expect(alarm?.volume).toBe(0.7);
    expect(alarm?.ring).toBe('chime');
  });

  it('defaultAlarm() is a valid alarm round-tripped through normalizeAlarm', () => {
    const a = defaultAlarm(30);
    expect(normalizeAlarm(a)).toEqual(a);
  });
});

describe('normalizeAgendaData', () => {
  it('refuses a shape with no events array — never overwrites a foreign file', () => {
    expect(normalizeAgendaData({ chapters: ['a novel'] })).toBeNull();
    expect(normalizeAgendaData(null)).toBeNull();
  });

  it('drops individual unreadable events but keeps the rest', () => {
    const data = normalizeAgendaData({
      events: [
        { id: 'e1', title: 'ok', startAt: 1000 },
        { id: 'bad', startAt: 1000 }, // no title
        null,
      ],
    });
    expect(data?.events).toHaveLength(1);
    expect(data?.events[0]?.id).toBe('e1');
  });
});
