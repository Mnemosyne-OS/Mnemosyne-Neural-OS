// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dropZoneStyle — the colours of a drop zone, outside the component file.
 *
 * A `.tsx` that exports a component AND values is the pair React Fast Refresh
 * refuses: every save of FileDropZone reloaded the gallery that imports these
 * two (conventions pass, 2026-09-25).
 */
/**
 * The accent a zone takes while something hovers it.
 *
 * Exported so the gallery's full-grid overlay tints itself with the same value
 * rather than repeating the literal — the drift that made three zones look
 * like three features started exactly there.
 */
export const DROP_ACCENT = 'var(--accent-violet, #7c4dff)';
export const DROP_TINT = `color-mix(in srgb, ${DROP_ACCENT} 10%, transparent)`;
