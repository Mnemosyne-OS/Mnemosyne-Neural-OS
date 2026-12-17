// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * summaryPlan — cutting a transcript into something a model can read, and
 * telling the truth about what it costs.
 *
 * An hour of conversation does not fit in one prompt, and stuffing it in with
 * a bigger context window is the expensive way to get a worse answer: the
 * middle of a long prompt is where models stop paying attention. So the
 * transcript is summarised in PASSES — each stretch on its own, then one pass
 * over those summaries. That is also what makes the price knowable before
 * anybody presses anything: the number of calls is a property of the cut, not
 * a surprise that arrives with the bill.
 *
 * 🚨 Two different numbers, and they must never wear the same clothes. The
 * ESTIMATE is arithmetic on characters, made before the fact. The COST is read
 * from the app's own call journal afterwards. An interface that shows one and
 * calls it the other is lying in whichever direction is convenient.
 *
 * @module widgets/recorder/summaryPlan
 */

/**
 * How much transcript goes into one pass.
 *
 * Characters, not tokens: this module can count characters exactly and can
 * only guess at tokens. Big enough that a stretch holds a subject, small
 * enough to stay away from the middle of any context window.
 */
export const CHUNK_CHARS = 6_000;

/** Below this there is nothing to cut: one pass and no reduce. */
export const SINGLE_PASS_CHARS = 8_000;

export interface SummaryChunk {
  /** Indices into the turn list, `[from, to)`. */
  from: number;
  to: number;
  chars: number;
}

export interface SummaryPlan {
  chunks: SummaryChunk[];
  totalChars: number;
  /** Chunks, plus the one pass that reads them — what will actually be spent. */
  calls: number;
  /** A short transcript is summarised whole; there is nothing to reduce. */
  singlePass: boolean;
}

interface PlannableTurn { text: string }

/**
 * Cut the thread into passes.
 *
 * 🚨 A turn is never split. Half a sentence summarised on its own is how a
 * summary invents what the other half said.
 */
export function planSummary(
  turns: readonly PlannableTurn[],
  opts: { chunkChars?: number } = {},
): SummaryPlan {
  const limit = opts.chunkChars ?? CHUNK_CHARS;
  const totalChars = turns.reduce((n, t) => n + t.text.length, 0);
  if (turns.length === 0) {
    return { chunks: [], totalChars: 0, calls: 0, singlePass: true };
  }
  if (totalChars <= SINGLE_PASS_CHARS) {
    return {
      chunks: [{ from: 0, to: turns.length, chars: totalChars }],
      totalChars, calls: 1, singlePass: true,
    };
  }
  const chunks: SummaryChunk[] = [];
  let from = 0;
  let chars = 0;
  turns.forEach((turn, i) => {
    // Checked BEFORE the turn joins, so a single turn longer than the limit
    // stays whole rather than being cut mid-phrase.
    if (chars > 0 && chars + turn.text.length > limit) {
      chunks.push({ from, to: i, chars });
      from = i;
      chars = 0;
    }
    chars += turn.text.length;
  });
  if (chars > 0) chunks.push({ from, to: turns.length, chars });
  // The reduce pass reads every chunk summary, so it is one more call.
  return { chunks, totalChars, calls: chunks.length + 1, singlePass: false };
}

/**
 * Characters → tokens, as a RULE OF THUMB.
 *
 * ⚠️ Four characters per token is the commonly quoted ratio for English and it
 * is wrong for everything else, code and accented languages most of all.
 * Nothing here measures a tokenizer. It exists to size an estimate that the
 * interface labels as an estimate, and it is replaced by the journal's real
 * figures the moment there are any.
 */
export function roughTokens(chars: number): number {
  return Math.max(0, Math.round(chars / 4));
}

/** One entry of the app's call journal, as `model:getCallLog` returns it. */
export interface CostEntry {
  ts: number;
  route: 'byok' | 'sponsored' | 'local' | 'selfhosted';
  costUsd: number | null;
  billedUsdMicro?: number;
  tokensIn?: number;
  tokensOut?: number;
}

export interface MeasuredCost {
  /** Calls found in the window. */
  calls: number;
  /**
   * 🎭 null is "nothing here has a price", which is the ordinary answer on a
   * local model and on a sponsored call the gate did not price. It is NEVER 0:
   * a zero says the work was free, and free is a claim.
   */
  usd: number | null;
  /** Some calls in the window had no price — the sum is a floor, not a total. */
  floor: boolean;
  /**
   * Calls in the window we did not make.
   *
   * 🚨 The window is time, and time is shared: the person can ask the chat
   * something while a summary runs. When this is above zero the figure belongs
   * to more than this job, and the interface has to say so rather than quietly
   * present somebody else's spending as the price of a summary.
   */
  foreign: number;
  /** Local calls, which cost time rather than money. Counted, never priced. */
  localCalls: number;
}

/**
 * What the calls made since `sinceTs` actually cost.
 *
 * `expectedCalls` is what the plan said we would spend. Anything beyond it in
 * the window is somebody else's.
 */
export function measureCost(
  entries: readonly CostEntry[],
  sinceTs: number,
  expectedCalls: number,
): MeasuredCost {
  const window = entries.filter(e => e.ts >= sinceTs);
  let usd: number | null = null;
  let floor = false;
  let localCalls = 0;
  for (const e of window) {
    if (e.route === 'local') { localCalls += 1; continue; }
    const priced = e.costUsd != null
      ? e.costUsd
      : e.billedUsdMicro != null ? e.billedUsdMicro / 1_000_000 : null;
    if (priced == null) { floor = true; continue; }
    usd = (usd ?? 0) + priced;
  }
  return {
    calls: window.length,
    usd,
    // A sum of nothing is not a floor, it is an absence.
    floor: floor && usd !== null,
    foreign: Math.max(0, window.length - expectedCalls),
    localCalls,
  };
}

// ── What the model is asked ─────────────────────────────────────────────────
/**
 * How much background the person may write.
 *
 * 🚨 It is not a display limit. The context is repeated in EVERY call — a
 * paragraph of it on a two-hour conversation is paid for a dozen times over —
 * so it is capped, counted, and shown inside the estimate like everything
 * else on that screen.
 */
export const CONTEXT_MAX_CHARS = 600;

/**
 * What an echoed line is marked with in the text the model reads.
 *
 * 🚨 Not a locale string, and it lives next to the rule that explains it. The
 * rules are written in English whatever language the conversation is in; a
 * mark translated to "écho" while the sentence explaining it still said
 * "[echo]" would be a rule pointing at nothing, on exactly the lines whose
 * attribution is most fragile.
 */
export const ECHO_MARK = 'echo';

/**
 * 🚨 The rules every prompt carries, because each one is a way a summary
 * betrays the thing it summarises:
 *
 *  - it must not INVENT. A transcript is already a guess about what was said;
 *    a model that fills the gaps produces a document that reads as a record.
 *  - it must not TRANSLATE. Summarising a French meeting into English loses
 *    the words people will search for, and quietly asserts they spoke English.
 *  - it must not NAME. Measured on a real recording: handed lines with no
 *    speaker on them, a model called one of the speakers Sarah — a name that
 *    was never said, in a note that reads like a record of who said what. The
 *    labels are the only names that exist, and the only other source of a name
 *    is a person's own typed context.
 */
const RULES = [
  'Write in the SAME language as the transcript. Never translate.',
  'Use only what is in the text. If something is unclear, say it is unclear.',
  'Never invent names, numbers, dates or decisions.',
  'Every line of the transcript starts with a timecode and the label of the track it was '
  + 'recorded on. Those labels are the only speaker names that exist. Keep them exactly as '
  + 'they are, and never write a personal name unless it is spoken in the transcript itself '
  + 'or given in the context block.',
  `A line marked [${ECHO_MARK}] is the other track coming back through the microphone: the `
  + 'same sentence heard twice, never a second person saying it.',
].join(' ');

/**
 * What the person typed about their own conversation, fenced.
 *
 * 🚨 Fenced and INTRODUCED, because the model is otherwise free to read it as
 * something that was said — and a note that quotes the background as dialogue
 * is the invention this whole change exists to stop. It is also the only thing
 * on the screen that may legitimately introduce a name, so the transcript is
 * given the last word where the two disagree.
 *
 * 🎭 No context is no block at all. An empty fence is a prompt telling the
 * model there is background, and then showing it none.
 */
export function contextBlock(context?: string): string {
  const text = (context ?? '').trim();
  if (!text) return '';
  return '\n\nCONTEXT. The person who recorded this wrote the following about it. It is '
    + 'background, NOT something that was said in the conversation: use it to know who is '
    + 'speaking and what this is about, and never quote it as speech. Where it disagrees '
    + `with the transcript, the transcript wins.\n"""\n${text}\n"""`;
}

/** One stretch of a long conversation, read on its own. */
export function buildChunkPrompt(
  text: string, index: number, total: number, context?: string,
): { systemPrompt: string; prompt: string } {
  return {
    systemPrompt: `You summarise one stretch of a conversation transcript. ${RULES} `
      + 'Answer with short bullet points: what was said, by whom using the transcript '
      + 'labels, and any decision, number or name that appears. No preamble.',
    prompt: `Stretch ${index + 1} of ${total}.${contextBlock(context)}\n\n${text}`,
  };
}

/**
 * The note itself — from the transcript when it is short enough to read whole,
 * from the stretch summaries when it is not.
 *
 * 🚨 ONE builder for both, because the shape of a note must not depend on how
 * long the conversation was. It did: a short recording went to the model with
 * the stretch prompt and came back as loose bullet points with no title and
 * nobody named, while a long one came back as a note. Same screen, same
 * button, two documents.
 */
export function buildNotePrompt(
  body: string,
  opts: { fromStretches?: boolean; context?: string } = {},
): { systemPrompt: string; prompt: string } {
  const source = opts.fromStretches
    ? 'You assemble one note from summaries of consecutive stretches of a single conversation.'
    : 'You write one note from the transcript of a conversation.';
  return {
    systemPrompt: `${source} ${RULES} `
      + 'Answer in Markdown, in the language of the conversation: a "# " title of a few '
      + 'words; then one line naming who took part, using the transcript labels and the '
      + 'names the context gives them — and saying a speaker is unnamed when nobody named '
      + 'them; then a short paragraph on what the conversation was about; then a section '
      + 'for the decisions, one for what has to be done and one for the open questions, '
      + 'each heading written in the language of the conversation, and DROP any of those '
      + 'three that would be empty rather than writing "none". No preamble.',
    prompt: `${contextBlock(opts.context).replace(/^\n\n/, '')}\n\n${body}`.trim(),
  };
}

/**
 * What the whole job will read, in characters.
 *
 * 🚨 The context is counted ONCE PER CALL, which is what it costs. Counting it
 * once would be an estimate of a job nobody is about to run.
 */
export function estimateChars(plan: SummaryPlan, contextChars: number): number {
  return plan.totalChars + Math.max(0, contextChars) * plan.calls;
}
