// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useActiveDesktop — the board's desktops and the one shown, followed live
 * (activeDesktop). The Avatar Studio reads it in three places: the studio, its
 * catalogue and its Desktops panel.
 *
 * @module lib/useActiveDesktop
 */
import { useEffect, useState } from 'react';
import { getActiveDesktop, onActiveDesktopChange, type ActiveDesktop } from './activeDesktop';

/** The desktops as the board last published them; null until it has. */
export function useActiveDesktop(): ActiveDesktop | null {
  const [board, setBoard] = useState<ActiveDesktop | null>(getActiveDesktop);
  useEffect(() => onActiveDesktopChange(() => setBoard(getActiveDesktop())), []);
  return board;
}
