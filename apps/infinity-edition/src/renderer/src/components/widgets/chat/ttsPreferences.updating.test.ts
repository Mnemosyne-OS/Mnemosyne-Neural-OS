// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ttsPreferences.updating.test — the fallback reasons that are a wait.
 *
 * Main fetches again a Piper voice whose file its engine cannot read, and
 * answers one of three codes for a sentence asked meanwhile. The card reads
 * them from the reason; every other reason must stay what it was,
 * « Neural voice unavailable ». The Settings buttons word the same codes.
 */
import { describe, it, expect } from 'vitest';
import { ttsVoiceWait, ttsFallbackCard } from './ttsPreferences';
import { voiceRepairErrorKey } from '../../settings/pages/voice/voiceErrors';
import en from '../../../i18n/locales/en.json';

const OTHER_REASONS = ['ENGINE_NOT_INSTALLED:piper', 'LICENSE_REQUIRED', 'ENGINE_RETIRED:xtts', 'Piper failed (3221226505)', 'VOICE_UPDATING:', 'error', ''];

describe('ttsVoiceWait', () => {
  it('reads the percent of a voice coming down, also inside a wrapped error', () => {
    expect(ttsVoiceWait('VOICE_UPDATING:0')).toEqual({ kind: 'updating', pct: 0 });
    expect(ttsVoiceWait('VOICE_UPDATING:40')).toEqual({ kind: 'updating', pct: 40 });
    expect(ttsVoiceWait('Error: VOICE_UPDATING:73')).toEqual({ kind: 'updating', pct: 73 });
  });

  it('never shows 100 for a voice still refused', () => {
    expect(ttsVoiceWait('VOICE_UPDATING:100')).toEqual({ kind: 'updating', pct: 99 });
  });

  it('tells a failed attempt and a voice with no readable file apart from a download', () => {
    expect(ttsVoiceWait('VOICE_UPDATE_WAITING')).toEqual({ kind: 'waiting' });
    expect(ttsVoiceWait('VOICE_FORMAT_UNSUPPORTED:it_IT-serena-high')).toEqual({ kind: 'unsupported' });
  });

  it('answers null for every other reason, so their card is unchanged', () => {
    for (const reason of OTHER_REASONS) expect(ttsVoiceWait(reason), reason).toBeNull();
  });
});

describe('ttsFallbackCard', () => {
  const fallback = (en as { tts: { fallback: Record<string, string> } }).tts.fallback;
  const key = (k: string | null): string => fallback[(k ?? '').replace('tts.fallback.', '')] ?? '';

  it('a download says « updating », with its percentage and without « unavailable »', () => {
    const card = ttsFallbackCard('VOICE_UPDATING:40');
    expect(card).toEqual({ titleKey: 'tts.fallback.updatingTitle', showToSystem: false, reasonKey: 'tts.fallback.updating', pct: 40, calm: true });
    // The sentence it points at has a place for the number.
    expect(key(card!.reasonKey)).toContain('{pct}');
  });

  it('a failed attempt says so, with NO percentage: nothing is coming down', () => {
    const card = ttsFallbackCard('VOICE_UPDATE_WAITING');
    expect(card).toEqual({ titleKey: 'tts.fallback.updatingTitle', showToSystem: false, reasonKey: 'tts.fallback.updateWaiting', pct: null, calm: true });
    expect(key(card!.reasonKey)).not.toContain('{pct}');
    expect(key(card!.reasonKey)).not.toMatch(/\d\s?%/);
  });

  it('a voice with no readable file keeps the « unavailable » card, worded', () => {
    const card = ttsFallbackCard('VOICE_FORMAT_UNSUPPORTED:it_IT-serena-high');
    expect(card).toEqual({ titleKey: 'tts.fallback.title', showToSystem: true, reasonKey: 'tts.fallback.formatUnsupported', pct: null, calm: false });
    expect(key(card!.reasonKey).length).toBeGreaterThan(0);
  });

  it('is null for every other reason', () => {
    for (const reason of OTHER_REASONS) expect(ttsFallbackCard(reason), reason).toBeNull();
  });
});

describe('voiceRepairErrorKey (Settings › Voice buttons)', () => {
  it('words the three codes instead of printing them', () => {
    expect(voiceRepairErrorKey('VOICE_UPDATING:40')).toBe('tts.fallback.updatingShort');
    expect(voiceRepairErrorKey('VOICE_UPDATE_WAITING')).toBe('tts.fallback.updatingShort');
    expect(voiceRepairErrorKey('VOICE_FORMAT_UNSUPPORTED:en_US-mike-medium')).toBe('tts.fallback.formatUnsupported');
  });

  it('leaves every other code to the tables that already word it', () => {
    for (const code of [undefined, '', 'ALREADY_RUNNING', 'LICENSE_REQUIRED', 'DOWNLOAD_HTTP_404', 'ENGINE_NOT_INSTALLED:piper']) {
      expect(voiceRepairErrorKey(code), String(code)).toBeUndefined();
    }
  });
});
