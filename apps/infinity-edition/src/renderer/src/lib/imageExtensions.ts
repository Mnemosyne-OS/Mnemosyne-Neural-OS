// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * imageExtensions.ts — the ONE renderer-side mirror of core's
 * THEIA_IMAGE_EXTENSIONS (review 2026-08-24: four hand-copies had already
 * drifted once — a .bmp ceramic vanished from its own folder view).
 *
 * Chat-attachment display formats (gif included, tiff excluded) are a
 * DIFFERENT concept and live in chat/attachmentUtils.ts on purpose.
 */

/** Extensions Theia ingests, dotless lowercase. */
export const THEIA_IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff'] as const;

/** The DocWatch-target form ('.png', …) — what vault:setDocWatch expects. */
export const THEIA_IMAGE_EXT_DOTTED: readonly string[] = THEIA_IMAGE_EXT.map(e => `.${e}`);

/** Membership checks on file names. */
export const THEIA_IMAGE_EXT_SET: ReadonlySet<string> = new Set(THEIA_IMAGE_EXT);
