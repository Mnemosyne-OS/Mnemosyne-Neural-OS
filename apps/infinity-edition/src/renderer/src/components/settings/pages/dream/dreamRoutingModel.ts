// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dreamRoutingModel.ts — the pure half of Settings › Dream › Models.
 *
 * The dream's three background tasks each route through `task-routing.json`
 * (main/models/taskRouting.ts): a tier (`auto` / `local` / `cloud`) and an
 * optional pin per leg (an installed GGUF, a model of the configured cloud
 * provider). The page shows ONE select per task; this file turns an entry into
 * that select's value and back, and reads main's resolution label.
 *
 * A pin of the other leg survives a choice: picking a cloud model keeps the
 * local pin the Dream widget may have set, so `auto` still finds it.
 *
 * @module settings/pages/dream/dreamRoutingModel
 */

/** What the person chose for a task: the app decides, or one leg. */
export type RoutePref = 'auto' | 'local' | 'cloud';

/** One task's entry in task-routing.json: the tier, and a pin per leg (unset = that leg's default). */
export interface RouteEntry {
  route: RoutePref;
  localModelId?: string;
  cloudModelId?: string;
}

/** The dream's tasks, in the order the page lists them. */
export const DREAM_TASK_IDS = ['spine.sort', 'dream.consolidate', 'dream.interpret'] as const;
/** One of the dream's three tasks. */
export type DreamTaskId = (typeof DREAM_TASK_IDS)[number];

/** The select's value: `auto`, `local:` (the active model), `local:<id>`, `cloud:` (the provider's default), `cloud:<id>`. */
export function choiceOf(entry: RouteEntry | undefined): string {
  if (!entry || entry.route === 'auto') return 'auto';
  if (entry.route === 'local') return `local:${entry.localModelId ?? ''}`;
  return `cloud:${entry.cloudModelId ?? ''}`;
}

/**
 * The entry a select value stores. The chosen leg's pin is set (or cleared for
 * the default), the other leg's pin is kept from `prev`.
 */
export function entryOf(choice: string, prev?: RouteEntry): RouteEntry {
  const keep: RouteEntry = { route: 'auto' };
  if (prev?.localModelId) keep.localModelId = prev.localModelId;
  if (prev?.cloudModelId) keep.cloudModelId = prev.cloudModelId;
  if (choice.startsWith('local:')) {
    const id = choice.slice('local:'.length);
    const out: RouteEntry = { ...keep, route: 'local' };
    if (id) out.localModelId = id; else delete out.localModelId;
    return out;
  }
  if (choice.startsWith('cloud:')) {
    const id = choice.slice('cloud:'.length);
    const out: RouteEntry = { ...keep, route: 'cloud' };
    if (id) out.cloudModelId = id; else delete out.cloudModelId;
    return out;
  }
  return keep;
}

/**
 * What main says will run, from its trace label (`local:<id>`, `cloud:<id>`).
 * `local:unconfigured` and `cloud:default` carry no model name: `model` is null.
 * An unreadable label gives `leg: null`, never a guess.
 */
export function readResolved(label: string | undefined): { leg: 'local' | 'cloud' | null; model: string | null } {
  const m = /^(local|cloud):(.*)$/.exec(label ?? '');
  if (!m) return { leg: null, model: null };
  const leg = m[1] as 'local' | 'cloud';
  const model = (m[2] ?? '').trim();
  if (!model || model === 'unconfigured' || model === 'default') return { leg, model: null };
  return { leg, model };
}
