// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * theiaFormat.ts — the ONE renderer mirror of Theia's display conventions
 * (gallery + edit room). Extracted 2026-08-25: both widgets had grown their
 * own copies of the spine prefix, the sqlite-UTC date parse and the byte
 * formatter — three drifts waiting to happen.
 */
import { currentLang } from '../i18n/useI18n';
import { foldTagName, imageTagName, imageTagSlugForName } from '../../../shared/theia/imageTagNames';

/** The emergent image-spine prefix — a wire contract with main (doc 86);
 *  core-engine is not importable from the renderer. */
export const IMG_SPINE_PREFIX = 'DYNAMIC_IMG_';

/** DYNAMIC_IMG_CARREAU_DE_CERAMIQUE → « ceramic tile » in English,
 *  « carreau de céramique » in French. The bank is French and its ids are
 *  persisted, so the name is translated here (field 2026-10-21); a category
 *  the person renamed is their word and comes back as words, unchanged. */
export const spineHuman = (spine: string, lang: string = currentLang()): string =>
  spine.startsWith(IMG_SPINE_PREFIX)
    ? imageTagName(spine.slice(IMG_SPINE_PREFIX.length), lang)
    : spine.toLowerCase();

/** « théière » → DYNAMIC_IMG_THEIERE — the renderer mirror of core's
 *  imageSpineIdFor (same wire contract as the prefix): the rename panel needs
 *  it to tell a RENAME from a MERGE before the IPC round-trip. */
export function spineIdOfLabel(label: string): string {
  const flat = label.normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `${IMG_SPINE_PREFIX}${flat}`;
}

/**
 * The category a typed name MEANS (field 2026-10-21): an existing category
 * shown under that name, else a bank category named so in any of the seven
 * languages, else the new id the name folds to. Without it, once the pills
 * were translated, Enter on an untouched « cup » renamed TASSE to CUP, and
 * typing « teapot » to merge into the « teapot » pill made a second one.
 */
export function categoryIdForLabel(label: string, existing: readonly string[] = [], lang: string = currentLang()): string {
  const want = foldTagName(label);
  for (const id of existing) if (foldTagName(spineHuman(id, lang)) === want) return id;
  const slug = imageTagSlugForName(label);
  return slug ? `${IMG_SPINE_PREFIX}${slug.toUpperCase()}` : spineIdOfLabel(label);
}

/** The words main folds back to this id (core imageSpineIdFor): what a rename INTO it must send. */
export const labelForSpineId = (spine: string): string =>
  spine.startsWith(IMG_SPINE_PREFIX) ? spine.slice(IMG_SPINE_PREFIX.length).toLowerCase().replace(/_/g, ' ') : spine.toLowerCase();

/** chronicle created_at → Date. SQLite's CURRENT_TIMESTAMP has no zone marker
 *  and IS UTC — parse it as such, or every capture groups hours off. */
export function parseCreated(s: string): Date | null {
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) ? `${s.replace(' ', 'T')}Z` : s;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Locale date-time for a chronicle timestamp; '—' when absent or unreadable. */
export const fmtCreated = (s: string | null): string => {
  const d = s ? parseCreated(s) : null;
  return d ? d.toLocaleString() : '—';
};

/**
 * When an indexing pass ran — DATE and time, short. The hour alone read a
 * pass from three days ago as "this morning" (sweep G12). An unreadable or
 * absent stamp renders '—', never a fabricated moment.
 */
export const fmtPassAt = (iso: string | null | undefined): string => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

/** 2048 → « 2.0 KB » — sizes are read off the DISK, '—' when the file is gone.
 *  Units are the untranslated B/KB/MB abbreviations (same convention as
 *  updateDownloadFormat.formatBytes): they read the same across the seven
 *  locales this app ships, unlike the French literals ('o'/'Ko'/'Mo') this
 *  function used to render regardless of the active language. */
export const fmtBytes = (n: number | null | undefined): string => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
};
