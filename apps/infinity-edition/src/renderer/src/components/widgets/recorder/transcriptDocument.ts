// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * transcriptDocument — a transcript written down as the file somebody keeps.
 *
 * 🚨 ONE chain for every written copy: the panel's « Export » button and the
 * file main writes into a vault when a batch is filed (doc 112 §13) both come
 * through here. Before, the panel assembled turns, echo marks and voices
 * itself; a second assembly in main would have been a second answer to "what
 * does this conversation look like written down", and the two would drift the
 * first time one learned something (the summary paid exactly that, §8.1).
 *
 * Pure, no React, no window, no ambient renderer type: main imports it.
 *
 * @module widgets/recorder/transcriptDocument
 */
import { toMarkdown, toTurns, type ThreadTurn, type TranscriptTurn, type VoiceLabels } from './transcriptModel';
import { findEchoes } from './echoLines';
import { ECHO_MARK } from './summaryPlan';

/**
 * The thread as the screen reads it: turns, each carrying its echo verdict.
 *
 * The verdict travels ON the turn, never as indices: a reader that slices the
 * thread (the summary) would otherwise put the mark on somebody else's line.
 */
export function threadOf(lines: readonly TranscriptTurn[]): ThreadTurn[] {
  const turns = toTurns(lines);
  const echoes = findEchoes(turns);
  return turns.map((turn, i) => (echoes.has(i) ? { ...turn, echo: true } : turn));
}

/** The thread as Markdown, attributed and echo-marked exactly as the export writes it. */
export function threadMarkdown(
  thread: readonly ThreadTurn[],
  labels: Record<TranscriptTurn['track'], string>,
  title: string,
  voices: VoiceLabels,
): string {
  return toMarkdown(thread, labels, title, { voices, echoLabel: ECHO_MARK });
}

/**
 * The five words a written transcript uses, read from the interface's own
 * strings — the same keys the panel prints, so the filed copy and the export
 * say « Audio » and « your enrolled voice » the same way.
 */
export function documentLabels(t: (key: string) => string): {
  me: string; them: string; solo: string; owner: string; other: string;
} {
  return {
    me: t('recorder.trackMe'),
    them: t('recorder.trackThem'),
    solo: t('recorder.trackSolo'),
    owner: t('summary.voiceOwner'),
    other: t('summary.voiceOther'),
  };
}

/** Lines straight from the file to the document, for a caller that has no thread yet. */
export function transcriptMarkdown(
  lines: readonly TranscriptTurn[],
  labels: Record<TranscriptTurn['track'], string>,
  title: string,
  voices: VoiceLabels,
): string {
  return threadMarkdown(threadOf(lines), labels, title, voices);
}
