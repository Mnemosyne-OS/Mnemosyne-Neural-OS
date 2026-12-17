// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * judgeRun — the model passes of the My Day screen (doc 282 §6.2-6.4): the
 * verdicts by topic, « Ce qu'il faut retenir », and the « → Pour toi » line.
 *
 * Asked by the person (a button), never on its own: the engine is the one in
 * Settings (local or cloud, `model.infer` without `forceMode`), and a pass on
 * credits must not start behind anyone's back.
 *
 * The cost is MEASURED from the app's call journal (`model.getCallLog`), as
 * the conversation summary does: `usd` is null when nothing was priced, never
 * 0, and calls in the window that were not ours are counted apart.
 *
 * « → Pour toi » reads the memory through `memory.recallLocal`, which leaves
 * MAXIMUM vaults out in main (doc 77 says the chat's own block covers chat RAG
 * only, so this path needed one of its own: this one).
 *
 * @module widgets/agenda/myDay/judgeRun
 */
import { measureCost, type MeasuredCost } from '../../recorder/summaryPlan';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { creditRefusalOf, type CreditRefusal } from '../../../../lib/creditRefusal';
import type { HeadlineGroup } from './watchModel';
import {
  judgePrompt, readRetain, readVerdicts, retainPrompt, JUDGE_BATCH, type RetainPoint, type Verdict,
} from './judgeModel';

/** One pass may take a local model a while; the summary uses the same ceiling. */
const PASS_TIMEOUT_MS = 300_000;
/** Groups given to « Ce qu'il faut retenir ». */
export const RETAIN_GROUPS = 12;
/**
 * Subjects one sorting pass reads (6 calls of 15). Those beyond are NOT judged
 * and the module says how many (cold review: 280 of 325 real subjects were
 * silently left unread at the old 45).
 */
export const JUDGE_MAX = 90;

interface Inferred { success?: boolean; text?: string; error?: string; errorCode?: string }

/**
 * A pass the model refused. The message stays the reply's own sentence (what
 * the screen prints); `code` keeps the raw `errorCode`, the only thing a
 * refusal for want of credit is read from.
 */
export class PassError extends Error {
  constructor(message: string, readonly code: string | undefined) {
    super(message);
    this.name = 'PassError';
  }
}

/** Why a failed pass is one that buying Mnemosyne credit fixes, or null. */
export function creditRefusalOfPass(err: unknown): CreditRefusal | null {
  return err instanceof PassError ? creditRefusalOf(err.code) : null;
}

async function infer(systemPrompt: string, prompt: string, maxTokens: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const res = await Promise.race([
    window.mnemo.model.infer({
      prompt, systemPrompt, stream: false, disableRAG: true, temperature: 0, maxTokens, receiptSurface: 'my-day',
    }) as Promise<Inferred | undefined>,
    new Promise<'timeout'>((r) => { timer = setTimeout(() => r('timeout'), PASS_TIMEOUT_MS); }),
  ]).finally(() => clearTimeout(timer));
  if (res === 'timeout') throw new Error('PASS_TIMEOUT');
  if (!res || res.success === false || typeof res.text !== 'string') throw new PassError(res?.error ?? 'PASS_FAILED', res?.errorCode);
  return res.text;
}

async function costSince(startedAt: number, calls: number): Promise<MeasuredCost | 'unread'> {
  try {
    const log = await window.mnemo.model.getCallLog(200);
    return log?.success && log.data ? measureCost(log.data.entries, startedAt, calls) : 'unread';
  } catch (err) {
    console.warn('[MY-DAY] call journal not read:', err instanceof Error ? err.message : err);
    return 'unread';
  }
}

export interface JudgeResult {
  verdicts: Map<string, Verdict>;
  cost: MeasuredCost | 'unread';
  /**
   * Set when a batch was refused for want of Mnemosyne credit: the rows say
   * « non vérifié » one by one, the module draws the packs once.
   */
  credit: CreditRefusal | null;
}

/**
 * Judges the groups by batches. A batch that fails marks its groups
 * « non vérifié » with the reason; the other batches still run.
 */
export async function runJudge(groups: readonly HeadlineGroup[], topics: readonly string[]): Promise<JudgeResult> {
  const startedAt = Date.now();
  const verdicts = new Map<string, Verdict>();
  let calls = 0;
  let credit: CreditRefusal | null = null;
  for (let i = 0; i < groups.length; i += JUDGE_BATCH) {
    const batch = groups.slice(i, i + JUDGE_BATCH);
    const { system, prompt } = judgePrompt(batch, topics);
    calls += 1;
    try {
      const answer = await infer(system, prompt, 1_500);
      for (const [k, v] of readVerdicts(answer, batch, topics)) verdicts.set(k, v);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.warn('[MY-DAY] a verdict batch failed:', reason);
      for (const g of batch) verdicts.set(g.key, { kind: 'unverified', reason });
      credit = credit ?? creditRefusalOfPass(err);
    }
  }
  return { verdicts, cost: await costSince(startedAt, calls), credit };
}

export interface ForYou {
  vault: string;
  excerpt: string;
}

export interface RetainResult {
  points: Array<RetainPoint & { forYou: ForYou | null }>;
  /** Vaults the memory left out because they are MAXIMUM, counted, never named. */
  withheld: number;
  cost: MeasuredCost | 'unread';
}

/** « Ce qu'il faut retenir », then one memory read per point for « → Pour toi ». */
export async function runRetain(groups: readonly HeadlineGroup[], lang: string): Promise<RetainResult> {
  const startedAt = Date.now();
  const top = groups.slice(0, RETAIN_GROUPS);
  const { system, prompt } = retainPrompt(top, lang);
  const answer = await infer(system, prompt, 1_200);
  const points = readRetain(answer, top);
  const cost = await costSince(startedAt, 1);
  let withheld = 0;
  const out: RetainResult['points'] = [];
  for (const p of points) {
    let forYou: ForYou | null = null;
    try {
      const res = await withIpcTimeout(window.mnemo.memory.recallLocal({ kind: 'topic', text: p.text, limit: 2 }), 'memory.recallLocal');
      if (res?.success && res.data) {
        withheld = Math.max(withheld, res.data.withheld ?? 0);
        const line = res.data.lines[0];
        if (line?.excerpt) forYou = { vault: line.vault, excerpt: line.excerpt.slice(0, 240) };
      }
    } catch (err) {
      // No memory line is no « → Pour toi » line: the point stands without it.
      console.warn('[MY-DAY] memory not read for a point:', err instanceof Error ? err.message : err);
    }
    out.push({ ...p, forYou });
  }
  return { points: out, withheld, cost };
}
