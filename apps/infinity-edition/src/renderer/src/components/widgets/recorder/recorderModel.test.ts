// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * recorderModel.test — absent is never zero, and two tracks are not two hours.
 */
import { describe, it, expect } from 'vitest';
import {
  elapsedMs,
  formatDuration,
  formatSize,
  formatStartedAt,
  isMusicTake,
  levelToBar,
  musicFormatLabel,
  musicFormatParts,
  pickTranscribeModel,
  sessionBytes,
  sessionDurationMs,
  sessionStatus,
} from './recorderModel';

const track = (durationMs: number, bytes = durationMs * 32) => ({ file: 'x.wav', bytes, durationMs });

describe('sessionStatus', () => {
  it('is complete when somebody pressed stop', () => {
    expect(sessionStatus({ endedAt: '2026-09-06T12:00:00.000Z' })).toBe('complete');
  });

  it('is interrupted when nobody did', () => {
    expect(sessionStatus({ endedAt: null })).toBe('interrupted');
  });

  it('is broken before anything else — an unreadable manifest has no endedAt to trust', () => {
    expect(sessionStatus({ endedAt: null, broken: true })).toBe('broken');
    expect(sessionStatus({ endedAt: '2026-09-06T12:00:00.000Z', broken: true })).toBe('broken');
  });
});

describe('sessionDurationMs', () => {
  it('is the MAX of the tracks, never their sum', () => {
    // 🚨 Two tracks of one hour are one hour of conversation, not two.
    expect(sessionDurationMs({ tracks: { me: track(3_600_000), them: track(3_598_000) } })).toBe(3_600_000);
  });

  it('is null when nothing was measured, so the row can render a dash', () => {
    expect(sessionDurationMs({ tracks: {} })).toBeNull();
    expect(sessionDurationMs({ tracks: { me: track(0, 44) } })).toBeNull();
  });

  it('reads a mono recording off its only track', () => {
    expect(sessionDurationMs({ tracks: { me: track(5000) } })).toBe(5000);
  });

  it('🪤 reads an IMPORT off its `solo` track (every import used to show « — »)', () => {
    expect(sessionDurationMs({ tracks: { solo: track(211_000) } })).toBe(211_000);
  });
});

describe('sessionBytes', () => {
  it('SUMS the tracks — two files do take two files of disk', () => {
    expect(sessionBytes({ tracks: { me: track(1000, 32_000), them: track(1000, 32_000) } })).toBe(64_000);
  });

  it('is null when nothing is on disk', () => {
    expect(sessionBytes({ tracks: {} })).toBeNull();
  });

  it('counts an import\'s `solo` track', () => {
    expect(sessionBytes({ tracks: { solo: track(1000, 6_752_044) } })).toBe(6_752_044);
  });
});

describe('pickTranscribeModel', () => {
  it('runs the remembered model while it is installed, else the first installed, else nothing', () => {
    expect(pickTranscribeModel(['a', 'b'], 'b')).toBe('b');
    expect(pickTranscribeModel(['a', 'b'], 'gone')).toBe('a');
    expect(pickTranscribeModel(['a'], null)).toBe('a');
    expect(pickTranscribeModel([], 'b')).toBe('');
  });
});

describe('formatDuration', () => {
  it('drops the hour below an hour', () => {
    expect(formatDuration(7000)).toBe('0:07');
    expect(formatDuration(252_000)).toBe('4:12');
  });

  it('shows it above', () => {
    expect(formatDuration(3_852_000)).toBe('1:04:12');
  });

  it('renders a dash for anything unmeasured, never 0:00', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(undefined)).toBe('—');
    expect(formatDuration(NaN)).toBe('—');
    expect(formatDuration(-1)).toBe('—');
  });

  it('still renders a real zero-length recording as 0:00', () => {
    // Measured and empty is a different statement from never measured.
    expect(formatDuration(0)).toBe('0:00');
  });
});

describe('formatSize', () => {
  it('scales to the unit', () => {
    expect(formatSize(500 * 1024)).toBe('500 KB');
    expect(formatSize(3 * 1024 ** 2)).toBe('3.0 MB');
    expect(formatSize(2.5 * 1024 ** 3)).toBe('2.5 GB');
  });

  it('never rounds a real file down to 0 KB', () => {
    expect(formatSize(120)).toBe('1 KB');
  });

  it('renders a dash for nothing', () => {
    expect(formatSize(null)).toBe('—');
    expect(formatSize(0)).toBe('—');
  });
});

describe('formatStartedAt', () => {
  it('renders a dash rather than the words "Invalid Date"', () => {
    expect(formatStartedAt('', 'en-US')).toBe('—');
    expect(formatStartedAt('not a date', 'en-US')).toBe('—');
    expect(formatStartedAt(undefined, 'en-US')).toBe('—');
  });

  it('formats a real one', () => {
    expect(formatStartedAt('2026-09-06T12:00:00.000Z', 'en-US')).not.toBe('—');
  });
});

describe('levelToBar', () => {
  it('is 0 for silence and for a reading that is not a number', () => {
    expect(levelToBar(0)).toBe(0);
    expect(levelToBar(NaN)).toBe(0);
  });

  it('lifts ordinary speech off the floor', () => {
    // A linear bar would draw 0.05 as 5% — invisible. This is the whole point.
    expect(levelToBar(0.05)).toBeGreaterThan(0.4);
  });

  it('clamps at both ends', () => {
    expect(levelToBar(10)).toBe(1);
    expect(levelToBar(0.0000001)).toBe(0);
  });
});

describe('elapsedMs', () => {
  it('counts from the start', () => {
    const start = '2026-09-06T12:00:00.000Z';
    expect(elapsedMs(start, Date.parse(start) + 5000)).toBe(5000);
  });

  it('never goes negative when the clock moves backwards', () => {
    const start = '2026-09-06T12:00:00.000Z';
    expect(elapsedMs(start, Date.parse(start) - 5000)).toBe(0);
  });

  it('is null without a start', () => {
    expect(elapsedMs(undefined, Date.now())).toBeNull();
    expect(elapsedMs('nope', Date.now())).toBeNull();
  });
});

describe('a music take (doc 249 §6)', () => {
  const mix = { file: 'mix.wav', bytes: 5_760_044, durationMs: 30_000 };

  it('has the length and the size of its one file', () => {
    // 🪤 The lists spelled `me`, `them`, `solo`: a take read « — » for both.
    expect(sessionDurationMs({ tracks: { mix } })).toBe(30_000);
    expect(sessionBytes({ tracks: { mix } })).toBe(5_760_044);
  });

  it('is told by its kind, and by a mix track when the kind did not come', () => {
    expect(isMusicTake({ kind: 'music', tracks: {} })).toBe(true);
    expect(isMusicTake({ tracks: { mix } })).toBe(true);
    expect(isMusicTake({ kind: 'conversation', tracks: { me: track(1000) } })).toBe(false);
    // An older main says no kind: what it lists are conversations.
    expect(isMusicTake({ tracks: { me: track(1000), them: track(1000) } })).toBe(false);
    expect(isMusicTake({ tracks: {} })).toBe(false);
  });

  it('reads a measured format as kHz and a channel word', () => {
    expect(musicFormatParts({ sampleRate: 48_000, channels: 2 })).toEqual({ khz: 48, channels: 'stereo' });
    expect(musicFormatParts({ sampleRate: 44_100, channels: 2 })).toEqual({ khz: 44.1, channels: 'stereo' });
    expect(musicFormatParts({ sampleRate: 96_000, channels: 1 })).toEqual({ khz: 96, channels: 'mono' });
    expect(musicFormatParts({ sampleRate: 22_050, channels: 1 })).toEqual({ khz: 22.1, channels: 'mono' });
  });

  it('🎭 says nothing of a format nobody measured', () => {
    for (const s of [
      null, undefined, {}, { sampleRate: 48_000 }, { channels: 2 },
      { sampleRate: 0, channels: 2 }, { sampleRate: Number.NaN, channels: 2 }, { sampleRate: 48_000, channels: 6 },
    ]) {
      expect(musicFormatParts(s)).toBeNull();
    }
  });

  it('writes « 48 kHz · stereo » with the words of the language', () => {
    const t = (key: string, p?: Record<string, string | number>) =>
      key === 'recorder.music.khz' ? `${p?.rate} kHz` : key === 'recorder.music.stereo' ? 'stéréo' : key === 'recorder.music.mono' ? 'mono' : key;
    expect(musicFormatLabel({ sampleRate: 48_000, channels: 2 }, t, 'fr')).toBe('48 kHz · stéréo');
    // The decimal is the language's: a comma in French, a point in English.
    expect(musicFormatLabel({ sampleRate: 44_100, channels: 1 }, t, 'fr')).toBe('44,1 kHz · mono');
    expect(musicFormatLabel({ sampleRate: 44_100, channels: 1 }, t, 'en')).toBe('44.1 kHz · mono');
    expect(musicFormatLabel({}, t, 'fr')).toBe('');
    expect(musicFormatLabel(null, t, 'fr')).toBe('');
  });
});
