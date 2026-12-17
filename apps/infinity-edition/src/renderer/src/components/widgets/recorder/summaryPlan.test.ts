// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * summaryPlan.test — the cut, and the two numbers that must never be confused.
 *
 * 🚨 The estimate is arithmetic made before the fact. The cost is read from the
 * journal afterwards. Most of this file is about the second one refusing to
 * round an unknown down to zero, or to hand somebody else's spending over as
 * the price of a summary.
 */
import { describe, it, expect } from 'vitest';
import {
  CHUNK_CHARS, CONTEXT_MAX_CHARS, ECHO_MARK, buildChunkPrompt, buildNotePrompt, contextBlock,
  estimateChars, measureCost, planSummary, roughTokens, type CostEntry,
} from './summaryPlan';

const turn = (chars: number) => ({ text: 'x'.repeat(chars) });

describe('cutting the transcript', () => {
  it('does not cut a short one at all', () => {
    const plan = planSummary([turn(2_000), turn(2_000)]);
    expect(plan.singlePass).toBe(true);
    expect(plan.chunks).toHaveLength(1);
    // 🚨 One call, not two: there is nothing to reduce, and charging a second
    // pass to summarise a single summary is spending for a ritual.
    expect(plan.calls).toBe(1);
  });

  it('counts the reduce pass in what it will spend', () => {
    const plan = planSummary(Array.from({ length: 20 }, () => turn(1_000)));
    expect(plan.singlePass).toBe(false);
    expect(plan.calls).toBe(plan.chunks.length + 1);
  });

  it('never splits a turn', () => {
    // 🚨 Half a sentence summarised on its own is how a summary invents what
    // the other half said.
    const turns = Array.from({ length: 30 }, (_, i) => turn(400 + i));
    const plan = planSummary(turns);
    const covered = plan.chunks.flatMap(c => Array.from(
      { length: c.to - c.from }, (_, k) => c.from + k));
    expect(covered).toEqual(turns.map((_, i) => i));
  });

  it('keeps a single over-long turn whole rather than cutting mid-phrase', () => {
    const plan = planSummary([turn(200), turn(CHUNK_CHARS * 3), turn(200)]);
    const big = plan.chunks.find(c => c.chars >= CHUNK_CHARS * 3);
    expect(big).toBeTruthy();
    expect(big!.to - big!.from).toBe(1);
  });

  it('measures the characters it will actually send', () => {
    const plan = planSummary([turn(1_000), turn(2_500)]);
    expect(plan.totalChars).toBe(3_500);
    expect(plan.chunks.reduce((n, c) => n + c.chars, 0)).toBe(3_500);
  });

  it('spends nothing on nothing', () => {
    expect(planSummary([])).toMatchObject({ calls: 0, totalChars: 0, chunks: [] });
  });
});

describe('the rough token count', () => {
  it('is arithmetic on characters and says so by being crude', () => {
    expect(roughTokens(4_000)).toBe(1_000);
    expect(roughTokens(0)).toBe(0);
  });
});

describe('what it really cost', () => {
  const e = (over: Partial<CostEntry> = {}): CostEntry =>
    ({ ts: 1_000, route: 'byok', costUsd: 0.01, ...over });

  it('sums the calls it can price', () => {
    const c = measureCost([e(), e({ costUsd: 0.02 })], 0, 2);
    expect(c.calls).toBe(2);
    expect(c.usd).toBeCloseTo(0.03);
    expect(c.floor).toBe(false);
  });

  it('ignores anything before the job started', () => {
    const c = measureCost([e({ ts: 10 }), e({ ts: 500 })], 100, 1);
    expect(c.calls).toBe(1);
  });

  it('is null, not zero, when nothing in the window has a price', () => {
    // 🎭 The ordinary answer on a local model. A zero would say the work was
    // free, and free is a claim about money nobody measured.
    const c = measureCost([e({ route: 'local', costUsd: null })], 0, 1);
    expect(c.usd).toBeNull();
    expect(c.localCalls).toBe(1);
  });

  it('marks the sum as a FLOOR when some calls had no price', () => {
    const c = measureCost([e(), e({ route: 'sponsored', costUsd: null })], 0, 2);
    expect(c.usd).toBeCloseTo(0.01);
    expect(c.floor).toBe(true);
  });

  it('does not call an absence a floor', () => {
    // Nothing priced at all is not "at least nothing".
    const c = measureCost([e({ route: 'sponsored', costUsd: null })], 0, 1);
    expect(c.usd).toBeNull();
    expect(c.floor).toBe(false);
  });

  it('takes a sponsored debit when that is the only real figure there is', () => {
    const c = measureCost([e({ route: 'sponsored', costUsd: null, billedUsdMicro: 25_000 })], 0, 1);
    expect(c.usd).toBeCloseTo(0.025);
    expect(c.floor).toBe(false);
  });

  it('counts the calls it did NOT make, so the figure can be disowned', () => {
    // 🚨 The window is time, and time is shared: somebody can ask the chat
    // something while a summary runs. Presenting their spending as the price
    // of this summary is the quiet version of making a number up.
    const c = measureCost([e(), e(), e()], 0, 2);
    expect(c.foreign).toBe(1);
  });

  it('never reports a negative stranger count', () => {
    expect(measureCost([e()], 0, 5).foreign).toBe(0);
  });
});

describe('what the model is told', () => {
  it('forbids the invention this whole prompt exists for', () => {
    // 🚨 Measured on a real recording: handed lines with no speaker on them, a
    // model called one of the speakers "Sarah".
    for (const p of [
      buildChunkPrompt('body', 0, 2).systemPrompt,
      buildNotePrompt('body').systemPrompt,
      buildNotePrompt('body', { fromStretches: true }).systemPrompt,
    ]) {
      expect(p).toMatch(/never write a personal name/i);
      expect(p).toMatch(/Never translate/i);
      expect(p).toMatch(/Never invent names/i);
    }
  });

  it('explains the echo mark it will actually see', () => {
    // 🪤 A rule pointing at a mark that is spelled differently is a rule
    // pointing at nothing, on the lines whose attribution is most fragile.
    expect(buildNotePrompt('body').systemPrompt).toContain(`[${ECHO_MARK}]`);
  });

  it('asks for the same document from a transcript and from stretch summaries', () => {
    const fromText = buildNotePrompt('body').systemPrompt;
    const fromParts = buildNotePrompt('body', { fromStretches: true }).systemPrompt;
    for (const p of [fromText, fromParts]) {
      expect(p).toMatch(/naming who took part/i);
      expect(p).toMatch(/DROP any of those three/);
    }
    // Only the first sentence differs: where the words came from.
    expect(fromText).not.toBe(fromParts);
  });

  it('asks for the headings in the language of the conversation', () => {
    // A French meeting used to come back with French headings whatever it was
    // in, because they were spelled out in the prompt.
    const p = buildNotePrompt('body').systemPrompt;
    expect(p).toMatch(/in the language of the conversation/i);
    expect(p).not.toContain('Décisions');
  });
});

describe('the background somebody types', () => {
  it('is introduced as background and fenced off from the speech', () => {
    const block = contextBlock('Appel client. Moi et Léa.');
    expect(block).toContain('Appel client. Moi et Léa.');
    expect(block).toMatch(/NOT something that was said/);
    // 🚨 The transcript has the last word: the context may name people, it may
    // not rewrite what they said.
    expect(block).toMatch(/the transcript wins/i);
  });

  it('is nothing at all when nobody wrote one', () => {
    // 🎭 An empty fence tells the model there is background, then shows none.
    expect(contextBlock(undefined)).toBe('');
    expect(contextBlock('   \n ')).toBe('');
  });

  it('travels with every call, which is why it is capped', () => {
    expect(buildChunkPrompt('body', 0, 3, 'who is who').prompt).toContain('who is who');
    expect(buildNotePrompt('body', { context: 'who is who' }).prompt).toContain('who is who');
    expect(CONTEXT_MAX_CHARS).toBeGreaterThan(0);
  });

  it('leaves the body alone when there is no context', () => {
    expect(buildNotePrompt('BODY').prompt).toBe('BODY');
  });
});

describe('the estimate', () => {
  it('counts the context once per call, because that is what it costs', () => {
    const plan = planSummary(Array.from({ length: 20 }, () => turn(1_000)));
    expect(estimateChars(plan, 100)).toBe(plan.totalChars + 100 * plan.calls);
  });

  it('is the transcript alone when there is no context', () => {
    const plan = planSummary([turn(500)]);
    expect(estimateChars(plan, 0)).toBe(plan.totalChars);
  });

  it('refuses to make a job look smaller than it is', () => {
    // A negative count is not a discount.
    const plan = planSummary([turn(500)]);
    expect(estimateChars(plan, -500)).toBe(plan.totalChars);
  });
});
