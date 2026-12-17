// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The eight personas of the identity screen, in their display order.
 *
 * Its own module so the agent's plan (onboarding/agentPlan, doc 155) can
 * check a proposed profile id against the SAME list the screen offers. A
 * component file that exports a constant is refused by React Fast Refresh,
 * which is why it does not stay in StepIdentity.tsx.
 */
export const OPTION_KEYS = [
  'developer', 'researcher', 'creative', 'business',
  'student',   'educator',  'maker',    'personal',
] as const;

export type OptionKey = typeof OPTION_KEYS[number];
