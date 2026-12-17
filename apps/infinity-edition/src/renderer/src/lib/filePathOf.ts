// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * filePathOf — the absolute path of a dropped or picked File, or null.
 *
 * Electron 32 removed `File.path`; the supported read is
 * `webUtils.getPathForFile`, which only the preload can call
 * (`window.mnemo.dialog.pathForFile`). Until the move to a newer Electron
 * lands, the legacy property is still read as a fallback, so this works on
 * both sides of the upgrade.
 *
 * 🎭 null is "no path", never an empty string: a File built in memory, or one
 * dragged from a web page, has none, and the caller must say so rather than
 * act on "".
 */
export function filePathOf(file: File): string | null {
  try {
    const viaBridge = window.mnemo?.dialog?.pathForFile?.(file);
    if (typeof viaBridge === 'string' && viaBridge.length > 0) return viaBridge;
  } catch (err) {
    // The bridge throws on a non-File (structured clone); fall back below.
    console.warn('[filePathOf] pathForFile failed:', err);
  }
  const legacy = (file as File & { path?: unknown }).path;
  return typeof legacy === 'string' && legacy.length > 0 ? legacy : null;
}
