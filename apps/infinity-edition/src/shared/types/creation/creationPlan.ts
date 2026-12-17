// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/creation/creationPlan.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { CreationLook, PlanOption } from './creationCatalog';

/** How the sections are arranged. The shell writes the navigation of each. */
export const CREATION_LAYOUTS = ['page', 'slides', 'tabs'] as const;

export type CreationLayout = (typeof CREATION_LAYOUTS)[number];

/** A table column's type. Rows arrive as strings; code converts them. */
export const COLUMN_TYPES = ['text', 'number', 'boolean'] as const;

export type ColumnType = (typeof COLUMN_TYPES)[number];

/** A shared state's type, checked against its initial value. */
export const STATE_TYPES = ['text', 'number', 'boolean', 'list', 'object'] as const;

export type StateType = (typeof STATE_TYPES)[number];

/**
 * What a request may need that a lot-1 app cannot do (doc 270 §12.7). A plan
 * that names one is refused by name (CreationRefusal), never built smaller in
 * silence.
 */
export const BEYOND_LOT1 = ['agent-actions', 'vault', 'memory', 'network', 'files'] as const;

export type BeyondLot1 = (typeof BEYOND_LOT1)[number];

/** The languages a plan may name for its visible text: a closed list, so the grammar holds it. */
export const CREATION_LANGS = [
  'en', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'uk', 'cs', 'ro', 'hu', 'el', 'sv', 'da', 'nb', 'fi',
  'tr', 'ar', 'he', 'hi', 'ja', 'zh', 'ko', 'vi', 'id', 'ca',
] as const;

export type CreationLang = (typeof CREATION_LANGS)[number];

/** The style keys a plan sets. The shell turns each into a CSS variable `--app-<key>`. */
export const STYLE_KEYS = ['background', 'surface', 'text', 'muted', 'accent', 'radius', 'font'] as const;

export type StyleKey = (typeof STYLE_KEYS)[number];

export type PlanStyle = Record<StyleKey, string>;

export interface PlanColumn { name: string; type: ColumnType }

export interface PlanTable { name: string; description: string; columns: PlanColumn[]; rows: string[][] }

/**
 * A shared state. `fields` is the shape of each item of a `list` of records,
 * or of an `object`; empty for a text, a number, a boolean or a list of plain
 * values. Two sections written apart agree on field names only through it:
 * in pilot c973 one section wrote `bought`, another `purchased`, and the
 * counter that read `bought` was wrong while every check stayed green.
 */
export interface PlanState { name: string; type: StateType; fields: PlanColumn[]; initial: string; persist: boolean; description: string }

export interface PlanSection {
  /** The component's name (PascalCase), also its key in the shell's registry. */
  name: string;
  /** Its visible title, in the app's language (tabs and slide counter read it). */
  label: string;
  role: string;
  shows: string;
  onClick: string;
  /** The tables it reads (`data.<name>`): a phase that changes one rewrites these sections. */
  tables: string[];
  reads: string[];
  writes: string[];
  /** Element ids the section promises to render; the check looks each one up (doc 270 §4.1). */
  ids: string[];
  /**
   * A section-module of the catalogue (doc 280 §3): its id. Code writes the
   * section from it and its options, no model is asked. Absent: a written section.
   */
  module?: string;
  /** The section-module's options, as the plan writes them (doc 280 §4.1). */
  options?: PlanOption[];
  /** The part and hook modules a written section uses under `UI.*` (doc 280 §5). Absent: none. */
  uses?: string[];
}

export interface CreationPlan {
  name: string;
  language: CreationLang;
  summary: string;
  layout: CreationLayout;
  style: PlanStyle;
  tables: PlanTable[];
  state: PlanState[];
  sections: PlanSection[];
  beyond: BeyondLot1[];
  /**
   * The look the person picked (doc 280 §7). Set by code, never by a model; a
   * plan without one takes creationCatalog.DEFAULT_LOOK.
   */
  look?: CreationLook;
}
