// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cameraErrors — one classification, two callers.
 *
 * Extracted out of GestureSettings.tsx so the live tracker (gestureEngine.ts)
 * reports a camera failure the SAME way the Settings page's own preview test
 * already did, rather than re-deriving the doc-90 "three refusals, three
 * sentences" rule a second time and risking the two drifting apart.
 *
 * @module components/canvas/gesture/cameraErrors
 */

/**
 * What the browser refused with, as an i18n key.
 *
 * A ceiling that ran out is `errTimeout`: the camera never answered, which
 * is not a refusal.
 *
 * 🎭 `errOther` is its own answer and never becomes one of the named ones: a
 * failure this cannot classify must not be reported as "you have no camera".
 */
export function cameraErrorKey(err: unknown): string {
  // withDeadline's own rejection (gestureEngine's ceilings): the camera
  // never answered, which is none of the browser's named refusals.
  if (err instanceof Error && err.message.includes(' timed out after ')) return 'gestures.camera.errTimeout';
  const name = (err as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'gestures.camera.errDenied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'gestures.camera.errNotFound';
  if (name === 'NotReadableError' || name === 'AbortError') return 'gestures.camera.errBusy';
  return 'gestures.camera.errOther';
}
