// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * spineColors.ts — the renderer's mirror of the spine taxonomy (name + color).
 *
 * Imported by the Neural Map, the RAG sources panel, the Spine Manager and the
 * Spine Studio. Colors are user-overridable via localStorage('mnemo:spine_colors').
 *
 * ⚠️ WHY A MIRROR AND NOT AN IMPORT. core-engine is not importable from the
 * renderer (same constraint as `theiaFormat.ts`), so `SPINE_TAXONOMY` below is a
 * hand-kept copy of `packages/core-engine/src/vault/spine-taxonomy.ts`'s seed.
 * `spineTaxonomyDrift.test.ts` reads BOTH files and fails when they disagree on
 * an id, a label, a color or a parent — the copy cannot rot silently.
 *
 * 🚨 NO FUZZY NORMALIZATION. This module used to fold spine types with
 * `includes()`, which merged taxa that are not the same thing:
 *   - COMMITMENT contains "COMMIT" → a personal commitment ("dentist on Tuesday")
 *     rendered as "Git history", in git cyan;
 *   - RESEARCH_PAPER and RESEARCH_NOTE contain "ARCH" → both rendered
 *     "Architecture", in architecture green;
 *   - DOCUMENT and DOC_WATCH are two different natures with two different colors
 *     (a real document vs the unsorted inbox) and were shown as one.
 * Aliases are now an EXPLICIT map: only the spellings listed fold, and the drift
 * test refuses any alias whose key is itself a taxon.
 */

// ── Taxonomy mirror ────────────────────────────────────────────────────────────

export interface SpineTaxonMirror {
  /** English default name. Display code resolves `spine.<id>` first. */
  label:  string;
  color:  string;
  /** Parent nature id, or null for a top-level nature. */
  parent: string | null;
}

/** Mirror of SPINE_TAXONOMY_SEED — natures first, then their sub-spines. */
export const SPINE_TAXONOMY: Record<string, SpineTaxonMirror> = {
  // ── Core natures ─────────────────────────────────────────────────────────────
  DOCUMENT:     { label: 'Document',     color: '#ffb300', parent: null },
  NOTE:         { label: 'Note',         color: '#ffee58', parent: null },
  IDEA:         { label: 'Idea',         color: '#ffab00', parent: null },
  JOURNAL:      { label: 'Journal',      color: '#b39ddb', parent: null },
  CONVERSATION: { label: 'Conversation', color: '#4dd0e1', parent: null },
  PROFILE:      { label: 'Profile',      color: '#26a69a', parent: null },
  MEDIA:        { label: 'Media',        color: '#ba68c8', parent: null },
  REFERENCE:    { label: 'Reference',    color: '#90a4ae', parent: null },
  TASK:         { label: 'Task',         color: '#66bb6a', parent: null },
  DECISION:     { label: 'Decision',     color: '#ffd600', parent: null },
  DREAM_LEAD:   { label: 'Dream',        color: '#b39ddb', parent: null },
  DOC_WATCH:    { label: 'Inbox',        color: '#78909c', parent: null },

  // ── IDEA sub-spines ──────────────────────────────────────────────────────────
  EPIPHANY:   { label: 'Epiphany',   color: '#ffab00', parent: 'IDEA' },
  IDEATIONAL: { label: 'Ideational', color: '#ffca28', parent: 'IDEA' },
  HYPOTHESIS: { label: 'Hypothesis', color: '#ffd54f', parent: 'IDEA' },
  DISCOVERY:  { label: 'Discovery',  color: '#ffe082', parent: 'IDEA' },
  RESONANCE:  { label: 'Resonance',  color: '#7c4dff', parent: 'IDEA' },
  PISTE:      { label: 'Lead',       color: '#9575cd', parent: 'IDEA' },
  VISION:     { label: 'Vision',     color: '#7e57c2', parent: 'IDEA' },

  // ── JOURNAL sub-spines ───────────────────────────────────────────────────────
  DIARY:      { label: 'Diary',      color: '#b39ddb', parent: 'JOURNAL' },
  DREAM:      { label: 'Dream',      color: '#9fa8da', parent: 'JOURNAL' },
  THOUGHT:    { label: 'Thought',    color: '#ce93d8', parent: 'JOURNAL' },
  REFLECTION: { label: 'Reflection', color: '#b39ddb', parent: 'JOURNAL' },
  EMOTIONAL:  { label: 'Emotional',  color: '#ff4081', parent: 'JOURNAL' },
  CONCERN:    { label: 'Concern',    color: '#ef5350', parent: 'JOURNAL' },
  TENSION:    { label: 'Tension',    color: '#ff7043', parent: 'JOURNAL' },
  FLOW:       { label: 'Flow',       color: '#4fc3f7', parent: 'JOURNAL' },
  CONTEXTUAL: { label: 'Contextual', color: '#90caf9', parent: 'JOURNAL' },

  // ── PROFILE sub-spines ───────────────────────────────────────────────────────
  PERSON:       { label: 'Person',       color: '#26a69a', parent: 'PROFILE' },
  RELATIONSHIP: { label: 'Relationship', color: '#4db6ac', parent: 'PROFILE' },
  PLACE:        { label: 'Place',        color: '#4dd0e1', parent: 'PROFILE' },
  PREFERENCE:   { label: 'Preference',   color: '#80cbc4', parent: 'PROFILE' },
  COMMITMENT:   { label: 'Commitment',   color: '#009688', parent: 'PROFILE' },

  // ── Dev pack ─────────────────────────────────────────────────────────────────
  SOURCE_CODE:  { label: 'Source code',  color: '#29b6f6', parent: null },
  BUGFIX:       { label: 'Bugfix',       color: '#ff6e40', parent: 'SOURCE_CODE' },
  REFACTOR:     { label: 'Refactor',     color: '#1de9b6', parent: 'SOURCE_CODE' },
  FEATURE:      { label: 'Feature',      color: '#76ff03', parent: 'SOURCE_CODE' },
  ARCHITECTURE: { label: 'Architecture', color: '#00e676', parent: 'SOURCE_CODE' },
  API:          { label: 'API',          color: '#448aff', parent: 'SOURCE_CODE' },
  DEPENDENCY:   { label: 'Dependency',   color: '#82b1ff', parent: 'SOURCE_CODE' },
  SECURITY:     { label: 'Security',     color: '#ff4081', parent: 'SOURCE_CODE' },
  ERROR:        { label: 'Error',        color: '#ff1744', parent: 'SOURCE_CODE' },
  DEBUG:        { label: 'Debug',        color: '#ff8a65', parent: 'SOURCE_CODE' },
  GIT_HISTORY:  { label: 'Git history',  color: '#00e5ff', parent: null },
  GIT:          { label: 'Git',          color: '#00e5ff', parent: 'GIT_HISTORY' },
  COMMIT:       { label: 'Commit',       color: '#00e5ff', parent: 'GIT_HISTORY' },
  SESSION:      { label: 'Session',      color: '#40c4ff', parent: null },

  // ── Research pack ────────────────────────────────────────────────────────────
  RESEARCH_PAPER: { label: 'Research paper', color: '#7c4dff', parent: null },
  RESEARCH_NOTE:  { label: 'Research note',  color: '#9575cd', parent: 'RESEARCH_PAPER' },
  DATASET:        { label: 'Dataset',        color: '#4db6ac', parent: 'RESEARCH_PAPER' },
  UPDATE:         { label: 'Revision',       color: '#7e6bc4', parent: 'RESEARCH_PAPER' },
  THEOREME:       { label: 'Theorem',        color: '#b388ff', parent: 'RESEARCH_PAPER' },

  // ── Social pack ──────────────────────────────────────────────────────────────
  SOCIAL_NODE:      { label: 'Social',           color: '#d500f9', parent: null },
  REDDIT_POST:      { label: 'Reddit post',      color: '#ff5722', parent: 'SOCIAL_NODE' },
  REDDIT_COMMENT:   { label: 'Reddit comment',   color: '#ff7043', parent: 'SOCIAL_NODE' },
  REDDIT_SAVED:     { label: 'Reddit saved',     color: '#ff8a65', parent: 'SOCIAL_NODE' },
  REDDIT_FEED:      { label: 'Reddit feed',      color: '#ffab91', parent: 'SOCIAL_NODE' },
  LINKEDIN_POST:    { label: 'LinkedIn post',    color: '#0a66c2', parent: 'SOCIAL_NODE' },
  LINKEDIN_COMMENT: { label: 'LinkedIn comment', color: '#2977c9', parent: 'SOCIAL_NODE' },
  TWITTER_TWEET:    { label: 'Tweet',            color: '#1da1f2', parent: 'SOCIAL_NODE' },
  TWITTER_REPLY:    { label: 'Tweet reply',      color: '#4db6f5', parent: 'SOCIAL_NODE' },
  SOCIAL_POST:      { label: 'Social post',      color: '#d500f9', parent: 'SOCIAL_NODE' },
  SOCIAL_COMMENT:   { label: 'Social comment',   color: '#e040fb', parent: 'SOCIAL_NODE' },
  SOCIAL_SAVED:     { label: 'Social saved',     color: '#ea80fc', parent: 'SOCIAL_NODE' },
};

export const SPINE_DEFAULT_COLOR = '#546e7a';

// ── Aliases ────────────────────────────────────────────────────────────────────

/**
 * Legacy / variant spellings → canonical id. Mirrors core `SPINE_ALIASES`, plus
 * a few display-only spellings the classifier's folder rules once wrote.
 *
 * 🚨 A key here must NEVER be a taxon id: that is exactly how COMMITMENT became
 * "Git history". The drift test asserts it.
 */
const SPINE_ALIASES: Readonly<Record<string, string>> = {
  // Mirrored from the core
  GIT_COMMIT: 'GIT',
  BUG:        'BUGFIX',
  FIX:        'BUGFIX',
  EMOTION:    'EMOTIONAL',
  MARKDOWN:   'DOCUMENT',
  DOC:        'DOCUMENT',
  // Display-only legacy spellings (never emitted by the classifier today)
  HOTFIX:     'BUGFIX',
  PATCH:      'BUGFIX',
  ARCH:       'ARCHITECTURE',
  REFACTORING: 'REFACTOR',
};

/**
 * Canonical id for an arbitrary stored spine_type. Non-lossy: a known taxon or a
 * listed alias resolves, anything else (DYNAMIC_*, llm sub-spines, user types)
 * keeps its own identity, uppercased.
 */
export function normalizeSpineType(raw: string): string {
  const s = raw.toUpperCase().trim();
  if (SPINE_TAXONOMY[s]) return s;
  return SPINE_ALIASES[s] ?? s;
}

/** Parent nature id of a taxon, or null for a nature / unknown id. */
export function parentOfSpine(id: string): string | null {
  return SPINE_TAXONOMY[normalizeSpineType(id)]?.parent ?? null;
}

// ── Derived legacy tables (kept for existing importers) ────────────────────────

export const SPINE_COLORS_DEFAULT: Record<string, string> = Object.fromEntries(
  Object.entries(SPINE_TAXONOMY).map(([id, t]) => [id, t.color]),
);

/**
 * English canonical fallbacks. Display code should prefer `spineDisplayName()`,
 * which resolves the localized name from the `spine.*` locale section first.
 */
export const SPINE_FULL_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(SPINE_TAXONOMY).map(([id, t]) => [id, t.label]),
);

// ── Abbreviations for NeuralGraph nodes ────────────────────────────────────────
//
// Only where the 3-letter head would be wrong or collide (DOCUMENT and DOC_WATCH
// both start "DOC" and are different natures). Everything else falls back to the
// first three characters, which reads fine for IDEA, TASK, MEDIA…

export const SPINE_ABBR: Record<string, string> = {
  ARCHITECTURE: 'ARC', SOURCE_CODE: 'SRC', GIT_HISTORY: 'GIT',
  SESSION:      'SES', BUGFIX:      'BUG', REFACTOR:    'REF',
  SECURITY:     'SEC', DOC_WATCH:   'INB', API:         'API',
  DEPENDENCY:   'DEP', SOCIAL_NODE: 'SOC', NOTE:        'NOT',
  DECISION:     'DEC', FEATURE:     'FTR', ERROR:       'ERR',
  RESONANCE:    'RES', EPIPHANY:    'EPI', REFLECTION:  'RFL',
  DOCUMENT:     'DOC', CONVERSATION: 'CNV', PROFILE:    'PRF',
  REFERENCE:    'RFR', DREAM_LEAD:  'DRM', RESEARCH_PAPER: 'PAP',
  RESEARCH_NOTE: 'RNO', COMMITMENT: 'CMT', RELATIONSHIP: 'REL',
};

/**
 * Localized display name for a spine type.
 *
 * Resolves `spine.<id>` via the provided t(), then the English canonical name,
 * then `fallback`, then the raw input.
 *
 * `fallback` is for a spine the seed does not know: an llm-created sub-spine
 * (RESTAURANT_EQUIPMENT) carries its own label in the live taxonomy, and there
 * is no locale key to write for a name the machine invented at runtime. Pass it
 * and the screen shows "Restaurant equipment" instead of the SNAKE_CASE id.
 */
export function spineDisplayName(
  raw: string,
  t: (key: string) => string,
  fallback?: string,
): string {
  const key = normalizeSpineType(raw);
  const localeKey = `spine.${key}`;
  const translated = t(localeKey);
  if (translated !== localeKey) return translated;
  return SPINE_FULL_NAME[key] ?? (fallback?.trim() || raw);
}

// ── Color resolution (with user overrides) ─────────────────────────────────────

const LS_KEY = 'mnemo:spine_colors';

/**
 * Color for a spine type: user override first, then the taxon's own color, then
 * its parent NATURE's color, then the neutral default. The parent step is what
 * keeps an unlisted or newly-seeded sub-spine in its family's hue instead of
 * dropping to grey. Mirrors the core's `taxonColor`.
 */
/**
 * The overrides as last parsed, keyed by the exact stored string.
 *
 * getSpineColor runs for every node of every frame of the neural map, and it
 * parsed the stored JSON each time: 380 ms of a map session (renderer profile,
 * packaged E43, 2026-10-06). The string is still read on every call, so a
 * change from another window or from saveColorOverrides is seen at once; only
 * the parse is skipped while it has not changed. A corrupt blob is parsed once,
 * warned once, and reads as no overrides.
 */
let overridesRaw: string | null = null;
let overridesParsed: Record<string, string> = {};

function readOverrides(): Record<string, string> {
  const raw = localStorage.getItem(LS_KEY) ?? '{}';
  if (raw === overridesRaw) return overridesParsed;
  overridesRaw = raw;
  try {
    overridesParsed = JSON.parse(raw);
  } catch (err) {
    // A corrupt override blob must not un-color the whole map — fall through
    // to the defaults rather than throwing out of a render path.
    console.warn('[spineColors] failed to read stored color overrides:', err);
    overridesParsed = {};
  }
  return overridesParsed;
}

export function getSpineColor(spineType: string): string {
  const normalized = normalizeSpineType(spineType);
  const overrides = readOverrides();
  const parent = SPINE_TAXONOMY[normalized]?.parent;
  return (
    overrides[normalized] ??
    overrides[spineType] ??
    SPINE_TAXONOMY[normalized]?.color ??
    (parent ? SPINE_TAXONOMY[parent]?.color : undefined) ??
    SPINE_DEFAULT_COLOR
  );
}

export function getSpineAbbr(spineType: string): string {
  const normalized = normalizeSpineType(spineType);
  return SPINE_ABBR[normalized] ?? spineType.slice(0, 3).toUpperCase();
}

// ── Vault-origin palette (Neural Map « by vault » lens) ────────────────────

/** High-contrast wheel for vault-origin coloring — order matters (assignment). */
export const VAULT_COLOR_WHEEL = [
  '#00e5ff', '#ffb300', '#76ff03', '#ff4081', '#7c4dff', '#29b6f6',
  '#ff6e40', '#1de9b6', '#d500f9', '#ffee58', '#00e676', '#82b1ff',
  '#ffab00', '#b39ddb', '#f06292', '#4db6ac',
];

/**
 * Distinct color per vault: ids are sorted before assignment so the mapping is
 * deterministic for a given vault set (no hash collisions — two vaults never
 * share a color until the wheel is exhausted).
 */
export function buildVaultColorMap(vaultIds: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  [...new Set(vaultIds)].sort().forEach((id, i) => {
    map[id] = VAULT_COLOR_WHEEL[i % VAULT_COLOR_WHEEL.length] as string;
  });
  return map;
}

export function getStoredColorOverrides(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) ?? '{}');
  } catch (err) {
    console.warn('[spineColors] failed to read stored color overrides:', err);
    return {};
  }
}

export function saveColorOverrides(overrides: Record<string, string>): void {
  localStorage.setItem(LS_KEY, JSON.stringify(overrides));
}
