// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * briefingStatus — what the morning briefing did today, for the My Day screen
 * (doc 282 lot 1).
 *
 * Until doc 282 the briefing put a card on the cockpit and wrote this line on
 * it (« Read aloud at 08:02 · Telegram: sent »). Tony, 2026-12-01: he sees the
 * card and does not want to click it. The card is gone; its status line lives
 * here, and the My Day screen shows it in its header.
 *
 * Memory only, like the card's live snapshot was: a status nobody wrote since
 * the boot is not today's news.
 *
 * @module widgets/agenda/briefingStatus
 */
import { useSyncExternalStore } from 'react';

export interface BriefingStatus {
  /** `YYYY-MM-DD`: the day the line is about. */
  day: string;
  /** What the voice and Telegram did, as one line. Empty = nothing to say yet. */
  line: string;
}

let current: BriefingStatus | null = null;
const listeners = new Set<() => void>();

/** Records the status of `day`'s briefing and tells the screen. */
export function setBriefingStatus(day: string, line: string): void {
  if (current && current.day === day && current.line === line) return;
  current = { day, line };
  for (const l of listeners) l();
}

/** The last status written, whatever its day. */
export function readBriefingStatus(): BriefingStatus | null {
  return current;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** The status line of `day`'s briefing, or null when none was written for that day. */
export function useBriefingStatus(day: string): string | null {
  const s = useSyncExternalStore(subscribe, readBriefingStatus, () => null);
  return s && s.day === day && s.line ? s.line : null;
}

/** Tests only. */
export function resetBriefingStatusForTests(): void {
  current = null;
  listeners.clear();
}
