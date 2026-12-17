// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SentinelWindowApp — the light window main opens on a display that has no
 * board window while Sentinel watches (doc 152 §21.7). It draws the Sentinel
 * screen and nothing else: no title bar, no board, no singletons (main.tsx
 * routes `?sentinel=1` here before App ever mounts).
 *
 * The page under it stays night-dark while the screen loads (`.sn-window`,
 * sentinelScreen.css), so a display never flashes white between two states.
 *
 * @module components/canvas/guard/SentinelWindowApp
 */
import { useEffect } from 'react';
import SentinelScreen from './SentinelScreen';
import './sentinelScreen.css';

/** The whole page of a Sentinel window: the night ground and the Sentinel screen. */
export default function SentinelWindowApp() {
  useEffect(() => {
    document.documentElement.classList.add('sn-window');
    return () => { document.documentElement.classList.remove('sn-window'); };
  }, []);
  return <SentinelScreen />;
}
