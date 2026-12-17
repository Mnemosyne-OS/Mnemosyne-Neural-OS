// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/widgets/dataWidget/dataWidgetRead.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { FieldInfo } from '../../../widgets/dataWidget/dataWidgetTemplates';
import type { DataWidgetModel } from './dataWidgetView';

export interface DataWidgetReadData {
  model: DataWidgetModel;
  /** The folder actually read (its real path). */
  dir: string;
  /** Record files beyond MAX_FILES that were NOT read, 0 when none. */
  filesNotRead: number;
  /** Files whose real path left the watched folder: never read, counted. */
  outside: number;
  /**
   * The folder's own sub-folders (the first few by name) and how many there are.
   * An empty ROOT whose records sit one level down must say so, not « empty »:
   * an agent only sees the roots (verification pass 05/10).
   */
  subfolders: string[];
  subfolderCount: number;
  /** Keys of the spec its view does not read: said under the widget, never silent. */
  ignoredKeys: string[];
  readAt: string;
}

export type DataWidgetReadResult =
  | { success: true; data: DataWidgetReadData }
  | { success: false; error: string; allowed?: string[] };

/** What the library needs to know about a folder before it guesses anything. */
export interface DataWidgetInspection {
  dir: string;
  subfolders: string[];
  fields: FieldInfo[];
  rows: number;
  skipped: number;
}

export type DataWidgetInspectResult =
  | { success: true; data: { roots: string[] } | DataWidgetInspection }
  | { success: false; error: string; allowed?: string[] };
