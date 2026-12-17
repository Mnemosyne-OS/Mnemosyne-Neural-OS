// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * libraryModel.test — one status per row, decided once, and the audio may go
 * only when the words are safe (doc 112 §14).
 */
import { describe, it, expect } from 'vitest';
import {
  audioOnDisk, canDeleteAudio, canTranscribe, filterCounts, hasAudio, matchesFilter, matchesQuery, rowStatus,
  type RowContext,
} from './libraryModel';

const s = (id: string, over: Partial<RecordingSession> = {}): RecordingSession => ({
  id, startedAt: '2026-10-21T10:00:00.000Z', endedAt: '2026-10-21T10:01:00.000Z', systemAudio: false,
  tracks: { solo: { file: 'audio.wav', bytes: 1000, durationMs: 60_000 } }, dir: `/r/${id}`, ...over,
});
const ctx = (over: Partial<RowContext> = {}): RowContext =>
  ({ activeId: null, transcribingId: null, queueItem: null, queueLive: false, ...over });
const item = (state: RecorderQueueItem['state'], error?: string): RecorderQueueItem =>
  ({ sessionId: 'x', modelId: 'm', state, plannedMs: 1, ...(error ? { error } : {}) });

describe('rowStatus', () => {
  it('says the most urgent fact first', () => {
    expect(rowStatus(s('a', { broken: true }), ctx({ activeId: 'a' }))).toBe('broken');
    expect(rowStatus(s('a'), ctx({ activeId: 'a' }))).toBe('recording');
    expect(rowStatus(s('a', { transcript: true }), ctx({ transcribingId: 'a' }))).toBe('transcribing');
    expect(rowStatus(s('a'), ctx({ queueItem: item('waiting'), queueLive: true }))).toBe('queued');
    expect(rowStatus(s('a', { transcript: true }), ctx())).toBe('transcribed');
    expect(rowStatus(s('a'), ctx({ queueItem: item('failed', 'NO_AUDIO') }))).toBe('failed');
    expect(rowStatus(s('a', { endedAt: null }), ctx())).toBe('interrupted');
    expect(rowStatus(s('a'), ctx())).toBe('pending');
  });

  it('🎭 a « waiting » left over from an ENDED line is not « queued »', () => {
    expect(rowStatus(s('a'), ctx({ queueItem: item('waiting'), queueLive: false }))).toBe('pending');
  });

  it('a transcript that exists stays « transcribed » even after a failed retranscription', () => {
    expect(rowStatus(s('a', { transcript: true }), ctx({ queueItem: item('failed', 'X') }))).toBe('transcribed');
  });
});

describe('what a row may do', () => {
  it('🚨 deletes the audio only when the words are safe and nothing reads it', () => {
    expect(canDeleteAudio(s('a', { transcript: true }), 'transcribed')).toBe(true);
    expect(canDeleteAudio(s('a'), 'pending')).toBe(false);
    expect(canDeleteAudio(s('a', { transcript: true }), 'transcribing')).toBe(false);
    expect(canDeleteAudio(s('a', { transcript: true }), 'recording')).toBe(false);
    expect(canDeleteAudio(s('a', { transcript: true, tracks: {} }), 'transcribed')).toBe(false);
  });

  it('transcribes only what still has audio and nothing is doing', () => {
    expect(canTranscribe(s('a'), 'pending')).toBe(true);
    expect(canTranscribe(s('a', { transcript: true }), 'transcribed')).toBe(true);
    expect(canTranscribe(s('a'), 'queued')).toBe(false);
    expect(canTranscribe(s('a'), 'recording')).toBe(false);
    expect(canTranscribe(s('a', { tracks: {} }), 'pending')).toBe(false);
  });

  it('an empty `tracks` is a session without audio', () => {
    expect(hasAudio(s('a'))).toBe(true);
    expect(hasAudio(s('a', { tracks: {} }))).toBe(false);
  });
});

describe('filters and search', () => {
  it('sorts a row into the chips it belongs to', () => {
    const rows = [
      { s: s('a', { transcript: true }), status: 'transcribed' as const },
      { s: s('b'), status: 'pending' as const },
      { s: s('c', { transcript: true, tracks: {} }), status: 'transcribed' as const },
      { s: s('d'), status: 'queued' as const },
    ];
    expect(filterCounts(rows)).toEqual({ all: 4, transcribed: 2, pending: 2, noAudio: 1 });
    expect(matchesFilter(rows[2]!.s, 'transcribed', 'noAudio')).toBe(true);
  });

  it('a broken row is never « without audio »: nobody can read what it holds', () => {
    expect(matchesFilter(s('a', { broken: true, tracks: {} }), 'broken', 'noAudio')).toBe(false);
  });

  it('finds every word, folded, in the name, the file or the batch', () => {
    const r = s('a', { label: 'Réunion équipe', imported: { name: 'interview-03.mp3' } });
    expect(matchesQuery(r, 'reunion')).toBe(true);
    expect(matchesQuery(r, 'EQUIPE réunion')).toBe(true);
    expect(matchesQuery(r, 'interview')).toBe(true);
    expect(matchesQuery(r, 'mars', 'Interviews mars')).toBe(true);
    expect(matchesQuery(r, 'reunion budget')).toBe(false);
    expect(matchesQuery(r, '   ')).toBe(true);
  });
});

describe('audioOnDisk', () => {
  it('sums the audio still on disk, and never counts a deleted one', () => {
    expect(audioOnDisk([s('a'), s('b'), s('c', { tracks: {} })])).toEqual({ bytes: 2000, partial: false });
  });

  it('🎭 says « partial » when a row could not be measured, and null when none could', () => {
    const unsized = s('u', { tracks: { solo: { file: 'audio.wav', bytes: undefined as unknown as number, durationMs: 1 } } });
    expect(audioOnDisk([s('a'), unsized])).toEqual({ bytes: 1000, partial: true });
    expect(audioOnDisk([unsized])).toBeNull();
    expect(audioOnDisk([])).toEqual({ bytes: 0, partial: false });
  });
});
