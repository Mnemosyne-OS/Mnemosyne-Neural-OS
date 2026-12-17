// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * reviewPlatforms — the platforms a video can be assigned to (doc 244 §8):
 * Buffer's `service` ids, in the order the window shows them.
 *
 * Main keeps the same list (`REVIEW_PLATFORMS`, main/ipc/reviewHandlers.ts) and
 * a main test compares the two. This file imports nothing, so that test can
 * read it without the window's globals.
 *
 * @module widgets/review/reviewPlatforms
 */

export const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'linkedin', 'twitter', 'facebook', 'threads', 'bluesky'] as const;
export type Platform = (typeof PLATFORMS)[number];
