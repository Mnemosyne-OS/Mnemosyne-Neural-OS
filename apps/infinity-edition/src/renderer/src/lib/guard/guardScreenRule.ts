// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardScreenRule.ts — when the Sentinel screen shows (doc 152
 * §21.2, §21.6). Pure, and out of the component file so that file exports a
 * component only (Fast Refresh).
 *
 * @module lib/guard/guardScreenRule
 */

/**
 * Whether the screen shows, from what this window knows. 🚨 Locked, it shows
 * whatever the settings and the fold say, and even after a lost microphone
 * disarmed the ears (§21.6): only a verified unlock takes it down.
 */
export function screenShown(input: {
  phase: 'disarmed' | 'exit' | 'armed' | null;
  locked?: boolean;
  settings: { screen: boolean } | null;
  folded: boolean;
  previewUntil: number;
  now: number;
}): boolean {
  if (input.locked) return true;
  if (input.now < input.previewUntil) return true;
  if (!input.phase || input.phase === 'disarmed') return false;
  return input.settings?.screen === true && !input.folded;
}
