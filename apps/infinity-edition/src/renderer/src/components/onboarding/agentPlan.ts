// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agentPlan — an agent's first-run plan, turned into what the wizard's own
 * screens read (doc 155 lot 2).
 *
 * Main checked the SHAPE and measured the folders. This checks what only the
 * wizard knows: which profile ids it offers, which model ids its catalogue
 * holds, which categories exist. A value it does not know is DROPPED and
 * listed, never coerced into the nearest one: the card shows the person what
 * was left out and why.
 *
 * 🚨 The plan fills the wizard; it writes nothing. The person walks the
 * screens with the values in place and the wizard's final save writes, as it
 * does for a setup typed by hand.
 *
 * Pure: no React, no IPC.
 * @module onboarding/agentPlan
 */
import type { OnboardingProfile } from './Onboarding';
import { OPTION_KEYS } from './steps/identityOptions';
import { ENTERPRISE_OPTION_KEYS } from './steps/enterpriseTrack';
import { fmtBytes, isCloudModel, LLM_LOCAL_OPTIONS } from '../settings/api/models.catalog';
import { SPINE_TAXONOMY } from '../../lib/spineColors';

/** The plan as main sends it (main/setup/setupPlan.ts, already shape-checked). */
export interface AgentPlan {
  userName?: string;
  aiName?: string;
  language?: string;
  identity?: string[];
  folders?: string[];
  repos?: string[];
  llm?: string;
  voice?: boolean;
  spines?: string[];
}

export type DroppedReason = 'unknownProfile' | 'unknownModel' | 'unknownCategory';
export interface DroppedValue { field: keyof AgentPlan; value: string; reason: DroppedReason }

export interface PlanForWizard {
  patch: Partial<OnboardingProfile>;
  /** Applied with the i18n setter, not through the profile. */
  language?: string;
  dropped: DroppedValue[];
}

/** Embedding ids the cloud helper also answers true for: never a chat model. */
const EMBED_ONLY = new Set(['jina-cloud', 'openai-embed', 'vertex-embed']);

/** Whether the wizard's model screen can open on this id. */
export function isWizardModelId(id: string): boolean {
  if (EMBED_ONLY.has(id)) return false;
  return isCloudModel(id) || LLM_LOCAL_OPTIONS.some((o) => o.value === id);
}

/** The plan as the wizard's screens read it, plus what was dropped and why. */
export function planForWizard(plan: AgentPlan, enterprise = false): PlanForWizard {
  const patch: Partial<OnboardingProfile> = {};
  const dropped: DroppedValue[] = [];

  if (plan.userName) patch.userName = plan.userName;
  if (plan.aiName) patch.aiName = plan.aiName;

  if (plan.identity) {
    const offered: readonly string[] = enterprise ? ENTERPRISE_OPTION_KEYS : OPTION_KEYS;
    const kept = plan.identity.filter((id) => offered.includes(id));
    for (const id of plan.identity) if (!offered.includes(id)) dropped.push({ field: 'identity', value: id, reason: 'unknownProfile' });
    if (kept.length > 0) patch.identity = kept;
  }

  if (plan.folders?.length) patch.workspaceFolders = [...plan.folders];
  if (plan.repos?.length) patch.workspaceRepos = [...plan.repos];

  if (plan.llm) {
    if (isWizardModelId(plan.llm)) patch.llmModel = plan.llm;
    else dropped.push({ field: 'llm', value: plan.llm, reason: 'unknownModel' });
  }

  if (typeof plan.voice === 'boolean') patch.voiceEnabled = plan.voice;

  if (plan.spines) {
    const kept = plan.spines.filter((s) => s in SPINE_TAXONOMY);
    for (const s of plan.spines) if (!(s in SPINE_TAXONOMY)) dropped.push({ field: 'spines', value: s, reason: 'unknownCategory' });
    if (kept.length > 0) patch.spinePreferences = { primary: kept, custom: [] };
  }

  return { patch, ...(plan.language ? { language: plan.language } : {}), dropped };
}

/** The numbers of one measured folder, formatted; the words around them come from i18n. */
export function formatMeasure(m: { files: number; bytes: number; partial: boolean }, lang: string): { files: string; size: string; partial: boolean } {
  return { files: new Intl.NumberFormat(lang).format(m.files), size: fmtBytes(m.bytes), partial: m.partial };
}
