// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbQuestion.ts — the question the orb just asked, when the person's sentence
 * answers it.
 *
 * Field 2026-11-25 15:15 (LFM3 1.7B, compact prompt): the orb closed on « Tu
 * veux que je te montre tes tâches ? », the person said « oui, montre-moi »,
 * and the orb no longer knew what it had offered. Two cuts made it forget:
 * the compact history replays only the FIRST sentence of a past answer (the
 * offer is almost always the last one), and the day block's detail is decided
 * on the person's sentence alone, which names no task.
 *
 * The rule is deterministic, so it costs nothing and is never late: the last
 * line of the history is the orb's, its last sentence ends with « ? », and the
 * person's sentence is short and not itself a question. A long sentence is a new topic, and the orb's
 * question is then left out: replayed on every turn, LFM3 copied its closing
 * line into the next answers (6 of 7 field turns, 2026-11-04).
 */
import { FOLLOW_UP_WORD_THRESHOLD } from './voiceComplexity';

/** A line of the orb's own history, as far as this module needs it. */
interface HistoryLine { role: string; content: string }

/** A question mark in the app's seven languages: Latin, full-width (zh, ja), Arabic. */
const QUESTION_MARK = /[?？؟]$/;
/** What may follow the question mark and still close the line: quotes, brackets, markdown, emoji. */
const CLOSERS = /[\s"'»”)\]*_\p{Extended_Pictographic}\u{FE0F}]+$/u;
/**
 * Where a sentence ends inside a line: an end mark FOLLOWED BY A SPACE, so
 * « 14.30 » or « useLicensed.ts » is no end, or a full-width mark, which takes no space.
 */
const SENTENCE_END = /[.!?…؟]+["'»”)]*\s+|[。！？]+/gu;

/**
 * The orb's last sentence when it is a question, or null.
 *
 * Verifier pass 2026-11-25: a split on every dot cut « Il est 14.30, tu veux un
 * rappel ? » to « 30, tu veux un rappel ? », and a question followed by « » »,
 * an emoji or « ？ » was missed.
 *
 * @param line - One of the orb's answers
 * @returns The closing question, trimmed, or null
 */
export function closingQuestion(line: string): string | null {
  const tail = line.trim().replace(CLOSERS, '');
  if (!QUESTION_MARK.test(tail)) return null;
  let start = 0;
  for (const m of tail.slice(0, -1).matchAll(SENTENCE_END)) start = (m.index ?? 0) + m[0].length;
  return tail.slice(start).trim() || null;
}

/** Han, kana: a script written without spaces, where a « word » is about two characters. */
const NO_SPACE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

/** The person's sentence in words, counted between spaces, or by characters in a script without them. */
function wordCount(text: string): number {
  const spaced = text.trim().split(/\s+/).filter(Boolean).length;
  const glyphs = text.match(NO_SPACE_SCRIPT)?.length ?? 0;
  return glyphs ? Math.max(spaced, Math.ceil(glyphs / 2)) : spaced;
}

/**
 * The question the orb left open, before the person has answered: what Whisper
 * is given as the text spoken before the reply, so « oui, montre-moi » is not
 * heard as « oui, mon trop mal est là » (field 2026-11-25).
 *
 * @param history - The orb's history, its last line the orb's own answer
 * @returns The orb's closing question, or null when the last line is not the orb's or ends otherwise
 */
export function openOrbQuestion(history: readonly HistoryLine[]): string | null {
  const last = history[history.length - 1];
  return last && last.role !== 'user' ? closingQuestion(last.content) : null;
}

/**
 * The question the person's sentence answers, or null.
 *
 * @param text - The person's sentence
 * @param history - The orb's history WITHOUT that sentence
 * @returns The orb's closing question when the sentence is a short reply to it
 */
export function answeredOrbQuestion(text: string, history: readonly HistoryLine[]): string | null {
  const last = history[history.length - 1];
  if (!last || last.role === 'user') return null;
  // Counted between spaces, as voiceRagQuery counts a follow-up (by characters in zh/ja).
  const words = wordCount(text);
  if (words === 0 || words >= FOLLOW_UP_WORD_THRESHOLD) return null;
  // A question back (« tu m'entends ? ») asks something else; it is not the answer.
  if (QUESTION_MARK.test(text.trim().replace(CLOSERS, ''))) return null;
  // An order (« ouvre Atlas », « raconte-moi une blague ») is a new request, not
  // the answer: Tony's decision of 2026-11-25, after the verifier counted at
  // least 53 of 197 real short turns that were not answers.
  if (isCommand(text)) return null;
  return closingQuestion(last.content);
}

/**
 * Verbs that start an order in fr/en/es. « Montre », « lis », « dis » are NOT
 * here: « montre-moi », « lis-les », « dis-moi » are how an offer is accepted.
 */
const COMMAND_START = /^(ouvre|ouvrez|ferme|fermez|lance|lancez|mets|mettez|raconte|racontez|joue|jouez|arr[eê]te|arr[eê]tez|cr[eé]e|cr[eé]ez|ajoute|ajoutez|cherche|cherchez|appelle|appelez|envoie|envoyez|[eé]teins|allume|open|close|launch|start|play|stop|create|add|search|call|send|turn|tell me a|abre|cierra|lanza|pon|cuenta|juega|para|crea|a[nñ]ade|busca|llama|env[ií]a|apaga|enciende)(?=[\s,.!-]|$)/i;

/** The person's sentence starts with an order (COMMAND_START). */
export function isCommand(text: string): boolean {
  return COMMAND_START.test(text.trim());
}

/** A refusal in fr/en/es: what the person says to turn an offer down. */
const REFUSAL_START = /^(non|nan|no|nope|nah|pas maintenant|pas la peine|plus tard|laisse tomber|not now|later|never mind|ahora no|m[aá]s tarde|d[eé]jalo)(?=[\s,.!-]|$)/i;

/** The person's sentence turns the offer down (REFUSAL_START). */
export function isRefusal(text: string): boolean {
  return REFUSAL_START.test(text.trim());
}

/**
 * The text the day block is routed on (chat/dayContext.routeDayContext), for the
 * orb and the typed chat alike: the orb's question in front of a short reply to
 * it, so « oui, montre-moi » after « tu veux voir tes tâches ? » gets the detail.
 * A refusal is routed on its own words: « non merci » does not load the tasks
 * (Tony's decision of 2026-11-25).
 *
 * @param text - The person's sentence
 * @param history - The conversation WITHOUT that sentence
 * @returns The text to route, and the question it carries (null when none)
 */
export function dayRouteText(text: string, history: readonly HistoryLine[]): { text: string; answered: string | null } {
  const answered = answeredOrbQuestion(text, history);
  return answered && !isRefusal(text) ? { text: `${answered}\n${text}`, answered } : { text, answered: null };
}
