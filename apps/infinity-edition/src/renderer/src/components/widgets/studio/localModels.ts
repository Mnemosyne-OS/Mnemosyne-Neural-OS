// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * localModels — what a local image model IS, before anything renders one.
 *
 * The types, the categories, the sorts and the two words that turn bytes into
 * something a person reads. Their own module because the panel and the list are
 * two components now, and because a module of pure data is one React Fast
 * Refresh can reload without argument (doc 92 §10.8).
 *
 * @module studio/localModels
 */

export type Fit = 'comfortable' | 'slow' | 'tight' | 'unknown';
export type Category = 'general' | 'illustration' | 'anime' | 'photo' | 'fast' | 'heavy';

export type SortMode = 'category' | 'machine' | 'fast' | 'quality';

export const SORTS: ReadonlyArray<{ id: SortMode; labelKey: string }> = [

  { id: 'category', labelKey: 'imageStudio.sortCategory' },
  { id: 'machine', labelKey: 'imageStudio.sortMachine' },
  { id: 'fast', labelKey: 'imageStudio.sortFast' },
  { id: 'quality', labelKey: 'imageStudio.sortQuality' },
];

/** Best fit first, and a fit we could not measure never sinks to the bottom. */
export const FIT_RANK: Record<Fit, number> = { comfortable: 0, slow: 1, unknown: 2, tight: 3 };

export const CATEGORIES: ReadonlyArray<{ id: Category; labelKey: string }> = [
  { id: 'illustration', labelKey: 'imageStudio.catIllustration' },
  { id: 'anime', labelKey: 'imageStudio.catAnime' },
  { id: 'photo', labelKey: 'imageStudio.catPhoto' },
  { id: 'fast', labelKey: 'imageStudio.catFast' },
  { id: 'general', labelKey: 'imageStudio.catGeneral' },
  // Last: tens of gigabytes and a workstation. Nobody starts here by accident.
  { id: 'heavy', labelKey: 'imageStudio.catHeavy' },
];

export interface CatalogueModel {
  id: string;
  /** The Hugging Face repo, so a gated row can open its own licence page. */
  repo: string;
  label: string;
  license: string;
  category: Category;
  approxBytes: number;
  fit: Fit;
  ready: boolean;
  gated: boolean;
}

export interface CustomModel {
  id: string;
  source: string;
  label: string;
  revision?: string;
  isLocalPath: boolean;
}

/** What the HOST says about the job it is running, and the one that died. */
export interface ForgeJob {
  kind: string;
  modelId: string | null;
  pct: number;
  stage?: string;
}

export interface ForgeFailure {
  kind: string;
  modelId: string | null;
  error: string;
  at: number;
}

/**
 * How the token is protected on this machine.
 *
 * 🚨 Four states and not a boolean. `plaintext` is the Linux `basic_text`
 * backend, which seals with a publicly known key; `unknown` is "we did not
 * read it". Showing the second as the first puts an accusation on screen about
 * a machine nobody measured.
 */
export type KeystoreSeal = 'sealed' | 'plaintext' | 'unknown' | 'unavailable';

export interface HfState {
  present: boolean;
  savedAt: number | null;
  seal: KeystoreSeal;
  /** Where a token is made. From the host, so there is one copy of the URL. */
  tokenUrl: string;
}

export interface Catalogue {
  /** The model whose download the human stopped. Not a failure. */
  cancelledModel?: string | null;
  machine: { totalRamGb: number; vramGb: number | null };
  models: CatalogueModel[];
  /** The Hugging Face account, so a gated row draws right on the first paint. */
  hf?: HfState;
  recommended: string | null;
  custom: CustomModel[];
  engineInstalled: boolean;
  depsReady: boolean;
  device: string;
  activeJob: ForgeJob | null;
  lastFailure: ForgeFailure | null;
}

export const FIT_KEY: Record<Fit, string> = {
  comfortable: 'imageStudio.fitComfortable',
  slow: 'imageStudio.fitSlow',
  tight: 'imageStudio.fitTight',
  unknown: 'imageStudio.fitUnknown',
};

export function gb(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}
