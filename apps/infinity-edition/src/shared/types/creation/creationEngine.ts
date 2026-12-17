// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/creation/creationEngine.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { CreationRoutes } from './creationHouseDoor';
import type { CreationPlan } from './creationPlan';
import type { SectionCode } from './creationSections';

export type CreationRole = 'plan' | 'section' | 'escalate';

/** One try at a section: who wrote it, what came back, what the check said. */
export interface AttemptRecord {
  at: number;
  role: CreationRole;
  model: string;
  route: 'local' | 'cloud';
  ms: number;
  costUsd: number | null;
  code: SectionCode | null;
  /** How the answer was read (creationSections.readSectionReply), when it was not the plain way. */
  note: string | null;
  ok: boolean;
  reasons: string[];
}

export type SectionStatus = 'todo' | 'green' | 'red';

export interface SectionRecord {
  name: string;
  status: SectionStatus;
  /** The tries of the current contract. A retry reads the last one. */
  attempts: AttemptRecord[];
  green: SectionCode | null;
  /** The tries of earlier contracts, moved here when a phase changed the section. */
  history: AttemptRecord[];
}

export type CreationStatus = 'planned' | 'building' | 'blocked' | 'done' | 'stopped' | 'failed';

export interface PlanAttemptRecord {
  at: number; model: string; route: 'local' | 'cloud'; ms: number; costUsd: number | null; ok: boolean; problems: string[];
  /** What code mended in the plan without asking again (creationPlan.checkPlan). */
  notes: string[];
  /** The first plan, or a phase's operations. */
  kind: 'plan' | 'phase';
}

/** A phase: the person's sentence and what it changed. */
export interface PhaseRecord { sentence: string; at: number; rewrite: string[]; removed: string[] }

export interface CreationRecord {
  version: 1;
  slug: string;
  request: string;
  createdAt: number;
  updatedAt: number;
  plan: CreationPlan;
  /** The models the creation uses and why (creationService.modelsFor). Absent in a record written by the engine alone. */
  models?: { routes: CreationRoutes; why: Record<CreationRole, string> };
  planAttempts: PlanAttemptRecord[];
  phases: PhaseRecord[];
  sections: Record<string, SectionRecord>;
  status: CreationStatus;
  /** Why the creation stopped short: the section that blocks (null = the whole page) and the check's reasons. */
  blocked: { section: string | null; reasons: string[] } | null;
  /** The folder of the finished app, once the whole page is green. */
  appDir: string | null;
  /** Full-page checks run, and their reasons when red. */
  pageChecks: { at: number; ok: boolean; reasons: string[] }[];
  /** Every cloud call the creation made, answer or not (creationSpend). Absent before 2026-12-03. */
  cloudSpend?: { usd: number; calls: number; unknown: number };
  /** The cap of each of its jobs, in dollars, as the screen set it at the start (creationSpend). */
  spendCapUsd?: number;
}
