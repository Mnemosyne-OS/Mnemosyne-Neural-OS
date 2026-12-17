// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * aiFaceConfig — what a face is, as a setting (doc 180 §10): which portrait,
 * in which colours, how strongly it shows, which of its movements live. Pure:
 * no React. An avatar (doc 181) carries one; useAiFace reads the one worn now.
 *
 * @module theme/aiFaceConfig
 */
import { isCustomFaceId } from './useCustomFaces';
import { PORTRAIT_SHAPES } from '@mnemosyne_os/avatar/portraitIds';
import { isRobotId, type RobotId } from '@mnemosyne_os/avatar/robotRecipes';

/** The faces the app draws: the portraits of brainShapes, free for everyone. */
export const AI_FACE_IDS = ['none', ...PORTRAIT_SHAPES] as const;
/** A built-in face, a shipped robot drawn from its recipe (doc 181 §12), or one of one's own read from a photo (useCustomFaces). */
export type AiFaceId = (typeof AI_FACE_IDS)[number] | RobotId | `face-${string}`;

export interface AiFaceConfig {
  face: AiFaceId;
  /** The photo's own colours, or the theme's. */
  colors: 'photo' | 'theme';
  /** How strongly the face shows, 20..100 (the layer's opacity, in percent). */
  presence: number;
  /** Its own gestures: brow raises, smiles, squints, glances… (blinks always stay). */
  expressions: boolean;
  /** The eyes, then the head, follow the pointer. */
  gaze: boolean;
  /** The mouth moves with the assistant's voice. */
  voice: boolean;
  /** Electric arcs along its contours when something happens on the board. */
  arcs: boolean;
}

// Colours of the theme by default (Tony, 29/10): a photo's own colours on a
// first face were too strong a shock; « photo » stays one click away.
export const DEFAULT_AI_FACE: AiFaceConfig = { face: 'none', colors: 'theme', presence: 100, expressions: true, gaze: true, voice: true, arcs: true };

/** Where the face setting lived before avatars (doc 181 §1): read once, to make the first avatar. */
export const LS_AI_FACE = 'mnemo_ai_face';
/** Where the background kept its figure before the face moved to the profile (useBackground). */
const LS_BG_CONFIG = 'mnemo_background_config';

const isFace = (v: unknown): v is AiFaceId => isCustomFaceId(v) || isRobotId(v) || (typeof v === 'string' && (AI_FACE_IDS as readonly string[]).includes(v));

/** A stored config, field by field: an unreadable field falls back alone. */
export function coerceAiFace(raw: unknown): AiFaceConfig {
  const d = DEFAULT_AI_FACE;
  if (!raw || typeof raw !== 'object') return d;
  const p = raw as Record<string, unknown>;
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  return {
    face: isFace(p.face) ? p.face : d.face,
    colors: p.colors === 'theme' || p.colors === 'photo' ? p.colors : d.colors,
    presence: typeof p.presence === 'number' && Number.isFinite(p.presence) ? Math.min(100, Math.max(20, p.presence)) : d.presence,
    expressions: bool(p.expressions, d.expressions),
    gaze: bool(p.gaze, d.gaze),
    voice: bool(p.voice, d.voice),
    arcs: bool(p.arcs, d.arcs),
  };
}

/** The face picked as a background figure before it moved to the profile, if any. */
function backgroundFigure(): AiFaceId {
  try {
    const raw = localStorage.getItem(LS_BG_CONFIG);
    const shape = raw ? (JSON.parse(raw) as { brain?: { shape?: unknown } }).brain?.shape : undefined;
    return shape === 'woman' || shape === 'man' ? shape : 'none';
  } catch (err) {
    console.warn('[aiFaceConfig] could not read the old background figure:', err);
    return 'none';
  }
}

/** The face setting from before avatars, or a face picked as a background figure before that, or none. */
export function readLegacyAiFace(): AiFaceConfig {
  try {
    const raw = localStorage.getItem(LS_AI_FACE);
    if (raw) return coerceAiFace(JSON.parse(raw));
  } catch (err) {
    console.warn('[aiFaceConfig] could not read the face:', err);
  }
  return { ...DEFAULT_AI_FACE, face: backgroundFigure() };
}
