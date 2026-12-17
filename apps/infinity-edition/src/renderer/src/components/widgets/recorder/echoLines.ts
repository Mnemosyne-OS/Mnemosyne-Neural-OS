// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * echoLines — telling the speakers' echo apart from the human's own voice.
 *
 * ## The measurement this exists for
 *
 * First real recording, 2026-09-16, a film playing on the speakers: **every
 * line attributed to "you" was the film**. The microphone hears the room, and
 * Chromium's echo canceller cannot help — it subtracts what THIS process
 * renders, and a film in VLC or a call in Chrome is not in that reference. So
 * the separation the two tracks exist for quietly stops holding the moment
 * somebody records without a headset, which is most people.
 *
 * A transcript that says "you" over a sentence the human never said is worse
 * than noise: it is a false attribution in a document they keep, and it is
 * what a vault would ingest.
 *
 * ## What this does, and the three things it refuses to do
 *
 * 🚨 It MARKS, it never deletes. Somebody has to be able to disagree with it,
 * and a line removed from the screen cannot be disagreed with.
 *
 * 🚨 One direction only: a `me` turn can echo a `them` turn, never the other
 * way round. The loopback is the OS output mix — it cannot hear the mic.
 *
 * 🚨 A short line is never marked, whatever it matches. Two people saying
 * "oui" in the same second are not an echo, and there is no way to tell from
 * the text that they are. Missing a short echo is the cheap mistake; calling
 * the human's own word an echo is the expensive one.
 *
 * @module widgets/recorder/echoLines
 */
import { fold } from './transcriptModel';
import type { TranscriptTurn } from './transcriptModel';

/**
 * How far apart the two turns may start.
 *
 * Measured at +225 ms of acoustic delay, but Whisper segments the two signals
 * independently, so the two transcriptions of one sentence can start up to a
 * couple of seconds apart. Three seconds covers that without reaching the next
 * exchange.
 */
export const ECHO_WINDOW_MS = 3_000;

/**
 * Similarity above which two lines are the same sentence.
 *
 * 🎭 MEASURED, not picked: on the recording this was built from, the real
 * echoes scored 0,76 / 0,93 / 0,94 / 1,00 and the one line that was NOT an
 * echo scored 0,21. 0,6 sits in the middle of that gap — far above the false
 * one and clear of the lowest true one.
 */
export const ECHO_SIMILARITY = 0.6;

/**
 * How much of a `me` turn has to be inside the `them` speech AROUND it.
 *
 * 🚨 The second rule exists because Whisper segments the two tracks
 * independently and the echo lags by a second or two, so one sentence on the
 * microphone routinely straddles TWO segments on the loopback. Compared line
 * against line, it then resembles neither of them: measured on a real
 * recording, "Tu tiens réellement à m'aider ?" scored 0,21 against its nearest
 * single neighbour and **1,00** against the neighbours joined.
 *
 * 🎭 MEASURED across the two recordings there are: on word trigrams the echoes
 * this rule catches score 0,90 to 1,00, and the one line it declines scores
 * 0,25 — its opening words exist on no segment of the other track at all, so
 * there is nothing to match them against. 0,85 sits in a very wide gap, and a
 * human quoting a few words back measures 0,08.
 *
 * ⚠️ NOT measurable with what exists today: every recording on this machine is
 * a film playing to an empty room, so **no line of genuine human speech has
 * ever been run through this**. The false-positive rate is unknown, which is
 * the other reason the switch only ever hides, and only when asked.
 */
export const ECHO_CONTAINMENT = 0.85;

/**
 * Below this many folded characters, nothing is marked.
 *
 * "Ouais." folds to five. Short utterances collide by chance, and both people
 * agreeing at once is an ordinary thing in a conversation.
 */
export const ECHO_MIN_CHARS = 12;

/** Character bigrams of the folded text, for a similarity robust to Whisper
 *  hearing "souvienne" where the other track heard "souviens". */
function bigrams(s: string): Set<string> {
  const f = fold(s).replace(/[^a-z0-9]+/g, '');
  const out = new Set<string>();
  for (let i = 0; i + 1 < f.length; i++) out.add(f.slice(i, i + 2));
  return out;
}

/** Sørensen–Dice on those bigrams: 1 is identical, 0 shares nothing. */
export function similarity(a: string, b: string): number {
  const A = bigrams(a);
  const B = bigrams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let shared = 0;
  for (const g of A) if (B.has(g)) shared++;
  return (2 * shared) / (A.size + B.size);
}

/** Runs of three consecutive WORDS, folded. Fewer than three words: none. */
function trigrams(s: string): Set<string> {
  const w = fold(s).split(/[^a-z0-9]+/).filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
  return out;
}

/**
 * How much of `a` is inside `b`, ignoring how much longer `b` is.
 *
 * Dice punishes a length difference, which is exactly wrong here: a short
 * sentence on the microphone sits INSIDE a long stretch of loopback speech,
 * and the two are the same words.
 *
 * 🚨 On WORD trigrams, not character bigrams, and that is the whole difficulty
 * of this function. Character bigrams SATURATE: French only has so many of
 * them, so any long enough stretch of speech contains nearly all of any
 * sentence's. Measured — the same line scored 0,72 against the neighbouring
 * segments and 0,94 against the whole track, which means the threshold would
 * have quietly loosened as a conversation got longer, and a one-hour meeting
 * would mark honest speech that a one-minute test never would.
 *
 * Word trigrams do not saturate: measured on both real recordings, every line
 * scores IDENTICALLY against the window and against the entire other track.
 * And a human quoting a few words back — the false positive that matters —
 * drops from 0,94 to 0,08.
 */
export function containment(a: string, b: string): number {
  const A = trigrams(a);
  const B = trigrams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let shared = 0;
  for (const g of A) if (B.has(g)) shared++;
  return shared / A.size;
}

/**
 * Indices of the turns that look like the speakers coming back into the mic.
 *
 * Returns a Set so the view can style them without the list being reordered or
 * shortened — the thread stays exactly what was measured.
 */
export function findEchoes(
  turns: TranscriptTurn[],
  opts: {
    windowMs?: number; threshold?: number; minChars?: number; containmentThreshold?: number;
  } = {},
): Set<number> {
  const windowMs = opts.windowMs ?? ECHO_WINDOW_MS;
  const threshold = opts.threshold ?? ECHO_SIMILARITY;
  const contained = opts.containmentThreshold ?? ECHO_CONTAINMENT;
  const minChars = opts.minChars ?? ECHO_MIN_CHARS;
  const echoes = new Set<number>();
  // Their turns, once — the candidates every `me` turn is compared against.
  const theirs = turns.filter(t => t.track === 'them');
  if (theirs.length === 0) return echoes;

  turns.forEach((turn, i) => {
    if (turn.track !== 'me') return;
    if (fold(turn.text).replace(/[^a-z0-9]+/g, '').length < minChars) return;

    // Rule 1: this turn IS one of theirs, give or take how Whisper heard it.
    for (const other of theirs) {
      if (Math.abs(other.startMs - turn.startMs) > windowMs) continue;
      if (similarity(turn.text, other.text) >= threshold) { echoes.add(i); return; }
    }

    // Rule 2: this turn is inside what they were saying AROUND it. The two
    // tracks are segmented independently, so one sentence on the mic commonly
    // straddles two segments on the loopback and matches neither alone.
    const around = theirs
      .filter(o => o.endMs > turn.startMs - windowMs && o.startMs < turn.endMs + windowMs)
      .map(o => o.text)
      .join(' ');
    if (around && containment(turn.text, around) >= contained) echoes.add(i);
  });
  return echoes;
}
