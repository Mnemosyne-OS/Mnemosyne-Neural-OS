// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ipcTimeout.ts — the ONE renderer safety ceiling for IPC awaits (rule 9).
 *
 * The pattern was hand-rolled in four widgets and the copies had already
 * drifted once — the chat's image-collection reader shipped WITHOUT the
 * ceiling (review 2026-08-24). One helper, one number, no drift.
 */

export const IPC_TIMEOUT_MS = 15_000;

export function withIpcTimeout<T>(p: Promise<T>, label: string, ms: number = IPC_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const ceiling = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
  });
  // `Promise.race` drops the loser but never cancels it — a `p` that resolves
  // well inside the ceiling would otherwise leave this timer armed (and its
  // rejection Error alive) for up to `ms` at every call site that awaits this,
  // across the whole app (rule 9's shared ceiling).
  return Promise.race([p, ceiling]).finally(() => clearTimeout(timer));
}

/**
 * The same ceiling, rejecting with a bare CODE instead of a sentence: for the
 * callers whose screen maps the code to its own words (`IPC_TIMEOUT`,
 * `BRIDGE_TIMEOUT`). Five widgets carried a private copy of this function.
 */
export function withDeadlineCode<T>(p: Promise<T>, code: string, ms: number = IPC_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const ceiling = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(code)), ms);
  });
  return Promise.race([p, ceiling]).finally(() => clearTimeout(timer));
}

/** Read an image file as a data: URL, or null — bounded, never throws.
 *  (The viewer's readImage, promoted to the shared seam.) */
export async function readImageAsDataUrl(path: string): Promise<string | null> {
  try {
    const res = await withIpcTimeout(window.mnemo.dialog.readFile(path), 'dialog.readFile');
    return res?.success && typeof res.content === 'string' && res.content.startsWith('data:') ? res.content : null;
  } catch (err) {
    console.warn('[ipcTimeout] image read failed:', path, err);
    return null;
  }
}
