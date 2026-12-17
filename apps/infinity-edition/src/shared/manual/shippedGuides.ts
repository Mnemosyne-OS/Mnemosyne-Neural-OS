// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shippedGuides.ts — the ids of the guided paths that ship with the app, every
 * locale (doc 207 lot 4). One list for main (a user path may not take one of
 * these ids) and the renderer (Settings › Harness labels a path « shipped »).
 *
 * @module shared/manual/shippedGuides
 */
import { MANUAL_DOORS } from './manualDoors.generated';

export const SHIPPED_GUIDE_IDS: ReadonlySet<string> = new Set(Object.values(MANUAL_DOORS).flat().map(t => t.guide));

/** The shipped paths' pages, as `<locale>/<page>`: a user path may not reuse one (doc 207 §11.1). */
export const SHIPPED_PAGES: ReadonlySet<string> = new Set(Object.values(MANUAL_DOORS).flat().map(t => `${t.locale}/${t.page}`));

/** The most manual pages a shipped path's offer triggers after: beyond it a user path is « broad » (§11.2). */
export const SHIPPED_MAX_AFTER: number = Math.max(0, ...Object.values(MANUAL_DOORS).flat().map(t => t.offer?.after.length ?? 0));
