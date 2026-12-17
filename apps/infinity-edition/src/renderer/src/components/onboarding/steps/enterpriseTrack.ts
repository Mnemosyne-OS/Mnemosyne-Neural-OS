// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * enterpriseTrack — everything that differs when the person came through the
 * enterprise door on the welcome screen (doc 97 §1, the editions split).
 *
 * The wizard keeps ONE spine. Doc 97 is explicit that enterprise is a *profile*,
 * not a fork, and a second wizard would be a second thing to translate, to test
 * and to forget. So this file holds the content that swaps, and nothing about
 * the navigation itself.
 *
 * What swaps, and why each one:
 *
 *  - **The profiles.** The consumer set asks "Developer / Creative / Student /
 *    Maker / Personal". An organisation deploying this is not a persona, it is a
 *    set of departments, and being asked to pick "Personal — journal,
 *    reflections, daily life" on screen two is where the enterprise path stopped
 *    looking like an enterprise path.
 *  - **Which steps run at all.** Doc 97 §1: heavy engines are off and they stay
 *    off. Offering a voice-cloning screen to a compliance-driven deployment is
 *    offering the one thing that edition is defined by not having.
 *
 * ⛔ The ids live in the SAME `onboarding.identity.options` locale map as the
 * consumer ones. `StepVaultWorkspace.getProfileName` and the settings Profile
 * page both read that path, and a second namespace would have shown a vault
 * named "Engineering" to a French deployment while the tile beside it said
 * "Ingénierie".
 *
 * @module onboarding/steps/enterpriseTrack
 */
import {
  Code2, Scale, Briefcase, LifeBuoy, Factory, Landmark, Users, FlaskConical,
  type LucideIcon,
} from 'lucide-react';

/** The eight departments offered instead of the eight personas. */
export const ENTERPRISE_OPTION_KEYS = [
  'engineering', 'legal',   'sales',   'support',
  'operations',  'finance', 'people',  'research',
] as const;

export type EnterpriseOptionKey = typeof ENTERPRISE_OPTION_KEYS[number];

/**
 * Real icons rather than the consumer set's typographic glyphs. A department is
 * a thing with a shape; a persona was a mood.
 */
export const ENTERPRISE_PROFILE_ICONS: Record<EnterpriseOptionKey, LucideIcon> = {
  engineering: Code2,
  legal:       Scale,
  sales:       Briefcase,
  support:     LifeBuoy,
  operations:  Factory,
  finance:     Landmark,
  people:      Users,
  research:    FlaskConical,
};

/** One accent per department, so a profile reads at a glance; data, like the spine palette. */
export const ENTERPRISE_PROFILE_COLORS: Record<EnterpriseOptionKey, string> = {
  engineering: '#4f8ef7',
  legal:       '#a855f7',
  sales:       '#3b82f6',
  support:     '#06b6d4',
  operations:  '#10b981',
  finance:     '#f59e0b',
  people:      '#f43f5e',
  research:    '#22c55e',
};

/**
 * The icon palette offered when naming a custom vault on the enterprise track.
 *
 * The consumer one is cooking, music, travel, a house, a game pad and paw
 * prints. It is the right palette for someone filing recipes and the wrong one
 * for a deployment naming a vault "Tender responses", and it sat two centimetres
 * from the department tiles in the screenshot that started this work.
 *
 * The MECHANISM is untouched: a custom vault's icon is an emoji string in the
 * profile, for both tracks. Only the ten offered here change.
 */
export const ENTERPRISE_PRESET_EMOJIS = ['📄', '📁', '⚖', '💼', '📊', '🔧', '🏭', '🔒', '🧪', '🤝'];

/**
 * The profiles for which the Git step is worth showing, across BOTH tracks.
 *
 * This used to be `identity.includes('developer')`, written out three times in
 * the wizard. The enterprise track calls the same thing `engineering`, so the
 * literal would have silently skipped the Git screen for every engineering
 * department — the one department that has repositories.
 */
const DEV_PROFILE_IDS = new Set<string>(['developer', 'engineering']);

export function hasDevProfile(identity: string[] | undefined): boolean {
  return (identity ?? []).some(id => DEV_PROFILE_IDS.has(id));
}

/** True for an id this file introduced, so the shared maps can defer to it. */
export function isEnterpriseProfile(id: string): id is EnterpriseOptionKey {
  return (ENTERPRISE_OPTION_KEYS as readonly string[]).includes(id);
}
