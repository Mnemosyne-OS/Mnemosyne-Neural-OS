// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The card « Pendant la réunion » (doc 154 lot 9): what its status says,
 * where the marks of a line sit, and that only the host's live card keeps
 * its pills.
 */
import { describe, it, expect } from 'vitest';
import { LIVE_SOURCE_PREFIX, liveCardFrom, liveLine, liveLines, liveSourceId, liveStatus } from './meetingLiveCard';
import { MEETING_LIVE_SOURCE_PREFIX, MAX_LINE, sanitizeCard } from '../../canvas/cockpit/cockpitModel';
import { stripMeetingUnlessHost } from '../../canvas/cockpit/cockpitStore';

const t = (key: string, p?: Record<string, string | number>) => (p ? `${key}(${Object.values(p).join(',')})` : key);

function state(over: Partial<MeetingLiveState> = {}): MeetingLiveState {
  return {
    sessionId: 'abc123', phase: 'live', pause: null, reason: null, error: null,
    modelId: 'faster-whisper-large-v3-turbo', device: 'cuda', startedAt: '2026-10-14T10:00:00.000Z',
    lines: [], pending: [], lagMs: 5_000, behind: false, skippedMs: 0, topics: [],
    ...over,
  };
}

describe('the status says what the live view is doing', () => {
  it('never says live when it is behind — even while starting', () => {
    expect(liveStatus(state(), t)).toBe('meetingLive.status.live');
    expect(liveStatus(state({ behind: true, lagMs: 42_400 }), t)).toBe('meetingLive.status.behind(42)');
    expect(liveStatus(state({ phase: 'starting', behind: true, lagMs: 61_000 }), t)).toBe('meetingLive.status.behind(61)');
    expect(liveStatus(state({ phase: 'starting' }), t)).toBe('meetingLive.status.starting');
  });

  it('names a pause, a missing engine or model, and a failure', () => {
    expect(liveStatus(state({ phase: 'paused', pause: 'voice' }), t)).toBe('meetingLive.status.pausedVoice');
    expect(liveStatus(state({ phase: 'paused', pause: 'busy' }), t)).toBe('meetingLive.status.pausedBusy');
    expect(liveStatus(state({ phase: 'unavailable', reason: 'NO_ENGINE' }), t)).toBe('meetingLive.status.noEngine');
    expect(liveStatus(state({ phase: 'unavailable', reason: 'NO_MODEL' }), t)).toBe('meetingLive.status.noModel');
    expect(liveStatus(state({ phase: 'failed', error: 'TIMEOUT' }), t)).toBe('meetingLive.status.failed(TIMEOUT)');
  });
});

describe('the lines', () => {
  const long = 'x'.repeat(200);

  it('put the speaker and the « en cours » / « coupé » marks FIRST, so the cut never takes them', () => {
    const pending = liveLine({ track: 'them', startMs: 0, endMs: 1, text: long }, t, true);
    expect(pending.startsWith('recorder.trackThem · meetingLive.pending — ')).toBe(true);
    const cut = liveLine({ track: 'me', startMs: 0, endMs: 1, text: long, cut: true }, t, false);
    expect(cut.startsWith('recorder.trackMe · meetingLive.cut — ')).toBe(true);
    // Through the store's own cut at 80 characters, the mark survives.
    const card = sanitizeCard({ id: 'c', title: 'T', lines: [pending] })!;
    expect(card.lines[0]!.length).toBeLessThanOrEqual(MAX_LINE);
    expect(card.lines[0]).toContain('meetingLive.pending');
  });

  it('never marks a settled whole line', () => {
    expect(liveLine({ track: 'me', startMs: 0, endMs: 1, text: 'bonjour' }, t, false)).toBe('recorder.trackMe — bonjour');
  });

  it('shows skipped audio first, then the newest settled lines, then what is still being said, four at most', () => {
    const lines = Array.from({ length: 6 }, (_, i) => ({ track: 'me' as const, startMs: i, endMs: i, text: `l${i}` }));
    const out = liveLines(state({
      skippedMs: 12_400, lines,
      pending: [{ track: 'them', startMs: 9, endMs: 9, text: 'p' }],
    }), t);
    expect(out).toEqual([
      'meetingLive.skipped(12)',
      'recorder.trackMe — l4',
      'recorder.trackMe — l5',
      'recorder.trackThem · meetingLive.pending — p',
    ]);
  });
});

describe('the card', () => {
  it('carries the pills, tones what is wrong, and is a live feed (no snapshot)', () => {
    const card = liveCardFrom(state({ topics: [{ text: 'AWS', count: 3, kind: 'acronym' }] }), t, 0);
    expect(card.live).toEqual({ sessionId: 'abc123', topics: ['AWS'] });
    expect(card.tone).toBe('live');
    expect(card.snapshot).toBeUndefined();
    expect(liveCardFrom(state({ behind: true }), t, 0).tone).toBe('alert');
    expect(liveCardFrom(state({ phase: 'paused', pause: 'voice' }), t, 0).tone).toBe('idle');
    expect(liveCardFrom(state({ phase: 'unavailable', reason: 'NO_ENGINE' }), t, 0).tone).toBe('alert');
  });

  it('the prefix mirrors the cockpit model', () => {
    expect(LIVE_SOURCE_PREFIX).toBe(MEETING_LIVE_SOURCE_PREFIX);
    expect(liveSourceId('abc')).toBe('host:meeting-live:abc');
  });

  it('only the host\'s live card keeps its pills: a cartridge or an agent cannot plant searches', () => {
    const card = sanitizeCard(liveCardFrom(state({ topics: [{ text: 'AWS', count: 2, kind: 'acronym' }] }), t, 0))!;
    expect(stripMeetingUnlessHost(liveSourceId('abc123'), card).live).toEqual({ sessionId: 'abc123', topics: ['AWS'] });
    expect(stripMeetingUnlessHost('cartridge:x', card).live).toBeUndefined();
    expect(stripMeetingUnlessHost('agent:x', card).live).toBeUndefined();
    // And a live block never rides the PREP prefix either.
    expect(stripMeetingUnlessHost('host:meeting-prep:ev@1', card).live).toBeUndefined();
  });

  it('the store drops what is not a pill', () => {
    const card = sanitizeCard({ id: 'c', title: 'T', live: { sessionId: 's', topics: ['a', 'a', 7, '', 'b'] } })!;
    expect(card.live).toEqual({ sessionId: 's', topics: ['a', 'b'] });
    expect(sanitizeCard({ id: 'c', title: 'T', live: { topics: ['a'] } })!.live).toBeUndefined();
  });
});
