// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/captures/captureStore.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** The shapes a mark can take. Coordinates are in pixels of the ORIGINAL image. */
export type MarkKind = 'rect' | 'arrow' | 'pin' | 'text';

/** The Mnemosyne window a mark points at, when the capture shows the app. */
export interface MarkTarget {
  widgetId: string;
  widgetType: string;
}

export interface CaptureMark {
  /** The number drawn on the image (1-based, unique within a capture). */
  n: number;
  kind: MarkKind;
  /** rect: x,y,w,h. arrow: x,y = tail, x2,y2 = head. pin/text: x,y. */
  x: number;
  y: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  color: string;
  /** What the person wrote for this mark; '' when the mark speaks for itself. */
  comment: string;
  target?: MarkTarget;
}

/** The coding agent a capture is meant for. */
export interface CaptureAgent {
  /** The transcript session id (stable for the life of the agent session). */
  sessionId: string;
  /** Which harness wrote the transcript (claude-code, antigravity, cursor…). */
  harness: string;
  /** What the person sees in the picker (the session title or its folder). */
  label: string;
  /** The folder the agent works in, when known: an agent filters by it. */
  cwd?: string;
}

export type CaptureStatus = 'new' | 'seen' | 'done';

export interface CaptureRecord {
  id: string;
  folder: string;
  createdAt: number;
  updatedAt: number;
  title: string;
  /** A comment about the whole capture. */
  note: string;
  width: number;
  height: number;
  /** The region in physical screen pixels, and the display it was cut from. */
  region: { x: number; y: number; w: number; h: number; displayId: string; scaleFactor: number };
  marks: CaptureMark[];
  forAgent: CaptureAgent | null;
  status: CaptureStatus;
  /** Who read it, in order (an agent's `captures.get`, never the person). */
  seenBy: { by: string; at: number }[];
  /** Set when an agent or the person says it was dealt with. */
  done: { by: string; at: number; note: string } | null;
  /** True when the marked file exists (no marks = no second picture). */
  hasMarked: boolean;
}

export interface FolderSummary {
  slug: string;
  label: string;
  count: number;
  /** Captures nobody has opened yet. */
  fresh: number;
  lastAt: number | null;
}

export interface CapturePatch {
  title?: string;
  note?: string;
  /** Replaces the comments only: a mark's shape is fixed once it is drawn. */
  comments?: Record<number, string>;
  forAgent?: unknown;
  status?: CaptureStatus;
}
