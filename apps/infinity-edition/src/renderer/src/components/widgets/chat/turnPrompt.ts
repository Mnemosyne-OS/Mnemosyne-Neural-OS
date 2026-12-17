// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * turnPrompt.ts — assembling the system prompt for ONE turn.
 *
 * Six policies stack here, and their order is not decorative: persona, thinking mode,
 * knowledge policy, live-source notice, voice mode, memory provenance, plus a conditional
 * document instruction. Each was added in response to a specific failure, and each is easy
 * to drop silently when this lives inline in a 171-line callback — which is exactly how the
 * "no web ran, but the answer cited a web search" defect became possible.
 *
 * Every caller that sends a turn to the model MUST route through composeTurnSystemPrompt.
 * The regeneration path used to re-assemble the stack inline and had already lost the
 * cognitive lens and the document instruction — the same drift, one defect later.
 *
 * @module chat/turnPrompt
 */
import { applyThinkingMode, type ThinkingMode } from './thinkingModes';
import { detectCreateDocRequest, CREATE_DOC_INSTRUCTION } from './chatArchiver';
import { buildCommandsBlock, buildCompactCommandsBlock } from '../../shell/voice/voiceCommands';
import {
  buildSystemPrompt,
  applyKnowledgeMode,
  applyVoiceMode,
  applyCompanionVoice,
  applyExternalSourceMode,
  MEMORY_PROVENANCE_SUFFIX,
  buildLanguagePin,
} from './promptBuilders';

export interface TurnPromptOptions {
  profile: Record<string, unknown> | null;
  lang: string | undefined;
  thinkingMode: ThinkingMode;
  /** The toggle. Rigorous mode overrides it — resolved here, not by the caller. */
  openMind: boolean;
  voiceMode: boolean;
  /**
   * The companion (recall) voice for TEXT replies — default on. Blind-validated
   * 2026-08-03 (17/24 best, 0 worst, at identical retrieval). Voice mode already
   * carries the same block; it is applied here only when voiceMode is off.
   */
  companionVoice?: boolean;
  /** True when a web block or a consulted page is in the prompt. */
  hasExternalContext: boolean;
  /**
   * True when a [TODAY] block (the user's own To-do and Agenda, read from their
   * disk) is in the prompt. NOT external context — it only exempts the schedule
   * from the no-live-source notice, which otherwise had the model refusing to
   * read the agenda it was handed.
   */
  hasDayContext?: boolean;
  /** The user's message — only used to detect a "create a .md file" request. */
  question: string;
  /**
   * The active personality block, or '' when none. Placed FIRST on purpose: it says who
   * is speaking, and every rule that follows it constrains what that voice may claim.
   * A personality must never be able to instruct its way past the answering rules.
   */
  personaBlock?: string;
  /**
   * The cognitive lens block, or '' when none. Sits between the soul and the rules:
   * the soul says who is speaking, the lens says how they are approaching THIS question,
   * and the rules that follow bind both.
   */
  lensBlock?: string;
  /**
   * The [COMMANDS] block (`buildTypedCommandsBlock`), or '' when the chat has
   * no window catalogue to describe. Field, Tony, 2026-09-17: « faudrait aussi
   * que le chat écrit puisse connaître les commandes » — a typed command is
   * executed BEFORE the model is asked, so the model never sees one and, told
   * nothing, answers a question about them by denying they exist.
   */
  commandsBlock?: string;
}

/**
 * What the person can make happen by TYPING in this chat, said to the model.
 * The text lives next to the router it describes (`voiceCommands`), so the
 * spoken assistant and this chat describe ONE vocabulary; this is the typed
 * form of it.
 */
export function buildTypedCommandsBlock(o: TypedCommandsInput): string {
  if (o.compact) return buildCompactCommandsBlock(o.lang, 'typed');
  return buildCommandsBlock(o.windowLabels, 'typed', o.taughtPhrases ?? [], o.assistantName, o.lang);
}

/**
 * The typed [COMMANDS] block's inputs. `lang` is REQUIRED, and an options object
 * rather than a fourth positional: left out, the block quoted French examples on
 * a German or English install (field 2026-10-17, a 7B then answered in French),
 * and no test mounts the chat widget that calls this. A forgotten language is
 * now a compile error at the call site.
 */
export interface TypedCommandsInput {
  windowLabels: readonly string[];
  taughtPhrases?: readonly string[];
  assistantName?: string;
  /** The UI language: the examples the block quotes are in it. */
  lang: string;
  /**
   * The active model reads the compact prompt (`compactChatModel`): the short
   * block, without the window list and the « Irina, … » order examples.
   */
  compact?: boolean;
}

/**
 * Builds the system prompt for a turn.
 *
 * @param o - The turn's policy inputs
 * @returns The assembled system prompt
 */
export function composeTurnSystemPrompt(o: TurnPromptOptions): string {
  // The same fallback as `buildLanguagePin` below: with 'fr' here an unknown language
  // opened the prompt with « Réponds en français par défaut » and closed it with
  // "Write your answer in English" — two contradictory pins in one prompt.
  let prompt = applyThinkingMode(buildSystemPrompt(o.profile, o.lang ?? 'en'), o.thinkingMode).systemPrompt;

  // WHO is speaking comes before WHAT may be said: the persona is a voice, and the
  // policies below are the limits that voice speaks within.
  if (o.lensBlock) prompt = `${o.lensBlock}

${prompt}`;
  if (o.personaBlock) prompt = `${o.personaBlock}

${prompt}`;

  // Open mind active = toggle ON **and** not Rigorous; otherwise memory-only, which
  // positively forbids parametric knowledge rather than merely omitting permission.
  prompt = applyKnowledgeMode(prompt, o.openMind && o.thinkingMode !== 'rigorous');

  // Nothing live was fetched → say so. The model cannot know a search was skipped, and
  // will otherwise invent current data AND attribute it to "a web search".
  prompt = applyExternalSourceMode(prompt, o.hasExternalContext, o.hasDayContext ?? false);

  // What typing can make the app do. After the source policies (it is not a
  // source) and before the voice blocks (it is a fact, not a tone).
  if (o.commandsBlock) prompt += o.commandsBlock;

  prompt = applyVoiceMode(prompt, o.voiceMode);
  // Same validated recall voice for text replies — never doubled with voice mode.
  if (!o.voiceMode) prompt = applyCompanionVoice(prompt, o.companionVoice ?? true);

  // AFTER the voice blocks, and unconditional: the recall voice is what makes the model
  // sound like it remembers, so the bound on what it may claim to remember has to be the
  // last word. Not gated on companionVoice — a rule that only holds while a toggle is on
  // is a rule that silently stops holding.
  prompt += MEMORY_PROVENANCE_SUFFIX;

  // "Create a .md file" → force a fenced block, so the auto-archiver can write the file
  // and append a clickable link. Without it the model just announces it created one.
  if (detectCreateDocRequest(o.question).matches) prompt += CREATE_DOC_INSTRUCTION;

  // Last, and naming the language rather than describing it. Everything above is
  // written in English, and a small local model follows the language it reads unless
  // told otherwise in so many words.
  prompt += buildLanguagePin(o.lang);

  return prompt;
}
