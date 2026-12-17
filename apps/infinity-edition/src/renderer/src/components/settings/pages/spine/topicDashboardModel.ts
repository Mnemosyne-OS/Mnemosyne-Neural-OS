// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * topicDashboardModel.ts — the pure half of the topic dashboard (doc 161 §15).
 *
 * A `.ts` of values and functions on purpose: a module exporting both a
 * component and values is the pair React Fast Refresh refuses.
 *
 * What it decides, so every surface reads the same answer:
 *   - the colour of a topic (a topic still wearing the taxonomy's default grey
 *     gets one derived from its id: 171 of 182 looked identical on 18/10);
 *   - which vault lines the dashboard lists, in which order, and what it folds;
 *   - which topics live in a vault (a note filed there, or a rule there) — the
 *     rest of the person's topics are folded behind a count;
 *   - the grouped decisions: a recurring tag or folder, then the geometry's
 *     strong proposals, grouped by topic.
 */
import { derivedColor } from '../../../canvas/ornaments/linkOrnamentModel';
import { SPINE_DEFAULT_COLOR } from '../../../../lib/spineColors';

/** The taxonomy's default colour (`addSubspine` without one), the renderer's spine default. */
export const TAXONOMY_DEFAULT_COLOR = SPINE_DEFAULT_COLOR;

/**
 * Mirror of the core's STRONG_PROPOSAL_MIN_EXAMPLES (spine-topic-studio.ts):
 * the renderer cannot import the core. A test pins the two equal.
 */
export const STRONG_MIN_EXAMPLES = 10;

/** Vault lines shown before the "other vaults" fold. */
export const VAULT_LINES_SHOWN = 5;

/** Grouped tag/folder decisions offered at once. */
export const SIGNAL_DECISIONS_SHOWN = 6;

/** A topic's colour: its own, unless it is still the default grey nobody chose. */
export function topicColor(t: { id: string; color: string }): string {
  return !t.color || t.color.toLowerCase() === TAXONOMY_DEFAULT_COLOR ? derivedColor(t.id) : t.color;
}

/** An app's sandbox (doc 58) is listed after the person's vaults. */
function rank(a: SpineTopicVaultLine, b: SpineTopicVaultLine): number {
  return Number(a.isApp) - Number(b.isApp) || b.unsorted - a.unsorted || b.notes - a.notes || a.name.localeCompare(b.name);
}

/**
 * The vault lines, in the dashboard's order: vaults that hold notes, the
 * person's before the apps', most to sort first. `shown` always includes the
 * selected vault, even when it falls in the fold, so the line the person
 * picked never disappears under "other vaults".
 */
export function dashboardLines(
  lines: readonly SpineTopicVaultLine[],
  selected: string,
  expanded: boolean,
): { shown: SpineTopicVaultLine[]; folded: number; empty: number } {
  const withNotes = lines.filter(l => l.notes > 0).sort(rank);
  const empty = lines.length - withNotes.length;
  if (expanded) return { shown: withNotes, folded: 0, empty };
  const head = withNotes.slice(0, VAULT_LINES_SHOWN);
  const pick = withNotes.find(l => l.vaultId === selected);
  const shown = pick && !head.includes(pick) ? [...head, pick] : head;
  return { shown, folded: withNotes.length - shown.length, empty };
}

/** A vault's share of sorted notes, 0–100, or null when it has no note (a bar of nothing is not 0 %). */
export function sortedShare(line: Pick<SpineTopicVaultLine, 'notes' | 'sorted'>): number | null {
  return line.notes > 0 ? Math.round((100 * line.sorted) / line.notes) : null;
}

/** A topic as one vault sees it. */
export interface TopicHere extends SpineTopicDTO { notes: number }

/**
 * The topics that live in a vault: at least one note filed there, or a rule
 * declared there. Topics are per user, so the rest (another vault's topics,
 * the model's leftovers) are folded behind a count instead of drawn.
 */
export function topicsHere(
  topics: readonly SpineTopicDTO[],
  examplesByTopic: Readonly<Record<string, number>>,
  rules: readonly SpineTopicRuleDTO[],
): { here: TopicHere[]; elsewhere: SpineTopicDTO[] } {
  const ruled = new Set(rules.map(r => r.spineId));
  const here: TopicHere[] = [];
  const elsewhere: SpineTopicDTO[] = [];
  for (const t of topics) {
    const notes = examplesByTopic[t.id] ?? 0;
    if (notes > 0 || ruled.has(t.id)) here.push({ ...t, notes });
    else elsewhere.push(t);
  }
  here.sort((a, b) => b.notes - a.notes || a.label.localeCompare(b.label));
  return { here, elsewhere };
}

/** A recurring tag or folder offered as one decision. */
export interface SignalDecision {
  key: string;
  kind: 'tag' | 'folder';
  value: string;
  files: number;
  /** The person's topic of that name, when one exists: the rule files under it, nothing is created. */
  topic: SpineTopicDTO | null;
}

/** The topic id a name folds to, the way `spine:topics:create` folds it (closely enough to find a match). */
function foldName(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

/**
 * Tags and folders that recur in the vault, turned into yes/no decisions.
 * Left out: one note (not a group), a signal a rule already covers, one the
 * person said no to.
 */
export function signalDecisions(
  signals: Pick<SpineTopicSignals, 'tags' | 'folders'>,
  rules: readonly SpineTopicRuleDTO[],
  topics: readonly SpineTopicDTO[],
  dismissed: ReadonlySet<string>,
): SignalDecision[] {
  const ruled = new Set(rules.map(r => `${r.kind}:${r.match.toLowerCase()}`));
  const byName = new Map<string, SpineTopicDTO>();
  for (const t of topics) { byName.set(t.id, t); byName.set(foldName(t.label), t); }
  const all: SignalDecision[] = [
    ...signals.tags.map(s => ({ kind: 'tag' as const, ...s })),
    ...signals.folders.map(s => ({ kind: 'folder' as const, ...s })),
  ].map(s => ({ key: `${s.kind}:${s.value.toLowerCase()}`, kind: s.kind, value: s.value, files: s.files, topic: byName.get(foldName(s.value)) ?? null }));
  return all
    .filter(d => d.files >= 2 && !ruled.has(d.key) && !dismissed.has(d.key))
    .sort((a, b) => b.files - a.files || a.value.localeCompare(b.value))
    .slice(0, SIGNAL_DECISIONS_SHOWN);
}

/**
 * Whether the geometry may say "strong" in this vault at all: it needs two
 * topics with the floor of examples each (a winner and a runner-up). Says the
 * two biggest counts either way, so the screen can tell the person how far.
 */
export function geometryReady(examplesByTopic: Readonly<Record<string, number>>): { ready: boolean; top: Array<{ id: string; n: number }> } {
  const top = Object.entries(examplesByTopic).map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n).slice(0, 2);
  return { ready: top.length === 2 && top.every(x => x.n >= STRONG_MIN_EXAMPLES), top };
}

/** Notes the geometry proposes for one topic, with a clear margin and enough examples. */
export interface GeometryGroup { topic: string; filePaths: string[] }

/** Strong proposals of a page of cards, grouped by topic, biggest group first. */
export function geometryGroups(cards: readonly SpineTopicCard[], dismissed: ReadonlySet<string> = new Set()): GeometryGroup[] {
  const by = new Map<string, string[]>();
  for (const c of cards) {
    if (c.declared || c.draft || c.proposal?.strength !== 'strong') continue;
    const list = by.get(c.proposal.topic) ?? [];
    list.push(c.filePath);
    by.set(c.proposal.topic, list);
  }
  return [...by.entries()]
    .filter(([topic]) => !dismissed.has(`geo:${topic}`))
    .map(([topic, filePaths]) => ({ topic, filePaths }))
    .sort((a, b) => b.filePaths.length - a.filePaths.length || a.topic.localeCompare(b.topic));
}

/** The topics a card's search field lists: matches of what is typed, the ones that live here first. */
export function pickerOptions(
  query: string,
  here: readonly SpineTopicDTO[],
  all: readonly SpineTopicDTO[],
  limit = 6,
): SpineTopicDTO[] {
  const q = query.trim().toLowerCase();
  const seen = new Set<string>();
  const out: SpineTopicDTO[] = [];
  for (const t of [...here, ...all]) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    if (q && !t.label.toLowerCase().includes(q) && !t.id.toLowerCase().includes(q)) continue;
    // With nothing typed, only the topics that live here: the field is the way to the others.
    if (!q && !here.some(h => h.id === t.id)) continue;
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

/** Where the person's "no" to a grouped decision is kept (a per-viewer convenience). */
const DISMISSED_KEY = (vaultId: string) => `mnemo:topicStudio:dismissed:${vaultId}`;

/** The decisions this vault's viewer said no to (tag/folder keys, `geo:<topic>`); empty when unreadable. */
export function readDismissed(vaultId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY(vaultId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch (err) {
    console.warn('[TopicStudio] dismissed decisions not readable:', err);
    return new Set();
  }
}

/** Keeps a "no" for next time; a failed write is said in the console, the screen keeps it for now. */
export function writeDismissed(vaultId: string, keys: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(DISMISSED_KEY(vaultId), JSON.stringify([...keys]));
  } catch (err) {
    console.warn('[TopicStudio] dismissed decisions not saved:', err);
  }
}

// ── Recurring tags and folders, per window ───────────────────────────────────

/** Reused this long: reading every note of a vault costs 3 to 8 s (7,7 s on Agent Memory). */
export const SIGNALS_TTL_MS = 5 * 60_000;

/**
 * What `signals` answered, per vault. The dashboard's vault section is
 * unmounted by every look at another tab or vault, and re-reading every note
 * each time was work repeated for nothing (doc 161 §15.6). Tags change only
 * when notes do, so a few minutes stale is a fair price.
 */
const signalsCache = new Map<string, { at: number; data: SpineTopicSignals }>();

/** The vault's signals when read less than SIGNALS_TTL_MS ago, else null. */
export function cachedSignals(vaultId: string, now: number = Date.now()): SpineTopicSignals | null {
  const kept = signalsCache.get(vaultId);
  return kept && now - kept.at < SIGNALS_TTL_MS ? kept.data : null;
}

/** Keeps what was just read for this vault. */
export function cacheSignals(vaultId: string, data: SpineTopicSignals, now: number = Date.now()): void {
  signalsCache.set(vaultId, { at: now, data });
}

/** Forgets every vault's signals (tests; a vault whose notes were just re-ingested). */
export function clearSignalsCache(): void {
  signalsCache.clear();
}
