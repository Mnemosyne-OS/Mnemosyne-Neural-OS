// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * appVersion — the one place that turns `version:get` into a label.
 *
 * It exists because the same three broken lines were copy-pasted into both dev
 * widgets, and both displayed a hardcoded `v1.0.0-dev` forever:
 *
 *   const v = await window.mnemo.version.get();
 *   if (v && typeof v === 'object' && 'version' in v) { … }
 *
 * `version:get` returns a VersionInfo — `{ app, core, electron, node, chrome,
 * platform, arch }`. There is no `version` key, so the guard was ALWAYS false and
 * the state kept its placeholder. The `|| v.app` fallback written inside the
 * branch was unreachable, which is why it looked correct on review.
 *
 * The compiler could not catch it: `'x' in obj` is legal on any object type, and
 * the `as { version?: string; app: string }` cast silenced the rest. So the guard
 * against a repeat is not a type — it is having ONE implementation, tested.
 *
 * @module lib/appVersion
 */

/** Shown until the real version arrives — a placeholder, never a version number. */
export const APP_VERSION_PENDING = '…';

/** Shown when the main process cannot say — honest about not knowing. */
export const APP_VERSION_UNKNOWN = 'unknown';

/**
 * Formats runtime version info as a label. Pure, so the mapping is testable
 * without electron.
 */
export function formatAppVersion(info: { app?: string } | null | undefined): string {
  const app = info?.app?.trim();
  return app ? `v${app}` : APP_VERSION_UNKNOWN;
}

/**
 * Reads the running app version and formats it for display. Never throws — a dev
 * panel must not break because a diagnostic read failed.
 */
export async function fetchAppVersionLabel(): Promise<string> {
  try {
    const info = await window.mnemo.version.get();
    return formatAppVersion(info);
  } catch (err) {
    console.error('[appVersion] version:get failed:', err);
    return APP_VERSION_UNKNOWN;
  }
}
