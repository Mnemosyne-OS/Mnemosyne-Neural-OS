// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * modelCost — the two halves of « the cost said before, measured after » that
 * the screen dialog and the recap mail share (doc 154 lots 7-8).
 *
 *  - {@link readRoute}: the route this install answers on and whether it sees
 *    images, read from `model:getConfig` + `model:getStatus` (the verdict is
 *    the host's, never a copy of it).
 *  - {@link measuredSince}: what the calls made since an instant cost, from
 *    the app's own call journal (`measureCost`, never a guess, never a zero),
 *    and the entries, so a caller can tell whether an answer hit its ceiling.
 *
 * No React here: the hook is useModelRoute, the line is CostLine.
 *
 * @module model/modelCost
 */
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { lookRoute, type LookRouteInfo } from '../screen/screenLookModel';
import { measureCost, type CostEntry, type MeasuredCost } from '../widgets/recorder/summaryPlan';

/** The route and the vision verdict. Rejects when either read fails (the caller says « unreadable »). */
export async function readRoute(): Promise<LookRouteInfo> {
  const [cfg, status] = await Promise.all([
    withIpcTimeout(window.mnemo.model.getConfig() as Promise<unknown>, 'model.getConfig'),
    withIpcTimeout(window.mnemo.model.getStatus() as Promise<unknown>, 'model.getStatus'),
  ]);
  return lookRoute(cfg, status);
}

/**
 * The measured cost of the calls since `startedAt`. `'unread'` when the
 * journal could not be read (said as such, never as free).
 */
export async function measuredSince(startedAt: number, expectedCalls: number): Promise<{ cost: MeasuredCost | 'unread'; entries: CostEntry[] | null }> {
  try {
    const log = await withIpcTimeout(window.mnemo.model.getCallLog(200), 'model.getCallLog');
    const entries = log.success && log.data ? (log.data.entries as CostEntry[]) : null;
    return { cost: entries ? measureCost(entries, startedAt, expectedCalls) : 'unread', entries };
  } catch (err) {
    console.warn('[modelCost] call journal unreadable:', err instanceof Error ? err.message : err);
    return { cost: 'unread', entries: null };
  }
}

/** Whether a call since `since` reached `ceiling` output tokens, as the journal MEASURED it. */
export function reachedCeiling(entries: readonly CostEntry[] | null, since: number, ceiling: number): boolean {
  return !!entries?.some((e) => e.ts >= since && typeof e.tokensOut === 'number' && e.tokensOut >= ceiling);
}

/** The words of a route, for the line said before the click. */
export function routeText(route: LookRouteInfo, t: (key: string, params?: Record<string, string | number>) => string): string {
  return route.route === 'key' ? t('screenLook.route.key', { provider: route.provider ?? '' }) : t(`screenLook.route.${route.route}`);
}
