// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChosenMark — the ✓ a chosen item wears (style-cartouche §2; 2026-11-14,
 * chosen-state-invisible). In the corner of a tile, or before the label of a
 * chip or a segment, where a corner mark would cover the neighbour.
 *
 * aria-hidden: the item says it is chosen through aria-pressed or
 * aria-checked, and its name stays its label alone.
 *
 * Component only ([[fast-refresh-mixed-exports]]); the values are in chosenStyle.
 *
 * @module settings/pages/appearance/ChosenMark
 */
import { CHOSEN_CORNER_MARK, CHOSEN_INLINE_MARK } from './chosenStyle';

/**
 * The check mark a chosen item wears: in a tile's corner, or inline beside its label.
 * It is hidden from assistive technology: each caller states the choice with aria-pressed or aria-checked.
 */
export function ChosenMark({ inline = false }: { inline?: boolean }): JSX.Element {
  return (
    <span aria-hidden data-chosen-mark="" style={inline ? CHOSEN_INLINE_MARK : CHOSEN_CORNER_MARK}>✓</span>
  );
}
