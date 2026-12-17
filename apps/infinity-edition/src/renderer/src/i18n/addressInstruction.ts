// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * addressInstruction — the prompt sentence that tells a model how to address
 * the person (Settings › Profile, « tu » or « vous »). The orb's spoken answers
 * and the chat's are written by the model, not read from the locales: without
 * this sentence the preference would change the app's strings and none of its
 * answers.
 *
 * @module i18n/addressInstruction
 */
// Types only: the prompt builders run in tests without the locale bundles.
import type { LangCode, Register } from './useI18n';

/** The pronoun each register uses, per language that has the distinction. */
const PRONOUN: Record<Register, Partial<Record<LangCode, string>>> = {
  informal: { fr: 'tu', es: 'tú', de: 'du', ru: 'ты' },
  formal: { fr: 'vous', es: 'usted', de: 'Sie', ru: 'вы' },
};

/**
 * One English sentence for a system prompt, '' when there is nothing to say:
 * no preference chosen, or a language without a tu/vous distinction.
 *
 * @param register - The person's choice, null or undefined when never chosen
 * @param lang - The language the answer is given in
 * @returns The sentence, with a trailing space, or ''
 */
export function addressInstruction(register: Register | null | undefined, lang: string): string {
  const pronoun = register ? PRONOUN[register][lang as LangCode] : undefined;
  if (!register || !pronoun) return '';
  const other = PRONOUN[register === 'formal' ? 'informal' : 'formal'][lang as LangCode];
  const how = register === 'formal' ? 'formally' : 'informally';
  return `Address the user ${how}, with « ${pronoun} », never « ${other} ». `;
}
