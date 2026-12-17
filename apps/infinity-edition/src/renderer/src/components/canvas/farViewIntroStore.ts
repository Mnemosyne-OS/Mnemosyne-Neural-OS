// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * farViewIntroStore — « show the far view's introduction once » (doc 31 §14.14).
 *
 * Tony, 2026-10-16: « au premier démarrage débloque le canvas et affiche une
 * modale avec la souris qui explique la vue de loin ». The end of onboarding
 * queues it (a fresh install only: an update never runs onboarding), the board
 * shows it once, and « Compris » clears it. A store that cannot be read shows
 * nothing rather than showing it forever.
 *
 * @module components/canvas/farViewIntroStore
 */

const KEY = 'mnemo:far_view_intro_pending';

/** Sent when the introduction is queued, so a board already mounted shows it. */
export const FAR_VIEW_INTRO_EVENT = 'mnemo:far-view-intro';

/** Queue the introduction for the board. */
export function queueFarViewIntro(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch (err) {
    console.warn('[far-view-intro] could not queue the introduction, it will not show:', err);
    return;
  }
  window.dispatchEvent(new Event(FAR_VIEW_INTRO_EVENT));
}

/** Is the introduction waiting to be shown? An unreadable store says no. */
export function farViewIntroPending(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch (err) {
    console.warn('[far-view-intro] could not read whether the introduction is due:', err);
    return false;
  }
}

/**
 * Sent when the introduction is closed. The free licence offer waits for it
 * on a new profile, so the two never stack (licenseOfferModel).
 */
export const FAR_VIEW_INTRO_DONE_EVENT = 'mnemo:far-view-intro-done';

/** The introduction was seen: never again. */
export function doneFarViewIntro(): void {
  try {
    localStorage.removeItem(KEY);
  } catch (err) {
    console.warn('[far-view-intro] could not record the introduction as seen, it may show once more:', err);
  }
  // Sent even when the write failed: the introduction is off the screen now.
  window.dispatchEvent(new Event(FAR_VIEW_INTRO_DONE_EVENT));
}
