// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * farModel.test — the newest recordings offered from afar, and the year's
 * transcribed length: nothing invented, nothing counted twice.
 */
import { describe, it, expect } from 'vitest';
import { recentSessions, spanWords, transcribedInYear } from './farModel';

function session(id: string, startedAt: string, over: Partial<RecordingSession> = {}): RecordingSession {
  return {
    id, startedAt, endedAt: null, systemAudio: false, dir: `/r/${id}`,
    tracks: { me: { file: 'me.wav', bytes: 1, durationMs: 600_000 } },
    ...over,
  } as RecordingSession;
}

const NOW = new Date(2026, 10, 10, 12, 0, 0).getTime();

describe('recentSessions', () => {
  it('the newest first, five at most, whatever order main sent', () => {
    const list = ['03', '01', '06', '02', '05', '04'].map(d => session(`s${d}`, `2026-11-${d}T10:00:00.000Z`));
    expect(recentSessions(list).map(s => s.id)).toEqual(['s06', 's05', 's04', 's03', 's02']);
  });

  it('⛔ a broken recording is never offered', () => {
    const list = [session('ok', '2026-11-01T10:00:00.000Z'), session('bad', '2026-11-09T10:00:00.000Z', { broken: true })];
    expect(recentSessions(list).map(s => s.id)).toEqual(['ok']);
  });

  it('an unreadable start date sorts last instead of scrambling the order', () => {
    const list = [session('x', 'not a date'), session('a', '2026-11-01T10:00:00.000Z'), session('b', '2026-11-02T10:00:00.000Z')];
    expect(recentSessions(list).map(s => s.id)).toEqual(['b', 'a', 'x']);
  });

  it('does not reorder the list it was given', () => {
    const list = [session('a', '2026-11-01T10:00:00.000Z'), session('b', '2026-11-02T10:00:00.000Z')];
    recentSessions(list);
    expect(list.map(s => s.id)).toEqual(['a', 'b']);
  });
});

describe('transcribedInYear', () => {
  it('sums the transcribed recordings of this year only', () => {
    const list = [
      session('a', new Date(2026, 0, 3).toISOString(), { transcript: true }),
      session('b', new Date(2026, 9, 3).toISOString(), { transcript: true, tracks: { solo: { file: 's.wav', bytes: 1, durationMs: 1_200_000 } } }),
      session('old', new Date(2025, 11, 30).toISOString(), { transcript: true }),
      session('raw', new Date(2026, 9, 4).toISOString(), { transcript: false }),
    ];
    expect(transcribedInYear(list, NOW)).toEqual({ year: 2026, ms: 1_800_000, partial: false });
  });

  it('a transcribed recording whose audio was removed still counts its kept length', () => {
    const list = [session('a', new Date(2026, 2, 3).toISOString(), {
      transcript: true, tracks: {}, audioRemoved: { at: '2026-04-01T00:00:00.000Z', bytes: null, durationMs: 90_000 },
    })];
    expect(transcribedInYear(list, NOW)?.ms).toBe(90_000);
  });

  it('🎭 one length nobody measured makes the sum a floor', () => {
    const list = [
      session('a', new Date(2026, 2, 3).toISOString(), { transcript: true }),
      session('b', new Date(2026, 2, 4).toISOString(), { transcript: true, tracks: {} }),
    ];
    expect(transcribedInYear(list, NOW)).toEqual({ year: 2026, ms: 600_000, partial: true });
  });

  it('🎭 nothing measured this year is null, never a zero', () => {
    expect(transcribedInYear([], NOW)).toBeNull();
    expect(transcribedInYear([session('raw', new Date(2026, 2, 3).toISOString())], NOW)).toBeNull();
    expect(transcribedInYear([session('b', new Date(2026, 2, 4).toISOString(), { transcript: true, tracks: {} })], NOW)).toBeNull();
  });

  it('⛔ a broken recording is not counted', () => {
    const list = [session('a', new Date(2026, 2, 3).toISOString(), { transcript: true, broken: true })];
    expect(transcribedInYear(list, NOW)).toBeNull();
  });
});

describe('spanWords', () => {
  it('hours and minutes, hours alone, minutes alone', () => {
    expect(spanWords(((2 * 60) + 34) * 60_000)).toEqual({ key: 'recorder.far.spanHm', h: 2, m: 34 });
    expect(spanWords(3 * 3_600_000)).toEqual({ key: 'recorder.far.spanH', h: 3 });
    expect(spanWords(47 * 60_000)).toEqual({ key: 'recorder.far.spanM', m: 47 });
  });

  it('rounds to the nearest minute, and under half a minute is « < 1 min », never « 0 min »', () => {
    expect(spanWords(59 * 60_000 + 40_000)).toEqual({ key: 'recorder.far.spanH', h: 1 });
    expect(spanWords(20_000)).toEqual({ key: 'recorder.far.spanUnder' });
  });
});
