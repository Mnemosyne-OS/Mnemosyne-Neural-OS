// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * spokenRequest.ts — the whole `model:infer` request of a spoken answer, built
 * in ONE place for the turn and for the early answer the silence starts
 * (doc 31 §12.13).
 *
 * Main adopts an early answer only for a request identical field by field
 * (models/speculativeTurn.ts): a comma of difference in the system prompt is
 * another answer. Two copies of this request would drift the first time one of
 * them changed, and every turn would then miss without a word, so both sides
 * build it here from the same inputs.
 *
 * 🪤 At the pause the sentence is not in the history yet; at the turn it is its
 * last line. The caller hands the history WITHOUT the current sentence in both
 * cases (the turn drops its last line), and this module never looks at it.
 */
import { buildCommandsBlock, buildCompactCommandsBlock, buildOpenedNote } from './voiceCommands';
import { buildSystemPrompt } from './voiceTurnText';
import { nameTurnLine } from './nameRhythm';
import { classifyVoiceRoute } from './voiceComplexity';
import { previousUserLine, voiceRetrievalFields } from './voiceRetrieval';
import { answeredOrbQuestion } from './orbQuestion';
import type { ThinkingMode } from '../../widgets/chat/thinkingModes';
import { buildLensBlock, type MbtiLens } from '../../widgets/chat/mbtiLens';
import { compactNamesLine, profileUserName } from '../../widgets/chat/promptBuilders';
import { currentRegister, type Register } from '../../../i18n/useI18n';

/** A line of the orb's own history, as far as this module needs it. */
interface HistoryLine { role: string; content: string }

/** Everything a spoken answer's request depends on, read once by the caller. */
export interface SpokenTurnInputs {
  /** The sentence the answer is for. */
  text: string;
  /** The orb's history WITHOUT that sentence. */
  history: readonly HistoryLine[];
  /** The UI language as the orb holds it (undefined before it is known). */
  lang: string | undefined;
  /** How the person is addressed ('' when no name is known). */
  userName: string;
  /** Drawn once per opening (nameRhythm): the same at the pause and the turn. Absent reads 0. */
  nameSeed?: number;
  assistantName: string;
  freeTone: boolean;
  /** Who speaks in the free tone, null when unknown. */
  modelIdentity: string | null;
  thinkingMode: ThinkingMode;
  openMind: boolean;
  /** The personality of the avatar speaking (doc 181 §13.9), 'off' for none. */
  lens: MbtiLens;
  /** The windows the router opens itself, by label. */
  commandLabels: readonly string[];
  /** The phrases the person taught (Settings › Voice). */
  customPhrases: readonly string[];
  /** The To-do and Agenda block for this sentence, '' when there is none. */
  dayBlock: string;
  /** The day block carries the detail (a question about the day), not the header alone. */
  dayDetailed?: boolean;
  /**
   * A small local model answers (`compactVoice`): the header-only day block is
   * dropped and the commands block is the short one. Measured on LFM3 1.7B, the
   * header alone made it recite the To-do count and the next appointment 4 times
   * in 8 unrelated turns, whatever the "do not bring it up" line said. Compact
   * also names both speakers in front of the sentence and replays only the first
   * sentence of its own past answers (replay of the 7 field turns, 3 seeds: the
   * user called Irina 4/21 → 0/21, an earlier answer repeated 9/21 → 4/21).
   */
  compact?: boolean;
  /**
   * The [COMMANDS] block (doc 207, Settings › Harness). Absent = as `compact` says:
   * the short block for a small model, the full one otherwise.
   */
  commands?: 'full' | 'short' | 'off';
  /** A compound sentence already opened this window: the answer is for the rest. */
  opened?: string;  /**
   * How the person wants to be addressed. Absent reads the live preference
   * (Settings › Profile): the pause and the turn read the same value.
   */
  address?: Register | null;
}

/**
 * The person's name as `profile:get` stores it (`userName`, ProfilePage). The orb read
 * `name` from its first version on, a key the profile never had, so it addressed no one.
 *
 * @param profile - What `profile:get` answered, or null
 * @returns The trimmed name, '' when none is known
 */
export function spokenUserName(profile: unknown): string {
  return profileUserName(profile);
}

/** The first sentence of a line, or the whole line when it has no sentence end. */
function firstSentence(s: string): string {
  return (s.match(/^[\s\S]*?[.!?…](?=\s|$)/)?.[0] ?? s).trim();
}

/**
 * The request a spoken answer sends, the developer A/B flag aside (main leaves
 * it out of the comparison).
 *
 * @param i - The inputs, read by the caller at the pause or at the turn
 * @returns The `model:infer` request
 */
/** The [COMMANDS] block of a spoken turn, in the form the person chose (doc 207). */
function spokenCommandsBlock(form: 'full' | 'short' | 'off', i: SpokenTurnInputs): string {
  if (form === 'off') return '';
  return form === 'short' ? buildCompactCommandsBlock(i.lang) : buildCommandsBlock(i.commandLabels, 'spoken', i.customPhrases, i.assistantName, i.lang);
}

export function buildSpokenRequest(i: SpokenTurnInputs) {
  const lang = i.lang ?? 'fr';
  // Effort the question asks for: a long sentence or a reasoning word gets a
  // developed answer, the rest a short spoken one.
  const route = classifyVoiceRoute(i.text);
  // Compact keeps the clock line: the header was the only place the prompt said what day it is.
  const clock = i.dayBlock.match(/^Now: .*$/m)?.[0];
  const dayBlock = i.compact && !i.dayDetailed ? (clock ? `${clock}\n` : '') : i.dayBlock;
  // Compact keeps only the first sentence of its own past answers: replayed whole, LFM3 copied
  // their closing line into every next answer (6 of 7 turns in the field, 2026-11-04).
  // Except the question the person is answering now: cut, « oui, montre-moi » answered
  // nothing the model could see (field 2026-11-25, orbQuestion.ts). Last answer only.
  const answered = i.compact ? answeredOrbQuestion(i.text, i.history) : null;
  const recent = i.history.slice(-6)
    .map((h, k, shown) => {
      if (h.role === 'user') return `User: ${h.content}`;
      if (!i.compact) return `You: ${h.content}`;
      const first = firstSentence(h.content);
      const kept = k === shown.length - 1 && answered && answered !== first ? `${first} … ${answered}` : first;
      return `You: ${kept}`;
    }).join('\n');
  // Compact names both speakers right before the sentence, the last thing read: in the system
  // prompt alone, a note saying « the user named the assistant Irina » made LFM3 call the user Irina.
  // « Ongoing », not « speaking to you now »: that read as a newcomer, and LFM3 greeted them again
  // on later turns (replay, 33 turns: 7 → 3).
  // The typed chat writes the same line (widgets/chat/promptBuilders.compactNamesLine).
  // Then whether THIS answer may say the person's name (nameRhythm): every model gets it.
  const names = (i.compact ? compactNamesLine(i.assistantName, i.userName) : '') + nameTurnLine(i.history, i.userName, i.nameSeed ?? 0);
  // Without the name in front: « Irina, » would be searched as a word.
  const previousUser = previousUserLine(i.history, false, i.assistantName);
  // The lens first, as in the chat's turn prompt (turnPrompt.ts): a stance the rules after it bound.
  const lensBlock = buildLensBlock(i.lens);
  const systemPrompt = (lensBlock ? `${lensBlock}\n\n` : '') + buildSystemPrompt(i.userName, lang, route === 'cloud', i.assistantName,
    { freeTone: i.freeTone, model: i.freeTone ? i.modelIdentity : null, thinkingMode: i.thinkingMode, openMind: i.openMind,
      address: i.address === undefined ? currentRegister() : i.address })
    // The commands this router runs itself: a sentence the gate let through
    // gets the short form to say back, not a denial (field 2026-09-17).
    + spokenCommandsBlock(i.commands ?? (i.compact ? 'short' : 'full'), i)
    + (i.opened ? buildOpenedNote(i.opened) : '')
    + (recent ? `\n\nRecent conversation so far:\n${recent}` : '');
  return {
    // The day block goes to the MODEL prompt only; the retrieval query stays the
    // question, or the backlog would dominate the vector (same split as the
    // chat's composeInferencePrompts).
    prompt: names + (dayBlock ? `${dayBlock}\n${i.text}` : i.text),
    systemPrompt,
    stream: true,
    temperature: 0.7,
    // [DOC-31 §12.5] The memory half is built where the silence's prefetch
    // builds it: main serves that prefetch only to the SAME search.
    ...voiceRetrievalFields(i.text, previousUser, lang),
    // [TALK-GATE] A small local model recites the memories it is handed on small
    // talk (LFM3 1.7B, benchq 0baa: 11/30 answers, 0/30 without the block). Main
    // asks the decision model about THIS sentence alone and leaves the block out
    // when it is conversation (main/retrieval/talkGate). Not a search setting:
    // the prefetch never runs on a local route, so its key does not carry it.
    ...(i.compact ? { talkGate: { sentence: i.text } } : {}),
  };
}
