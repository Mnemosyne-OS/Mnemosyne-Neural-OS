// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * summaryStore — the note, and the background somebody typed, kept between
 * two looks at the same recording.
 *
 * ## Why this file exists
 *
 * The note lived in the panel's state, so it existed for exactly as long as
 * the panel did. Pressing back to check a sentence in the transcript — the
 * first thing anybody does with a summary of a conversation they were in —
 * threw it away, and the only way to read it again was to pay for it again.
 * Field report: "le résumé disparaît".
 *
 * ⚖️ It is a DRAFT, not a document. Filing it in a vault is what makes it a
 * document, and that is a separate gesture on the same screen. This is only
 * what keeps the gesture reachable.
 *
 * 🚨 Keyed per recording. The background of one conversation reaching another
 * would put somebody's name in a note about a meeting they were not in, which
 * is the exact failure the context box was added to stop.
 *
 * 🎭 Every read tolerates rubbish and returns null. A record written by a
 * future version, a half-written value, a machine where storage throws: none
 * of them may take the panel down, and none of them may produce a note.
 *
 * @module widgets/recorder/summaryStore
 */

/** What one recording's draft holds. */
export interface SummaryDraft {
  /** Background typed by the person. Never anything the model produced. */
  context?: string;
  /** The last note, as Markdown. */
  note?: string;
  /** When that note was produced, epoch ms. */
  noteAt?: number;
}

const PREFIX = 'mnemo:recorder_summary:';

export function draftKey(sessionId: string): string {
  return `${PREFIX}${sessionId}`;
}

/**
 * Coerce whatever is in storage into a draft.
 *
 * Exported for its own sake: this is the part that has to survive a file
 * written by a version that knew other fields.
 */
export function parseDraft(raw: string | null): SummaryDraft | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // 🎭 Not a draft. Reported as "there is nothing here", which is true —
    // there is no version of this we could show somebody.
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const o = parsed as Record<string, unknown>;
  const draft: SummaryDraft = {};
  if (typeof o.context === 'string') draft.context = o.context;
  if (typeof o.note === 'string' && o.note.trim()) draft.note = o.note;
  // 🎭 A timestamp that is not a finite number is DROPPED, never defaulted to
  // now: a note dated by the moment it was read back claims to be fresh.
  if (typeof o.noteAt === 'number' && Number.isFinite(o.noteAt)) draft.noteAt = o.noteAt;
  return draft;
}

/** This recording's draft, or null — including on a machine where storage throws. */
export function readDraft(sessionId: string): SummaryDraft | null {
  try {
    return parseDraft(window.localStorage.getItem(draftKey(sessionId)));
  } catch {
    return null;
  }
}

/**
 * Merge a change into this recording's draft.
 *
 * 🚨 Read, then merge, then write. Writing the field on its own would drop the
 * others — and the two fields here are written by two different gestures at
 * two different moments, so "save the context" would have deleted the note
 * that had just been paid for.
 *
 * Returns whether storage accepted it. 🎭 A false is not silence: the panel
 * says the draft is not being kept, because the promise this module makes is
 * the one thing the person cannot check for themselves.
 */
export function saveDraft(sessionId: string, patch: SummaryDraft): boolean {
  try {
    const current = readDraft(sessionId) ?? {};
    window.localStorage.setItem(draftKey(sessionId), JSON.stringify({ ...current, ...patch }));
    return true;
  } catch {
    return false;
  }
}
