// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * phoneCaptureBridge — what a cartridge (Lab 3D) reaches of the phone
 * capture (doc 176 §11).
 *
 * The host holds the series server, the certificate and the working folder;
 * the cartridge holds the gesture: the button, the QR screen, the counter,
 * and the « where to send it » choice at Done. This file is the seam between
 * the two, called by the studio actions `phoneCapture.*`.
 *
 * Where a series goes (§6):
 *  - `deliver`: a vault picked from `destinations`, the vaults whose watched
 *    folder takes photos;
 *  - `deliverToNewVault`: a new vault watching its OWN folder (choosing a
 *    folder meant nothing here, Tony 24/10), created through the shared recipe
 *    (`createWatchedVault`, rollback included), then the series goes into it;
 *  - `deliverToFolder`: a folder the person picks, outside memory.
 * `deliverToFolder` opens a system dialog, so it carries no deadline: a person
 * reads it as long as they need.
 */
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { createWatchedVault } from '../../lib/createWatchedVault';

/** Moving up to 400 photos, maybe across drives: the default 15 s would cut a move main still finishes. */
const MOVE_TIMEOUT_MS = 60_000;

/** What a watched folder must take for a series to enter memory. */
const PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

/** A vault a series can go into. */
export interface PhotoDestination { workspaceId: string; name: string; protection: string | null }

function unwrap<T>(res: { success: boolean; data?: T; error?: string } | undefined, what: string): T {
  if (!res?.success) throw new Error(res?.error || `${what} failed`);
  return res.data as T;
}

/** Vaults a series can go into: real (not a sandbox), watching a folder that takes JPEG. */
export async function photoDestinations(): Promise<PhotoDestination[]> {
  const data = unwrap(await withIpcTimeout(window.mnemo.capture.destinations(), 'capture.destinations'), 'capture.destinations');
  return data.vaults
    .filter((v) => !v.sandbox && v.extensions.some((x) => x.toLowerCase() === '.jpg'))
    .map((v) => ({ workspaceId: v.workspaceId, name: v.name, protection: v.protection ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Ask the person for a folder; null when they closed the dialog. */
async function pickFolder(): Promise<string | null> {
  const folder = await window.mnemo.dialog.selectFolder();
  return typeof folder === 'string' && folder ? folder : null;
}

/** The series into a folder the person picks, outside memory; null when the dialog was closed. */
export async function deliverToFolder(seriesId: string): Promise<{ dir: string; photos: number } | null> {
  const folder = await pickFolder();
  if (!folder) return null;
  return unwrap(await withIpcTimeout(window.mnemo.phoneCapture.deliver({ seriesId, folder }), 'phoneCapture.deliver', MOVE_TIMEOUT_MS), 'phoneCapture.deliver');
}

/**
 * A new vault named `name`, watching its own folder, then the series into it.
 * Throws what the recipe throws (`EMPTY_SLUG`…) and `VAULT_NOT_READY` when the
 * vault was created but is not listed yet: it EXISTS, only the delivery is left.
 */
export async function deliverToNewVault(seriesId: string, name: string): Promise<{ dir: string; photos: number; workspaceId: string }> {
  const before = new Set((await photoDestinations()).map((d) => d.workspaceId));
  await createWatchedVault({
    name, caller: 'phoneCapture', watchOwnFolder: true,
    target: { path: '', extensions: PHOTO_EXTENSIONS, depth: 5, enabled: true, lastSyncAt: null },
  });
  // The new vault is the one that was not there and wears the name. Its
  // watcher starts a moment after creation, so the list is asked again.
  let mine: PhotoDestination | null = null;
  for (let tries = 0; tries < 5 && !mine; tries++) {
    mine = (await photoDestinations()).find((d) => !before.has(d.workspaceId) && d.name === name) ?? null;
    if (!mine) await new Promise((r) => setTimeout(r, 400));
  }
  if (!mine) throw new Error('VAULT_NOT_READY');
  const placed = unwrap(await withIpcTimeout(window.mnemo.phoneCapture.deliver({ seriesId, workspaceId: mine.workspaceId }), 'phoneCapture.deliver', MOVE_TIMEOUT_MS), 'phoneCapture.deliver');
  return { ...placed, workspaceId: mine.workspaceId };
}
