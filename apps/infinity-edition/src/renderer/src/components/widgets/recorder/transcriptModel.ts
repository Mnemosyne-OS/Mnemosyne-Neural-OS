// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * transcriptModel — how a transcript reads, with no React and no window.
 *
 * The file on disk holds one line per Whisper segment, which is two to eight
 * seconds of speech. Rendered straight, a ten-minute conversation is two
 * hundred stubs with a timecode on each and no visible turns: technically the
 * whole transcript, unreadable as a conversation. Grouping into TURNS happens
 * here, at display time — the file keeps the measured lines, the screen shows
 * the talk.
 *
 * Everything in this module is pure and returns null rather than a number
 * nobody measured.
 *
 * @module widgets/recorder/transcriptModel
 */

/**
 * Silence, in ms, that ends a turn even when the same person keeps talking.
 *
 * Whisper already cuts on breath, so a small value would split a sentence in
 * two; a large one would glue a question asked at 00:10 to an afterthought at
 * 00:55 and put one timecode on both. Three seconds is the pause a reader
 * would themselves have written a new paragraph for.
 */
export const TURN_GAP_MS = 3_000;

/**
 * How much text one turn may hold before the next line starts a new one.
 *
 * 🚨 The silence rule above is a CONVERSATION rule: what ends a turn there is
 * the other person starting. On a single track — an imported file, a monologue,
 * one side of a call — it never fires. MEASURED on a real 16-minute import:
 * **0 of 25 gaps reached 3 seconds** and the median gap was 0 ms, because
 * Whisper's segments touch. The whole transcript folded into ONE turn of
 * 11 203 characters, which is the exact failure this function exists to
 * prevent, arrived at from the other side.
 *
 * 🎭 In CHARACTERS, not seconds: a turn is a paragraph, and a paragraph is
 * measured in text. A duration cap gives paragraphs whose length swings with
 * how fast somebody talks — measured on the same file, a 45 s cap ranged up to
 * 626 characters against 498 for this one. 500 is about five lines.
 *
 * The cap is checked BEFORE a line is added, so a segment is never split: a
 * single segment longer than this stays whole rather than being cut mid-phrase.
 */
export const TURN_MAX_CHARS = 500;

/** Consecutive lines of one speaker, shown as one paragraph. */
export interface TranscriptTurn {
  /** `solo` is the single track of an imported file: one voice, nobody named. */
  track: 'me' | 'them' | 'solo';
  startMs: number;
  endMs: number;
  text: string;
  /**
   * Whether the enrolled voice said this.
   *
   * 🎭 Absent means NOT MEASURED, and that covers most recordings: nobody
   * enrolled, no fingerprint model, or an enrolment that is not calibrated.
   * It is never a quiet "somebody else" — that case says `other`.
   */
  speaker?: 'owner' | 'near' | 'other';
}

/**
 * Fold a thread of lines into turns.
 *
 * 🚨 Only lines that are ADJACENT in the thread are folded, so a turn can
 * never swallow something the other person said in the middle of it: the
 * thread is ordered by start time, and an interjection sits between the two
 * halves it interrupted. That is the whole reason both tracks were recorded
 * separately, and folding across it would throw it away.
 *
 * 🚨 And a fold never crosses a change of VOICE either. On one track — an
 * imported meeting, a recording of a room — the track says nothing about who
 * is speaking, and the fingerprint is the only thing that does. Folding the
 * owner's words into somebody else's would produce a paragraph that is
 * attributed to one of them and was said by both.
 */
export function toTurns(
  // A line on disk has exactly a turn's shape. Typed by THIS module rather than
  // the renderer's ambient `TranscriptLine`, so main can import it too: the
  // document filed into a vault is built by the same code as the export button.
  lines: readonly TranscriptTurn[],
  opts: { maxChars?: number } = {},
): TranscriptTurn[] {
  const maxChars = opts.maxChars ?? TURN_MAX_CHARS;
  const turns: TranscriptTurn[] = [];
  for (const line of lines) {
    const last = turns[turns.length - 1];
    const wouldOverflow = last ? last.text.length + 1 + line.text.length > maxChars : false;
    if (last && !wouldOverflow && last.track === line.track
      && last.speaker === line.speaker && line.startMs - last.endMs <= TURN_GAP_MS) {
      last.endMs = Math.max(last.endMs, line.endMs);
      last.text = `${last.text} ${line.text}`;
      continue;
    }
    turns.push({
      track: line.track,
      startMs: line.startMs,
      endMs: line.endMs,
      text: line.text,
      ...(line.speaker ? { speaker: line.speaker } : {}),
    });
  }
  return turns;
}

/** `h:mm:ss` when the recording ran past an hour, `m:ss` below it. */
export function timecode(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—';
  const total = Math.floor(ms / 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(total / 3600);
  return h > 0
    ? `${h}:${p(Math.floor(total / 60) % 60)}:${p(total % 60)}`
    : `${Math.floor(total / 60)}:${p(total % 60)}`;
}

/**
 * How far along a job is, 0..1, or null when it cannot be known.
 *
 * 🎭 Null for a recording whose length was never measured. A bar drawn for it
 * would be a very convincing way of showing a number nobody has — and the
 * interface has a clock for exactly that case, which is never wrong.
 */
export function jobFraction(job: { doneMs: number; totalMs: number | null } | null): number | null {
  if (!job || job.totalMs == null || job.totalMs <= 0) return null;
  const f = job.doneMs / job.totalMs;
  return f < 0 ? 0 : f > 1 ? 1 : f;
}

/** Work that must be finished, and time that must have passed, before an
 *  estimate is anything but noise: the first seconds also pay for the model
 *  load, so extrapolating from them predicts a wildly wrong total. */
const ETA_MIN_DONE_MS = 15_000;
const ETA_MIN_ELAPSED_MS = 8_000;

/**
 * Milliseconds left, from the rate measured so far — or null.
 *
 * Null is a first-class answer here, not a failure: a machine that has just
 * started, or one whose audio length is unknown, HAS no estimate, and the
 * interface says nothing rather than counting down to a time it invented.
 */
export function etaMs(
  job: { doneMs: number; totalMs: number | null; startedAt: string } | null,
  now: number,
): number | null {
  if (!job || job.totalMs == null || job.totalMs <= 0) return null;
  const started = new Date(job.startedAt).getTime();
  if (Number.isNaN(started)) return null;
  const elapsed = now - started;
  if (elapsed < ETA_MIN_ELAPSED_MS || job.doneMs < ETA_MIN_DONE_MS) return null;
  const remaining = job.totalMs - job.doneMs;
  if (remaining <= 0) return 0;
  return Math.round((elapsed / job.doneMs) * remaining);
}

/**
 * A rough time left; "—" for the null above.
 *
 * Minutes are rounded to the NEAREST, not down: floored, 95 seconds reads as
 * "1 min" and then sits at "0s" for the last thirty-five — a countdown that
 * stalls at the end is exactly what a stuck job looks like.
 */
export function formatEta(ms: number | null): string {
  if (ms == null) return '—';
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const m = Math.round(total / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** Lower-case, accents removed: the form a search compares. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Which turns match a search.
 *
 * Case- and accent-insensitive, because a transcript is full of words the
 * reader will type without their accents. An empty query matches everything —
 * a search box that empties itself must give the whole transcript back.
 */
export function matchTurns(turns: TranscriptTurn[], query: string): TranscriptTurn[] {
  const q = fold(query.trim());
  if (!q) return turns;
  return turns.filter(t => fold(t.text).includes(q));
}

/**
 * Fold, while keeping the way back to the original.
 *
 * 🪤 Folding CHANGES LENGTHS, so an index into the folded string is not an
 * index into the original: "café" typed with a combining accent is five code
 * units and folds to four, and every highlight after it would be drawn one
 * character to the left — visible only to people whose keyboard composes that
 * way, which is most of them on some platforms. The map is built per source
 * character, so a character that folds to nothing (a lone combining mark) or
 * to several is handled by construction rather than by an assumption.
 *
 * `map` has one entry per folded character plus a final entry holding the
 * original's length, so `map[i]` and `map[j]` bracket any folded range.
 */
export function foldWithMap(s: string): { folded: string; map: number[] } {
  let folded = '';
  const map: number[] = [];
  // Iterated by code POINT: a surrogate pair is one character, and slicing one
  // in half produces a lone surrogate in the interface.
  let at = 0;
  for (const ch of s) {
    const f = fold(ch);
    for (let k = 0; k < f.length; k++) map.push(at);
    folded += f;
    at += ch.length;
  }
  map.push(s.length);
  return { folded, map };
}

/**
 * Split a turn's text around every match, so the view can mark them.
 *
 * Returns alternating chunks with a `hit` flag rather than HTML: the renderer
 * never builds markup from transcript text, which is somebody's speech and
 * would otherwise be an injection surface for whatever they said.
 */
export function highlight(text: string, query: string): { text: string; hit: boolean }[] {
  const q = fold(query.trim());
  if (!q) return [{ text, hit: false }];
  const { folded, map } = foldWithMap(text);
  const out: { text: string; hit: boolean }[] = [];
  let cursor = 0; // in ORIGINAL indices
  let from = 0;   // in FOLDED indices
  for (;;) {
    const at = folded.indexOf(q, from);
    if (at < 0) break;
    const start = map[at] ?? text.length;
    const end = map[at + q.length] ?? text.length;
    if (start > cursor) out.push({ text: text.slice(cursor, start), hit: false });
    out.push({ text: text.slice(start, end), hit: true });
    cursor = end;
    from = at + q.length;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), hit: false });
  return out.length ? out : [{ text, hit: false }];
}

/**
 * A turn as the SCREEN knows it: the transcript's own fields, plus what the
 * display has since worked out about it.
 *
 * `echo` is `findEchoes`' verdict. It is not in the transcript and never will
 * be — it is read off the turns around it, and it can be disagreed with.
 */
export interface ThreadTurn extends TranscriptTurn {
  echo?: boolean;
}

/** Localised names for the two voiceprint verdicts worth writing down. */
export interface VoiceLabels {
  /** "your enrolled voice". */
  owner: string;
  /** "another voice" — a MEASURED verdict, not the absence of one. */
  other: string;
}

/**
 * Who a line is attributed to, in a document.
 *
 * The track label, plus the voice when one was actually MEASURED. 🎭 `near`
 * adds nothing: it means the score landed in the band below the floor, which
 * is neither verdict, and a document that printed it would be turning "we
 * could not tell" into an attribution.
 *
 * ⚠️ Every name here is a LABEL. Five people in a Meet call arrive on one
 * track, and nothing in this module may ever print five invented names.
 */
export function speakerOf(
  turn: ThreadTurn,
  labels: Record<TranscriptTurn['track'], string>,
  voices?: VoiceLabels,
): string {
  const base = labels[turn.track];
  if (!voices) return base;
  if (turn.speaker === 'owner') return `${base} (${voices.owner})`;
  if (turn.speaker === 'other') return `${base} (${voices.other})`;
  return base;
}

/**
 * The distinct speakers a thread holds, in the order they first speak.
 *
 * What it is FOR: a screen that is about to hand this conversation to a model
 * can say who the model will see. Everything on that screen is derived from
 * the recording; this is the line that says so.
 */
export function speakersOf(
  turns: readonly ThreadTurn[],
  labels: Record<TranscriptTurn['track'], string>,
  voices?: VoiceLabels,
): string[] {
  const seen = new Set<string>();
  for (const turn of turns) seen.add(speakerOf(turn, labels, voices));
  return [...seen];
}

/**
 * The thread as text, with every line attributed.
 *
 * 🚨 This is the ONLY renderer: the clipboard, the exported Markdown and the
 * text a model is asked to summarise all come through here. The first version
 * of the summary built its own lines and dropped the labels on the way —
 * which handed the model an undifferentiated stream of sentences and asked it
 * who said what. It answered with a name nobody had said. A second renderer
 * is a second answer to "what does this conversation look like written down",
 * and the two drift the first time one of them learns something.
 *
 * 🎭 The echo mark is passed in or absent. When absent nothing is written:
 * this function never invents a mark, and `findEchoes` marks, it never
 * deletes — a duplicated sentence stays in the document, labelled for what it
 * is.
 */
export function toModelText(
  turns: readonly ThreadTurn[],
  labels: Record<TranscriptTurn['track'], string>,
  opts: { voices?: VoiceLabels; echoLabel?: string } = {},
): string {
  return turns.map((turn) => {
    const who = speakerOf(turn, labels, opts.voices);
    const mark = turn.echo && opts.echoLabel ? ` [${opts.echoLabel}]` : '';
    return `[${timecode(turn.startMs)}] ${who}${mark}: ${turn.text}`;
  }).join('\n');
}

/**
 * The whole transcript as plain text, for the clipboard.
 *
 * Labels are passed in: "You"/"Them" is an interface string in seven
 * languages, and this file is the only place a transcript leaves the app as
 * text.
 */
export function toPlainText(
  turns: readonly ThreadTurn[],
  labels: Record<TranscriptTurn['track'], string>,
  opts: { voices?: VoiceLabels; echoLabel?: string } = {},
): string {
  return toModelText(turns, labels, opts);
}

/**
 * The same document, as Markdown, for a file somebody keeps.
 *
 * 🚨 Same attribution as `toModelText`: the voice when measured, the echo
 * mark when passed. It built its own lines until 2026-09-25 and dropped both,
 * so an echoed sentence was filed twice under two speakers — the made-up
 * attribution the echo mark exists to prevent (verifier pass, doc 112).
 */
export function toMarkdown(
  turns: readonly ThreadTurn[],
  labels: Record<TranscriptTurn['track'], string>,
  title: string,
  opts: { voices?: VoiceLabels; echoLabel?: string } = {},
): string {
  const body = turns.map((turn) => {
    const who = speakerOf(turn, labels, opts.voices);
    const mark = turn.echo && opts.echoLabel ? ` [${opts.echoLabel}]` : '';
    return `**${who}**${mark} \`${timecode(turn.startMs)}\`  \n${turn.text}`;
  });
  return [`# ${title}`, ...body].join('\n\n') + '\n';
}
