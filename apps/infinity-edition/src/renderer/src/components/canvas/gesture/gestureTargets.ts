// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureTargets — whether the fullscreen neural map owns the gestures
 * (doc 106 §29.5), for the cheat-sheet's line about it.
 *
 * The moves themselves no longer travel through here: the map is a gesture
 * client like any app (gestureClients.ts, doc 106 §32.6).
 *
 * @module components/canvas/gesture/gestureTargets
 */
import { getFullscreenWidgetId } from '../canvasPan';

/** The neural map's widget id (CanvasWidgets.tsx, dockConfig.ts). */
export const NEURAL_WIDGET_ID = 'neural';

/**
 * Read on every call, never cached: a window going fullscreen mid-gesture
 * must take the rest of that gesture.
 */
export function gestureCameraTarget(): 'neural' | 'canvas' {
  return getFullscreenWidgetId() === NEURAL_WIDGET_ID ? 'neural' : 'canvas';
}
