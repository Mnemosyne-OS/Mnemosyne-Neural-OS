// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * watchDay — what the model passes found today (doc 282 §6): the verdicts by
 * group, the points to remember, their measured cost. Kept in memory for the
 * window, and written into today's frozen day by the screen, so a reopened
 * screen (or app) the same day shows them again without a new pass.
 *
 * @module widgets/agenda/myDay/watchDay
 */
import { useSyncExternalStore } from 'react';
import type { MeasuredCost } from '../../recorder/summaryPlan';
import type { FrozenDay } from '../../../../../../shared/myDay/myDayTypes';
import type { Verdict } from './judgeModel';
import type { RetainResult } from './judgeRun';
import type { CreditRefusal } from '../../../../lib/creditRefusal';

export interface WatchDayState {
  day: string;
  verdicts: ReadonlyMap<string, Verdict>;
  retain: RetainResult['points'] | null;
  withheld: number;
  judgeCost: MeasuredCost | 'unread' | null;
  retainCost: MeasuredCost | 'unread' | null;
  running: 'judge' | 'retain' | null;
  error: string | null;
  /**
   * The last pass was refused for want of Mnemosyne credit: which one (its
   * module draws the packs, the other does not) and why.
   */
  credit: { pass: 'judge' | 'retain'; reason: CreditRefusal } | null;
}

const empty = (day: string): WatchDayState => ({
  day, verdicts: new Map(), retain: null, withheld: 0, judgeCost: null, retainCost: null, running: null, error: null, credit: null,
});

let state: WatchDayState = empty('');
const listeners = new Set<() => void>();

export function patchWatchDay(day: string, patch: Partial<WatchDayState>): void {
  state = { ...(state.day === day ? state : empty(day)), ...patch, day };
  for (const l of listeners) l();
}

export function readWatchDay(): WatchDayState {
  return state;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Today's results; another day's are never shown as today's. */
export function useWatchDay(day: string): WatchDayState {
  const s = useSyncExternalStore(subscribe, () => state, () => state);
  return s.day === day ? s : empty(day);
}

/**
 * Restores the verdicts and the points from the day as it was written, when
 * nothing was computed in this window yet. The points' « → Pour toi » come
 * back as text: the memory is not asked again.
 */
export function seedFromFrozen(frozen: FrozenDay): void {
  if (state.day === frozen.day && (state.verdicts.size > 0 || state.retain)) return;
  const verdicts = new Map<string, Verdict>();
  let retain: RetainResult['points'] | null = null;
  for (const m of frozen.modules) {
    if (m.type === 'headlines') {
      for (const l of m.lines) {
        if (!l.key || !l.verdict) continue;
        if (l.verdict === 'touche' && l.topic && l.quote) verdicts.set(l.key, { kind: 'touche', topic: l.topic, quote: l.quote });
        else if (l.verdict === 'aucun') verdicts.set(l.key, { kind: 'aucun' });
        else verdicts.set(l.key, { kind: 'unverified', reason: 'EARLIER' });
      }
    }
    if (m.type === 'retain' && m.lines.length > 0) {
      retain = m.lines.map((l) => ({ text: l.text, keys: keysOf(l.key), forYou: l.note ? { vault: '', excerpt: l.note } : null }));
    }
  }
  if (verdicts.size === 0 && !retain) return;
  patchWatchDay(frozen.day, { verdicts, retain });
}

/** The keys of a point, written as JSON (a key may hold a space); an unreadable field gives none. */
function keysOf(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    // Written before the keys were JSON, or broken: the point stands without its sources.
    return [];
  }
}

export function resetWatchDayForTests(): void {
  state = empty('');
  listeners.clear();
}
