// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeShipIcon — a ship of the arcade drawn as a small icon, nose up, in the
 * text colour of what holds it. Used by the panel and the insert-coin screen.
 */
import type { ShipId } from './arcadeGame';

/** Each ship's outline, nose to the right (the same as starPilot's shipPath). */
const SHIP_OUTLINE: Readonly<Record<ShipId, string>> = {
  dart: 'M9 0 L-6 6 L-3 0 L-6 -6 Z',
  hornet: 'M11 0 L-7 7 L-2 1.5 L-9 0 L-2 -1.5 L-7 -7 Z',
  saucer: 'M10 0 L4 -3 L4 3 Z M7 0 A7 7 0 1 1 -7 0 A7 7 0 1 1 7 0 Z',
};

/** A ship, drawn nose up, in the button's text colour. */
export function ShipIcon({ ship }: { ship: ShipId }) {
  return (
    <svg width={26} height={26} viewBox="-13 -13 26 26" aria-hidden="true" focusable="false">
      <path d={SHIP_OUTLINE[ship]} transform="rotate(-90)" fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
