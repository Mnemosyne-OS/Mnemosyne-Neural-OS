// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * transcriptModel.test — turns that never swallow an interruption, and
 * numbers that are never invented.
 */
import { describe, it, expect } from 'vitest';
import {
  TURN_GAP_MS, TURN_MAX_CHARS, etaMs, fold, foldWithMap, formatEta, highlight,
  jobFraction, matchTurns, speakersOf, timecode, toMarkdown, toModelText, toPlainText, toTurns,
  type ThreadTurn, type TranscriptTurn,
} from './transcriptModel';

const line = (track: TranscriptLine['track'], startMs: number, endMs: number, text: string): TranscriptLine =>
  ({ track, startMs, endMs, text });

const LABELS = { me: 'You', them: 'Them', solo: 'Audio' };

describe('toTurns', () => {
  it('folds a speaker\'s consecutive lines into one paragraph', () => {
    const turns = toTurns([
      line('me', 0, 2000, 'Hello there.'),
      line('me', 2400, 4000, 'How are you?'),
    ]);
    expect(turns).toHaveLength(1);
    expect(turns[0]?.text).toBe('Hello there. How are you?');
    expect(turns[0]?.endMs).toBe(4000);
  });

  it('starts a new turn after a long silence, even for the same speaker', () => {
    const turns = toTurns([
      line('me', 0, 2000, 'A question.'),
      line('me', 2000 + TURN_GAP_MS + 1, 9000, 'An afterthought.'),
    ]);
    expect(turns).toHaveLength(2);
    // One timecode on both would place the afterthought where it was not said.
    expect(turns[1]?.startMs).toBe(2000 + TURN_GAP_MS + 1);
  });

  it('never folds ACROSS the other speaker', () => {
    // The two tracks exist so an interjection keeps its place. Folding the two
    // halves of my sentence together would delete the interruption from the
    // record while keeping it in the file.
    const turns = toTurns([
      line('me', 0, 1000, 'I was saying'),
      line('them', 1100, 1300, 'sorry'),
      line('me', 1400, 2000, 'that it works'),
    ]);
    expect(turns.map(t => [t.track, t.text])).toEqual([
      ['me', 'I was saying'], ['them', 'sorry'], ['me', 'that it works'],
    ]);
  });

  it('loses nothing it folded', () => {
    // The turn used to carry the lines it was built from; nothing ever read
    // them, so the field is gone and this is what it was really protecting —
    // every line's text reaches the paragraph, and the span covers them all.
    const turns = toTurns([line('me', 0, 100, 'a'), line('me', 200, 300, 'b')]);
    expect(turns).toHaveLength(1);
    expect(turns[0]?.text).toBe('a b');
    expect(turns[0]).toMatchObject({ startMs: 0, endMs: 300 });
  });

  it('breaks a MONOLOGUE into paragraphs, where silence never does', () => {
    // 🚨 The defect this exists for, measured on a real 16-minute import: none
    // of its 25 gaps reached three seconds (Whisper's segments touch), so the
    // whole transcript folded into ONE turn of 11 203 characters — the exact
    // failure this function exists to prevent, from the other side.
    const sentence = 'a'.repeat(120);
    const lines: TranscriptLine[] = Array.from({ length: 10 }, (_, i) =>
      line('solo', i * 4_000, i * 4_000 + 3_900, sentence));
    const turns = toTurns(lines);
    expect(turns.length).toBeGreaterThan(1);
    for (const t of turns) expect(t.text.length).toBeLessThanOrEqual(TURN_MAX_CHARS);
  });

  it('never splits a segment, however long that one segment is', () => {
    // The cap is checked BEFORE adding, so a single sentence longer than the
    // cap stays whole rather than being cut mid-phrase.
    const huge = 'b'.repeat(TURN_MAX_CHARS * 2);
    const turns = toTurns([line('solo', 0, 9_000, huge)]);
    expect(turns).toHaveLength(1);
    expect(turns[0]?.text).toBe(huge);
  });

  it('leaves a two-sided conversation alone', () => {
    // Turns there are ended by the other person, long before the cap.
    const turns = toTurns([
      line('me', 0, 2_000, 'Short question?'),
      line('them', 2_500, 4_000, 'Short answer.'),
      line('me', 4_500, 6_000, 'Good.'),
    ]);
    expect(turns).toHaveLength(3);
  });

  it('is empty for an empty transcript, not a turn with no text', () => {
    expect(toTurns([])).toEqual([]);
  });
});

describe('folding and the voice', () => {
  const at = (startMs: number, text: string, speaker?: 'owner' | 'near' | 'other') => ({
    track: 'solo' as const, startMs, endMs: startMs + 1_000, text,
    ...(speaker ? { speaker } : {}),
  });

  it('never folds the owner and somebody else into one paragraph', () => {
    // 🚨 On one track the track says nothing about who is speaking, so the
    // fingerprint is the only thing that does. Folded together, the paragraph
    // is attributed to one of them and was said by both.
    const turns = toTurns([
      at(0, 'ma question', 'owner'),
      at(1_000, 'sa reponse', 'other'),
      at(2_000, 'la suite', 'other'),
    ]);
    expect(turns).toHaveLength(2);
    expect(turns[0]!.speaker).toBe('owner');
    expect(turns[1]!.speaker).toBe('other');
    expect(turns[1]!.text).toBe('sa reponse la suite');
  });

  it('leaves the verdict ABSENT when nothing measured the line', () => {
    // 🎭 Which is most recordings: no enrolment, no model, not calibrated.
    const turns = toTurns([at(0, 'un'), at(1_000, 'deux')]);
    expect(turns).toHaveLength(1);
    expect(turns[0]!.speaker).toBeUndefined();
  });

  it('does not fold a measured line into an unmeasured one', () => {
    // They are different facts, and a paragraph can only carry one.
    const turns = toTurns([at(0, 'un', 'owner'), at(1_000, 'deux')]);
    expect(turns).toHaveLength(2);
  });
});

describe('timecode', () => {
  it('grows an hours field only once there is one', () => {
    expect(timecode(0)).toBe('0:00');
    expect(timecode(65_000)).toBe('1:05');
    expect(timecode(3_725_000)).toBe('1:02:05');
  });

  it('is a dash for anything nobody measured', () => {
    expect(timecode(null)).toBe('—');
    expect(timecode(undefined)).toBe('—');
    expect(timecode(Number.NaN)).toBe('—');
    expect(timecode(-1)).toBe('—');
  });
});

describe('jobFraction', () => {
  it('is null when there is no measured total — never 0', () => {
    // A bar is a very convincing way of showing a number nobody has.
    expect(jobFraction(null)).toBeNull();
    expect(jobFraction({ doneMs: 5000, totalMs: null })).toBeNull();
    expect(jobFraction({ doneMs: 5000, totalMs: 0 })).toBeNull();
  });

  it('clamps to the bar it can actually draw', () => {
    expect(jobFraction({ doneMs: 5000, totalMs: 10_000 })).toBe(0.5);
    expect(jobFraction({ doneMs: 99_000, totalMs: 10_000 })).toBe(1);
    expect(jobFraction({ doneMs: -5, totalMs: 10_000 })).toBe(0);
  });
});

describe('etaMs', () => {
  const at = (doneMs: number, elapsedMs: number, totalMs: number | null = 60_000) => etaMs(
    { doneMs, totalMs, startedAt: new Date(1_000_000).toISOString() },
    1_000_000 + elapsedMs,
  );

  it('says nothing until enough audio has gone through to mean anything', () => {
    // The first seconds also pay for the model load: extrapolating from them
    // predicts a wildly wrong total, which is worse than no estimate at all.
    expect(at(2_000, 3_000)).toBeNull();
    expect(at(30_000, 2_000)).toBeNull();
  });

  it('extrapolates from the rate measured so far', () => {
    // 30 s of audio in 10 s → the remaining 30 s take about 10 s more.
    expect(at(30_000, 10_000)).toBe(10_000);
  });

  it('is null without a total, and zero once the work is done', () => {
    expect(at(30_000, 10_000, null)).toBeNull();
    expect(at(60_000, 10_000)).toBe(0);
  });

  it('is null for a start nobody can read', () => {
    expect(etaMs({ doneMs: 30_000, totalMs: 60_000, startedAt: 'not a date' }, Date.now())).toBeNull();
  });
});

describe('formatEta', () => {
  it('is a dash for the null above, never "0s"', () => {
    expect(formatEta(null)).toBe('—');
    expect(formatEta(0)).toBe('0s');
    expect(formatEta(95_000)).toBe('2 min');
    expect(formatEta(3_900_000)).toBe('1 h 05');
  });
});

describe('search', () => {
  const turns = toTurns([
    line('me', 0, 1000, 'On parle du café de la gare'),
    line('them', 5000, 6000, 'Le train part à midi'),
  ]);

  it('matches without accents and without case', () => {
    expect(matchTurns(turns, 'CAFE')).toHaveLength(1);
    expect(matchTurns(turns, 'café')).toHaveLength(1);
    expect(matchTurns(turns, 'nowhere')).toHaveLength(0);
  });

  it('gives the whole transcript back for an empty query', () => {
    expect(matchTurns(turns, '')).toHaveLength(2);
    expect(matchTurns(turns, '   ')).toHaveLength(2);
  });
});

describe('highlight', () => {
  it('splits around every match and keeps the original text intact', () => {
    const parts = highlight('un chat et un chaton', 'chat');
    expect(parts.map(p => p.text).join('')).toBe('un chat et un chaton');
    expect(parts.filter(p => p.hit).map(p => p.text)).toEqual(['chat', 'chat']);
  });

  it('marks the right characters when the text has a DECOMPOSED accent', () => {
    // 🪤 Folding changes lengths: "café" typed with a combining accent is five
    // code units and folds to four. Sliced at a folded index, every highlight
    // after the accent lands one character to the left — and it does so only
    // for people whose keyboard composes that way.
    const decomposed = 'café noir';
    const parts = highlight(decomposed, 'noir');
    expect(parts.map(p => p.text).join('')).toBe(decomposed);
    expect(parts.find(p => p.hit)?.text).toBe('noir');
  });

  it('marks an accented match as the accented text, not a truncation', () => {
    const parts = highlight('le café est chaud', 'café');
    expect(parts.find(p => p.hit)?.text).toBe('café');
    expect(parts.map(p => p.text).join('')).toBe('le café est chaud');
  });

  it('survives text outside the basic plane', () => {
    const parts = highlight('bravo 🎉 fin', 'fin');
    expect(parts.map(p => p.text).join('')).toBe('bravo 🎉 fin');
    expect(parts.find(p => p.hit)?.text).toBe('fin');
  });

  it('is the whole text, unmarked, with no query', () => {
    expect(highlight('rien', '')).toEqual([{ text: 'rien', hit: false }]);
  });
});

describe('foldWithMap', () => {
  it('maps every folded position back into the original', () => {
    const { folded, map } = foldWithMap('été');
    expect(folded).toBe(fold('été'));
    expect(map).toHaveLength(folded.length + 1);
    expect(map[map.length - 1]).toBe('été'.length);
  });
});

describe('leaving the app as text', () => {
  const turns = toTurns([line('me', 65_000, 66_000, 'Bonjour'), line('them', 70_000, 71_000, 'Salut')]);

  it('writes the labels it was given, and no invented names', () => {
    // One loopback track can hold five people in a call; it stays "Them".
    expect(toPlainText(turns, LABELS)).toBe('[1:05] You: Bonjour\n[1:10] Them: Salut');
  });

  it('carries the timecodes into the Markdown as well', () => {
    const md = toMarkdown(turns, LABELS, 'Standup');
    expect(md.startsWith('# Standup')).toBe(true);
    expect(md).toContain('**You** `1:05`');
    expect(md).toContain('**Them** `1:10`');
  });
});

describe('the thread a model is handed', () => {
  const VOICES = { owner: 'your enrolled voice', other: 'another voice' };
  const spoke = (track: TranscriptTurn['track'], text: string, at = 0): ThreadTurn =>
    ({ track, startMs: at, endMs: at + 500, text });

  it('is the clipboard renderer, so the two cannot drift', () => {
    const turns = [spoke('me', 'Bonjour', 65_000), spoke('them', 'Salut', 70_000)];
    expect(toModelText(turns, LABELS)).toBe(toPlainText(turns, LABELS));
  });

  it('names the voice when one was measured', () => {
    const turns: ThreadTurn[] = [
      { ...spoke('solo', 'Moi'), speaker: 'owner' },
      { ...spoke('solo', 'Pas moi', 1_000), speaker: 'other' },
    ];
    expect(toModelText(turns, LABELS, { voices: VOICES })).toBe(
      '[0:00] Audio (your enrolled voice): Moi\n[0:01] Audio (another voice): Pas moi');
  });

  it('says nothing about a verdict that landed between the two', () => {
    // 🎭 `near` is "we could not tell". Printed, it becomes an attribution.
    const turns: ThreadTurn[] = [{ ...spoke('solo', 'Peut-être'), speaker: 'near' }];
    expect(toModelText(turns, LABELS, { voices: VOICES })).toBe('[0:00] Audio: Peut-être');
  });

  it('marks an echo where it was marked, and invents no mark anywhere else', () => {
    const turns: ThreadTurn[] = [
      spoke('them', 'Tu viens ?'),
      { ...spoke('me', 'Tu viens ?', 1_000), echo: true },
    ];
    expect(toModelText(turns, LABELS, { echoLabel: 'echo' })).toBe(
      '[0:00] Them: Tu viens ?\n[0:01] You [echo]: Tu viens ?');
    // No label passed, nothing written: this function never invents the mark.
    expect(toModelText(turns, LABELS)).not.toContain('[echo]');
  });

  it('lists the speakers once each, in the order they first speak', () => {
    const turns: ThreadTurn[] = [
      spoke('them', 'A'), spoke('me', 'B', 1_000), spoke('them', 'C', 2_000),
    ];
    expect(speakersOf(turns, LABELS)).toEqual(['Them', 'You']);
  });

  it('lists a measured voice as its own speaker', () => {
    const turns: ThreadTurn[] = [
      { ...spoke('solo', 'A'), speaker: 'owner' },
      { ...spoke('solo', 'B', 1_000), speaker: 'other' },
      { ...spoke('solo', 'C', 2_000), speaker: 'owner' },
    ];
    expect(speakersOf(turns, LABELS, VOICES))
      .toEqual(['Audio (your enrolled voice)', 'Audio (another voice)']);
  });

  it('has nothing to list for an empty thread', () => {
    // 🎭 An empty list, never a made-up participant.
    expect(speakersOf([], LABELS)).toEqual([]);
  });
});
