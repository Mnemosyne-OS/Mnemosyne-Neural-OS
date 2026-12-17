// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FoldChevron — the one arrow every fold control of the rail draws.
 *
 * The desktop chips' switch and the system tools' toggle used to draw two
 * different things (a `»` in text, a `⋯` then a chevron from the icon pack).
 * Both now draw this: the same double chevron, the same size, on `currentColor`
 * so each button's own idle and hover colours apply. Which way it points is
 * decided by `railFoldDirection`, never here.
 *
 * It is chrome, not a destination, so it ignores the icon pack: a pack's tile or
 * glow belongs on what the rail opens, not on the hinge (same reason as
 * CHROME_KEYS in iconPacks).
 *
 * @module components/shell/nav/FoldChevron
 */
import { ChevronsRight } from 'lucide-react';
import { foldDirectionAngle, type FoldDirection } from './railFoldDirection';

/**
 * The double chevron drawn by the desktop chips' switch and the system tools' toggle,
 * turned to the direction it is given. It sets no colour of its own.
 */
export function FoldChevron({ dir, size = 16 }: { dir: FoldDirection; size?: number }) {
  // The turn itself (shell ease, 160 ms, none under reduced motion) lives in
  // globals.css `.rail-fold-chevron`: an inline transition cannot read the media query.
  return (
    <span
      className="rail-fold-chevron"
      data-fold-dir={dir}
      aria-hidden="true"
      style={{ transform: `rotate(${foldDirectionAngle(dir)}deg)` }}
    >
      <ChevronsRight size={size} strokeWidth={1.6} />
    </span>
  );
}
