// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Whether the wake listener may hold the microphone (doc 165 §6-7), and what
 * the orb's transcription says about a wake. One reason at a time, in the
 * order a person can act on it; « not asked yet » is never a refusal.
 */
import { describe, it, expect } from 'vitest';
import { wakeBlock, wakeVerdict, otherMicOwners, WAKE_MIC, type WakeFacts } from './wakeModel';

const open: WakeFacts = {
  enabled: true, installed: true, failed: false, stt: 'local', names: ['irina'], locked: false, held: false, openMics: [],
};

describe('wakeBlock', () => {
  it('nothing in the way: listen', () => {
    expect(wakeBlock(open)).toBeNull();
    expect(wakeBlock({ ...open, stt: 'stream' })).toBeNull();
    expect(wakeBlock({ ...open, openMics: [WAKE_MIC] })).toBeNull();
  });

  it('the switch first, then the engine', () => {
    expect(wakeBlock({ ...open, enabled: false, installed: false })).toBe('off');
    expect(wakeBlock({ ...open, installed: false })).toBe('notInstalled');
    expect(wakeBlock({ ...open, failed: true })).toBe('failed');
  });

  it('🎭 a fact not asked yet is pending, never « not installed »', () => {
    expect(wakeBlock({ ...open, installed: null })).toBe('pending');
    expect(wakeBlock({ ...open, stt: undefined })).toBe('pending');
  });

  it('🚨 rule 2: a cloud transcription blocks, so nothing leaves before the name is confirmed', () => {
    expect(wakeBlock({ ...open, stt: 'cloud' })).toBe('cloudStt');
    expect(wakeBlock({ ...open, stt: null })).toBe('noStt');
  });

  it('a name the engine does not know blocks; a configuration not made yet does not', () => {
    expect(wakeBlock({ ...open, names: [] })).toBe('noName');
    expect(wakeBlock({ ...open, names: null })).toBeNull();
  });

  it('locked, then held by the app, then any other owner of the microphone', () => {
    expect(wakeBlock({ ...open, locked: true })).toBe('locked');
    expect(wakeBlock({ ...open, locked: true, held: true })).toBe('locked');
    expect(wakeBlock({ ...open, held: true })).toBe('held');
    expect(wakeBlock({ ...open, held: true, openMics: ['recorder'] })).toBe('held');
    expect(wakeBlock({ ...open, openMics: [WAKE_MIC, 'assistant'] })).toBe('yielded');
    expect(wakeBlock({ ...open, openMics: ['recorder'] })).toBe('yielded');
    expect(wakeBlock({ ...open, openMics: ['sentinel'] })).toBe('yielded');
  });

  it('otherMicOwners leaves the listener’s own microphone out', () => {
    expect(otherMicOwners([WAKE_MIC, 'dictation', WAKE_MIC])).toEqual(['dictation']);
  });
});

describe('wakeVerdict', () => {
  const opening = (t: string) => (/^irina\b[\s,.]*(.*)$/i.exec(t) ? { rest: /^irina\b[\s,.]*(.*)$/i.exec(t)![1]! } : null);

  it('confirmed, with what follows the name', () => {
    expect(wakeVerdict('Irina, ouvre l’agenda.', opening)).toEqual({ kind: 'confirmed', rest: 'ouvre l’agenda.', sentence: 'Irina, ouvre l’agenda.' });
  });

  it('the name alone is confirmed with nothing after it', () => {
    expect(wakeVerdict('Irina.', opening)).toEqual({ kind: 'confirmed', rest: '', sentence: 'Irina.' });
  });

  it('the sentence the reading writes (the name spelled right) is the one handed on', () => {
    const fixed = (t: string) => (t.startsWith('Ilina') ? { rest: t.slice(6).trim(), sentence: `Irina, ${t.slice(6).trim()}` } : null);
    expect(wakeVerdict('Ilina ouvre l’agenda.', fixed)).toEqual({ kind: 'confirmed', rest: 'ouvre l’agenda.', sentence: 'Irina, ouvre l’agenda.' });
  });

  it('a sentence that does not open with the name is a false wake', () => {
    expect(wakeVerdict('Marina est partie tôt.', opening)).toEqual({ kind: 'notFirst' });
  });

  it('an empty transcription is a false wake too, not a confirmation', () => {
    expect(wakeVerdict('   ', opening)).toEqual({ kind: 'empty' });
  });
});
