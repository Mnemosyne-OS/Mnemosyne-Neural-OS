// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Renderer-side shapes for declarative ("composed") skills.
 * Kept structurally identical to main/capabilities/declarative/types.ts.
 */

export interface SkillInput {
  key: string;
  label: string;
  type: 'string';
  required?: boolean;
  default?: string;
}

export interface SkillStep {
  type: 'fetch_url' | 'synthesize' | 'write_note';
  as?: string;
  url?: string;
  prompt?: string;
  system?: string;
  vaultId?: string;
  subdir?: string;
  filename?: string;
  content?: string;
}

export interface DeclarativeSkill {
  id: string;
  title: string;
  description: string;
  inputs: SkillInput[];
  steps: SkillStep[];
  createdAt?: string;
  updatedAt?: string;
}

// ── Labels ──────────────────────────────────────────────────────────────────
/*
 * Lived in SkillsWidget.tsx, which also exports a component — the pairing React
 * Fast Refresh refuses, so every save above it reloaded the whole import tree
 * instead of the one panel (the StudioPalette incident, see
 * studio/fastRefreshSafety.test.ts). It is a pure function, so it belongs in
 * the module of shapes; the code below is the block as it stood.
 */
/**
 * Localized text for a BUILT-IN capability, falling back to what main sent.
 *
 * The built-ins are declared in main/capabilities/*.ts — a process with no locale
 * bundles — so their title and description arrive in English whatever the app is
 * set to, and they are most of what this panel actually reads. The chrome around
 * them was translated from the start; the content never was.
 *
 * The fallback matters as much as the translation. A capability shipped later,
 * or one contributed by a cartridge, has no key yet: it must show its English
 * title, never a raw `skills.builtin.…` path. `t()` returns the key itself when
 * it misses, and that is the signal used here — the same convention modelErrors
 * relies on to leave an unknown error in English rather than blanking it.
 */
export function builtinLabel(
  t: (key: string) => string,
  id: string,
  field: 'title' | 'description',
  fallback: string,
): string {
  const key = `skills.builtin.${id}.${field}`;
  const value = t(key);
  return value === key ? fallback : value;
}
