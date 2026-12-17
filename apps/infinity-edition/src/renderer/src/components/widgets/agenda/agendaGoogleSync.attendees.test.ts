// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The people of a Google appointment through a re-sync (doc 154 lot 1):
 * brought in, updated when an answer changes, and — 🚨 — an unchanged list is
 * NOT a change: compared by reference, an array differs on every sync and
 * every sync would rewrite the file.
 */
import { describe, it, expect } from 'vitest';
import { mergeGoogleEvents, type FetchedWindow } from './agendaGoogleSync';

const NOW = Date.UTC(2026, 9, 15, 9, 0, 0);
const HOUR = 3_600_000;
const dto = (over: Partial<CalendarEventDTO> = {}): CalendarEventDTO => ({
  id: 'a', calendarId: 'primary', title: 'Point', startAt: NOW + HOUR, allDay: false,
  attendees: [{ name: 'Marie', email: 'marie@acme.fr', response: 'accepted' }, { self: true, name: 'Me' }],
  ...over,
});
const win = (events: CalendarEventDTO[]): FetchedWindow => ({ events, from: NOW - 30 * 24 * HOUR, to: NOW + 180 * 24 * HOUR, truncated: false });

describe('attendees through a sync', () => {
  it('a new appointment arrives with its people', () => {
    const out = mergeGoogleEvents({ events: [] }, win([dto()]), NOW);
    expect(out.data.events[0]?.attendees).toEqual([{ name: 'Marie', email: 'marie@acme.fr', response: 'accepted' }, { self: true, name: 'Me' }]);
  });

  it('🚨 the same people again = no change, the SAME data object (nothing written)', () => {
    const first = mergeGoogleEvents({ events: [] }, win([dto()]), NOW).data;
    const second = mergeGoogleEvents(first, win([dto()]), NOW + 1);
    expect(second.updated).toBe(0);
    expect(second.data).toBe(first);
  });

  it('a changed answer is an update, and a re-sync carries the new list', () => {
    const first = mergeGoogleEvents({ events: [] }, win([dto()]), NOW).data;
    const second = mergeGoogleEvents(first, win([dto({ attendees: [{ name: 'Marie', email: 'marie@acme.fr', response: 'declined' }] })]), NOW + 1);
    expect(second.updated).toBe(1);
    expect(second.data.events[0]?.attendees).toEqual([{ name: 'Marie', email: 'marie@acme.fr', response: 'declined' }]);
  });

  it('people Google no longer lists are removed on the next sync', () => {
    const first = mergeGoogleEvents({ events: [] }, win([dto()]), NOW).data;
    const second = mergeGoogleEvents(first, win([dto({ attendees: undefined })]), NOW + 1);
    expect(second.updated).toBe(1);
    expect(second.data.events[0] && 'attendees' in second.data.events[0]).toBe(false);
  });
});
