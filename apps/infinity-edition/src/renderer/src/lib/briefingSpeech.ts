// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * briefingSpeech — « read me the briefing », asked from the briefing card's
 * button (doc 154 lot 3).
 *
 * One event, heard by the canvas (DailyAssistantCanvas), which holds the
 * orb's voice and the briefing's text. A constant rather than a string typed
 * twice: a mistyped event name is a button that silently does nothing.
 *
 * @module lib/briefingSpeech
 */

/** Fired on `window` by the card's « Écouter »: `{ day: 'YYYY-MM-DD' }`. Heard by useMorningBriefing. */
export const BRIEFING_SPEAK_EVENT = 'mnemo:briefing-speak';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Ask the canvas to read the briefing of this day aloud. A malformed day sends nothing. */
export function requestBriefingSpeech(day: string): void {
  if (!DAY.test(day)) return;
  window.dispatchEvent(new CustomEvent(BRIEFING_SPEAK_EVENT, { detail: { day } }));
}

/** The day a BRIEFING_SPEAK_EVENT carries, or null. */
export function briefingDayFromEvent(e: Event): string | null {
  const d = (e as CustomEvent).detail as { day?: unknown } | null | undefined;
  return typeof d?.day === 'string' && DAY.test(d.day) ? d.day : null;
}
