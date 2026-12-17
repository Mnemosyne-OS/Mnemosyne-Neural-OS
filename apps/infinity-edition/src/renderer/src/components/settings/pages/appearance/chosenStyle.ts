// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chosenStyle — how a chosen item looks on the Appearance, Profile and
 * Notifications pages: the app accent (style-cartouche §2). 2026-11-14,
 * chosen-state-invisible.
 *
 * WHY: these pages drew « chosen » six ways. A lit background tile differed
 * from an unlit one by 0.07 against 0.04 of white and a 0.12 against 0.06
 * border in the dark theme, so a lit tile looked unlit. Elsewhere a 1 px
 * border alone, a success green (tu / vous, the principal avatar), or a hover
 * grey. Every chosen item now wears the accent: its border, the accent-soft
 * fill, and a ✓ (ChosenMark).
 *
 * The house rule names a `.chosen` class in globals.css; the stylesheet is not
 * these pages' file, so the values live here, written once.
 *
 * Values only, no component ([[fast-refresh-mixed-exports]]).
 *
 * @module settings/pages/appearance/chosenStyle
 */
import type { CSSProperties } from 'react';

/** The border of a chosen item: the app accent, at 55 %. */
export const CHOSEN_BORDER = 'color-mix(in srgb, var(--accent) 55%, transparent)';

/** The fill of a chosen item. */
export const CHOSEN_FILL = 'var(--accent-soft)';

/** The ✓ pastille, in the corner of a chosen tile (the tile is `position: relative`). */
export const CHOSEN_CORNER_MARK: CSSProperties = {
  position: 'absolute', top: -8, right: -8, width: 18, height: 18, borderRadius: '50%',
  display: 'grid', placeItems: 'center', pointerEvents: 'none',
  background: 'var(--accent)', color: 'var(--text-on-accent)', fontSize: 11, fontWeight: 700, lineHeight: 1,
};

/**
 * The ✓ beside the label of a chosen chip or segment, where a corner mark
 * would cover a neighbour. No margin: the chip spaces its content with `gap`.
 */
export const CHOSEN_INLINE_MARK: CSSProperties = {
  color: 'var(--accent)', fontWeight: 700,
};
