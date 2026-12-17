// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * immersiveStageContext — what ImmersiveHandsStage knows, for the screen
 * inside it. Its own module so the stage file exports a component only
 * (React Fast Refresh refuses a .tsx that also exports a hook).
 *
 * @module components/canvas/gesture/immersiveStageContext
 */
import { createContext, useContext } from 'react';
import type { GestureEngineStatus } from './gestureEngineStatus';

/** What the stage knows, for the screen inside it. */
export interface ImmersiveStageState {
  engineStatus: GestureEngineStatus;
  /** A camera stream exists. */
  hasStream: boolean;
  /** The camera's aspect ratio, null until measured. */
  aspect: number | null;
  /** At least one hand is in the latest frame. */
  handsSeen: boolean;
}

/**
 * CSS variables re-set for the black stage, so the settings-styled tools
 * inside (meter, calibration) read light-on-dark whatever the app theme.
 */
export const STAGE_VARS = {
  '--text-primary': '#f4f4f8',
  '--text-secondary': 'rgba(255,255,255,0.72)',
  '--text-muted': 'rgba(255,255,255,0.5)',
  '--border-subtle': 'rgba(255,255,255,0.16)',
} as React.CSSProperties;

export const ImmersiveStageContext = createContext<ImmersiveStageState | null>(null);

/** The stage's state. Outside a stage: nothing known, never a guess. */
export function useImmersiveStage(): ImmersiveStageState {
  return useContext(ImmersiveStageContext) ?? {
    engineStatus: { kind: 'idle' }, hasStream: false, aspect: null, handsSeen: false,
  };
}
