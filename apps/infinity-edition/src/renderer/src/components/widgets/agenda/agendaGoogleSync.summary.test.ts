// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The sync sentence says what IS (doc 153, verifier pass): « 6 Google
 * appointments, nothing new » and « Google empty over the period » are two
 * different worlds that « 0 added, 0 updated » printed identically; the
 * missing count is the TOTAL marked now; an incomplete read is said.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { countMissing, meetingNow, syncGoogleCalendar, syncSummary } from './agendaGoogleSync';
import { resetAgendaStore } from './agendaStore';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);
const base = { ok: true as const, at: 0, missing: 0, truncated: false };
const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;

describe('syncSummary', () => {
  it('empty, nothing new, and changed are three sentences', () => {
    expect(syncSummary({ ...base, read: 0, added: 0, updated: 0, missingTotal: 0 }, t)).toBe('agenda.google.sum.empty');
    expect(syncSummary({ ...base, read: 6, added: 0, updated: 0, missingTotal: 0 }, t)).toBe('agenda.google.sum.nothingNew {"read":6}');
    expect(syncSummary({ ...base, read: 6, added: 2, updated: 1, missingTotal: 0 }, t)).toBe('agenda.google.sum.changed {"read":6,"added":2,"updated":1}');
  });
  it('says the total missing and an incomplete read', () => {
    const s = syncSummary({ ...base, read: 6, added: 0, updated: 0, missingTotal: 3, truncated: true }, t);
    expect(s).toContain('agenda.google.sum.missing {"count":3}');
    expect(s).toContain('agenda.google.sum.truncated');
  });
});

describe('the counts a sync reports', () => {
  beforeEach(() => {
    resetAgendaStore();
    vi.clearAllMocks();
    mock(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' });
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true });
  });

  it('six Google events already here: read 6, nothing new, nothing written; an OLD missing mark still counted', async () => {
    const now = Date.now();
    const evs = Array.from({ length: 6 }, (_, i) => ({ id: `g${i}`, calendarId: 'primary', title: `T${i}`, startAt: now + 3_600_000, allDay: false }));
    const local = evs.map((e, i) => ({ id: `l${i}`, title: e.title, startAt: e.startAt, sourceId: `google:primary:${e.id}` }));
    local.push({ id: 'old', title: 'Old', startAt: now + 400 * 86_400_000, sourceId: 'google:primary:gone', upstreamMissingAt: now - 1000 } as never);
    mock(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events: local }) });
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: true, data: { events: evs, from: now - 1, to: now + 1e10, truncated: false } });
    const res = await syncGoogleCalendar(now);
    expect(res).toMatchObject({ ok: true, read: 6, added: 0, updated: 0, missing: 0, missingTotal: 1 });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('countMissing counts only imported, marked appointments', () => {
    expect(countMissing({ events: [
      { id: 'a', title: 'a', startAt: 1, sourceId: 'google:primary:a', upstreamMissingAt: 2 },
      { id: 'b', title: 'b', startAt: 1, sourceId: 'google:primary:b' },
      { id: 'c', title: 'c', startAt: 1 },
    ] })).toBe(1);
  });
});

describe('meetingNow', () => {
  it('a repeating local appointment links nothing (its anchor is not this occurrence)', () => {
    const now = Date.UTC(2026, 9, 15, 9);
    expect(meetingNow([{ id: 'r', title: 'Standup', startAt: now - 60_000, recurrence: { kind: 'daily' } }], now)).toBeNull();
    expect(meetingNow([{ id: 'o', title: 'Once', startAt: now - 60_000 }], now)?.id).toBe('o');
  });
});
