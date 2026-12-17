// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * echoLines.test — pinned against the REAL first recording.
 *
 * The lines below are verbatim from `transcript.json` of 2026-09-16_1846, the
 * session where a film played on the speakers and every "you" line turned out
 * to be the film. Inventing examples here would only test the threshold
 * against the intuition that chose it.
 */
import { describe, it, expect } from 'vitest';
import {
  ECHO_CONTAINMENT, ECHO_MIN_CHARS, ECHO_SIMILARITY, containment, findEchoes, similarity,
} from './echoLines';
import type { TranscriptTurn } from './transcriptModel';

const turn = (track: 'me' | 'them', startMs: number, text: string): TranscriptTurn =>
  ({ track, startMs, endMs: startMs + 2000, text });

/**
 * Verbatim from `transcript.json`, with the REAL spans.
 *
 * 🪤 An earlier version of this fixture gave every turn `start + 2000`, and
 * that quietly changed the answer: which `them` segments a turn overlaps is
 * what the second rule reads, so invented durations tested a different
 * question than the one the app asks.
 */
const REAL: TranscriptTurn[] = [
  { track: 'me', startMs: 3_610, endMs: 13_150, text: "Tu tiens réellement à m'aider ?" },
  { track: 'them', startMs: 6_400, endMs: 7_080, text: "Très bien." },
  { track: 'them', startMs: 9_720, endMs: 11_500, text: "Tu tiens réellement à m'aider ?" },
  { track: 'them', startMs: 12_640, endMs: 14_540, text: "D'accord, mais alors on va jouer carte sur table." },
  { track: 'me', startMs: 13_150, endMs: 24_770, text: "D'accord, mais alors on va jouer le carte sur ta..." },
  { track: 'them', startMs: 17_080, endMs: 18_640, text: "Depuis quand ça dure ?" },
  { track: 'them', startMs: 18_640, endMs: 19_200, text: "Quoi ?" },
  { track: 'them', startMs: 20_040, endMs: 20_640, text: "S'il te plaît." },
  { track: 'them', startMs: 24_510, endMs: 26_210, text: "Le fait que je ne supporte pas qu'on me touche." },
  { track: 'me', startMs: 24_770, endMs: 26_530, text: "Le fait que je ne supporte pas qu'on me touche." },
  { track: 'them', startMs: 27_690, endMs: 30_290, text: "Eh bien, d'aussi loin que je me souvienne, je dirais." },
  { track: 'me', startMs: 28_030, endMs: 30_650, text: "Eh bien, d'aussi loin que je me souviens, je dirais." },
  { track: 'them', startMs: 31_750, endMs: 32_710, text: "Depuis que t'es bébé." },
  { track: 'me', startMs: 32_090, endMs: 33_050, text: "Depuis que t'es aidée." },
  { track: 'them', startMs: 35_100, endMs: 35_320, text: "Ouais." },
];

describe('on the recording this was built from', () => {
  it('marks all five lines that were the film, and nothing else', () => {
    // Indices 0, 4, 9, 11, 13 are the `me` lines in the file. Every one of
    // them is the film; the human said nothing during this recording.
    expect([...findEchoes(REAL)].sort((a, b) => a - b)).toEqual([0, 4, 9, 11, 13]);
  });

  it('catches the line the single-neighbour rule could not see', () => {
    // 🚨 This is why there are two rules. The nearest `them` turn by START is
    // "Très bien." three seconds away — similarity 0,21. The identical
    // sentence IS on their track, at 9,7 s, which rule 1 never looks at
    // because it compares starts; rule 2 sees it because that segment is
    // inside this turn's SPAN (3,6 s to 13,1 s).
    expect(similarity(REAL[0]!.text, REAL[1]!.text)).toBeLessThan(0.3);
    expect(findEchoes(REAL).has(0)).toBe(true);
    // Rule 1 alone, with containment switched off, would miss it.
    expect(findEchoes(REAL, { containmentThreshold: 1.01 }).has(0)).toBe(false);
  });

  it('has a real margin on both measures', () => {
    // The thresholds are only defensible while these gaps hold.
    const worstDice = Math.min(
      similarity(REAL[9]!.text, REAL[8]!.text),
      similarity(REAL[11]!.text, REAL[10]!.text),
      similarity(REAL[13]!.text, REAL[12]!.text),
    );
    const bestFalseDice = similarity(REAL[0]!.text, REAL[1]!.text);
    expect(bestFalseDice).toBeLessThan(0.3);
    expect(worstDice).toBeGreaterThan(0.7);
    expect(ECHO_SIMILARITY).toBeGreaterThan(bestFalseDice);
    expect(ECHO_SIMILARITY).toBeLessThan(worstDice);
  });
});

/**
 * The SECOND real recording, 2026-09-16 21:30 — a series this time, and the
 * shape that made the containment rule necessary: each sentence on the mic
 * straddles two segments on the loopback, one to two seconds late.
 */
const STRADDLED: TranscriptTurn[] = [
  { track: 'me', startMs: 0, endMs: 1_780, text: "Qu'on dit sur vos écrans ?" },
  { track: 'them', startMs: 0, endMs: 5_220, text: "sur vos écrans. J'étais le petit fripon et maintenant j'ai une carrière florissante de" },
  { track: 'me', startMs: 1_780, endMs: 7_180, text: "J'étais le petit fripon et maintenant j'ai une carrière florissante de merveilleux amis et une magnifique famille." },
  { track: 'them', startMs: 5_220, endMs: 9_500, text: "merveilleux amis et une magnifique famille. Mais je mentirais en disant qu'il n'y a pas eu des hauts" },
  { track: 'me', startMs: 7_580, endMs: 11_580, text: "Mais je mentirais en disant qu'il n'y a pas eu des hauts et des bas, comme tout le monde, vous me direz." },
];

describe('on the second recording, where the segments straddle', () => {
  it('marks a sentence split across two of their segments', () => {
    const echoes = findEchoes(STRADDLED);
    expect(echoes.has(2)).toBe(true);
    expect(echoes.has(4)).toBe(true);
  });

  it('LEAVES the line whose beginning exists nowhere on their track', () => {
    // ⛔ "Qu'on dit sur vos écrans ?" scores 0,72: their track starts at "sur
    // vos écrans", the first two words were never captured on it at all. No
    // comparison of text can recover a reference that does not exist, and
    // reaching down to 0,72 would start marking honest speech. This line is
    // the measured cost of the refusal.
    expect(findEchoes(STRADDLED).has(0)).toBe(false);
    const around = STRADDLED.filter(t => t.track === 'them').map(t => t.text).join(' ');
    expect(containment(STRADDLED[0]!.text, around)).toBeLessThan(ECHO_CONTAINMENT);
  });
});

describe('what it refuses to do', () => {
  it('never marks a THEM turn, whatever it matches', () => {
    // The loopback is the OS output mix: it cannot hear the microphone, so an
    // echo can only ever go one way.
    const both: TranscriptTurn[] = [
      turn('me', 1000, 'exactement la meme phrase ici'),
      turn('them', 1200, 'exactement la meme phrase ici'),
    ];
    expect([...findEchoes(both)]).toEqual([0]);
  });

  it('never marks a short line, however identical', () => {
    // Two people saying "Ouais." in the same second is a conversation.
    const short: TranscriptTurn[] = [
      turn('them', 1000, 'Ouais.'),
      turn('me', 1100, 'Ouais.'),
    ];
    expect(findEchoes(short).size).toBe(0);
    expect(similarity('Ouais.', 'Ouais.')).toBe(1); // it matched; length refused it
  });

  it('marks the same words said far apart as NOT an echo', () => {
    const apart: TranscriptTurn[] = [
      turn('them', 1_000, "Le fait que je ne supporte pas qu'on me touche."),
      turn('me', 60_000, "Le fait que je ne supporte pas qu'on me touche."),
    ];
    expect(findEchoes(apart).size).toBe(0);
  });

  it('marks nothing at all when there is no second track', () => {
    const solo: TranscriptTurn[] = [turn('me', 0, 'une phrase assez longue pour compter')];
    expect(findEchoes(solo).size).toBe(0);
  });

  it('is unbothered by text with no letters in it', () => {
    expect(similarity('...', '???')).toBe(0);
    expect(similarity('', '')).toBe(0);
  });
});

describe('containment', () => {
  it('does NOT saturate as the other track gets longer', () => {
    // 🚨 The property the first version lacked. On character bigrams the same
    // line scored 0,72 against its neighbours and 0,94 against the whole
    // track — so the threshold loosened as a conversation ran on, and an hour
    // of talk would have marked speech a minute of talk never would. On word
    // trigrams the two answers are the same number.
    const line = "Qu'on dit sur vos écrans ?";
    const near = STRADDLED[1]!.text;
    const everything = STRADDLED.filter(t => t.track === 'them').map(t => t.text).join(' ')
      + ' et voici beaucoup de phrases supplémentaires qui parlent de tout autre chose'
      + ' pendant assez longtemps pour noyer n’importe quelle mesure qui sature.';
    expect(containment(line, everything)).toBe(containment(line, near));
  });

  it('is zero for anything shorter than three words', () => {
    expect(containment('oui', 'oui bien sûr évidemment')).toBe(0);
  });

  it('leaves two people agreeing on the same meeting alone', () => {
    // 🚨 The case that decides trigrams over word PAIRS, and the one this
    // product will meet: two people settling a time and a place repeat each
    // other's words constantly. Measured, the same pair of lines scores 0,89
    // on word pairs — over the threshold, so a real human turn would be
    // greyed out as "speakers" — and 0,75 on trigrams, which declines it.
    //
    // ⚠️ CONSTRUCTED, not measured in the field: every recording on this
    // machine is a film in an empty room. It is realistic, not evidence.
    const mine = 'on se voit demain matin a neuf heures au bureau';
    const theirs = "Demain matin ? A neuf heures au bureau, oui. On se voit là-bas, d'accord, à demain.";
    expect(containment(mine, theirs)).toBeLessThan(ECHO_CONTAINMENT);
  });

  it('finds a short sentence inside a long stretch of their speech', () => {
    expect(containment(
      "J'étais le petit fripon",
      "sur vos écrans. J'étais le petit fripon et maintenant j'ai une carrière",
    )).toBe(1);
  });

  it('is NOT reached by someone repeating a few words back', () => {
    // The shape that would be a false positive: a human answering with part of
    // what was just said. It has to stay well under the threshold.
    expect(containment(
      "remonter la pente, oui, c'est exactement ça le problème dont je te parlais hier",
      "Sauf que pour certains, remonter la pente quand on est en bas, c'est très difficile.",
    )).toBeLessThan(ECHO_CONTAINMENT);
  });

  it('is asymmetric, which is the point', () => {
    const short = 'une magnifique famille';
    const long = 'merveilleux amis et une magnifique famille, mais je mentirais en disant';
    expect(containment(short, long)).toBe(1);
    expect(containment(long, short)).toBeLessThan(0.5);
  });
});

describe('similarity', () => {
  it('survives one word heard differently on each track', () => {
    // The pair that made a bigram similarity necessary: exact equality would
    // have missed it, and it is the commonest shape of a real echo.
    expect(similarity(
      "Eh bien, d'aussi loin que je me souviens, je dirais.",
      "Eh bien, d'aussi loin que je me souvienne, je dirais.",
    )).toBeGreaterThan(0.9);
  });

  it('ignores case, accents and punctuation', () => {
    expect(similarity('Déjà vu, vraiment !', 'deja vu vraiment')).toBe(1);
  });

  it('keeps two different sentences apart', () => {
    expect(similarity(
      'On se retrouve demain matin au bureau',
      'Je vais chercher le pain et le journal',
    )).toBeLessThan(0.35);
  });

  it('exposes the floor it uses, so the view can explain itself', () => {
    expect(ECHO_MIN_CHARS).toBeGreaterThan('ouais'.length);
  });
});
