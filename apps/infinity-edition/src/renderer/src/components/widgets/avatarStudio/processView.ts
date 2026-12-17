// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * processView — where turning a picture into a face stands, with what each real
 * step has produced so far (doc 181 §6), for the Avatar Studio's stage to draw.
 * Types only.
 *
 * @module widgets/avatarStudio/processView
 */
import type { PortraitSpec } from '@mnemosyne_os/avatar/portraitFigure';

export interface ProcessView {
  /** Drawing a portrait (an image model), cutting the subject out, reading the face, done. */
  step: 'generating' | 'cutting' | 'reading' | 'formed';
  /** performance.now() when this read began. */
  startedAt: number;
  /** The picture, as a data URL. */
  photo?: string;
  /** The subject cut out (transparency around it), as a data URL; absent when Theia could not. */
  matte?: string;
  /** The face's points on the picture, in its pixels, and when they arrived. */
  points?: { list: ReadonlyArray<readonly [number, number]>; width: number; height: number; at: number };
  /** Each pixel of the aligned frame classified (0 background, 1 skin, 2 hair), with the frame's own pixels. */
  classified?: { px: Uint8Array; rgba: Uint8ClampedArray; width: number; height: number; at: number };
  /** The face read, before it is kept. */
  spec?: PortraitSpec;
}
