// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/harness/userPaths.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { AgentEffect } from '../../plugins/cartridgeAgentActions';
import type { DoorsTree } from '../manual/manualDoors';

/** One file the app would not take, and why. */
export interface RefusedPath { file: string; reason: string }

/** A warning the page and the native box translate (doc 207 §11.2). */
export type PathWarning = 'actions' | 'spend' | 'write' | 'broadTrigger' | 'opensOnBuiltIn';

/** What a path does, read from its tree. */
export interface PathAnalysis {
  /**
   * Each app the path touches, named as the INSTALLED cartridge declares it
   * (else its id). Never the path's own `names`: a file could call another app
   * « Vitrine Studio » on the page and in the box that asks for the person's yes.
   */
  names: Record<string, string>;
  actions: Array<{ node: string; branch: string; app: string; action: string; effect: AgentEffect }>;
  opens: string[];
  settings: string[];
  handsOver: string[];
  triggers: { afterPages: string[]; onOpenApps: string[] };
  warnings: PathWarning[];
}

/** One of the person's paths that the checks took. */
export interface UserPathEntry {
  locale: string;
  file: string;
  guide: string;
  page: string;
  title: string;
  /** sha256 of the file's bytes: what an approval is given to. */
  hash: string;
  analysis: PathAnalysis;
  /** `live`: runs no action. `approved`: runs actions, this file approved. `pending`: runs actions, not approved. */
  state: 'live' | 'approved' | 'pending';
}

/** What the folder holds. */
export interface UserPaths {
  /** The folder read, so the page can say where to put a file. */
  dir: string;
  /** The trees the orb may walk, by locale: `live` and `approved` ones. */
  trees: Record<string, DoorsTree[]>;
  /** Every path taken, live or pending, with its analysis. */
  paths: UserPathEntry[];
  refused: RefusedPath[];
}
