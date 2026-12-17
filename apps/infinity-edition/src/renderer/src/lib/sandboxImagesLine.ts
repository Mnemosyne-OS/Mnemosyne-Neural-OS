// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The line a purge confirmation adds about the app's pictures (2026-10-17).
 *
 * A purge sends the sandbox's `images/` to the OS trash before destroying the
 * vault (main/vault/sandboxImages.ts), so the person is told how many pictures
 * go there and that they can take them back. Nothing to say when there are
 * none; an unreadable count (-1) is said as "the images", never as a number.
 *
 * @module lib/sandboxImagesLine
 */
export function sandboxImagesLine(t: (key: string) => string, images: number | undefined): string | null {
  if (images === undefined || images === 0) return null;
  if (images < 0) return t('hub.sandboxImages.toTrashUnknown');
  return t('hub.sandboxImages.toTrash').replace('{n}', String(images));
}

/**
 * The sentence for a purge the trash refused. Main refuses the whole purge
 * when the pictures cannot go to the trash, so the person must learn that
 * nothing was deleted, not only that "the purge failed". null for any other
 * error, which keeps its own wording.
 */
export function purgeRefusalText(t: (key: string) => string, error: string | undefined): string | null {
  return error === 'IMAGES_TRASH_FAILED' ? t('hub.sandboxImages.trashFailed') : null;
}
