// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * bridgeExplorerModel — filter, sort and group the dream bridges (doc 193 §2.4).
 *
 * Pure, so the arithmetic the header prints is the arithmetic a test holds:
 * `shown + hidden.dismissed + hidden.optedOut + hidden.nearCopy + hidden.filtered = total`, and
 * the groups' counts sum to `shown`. Each hidden bridge is counted under ONE
 * reason, the first that hides it, in that order.
 */

export type BridgeStatus = DreamBridgeStatus;
export type Resolution = DreamBridgeEntryView['resolution'];
export type SortKey = 'lastSeen' | 'firstSeen' | 'cosine' | 'dbs' | 'sightings';
export type GroupKey = 'none' | 'vaultPair' | 'spinePair' | 'day' | 'status';
export type Scope = 'all' | 'cross' | 'same';

export const STATUSES: readonly BridgeStatus[] = ['new', 'seen', 'kept', 'pinned', 'dismissed'];
export const RESOLUTIONS: readonly Resolution[] = ['resolved', 'inferred', 'unresolved'];
export const SORT_KEYS: readonly SortKey[] = ['lastSeen', 'firstSeen', 'cosine', 'dbs', 'sightings'];
export const GROUP_KEYS: readonly GroupKey[] = ['none', 'vaultPair', 'spinePair', 'day', 'status'];

export interface ExplorerView {
  /** Statuses shown. "dismissed" is off by default: hidden, still counted. */
  statuses: BridgeStatus[];
  resolutions: Resolution[];
  nearCopies: boolean;
  /** Bridges into a vault switched out of the dream (doc 193 §6): off by default, counted. */
  optedOut: boolean;
  scope: Scope;
  /** A vault label, or '' for all. */
  vault: string;
  /** A spine type, or '' for all. */
  spine: string;
  query: string;
  sort: SortKey;
  group: GroupKey;
}

export const DEFAULT_VIEW: ExplorerView = {
  statuses: ['new', 'seen', 'kept', 'pinned'],
  // Measured 2026-11-03 with the app's own eligibility rule: 1 981 of 4 069
  // pairs have a side no dream-eligible vault holds. Off by default, counted
  // on their tile, one click away (doc 193 §1.6).
  resolutions: ['resolved', 'inferred'],
  nearCopies: false,
  optedOut: false,
  scope: 'all',
  vault: '',
  spine: '',
  query: '',
  sort: 'lastSeen',
  group: 'none',
};

export interface BridgeGroup {
  key: string;
  /** Raw group value; the view translates it (status name, day, vault pair…). */
  label: string;
  entries: DreamBridgeEntryView[];
}

export interface ExplorerResult {
  total: number;
  shown: number;
  hidden: { dismissed: number; optedOut: number; nearCopy: number; filtered: number };
  groups: BridgeGroup[];
  /** Flat, in display order (pinned first, then the sort). */
  visible: DreamBridgeEntryView[];
}

/** Label of a side for grouping: its vault, or the "unknown vault" token. */
export const UNKNOWN = '?';
const vaultOf = (s: DreamBridgeSideView): string => s.vaultLabel ?? UNKNOWN;

/** Sorted, de-duplicated values a facet can take, from every bridge. */
export function facets(entries: readonly DreamBridgeEntryView[]): { vaults: string[]; spines: string[] } {
  const v = new Set<string>(), s = new Set<string>();
  for (const e of entries) {
    v.add(vaultOf(e.a)); v.add(vaultOf(e.b));
    if (e.a.spine) s.add(e.a.spine);
    if (e.b.spine) s.add(e.b.spine);
  }
  return { vaults: [...v].sort(), spines: [...s].sort() };
}

function matches(e: DreamBridgeEntryView, v: ExplorerView): boolean {
  if (!v.resolutions.includes(e.resolution)) return false;
  if (v.scope === 'cross' && !e.crossVault) return false;
  if (v.scope === 'same' && e.crossVault) return false;
  if (v.vault && vaultOf(e.a) !== v.vault && vaultOf(e.b) !== v.vault) return false;
  if (v.spine && e.a.spine !== v.spine && e.b.spine !== v.spine) return false;
  const q = v.query.trim().toLowerCase();
  if (q && !`${e.a.label} ${e.b.label} ${e.a.spine} ${e.b.spine} ${vaultOf(e.a)} ${vaultOf(e.b)}`.toLowerCase().includes(q)) return false;
  return true;
}

const SORTERS: Record<SortKey, (e: DreamBridgeEntryView) => number | string> = {
  lastSeen: (e) => e.lastSeen,
  firstSeen: (e) => e.firstSeen,
  cosine: (e) => e.cosine,
  dbs: (e) => e.maxDbs,
  sightings: (e) => e.sightings,
};

function compare(sort: SortKey) {
  const f = SORTERS[sort];
  return (x: DreamBridgeEntryView, y: DreamBridgeEntryView): number => {
    // Pinned bridges head every list, whatever the sort.
    const px = x.status === 'pinned' ? 0 : 1, py = y.status === 'pinned' ? 0 : 1;
    if (px !== py) return px - py;
    const a = f(x), b = f(y);
    if (a !== b) return a < b ? 1 : -1;               // descending
    return x.key < y.key ? -1 : x.key > y.key ? 1 : 0; // stable tie-break
  };
}

/**
 * The calendar day the person lives in, not UTC: the row prints its date in
 * local time, so a scan after midnight UTC grouped by UTC sat under the eve of
 * the date its own row showed (cold review, 2026-11-03).
 */
export function localDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const pair = (a: string, b: string): string => (a <= b ? `${a} ↔ ${b}` : `${b} ↔ ${a}`);

function groupValue(e: DreamBridgeEntryView, g: GroupKey): string {
  switch (g) {
    case 'vaultPair': return pair(vaultOf(e.a), vaultOf(e.b));
    case 'spinePair': return pair(e.a.spine || UNKNOWN, e.b.spine || UNKNOWN);
    case 'day': return localDay(e.lastSeen);
    case 'status': return e.status;
    case 'none':
    default: return '';
  }
}

export function applyView(entries: readonly DreamBridgeEntryView[], v: ExplorerView): ExplorerResult {
  const hidden = { dismissed: 0, optedOut: 0, nearCopy: 0, filtered: 0 };
  const visible: DreamBridgeEntryView[] = [];
  for (const e of entries) {
    if (!v.statuses.includes(e.status)) {
      if (e.status === 'dismissed') hidden.dismissed++; else hidden.filtered++;
      continue;
    }
    // A pinned or kept bridge is the human's decision: neither switch hides it again.
    const chosen = e.status === 'pinned' || e.status === 'kept';
    if (!v.optedOut && e.optedOut && !chosen) { hidden.optedOut++; continue; }
    if (!v.nearCopies && e.nearCopy && e.status !== 'pinned' && e.status !== 'kept') { hidden.nearCopy++; continue; }
    if (!matches(e, v)) { hidden.filtered++; continue; }
    visible.push(e);
  }
  visible.sort(compare(v.sort));

  const groups: BridgeGroup[] = [];
  if (v.group === 'none') {
    groups.push({ key: 'all', label: '', entries: visible });
  } else {
    const byKey = new Map<string, BridgeGroup>();
    for (const e of visible) {
      const k = groupValue(e, v.group);
      let g = byKey.get(k);
      if (!g) { g = { key: k, label: k, entries: [] }; byKey.set(k, g); groups.push(g); }
      g.entries.push(e);
    }
    if (v.group === 'status') groups.sort((x, y) => STATUSES.indexOf(x.key as BridgeStatus) - STATUSES.indexOf(y.key as BridgeStatus));
    else if (v.group === 'day') groups.sort((x, y) => (x.key < y.key ? 1 : -1));
    else groups.sort((x, y) => y.entries.length - x.entries.length || (x.key < y.key ? -1 : 1));
  }
  // The flat order follows the groups, so keyboard navigation walks what is drawn.
  const ordered = groups.flatMap((g) => g.entries);
  return { total: entries.length, shown: ordered.length, hidden, groups, visible: ordered };
}

/** Reads a stored view, keeping only the fields it recognises. */
export function restoreView(raw: unknown): ExplorerView {
  if (!raw || typeof raw !== 'object') return DEFAULT_VIEW;
  const r = raw as Partial<ExplorerView>;
  const pick = <T,>(xs: unknown, allowed: readonly T[], dflt: T[]): T[] =>
    Array.isArray(xs) ? xs.filter((x): x is T => allowed.includes(x as T)) : dflt;
  return {
    statuses: pick(r.statuses, STATUSES, DEFAULT_VIEW.statuses),
    resolutions: pick(r.resolutions, RESOLUTIONS, DEFAULT_VIEW.resolutions),
    nearCopies: typeof r.nearCopies === 'boolean' ? r.nearCopies : DEFAULT_VIEW.nearCopies,
    optedOut: typeof r.optedOut === 'boolean' ? r.optedOut : DEFAULT_VIEW.optedOut,
    scope: r.scope === 'cross' || r.scope === 'same' ? r.scope : 'all',
    vault: typeof r.vault === 'string' ? r.vault : '',
    spine: typeof r.spine === 'string' ? r.spine : '',
    query: '',
    sort: SORT_KEYS.includes(r.sort as SortKey) ? r.sort as SortKey : DEFAULT_VIEW.sort,
    group: GROUP_KEYS.includes(r.group as GroupKey) ? r.group as GroupKey : DEFAULT_VIEW.group,
  };
}

/** A date as the person reads it, in their language; the raw value if unreadable. */
export function formatDay(iso: string, lang: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(lang, { year: 'numeric', month: '2-digit', day: '2-digit' });
}
