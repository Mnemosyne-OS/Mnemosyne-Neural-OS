// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * onboardingTour — « refaire l'onboarding » on an install that is already set up.
 *
 * The tour walks the same screens as the first run, over the board (the canvas
 * stays mounted under it, so nothing unsaved is lost), and it deletes nothing:
 *  - the screens that create or restore (the vault workspace, its protection,
 *    the enterprise handover, the backup restore) are not shown;
 *  - the end writes the names, the usages and the note sources only, merged
 *    into the profile, never the profile rebuilt from the wizard's defaults;
 *  - none of the first-launch effects run again (the « seen » notes, the far
 *    view introduction, the first-board clock).
 * What a screen does when the person acts on it (a voice downloaded, a key
 * typed) is that person's choice, made on that screen, as on the first run.
 *
 * @module lib/onboardingTour
 */

/** Raised to open the tour; App listens, in the primary shell window only. */
export const ONBOARDING_TOUR_EVENT = 'mnemo:onboarding-tour';

/** The versions whose « what's new » offers the tour (a release that changed the onboarding). */
export const TOUR_OFFERED_IN: ReadonlySet<string> = new Set(['2.0.0']);

/** Opens the tour (App listens for ONBOARDING_TOUR_EVENT). */
export function requestOnboardingTour(): void {
  window.dispatchEvent(new CustomEvent(ONBOARDING_TOUR_EVENT));
}

/**
 * The profile fields the tour may write back: top-level keys, so the main
 * process' shallow merge (`profile:save`) leaves every other key as it was.
 */
export const TOUR_WRITABLE_KEYS = ['userName', 'identity', 'obsidianUser', 'affineUser', 'notionUser', 'logseqUser', 'graphifyUser'] as const;

/** What the tour's end writes: only the writable keys the walk actually holds. */
export function tourPatch(profile: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of TOUR_WRITABLE_KEYS) {
    if (profile[key] !== undefined) out[key] = profile[key];
  }
  return out;
}

/**
 * The assistant's name typed on the tour's last screen, as a profile patch.
 * `ai` is ONE top-level key holding more than the name, and `profile:save`
 * merges shallowly: the patch carries the `ai` read from disk with only `name`
 * replaced, so nothing else under it is lost. Empty, or the name already saved
 * = nothing to write.
 */
export function tourAiPatch(aiName: unknown, saved: unknown): Record<string, unknown> {
  if (typeof aiName !== 'string' || !aiName.trim()) return {};
  const p = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const ai = (p.ai && typeof p.ai === 'object' ? p.ai : {}) as Record<string, unknown>;
  const name = aiName.trim();
  if (ai.name === name) return {};
  return { ai: { ...ai, name } };
}

/** The wizard's starting answers, read from the profile on disk. */
export function tourStart(saved: unknown): Record<string, unknown> {
  if (!saved || typeof saved !== 'object') return {};
  const p = saved as Record<string, unknown>;
  const ai = (p.ai && typeof p.ai === 'object' ? p.ai : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = tourPatch(p);
  if (typeof p.userName === 'string') out.userName = p.userName;
  if (typeof ai.name === 'string') out.aiName = ai.name;
  return out;
}
