// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * transcriptDocument.test — one chain for every written copy (doc 112 §13).
 */
import { describe, it, expect } from 'vitest';
import { documentLabels, threadMarkdown, threadOf, transcriptMarkdown } from './transcriptDocument';
import { findEchoes } from './echoLines';
import { toMarkdown, toTurns } from './transcriptModel';
import { ECHO_MARK } from './summaryPlan';

const LABELS = { me: 'You', them: 'Them', solo: 'Audio' };
const VOICES = { owner: 'your voice', other: 'another voice' };
/** A sentence said by « them » and caught again by the microphone a second later. */
const lines = [
  { track: 'them' as const, startMs: 0, endMs: 3_000, text: 'We ship the batch on Friday morning.' },
  { track: 'me' as const, startMs: 500, endMs: 3_400, text: 'We ship the batch on Friday morning.' },
  { track: 'me' as const, startMs: 6_000, endMs: 8_000, text: 'Agreed, Friday it is.' },
];

describe('the written transcript', () => {
  it('marks echoes on the turn itself, the way the panel always did', () => {
    const turns = toTurns(lines);
    const echoes = findEchoes(turns);
    expect(echoes.size).toBeGreaterThan(0);
    expect(threadOf(lines)).toEqual(turns.map((t, i) => (echoes.has(i) ? { ...t, echo: true } : t)));
  });

  it('writes exactly what the export wrote before the chain was shared', () => {
    const turns = toTurns(lines);
    const echoes = findEchoes(turns);
    const legacy = toMarkdown(
      turns.map((t, i) => (echoes.has(i) ? { ...t, echo: true } : t)), LABELS, 'T', { voices: VOICES, echoLabel: ECHO_MARK },
    );
    expect(transcriptMarkdown(lines, LABELS, 'T', VOICES)).toBe(legacy);
    expect(threadMarkdown(threadOf(lines), LABELS, 'T', VOICES)).toBe(legacy);
    expect(legacy).toContain(`[${ECHO_MARK}]`);
  });

  it('reads its five words from the interface\'s own keys', () => {
    const seen: string[] = [];
    const words = documentLabels((k) => { seen.push(k); return `<${k}>`; });
    expect(words).toEqual({
      me: '<recorder.trackMe>', them: '<recorder.trackThem>', solo: '<recorder.trackSolo>',
      owner: '<summary.voiceOwner>', other: '<summary.voiceOther>',
    });
  });
});
