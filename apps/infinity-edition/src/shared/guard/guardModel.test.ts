// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import {
  normaliseCalibration, normaliseGuardSettings, thresholdDb, underCeiling, parseIncident,
  isExpired, incidentId, isIncidentId, telegramReadiness, DEFAULT_GUARD_SETTINGS, videoKind, MAX_VIDEO_BYTES, INCIDENT_MEDIA,
} from './guardModel';

const MP4 = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0]);
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]);

const NOW = Date.parse('2026-10-13T22:30:00.000Z');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

describe('calibration is a measurement', () => {
  it('keeps a measured floor below its peak', () => {
    expect(normaliseCalibration({ floorDb: -52, peakDb: -41, at: '2026-10-13T20:00:00Z', device: ' USB mic ' }))
      .toEqual({ floorDb: -52, peakDb: -41, at: '2026-10-13T20:00:00Z', device: 'USB mic' });
  });
  it('refuses a silent track, a positive level and a floor above the peak', () => {
    const at = '2026-10-13T20:00:00Z';
    expect(normaliseCalibration({ floorDb: -Infinity, peakDb: -Infinity, at })).toBeNull();
    expect(normaliseCalibration({ floorDb: 3, peakDb: 4, at })).toBeNull();
    expect(normaliseCalibration({ floorDb: -30, peakDb: -50, at })).toBeNull();
    expect(normaliseCalibration({ floorDb: -50, peakDb: -30, at: 'yesterday' })).toBeNull();
  });
});

describe('settings', () => {
  it('rebuilds field by field and defaults on garbage', () => {
    expect(normaliseGuardSettings(null)).toEqual(DEFAULT_GUARD_SETTINGS);
    const s = normaliseGuardSettings({ marginDb: 99, minAboveMs: 1, exitDelayS: 45, retentionDays: 365, extra: 'x' });
    expect(s).toEqual({ ...DEFAULT_GUARD_SETTINGS, marginDb: 30, minAboveMs: 100 });
  });
  it('message presets are checked and custom texts bounded', () => {
    const s = normaliseGuardSettings({ announcePreset: 'evil', alertPreset: 'fun', announceText: '  hey ', alertTitle: 'x'.repeat(200) });
    expect(s.announcePreset).toBe('serious');
    expect(s.alertPreset).toBe('fun');
    expect(s.announceText).toBe('hey');
    expect(s.alertTitle).toHaveLength(80);
    expect(normaliseGuardSettings({ alertModal: 'no' }).alertModal).toBe(true);
  });

  it('the announcement is off only on an explicit false', () => {
    expect(normaliseGuardSettings({ announce: 'no' }).announce).toBe(true);
    expect(normaliseGuardSettings({ announce: false }).announce).toBe(false);
  });
  it('Sentinel with a face: the avatar is an id of the store, or the active desktop\'s', () => {
    expect(normaliseGuardSettings({ avatarId: 'avatar-main' }).avatarId).toBe('avatar-main');
    expect(normaliseGuardSettings({ avatarId: 'avatar-mtq5dto7' }).avatarId).toBe('avatar-mtq5dto7');
    expect(normaliseGuardSettings({ avatarId: '../lock.json' }).avatarId).toBeNull();
    expect(normaliseGuardSettings({ avatarId: 42 }).avatarId).toBeNull();
  });
  it('the screen and every screen are on unless refused; siren, lock and video only on an explicit yes', () => {
    const d = normaliseGuardSettings({ screen: 'no', allScreens: 0, siren: 'yes', lock: 1, video: 'on' });
    expect([d.screen, d.allScreens, d.siren, d.lock, d.video]).toEqual([true, true, false, false, false]);
    const off = normaliseGuardSettings({ screen: false, allScreens: false, siren: true, lock: true, video: true });
    expect([off.screen, off.allScreens, off.siren, off.lock, off.video]).toEqual([false, false, true, true, true]);
  });
  it('reactions, sensitivity, entry delay and clip length come from their lists', () => {
    const s = normaliseGuardSettings({ effect: 'strobe', expression: 'kiss', motionSensitivity: 'max', entryDelayS: 45, videoClipS: 300 });
    expect([s.effect, s.expression, s.motionSensitivity, s.entryDelayS, s.videoClipS]).toEqual(['pulse', 'anger', 'medium', 30, 10]);
    const t = normaliseGuardSettings({ effect: 'alarm', expression: 'amused', motionSensitivity: 'high', entryDelayS: 0, videoClipS: 30 });
    expect([t.effect, t.expression, t.motionSensitivity, t.entryDelayS, t.videoClipS]).toEqual(['alarm', 'amused', 'high', 0, 30]);
  });
  it('no threshold before a calibration', () => {
    expect(thresholdDb(DEFAULT_GUARD_SETTINGS)).toBeNull();
    expect(thresholdDb({ ...DEFAULT_GUARD_SETTINGS, calibration: { floorDb: -50, peakDb: -40, at: 'x', device: null } })).toBe(-35);
  });
});

describe('telegram readiness', () => {
  it('names what is missing', () => {
    expect(telegramReadiness(null, null)).toBe('no-assistant');
    expect(telegramReadiness('/h', {})).toBe('no-bot');
    expect(telegramReadiness('/h', { TELEGRAM_BOT_TOKEN: 't' })).toBe('no-home');
    expect(telegramReadiness('/h', { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_HOME_CHANNEL: '1' })).toBe('ready');
  });
});

describe('the hourly ceiling slides', () => {
  it('counts the last 60 minutes only', () => {
    const six = [0, 1, 2, 3, 4, 5].map(m => NOW - m * 60_000);
    expect(underCeiling(six, NOW)).toBe(false);
    expect(underCeiling(six.slice(1), NOW)).toBe(true);
    expect(underCeiling(six.map(t => t - 3_600_000), NOW)).toBe(true);
  });
});

describe('incident bounds', () => {
  const ok = { startedAt: NOW - 1000, peakDb: -20, triggers: [{ atMs: 0, peakDb: -20, aboveMs: 600 }], pcm: new Uint8Array(32_000), photos: [JPEG], caption: 'Bruit', triggerOffsetMs: 10_000 };
  it('accepts a well-formed report', () => {
    const r = parseIncident(ok, NOW);
    expect(r.ok && r.incident.photos.length).toBe(1);
  });
  it('refuses with a name, never trims', () => {
    expect(parseIncident({ ...ok, pcm: new Uint8Array(3) }, NOW)).toEqual({ ok: false, error: 'BAD_CLIP' });
    expect(parseIncident({ ...ok, pcm: new Uint8Array(61 * 32_000) }, NOW)).toEqual({ ok: false, error: 'CLIP_TOO_LONG' });
    expect(parseIncident({ ...ok, photos: [new Uint8Array([0x89, 0x50, 0x4e, 0x47])] }, NOW)).toEqual({ ok: false, error: 'BAD_PHOTO' });
    expect(parseIncident({ ...ok, photos: [JPEG, JPEG, JPEG] }, NOW)).toEqual({ ok: false, error: 'TOO_MANY_PHOTOS' });
    expect(parseIncident({ ...ok, startedAt: NOW + 3_600_000 }, NOW)).toEqual({ ok: false, error: 'BAD_TIME' });
    expect(parseIncident({ ...ok, peakDb: 5 }, NOW)).toEqual({ ok: false, error: 'BAD_LEVEL' });
  });
});

describe('the bounds main holds (pinned)', () => {
  it('a clip is 25 MB at most, and the media of an incident are these five files', () => {
    expect(MAX_VIDEO_BYTES).toBe(25 * 1024 * 1024);
    expect([...INCIDENT_MEDIA]).toEqual(['clip.wav', 'photo-1.jpg', 'photo-2.jpg', 'clip.mp4', 'clip.webm']);
  });
});

describe('the video of an incident (§21.5)', () => {
  const ok = { startedAt: NOW - 1000, peakDb: -20, triggers: [], pcm: new Uint8Array(32), photos: [], caption: 'x', triggerOffsetMs: 0 };
  it('a clip is what its first bytes say', () => {
    expect(videoKind(MP4)).toBe('mp4');
    expect(videoKind(WEBM)).toBe('webm');
    expect(videoKind(JPEG)).toBeNull();
  });
  it('a real clip is kept with its kind; no clip is no clip', () => {
    const r = parseIncident({ ...ok, video: { bytes: MP4, mime: 'video/mp4' } }, NOW);
    expect(r.ok && r.incident.video?.kind).toBe('mp4');
    const none = parseIncident(ok, NOW);
    expect(none.ok && [none.incident.video, none.incident.videoNote]).toEqual([null, null]);
  });
  it('🎭 a bad or oversized clip never costs the incident: dropped, and said why', () => {
    const bad = parseIncident({ ...ok, video: { bytes: JPEG, mime: 'video/mp4' } }, NOW);
    expect(bad.ok && [bad.incident.video, bad.incident.videoNote]).toEqual([null, 'BAD_VIDEO']);
    const big = new Uint8Array(MAX_VIDEO_BYTES + 1);
    big.set(MP4);
    const huge = parseIncident({ ...ok, video: { bytes: big, mime: 'video/mp4' } }, NOW);
    expect(huge.ok && [huge.incident.video, huge.incident.videoNote]).toEqual([null, 'VIDEO_TOO_LARGE']);
  });
  it('the incident keeps what opened it, sound when unsaid or unknown', () => {
    expect(parseIncident(ok, NOW).ok && (parseIncident(ok, NOW) as { incident: { source: string } }).incident.source).toBe('sound');
    const m = parseIncident({ ...ok, source: 'motion' }, NOW);
    expect(m.ok && m.incident.source).toBe('motion');
    const w = parseIncident({ ...ok, source: 'voice' }, NOW);
    expect(w.ok && w.incident.source).toBe('sound');
  });
});

describe('retention', () => {
  const day = 86_400_000;
  it('expires past the chosen days, never a kept one, never an unreadable date', () => {
    expect(isExpired(NOW - 8 * day, false, NOW, 7)).toBe(true);
    expect(isExpired(NOW - 6 * day, false, NOW, 7)).toBe(false);
    expect(isExpired(NOW - 8 * day, true, NOW, 7)).toBe(false);
    expect(isExpired(NaN, false, NOW, 7)).toBe(false);
  });
  it('ids are made here and checked before any path', () => {
    expect(isIncidentId(incidentId(NOW))).toBe(true);
    expect(isIncidentId('../settings')).toBe(false);
  });
});
