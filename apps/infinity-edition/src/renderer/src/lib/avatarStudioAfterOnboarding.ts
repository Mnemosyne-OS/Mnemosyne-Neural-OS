// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * avatarStudioAfterOnboarding — « create your own face » asked during the
 * onboarding, kept until the board exists to open the Avatar Studio in.
 *
 * The studio is a board window, and the board is not mounted while the
 * onboarding runs: the ask is a flag the canvas takes once, on its first mount.
 *
 * @module lib/avatarStudioAfterOnboarding
 */

const KEY = 'mnemo:open_avatar_studio_after_onboarding';

/** Ask (or take back) the studio for the end of the onboarding. */
export function setAvatarStudioAfterOnboarding(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch (err) {
    console.warn('[avatarStudioAfterOnboarding] could not keep the ask:', err);
  }
}

/** True while the studio is asked for the end of the onboarding. */
export function isAvatarStudioAfterOnboarding(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch (err) {
    console.warn('[avatarStudioAfterOnboarding] ask unreadable:', err);
    return false;
  }
}

/** True once if the studio was asked; the ask is spent by reading it. */
export function takeAvatarStudioAfterOnboarding(): boolean {
  const asked = isAvatarStudioAfterOnboarding();
  if (asked) setAvatarStudioAfterOnboarding(false);
  return asked;
}
