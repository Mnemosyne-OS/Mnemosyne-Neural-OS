// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbNotebookModel — the pure part of the orb's notebook window (doc 207 §6):
 * which flags a filter shows, what each filter counts, what may be ticked for
 * sharing. No React, no IPC: the widget reads these.
 *
 * @module widgets/orbNotebook/orbNotebookModel
 */
import type { LiveTurn } from '../../../lib/orbReviewLive';

export interface NotebookEntryView {
  id: string;
  at: number;
  text: string;
  lang: string;
  router: string;
  d1: string;
  confidence: number;
  label?: { verdict: 'command' | 'no'; kind?: string; at: number };
  rewrite?: string;
  share?: { state: 'never'; at: number } | { state: 'shared'; at: number; pr: string };
}

/** The kinds a `command` can be (the router's own, without `chat`). */
export const COMMAND_KINDS = ['action', 'window', 'weather', 'task', 'hermes'] as const;

export const FILTERS = ['todo', 'command', 'no', 'shared', 'all'] as const;
export type NotebookFilter = typeof FILTERS[number];

/** Does this entry show under this filter? */
export function inFilter(e: NotebookEntryView, f: NotebookFilter): boolean {
  switch (f) {
    case 'todo': return !e.label;
    case 'command': return e.label?.verdict === 'command';
    case 'no': return e.label?.verdict === 'no';
    case 'shared': return e.share?.state === 'shared';
    case 'all': return true;
  }
}

export function filterCounts(entries: readonly NotebookEntryView[]): Record<NotebookFilter, number> {
  const out = { todo: 0, command: 0, no: 0, shared: 0, all: 0 } as Record<NotebookFilter, number>;
  for (const e of entries) for (const f of FILTERS) if (inFilter(e, f)) out[f] += 1;
  return out;
}

/** May the person tick it for sharing? Same rule as main's `shareable` (doc 207 §6.3 rule 6). */
export function canShare(e: NotebookEntryView): boolean {
  return e.label !== undefined && e.share === undefined;
}

/** The ticked ids that are still shareable, in list order. */
export function tickedIds(entries: readonly NotebookEntryView[], ticked: ReadonlySet<string>): string[] {
  return entries.filter((e) => ticked.has(e.id) && canShare(e)).map((e) => e.id);
}

/** A ratio as a whole percent, or null. */
export function percent(r: number | null): number | null {
  return r === null || !Number.isFinite(r) ? null : Math.round(r * 100);
}

// ── The live feed's words (doc 207 §11.8), used by OrbReviewFar ──
/** The translator the live helpers take (doc 207 §11.8). */
/**
 * On, but nothing to read with: the person had it on and the model pinned
 * since is not downloaded (d1-omni-600M → d1-2B, doc 207 §13.5). Every
 * sentence then answers « not installed »; the screens say so instead of
 * showing a plain « Download » or a green « on ». False while a download runs.
 */
export function needsDownload(st: { supported: boolean; ready: boolean; enabled: boolean; installing: { pct: number } | null } | null): boolean {
  return Boolean(st && st.supported && st.enabled && !st.ready && st.installing === null);
}

export type LiveT = (key: string, vars?: Record<string, string | number>) => string;
type T = LiveT;

const ORB_KINDS = ['action', 'window', 'weather', 'task', 'hermes', 'launch', 'routine', 'screen', 'ask'];

/** What the orb did with the sentence, in words. */
export function orbWords(turn: LiveTurn, t: T): string {
  if (turn.routed === 'ask' && turn.drive) return t('orbNotebook.live.orbKind.drive');
  return ORB_KINDS.includes(turn.routed) ? t(`orbNotebook.live.orbKind.${turn.routed}`) : turn.routed;
}

/** The model's side in one phrase; null when the orb acted and the model was not asked. */
export function reviewWords(turn: LiveTurn, t: T, thresholdPct: number): string | null {
  const r = turn.review;
  if (!r) return null;
  if (r.state === 'checking') return t('orbNotebook.live.checking');
  if (r.state === 'failed') return t('orbNotebook.live.failed', { error: r.error });
  if (r.state === 'skipped') {
    return r.reason === 'off' || r.reason === 'not-installed' ? t(`orbNotebook.live.skipped.${r.reason}`) : r.reason;
  }
  if (r.flagged) return t('orbNotebook.live.listed');
  if (r.kind === 'chat') return t('orbNotebook.live.conversation');
  return t('orbNotebook.live.belowThreshold', { pct: thresholdPct });
}
