// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * betaJourney — the 5 "aha" milestones a beta tester crosses, computed from
 * read-only state the app already exposes (no new IPC, no hot-path writes).
 *
 * The sponsored $8 credit is already granted with the beta license (see
 * main/license/betaLicenseSeed), so this journey is a REVEAL / engagement layer,
 * never a spend gate: completing the steps celebrates and guides, it does not
 * unlock money. That is exactly why local, spoofable signals are safe here — the
 * ceiling is server-capped per license regardless of what this computes.
 *
 * Each milestone carries its DESTINATION: the surface where the step is actually
 * performed. A checklist that only reports state leaves the tester holding a list
 * of things to find; carrying the target turns every unfinished line into a door.
 *
 * @module components/beta/betaJourney
 */

export type BetaMilestoneId = 'model' | 'vault' | 'notes' | 'cartridge' | 'query';

/** Ordered — this is the intended aha-path. */
export const BETA_MILESTONE_ORDER: readonly BetaMilestoneId[] = [
  'model', 'vault', 'notes', 'cartridge', 'query',
] as const;

/** Where a milestone is actually performed — resolved by the shell into a nav action. */
export type QuestTarget =
  | { kind: 'settings'; page: 'api' | 'vaults'; tab?: string }
  | { kind: 'widget'; widgetId: 'vault' | 'mnemohub' }
  | { kind: 'chat' };

/** One destination per milestone: the surface where the step gets done. */
export const BETA_MILESTONE_TARGETS: Readonly<Record<BetaMilestoneId, QuestTarget>> = {
  model:     { kind: 'settings', page: 'api', tab: 'model' },   // Settings › Intelligence › Model
  vault:     { kind: 'widget', widgetId: 'vault' },     // vault widget hosts CreateVaultMini
  notes:     { kind: 'widget', widgetId: 'vault' },     // …and DocWatch / ingestion
  cartridge: { kind: 'widget', widgetId: 'mnemohub' },
  query:     { kind: 'chat' },
} as const;

/** Read-only signals gathered from existing bridges by the HUD. */
export interface BetaJourneyInputs {
  /** Model config picked the sponsored 'mnemo' rail (provider === 'mnemo'). */
  sponsoredModelChosen: boolean;
  /** A workspace/vault exists (vault:hasWorkspace). */
  hasWorkspace: boolean;
  /** Total chronicles ingested across vaults (vault:memoryStats). */
  memoryCount: number;
  /**
   * Cartridges the person has OPENED at least once (launchApp's launch counts).
   * Not the installed count: the step reads « open a cartridge », and a dev
   * build counts every cartridge of the repo's `apps/` as installed, so a fresh
   * profile showed the step ticked before anything was opened.
   */
  openedCartridges: number;
  /** Saved conversations (conversation:list length). */
  conversationCount: number;
  /**
   * The human ticked "I have my own APIs, keep the free credits" (lib/creditPreference).
   * Without this, the first milestone is only satisfiable by picking the sponsored
   * rail — so a BYOK tester stays stuck at 4/5 forever and the quest never retires.
   */
  byokDeclared?: boolean;
  /** A usable own route is configured: a saved cloud key or a Vertex service account. */
  ownModelConfigured?: boolean;
}

export interface BetaMilestone {
  id: BetaMilestoneId;
  done: boolean;
  target: QuestTarget;
}

export interface BetaJourney {
  milestones: BetaMilestone[];
  completedCount: number;
  total: number;
  allComplete: boolean;
  /** First unfinished milestone in path order — the one step to push. Null at 5/5. */
  next: BetaMilestone | null;
}

/**
 * Cartridge windows a saved layout holds, on the board and on every desktop.
 * A cartridge window on the board was opened by the person once: the launch
 * counts are localStorage only, and when storage was wiped (doc 194) the step
 * « open a cartridge » stayed undone under cartridges open on screen (02/11).
 */
export function cartridgeWindowsInLayout(layout: unknown): number {
  const ids = new Set<string>();
  const scan = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const w of list) {
      const row = w as { id?: unknown; isPlugin?: unknown; pluginId?: unknown } | null;
      if (!row || typeof row !== 'object') continue;
      if (row.isPlugin === true && typeof row.pluginId === 'string') ids.add(row.pluginId);
    }
  };
  const l = layout as { widgets?: unknown; desktops?: unknown } | null;
  scan(l?.widgets);
  if (Array.isArray(l?.desktops)) for (const d of l.desktops) scan((d as { widgets?: unknown } | null)?.widgets);
  return ids.size;
}

/** Map each milestone id to its done-predicate over the gathered inputs. */
function isMilestoneDone(id: BetaMilestoneId, i: BetaJourneyInputs): boolean {
  switch (id) {
    // A declared BYOK tester satisfies this by wiring THEIR key — the milestone is
    // "intelligence is configured", not "took the sponsored rail". The declaration
    // alone is not enough: an empty key config leaves the app unable to think.
    case 'model':     return i.sponsoredModelChosen || (i.byokDeclared === true && i.ownModelConfigured === true);
    case 'vault':     return i.hasWorkspace;
    case 'notes':     return i.memoryCount > 0;
    case 'cartridge': return i.openedCartridges > 0;
    case 'query':     return i.conversationCount > 0;
  }
}

export function computeBetaJourney(inputs: BetaJourneyInputs): BetaJourney {
  const milestones = BETA_MILESTONE_ORDER.map((id) => ({
    id,
    done: isMilestoneDone(id, inputs),
    target: BETA_MILESTONE_TARGETS[id],
  }));
  const completedCount = milestones.filter((m) => m.done).length;
  return {
    milestones,
    completedCount,
    total: milestones.length,
    allComplete: completedCount === milestones.length,
    next: milestones.find((m) => !m.done) ?? null,
  };
}
