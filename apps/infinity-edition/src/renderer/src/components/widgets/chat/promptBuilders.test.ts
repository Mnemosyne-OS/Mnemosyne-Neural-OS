// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * promptBuilders.test.ts — persona system prompt + rolling context window.
 * The system prompt feeds every chat inference; the context builder bounds
 * the prompt size (last 10 messages) and injects focused-node context.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildSystemPrompt, buildContextPrompt, buildWebContext, composeInferencePrompts, applyKnowledgeMode, applyVoiceMode, applyCompanionVoice, applyExternalSourceMode, OPEN_MIND_SUFFIX, CLOSED_MIND_SUFFIX, VOICE_MODE_SUFFIX, NO_EXTERNAL_SOURCE_SUFFIX, DAY_CONTEXT_EXCEPTION, RECALL_VOICE, COMPANION_VOICE_SUFFIX, MEMORY_PROVENANCE_SUFFIX } from './promptBuilders';
import type { Message } from './chatTypes';
import type { WebSource } from '../WebSourcesPanel';

describe('buildSystemPrompt', () => {
  beforeEach(() => localStorage.clear());

  it('uses the profile names and answers in French for lang=fr', () => {
    const prompt = buildSystemPrompt({ userName: 'Seb', ai: { name: 'Mnémo' } }, 'fr');
    expect(prompt).toContain('Tu es Mnémo');
    expect(prompt).toContain('Seb');
    expect(prompt).toContain('Réponds en français');
  });

  it('answers in Spanish for lang=es', () => {
    const prompt = buildSystemPrompt({ userName: 'Seb', ai: { name: 'Mnémo' } }, 'es');
    expect(prompt).toContain('Eres Mnémo');
    expect(prompt).toContain('Seb');
    expect(prompt).toContain('Responde en español');
  });

  it('falls back to defaults and English otherwise', () => {
    const prompt = buildSystemPrompt(null, 'en');
    expect(prompt).toContain('You are Mnemosyne');
    expect(prompt).toContain('User');
    expect(prompt).toContain('Reply in English');
  });

  it('does NOT leak Neural Graph display settings into the prompt', () => {
    localStorage.setItem('mnemo:graph_prime_family', 'mersenne');
    localStorage.setItem('mnemo:graph_topology', 'klein');
    const prompt = buildSystemPrompt(null, 'en');
    expect(prompt).not.toMatch(/prime|modulation|topology|neural graph/i);
    expect(prompt).not.toContain('mersenne');
    expect(prompt).toContain('Ground your answers');
  });
});

describe('buildContextPrompt', () => {
  const msg = (role: 'user' | 'mnemosyne', content: string, extra: Partial<Message> = {}): Message =>
    ({ role, content, ...extra });

  it('returns just the new message when history is empty', () => {
    expect(buildContextPrompt([], 'hello')).toBe('hello');
  });

  it('keeps only the last 10 relevant messages', () => {
    const history = Array.from({ length: 15 }, (_, i) => msg('user', `m${i}`));
    const prompt = buildContextPrompt(history, 'new');
    expect(prompt).not.toContain('m4');   // truncated
    expect(prompt).toContain('m5');       // first kept
    expect(prompt).toContain('m14');
    expect(prompt.endsWith('User: new')).toBe(true);
  });

  it('skips streaming and error messages', () => {
    const history = [
      msg('mnemosyne', 'partial', { streaming: true }),
      msg('mnemosyne', 'boom', { error: true }),
      msg('user', 'kept'),
    ];
    const prompt = buildContextPrompt(history, 'new');
    expect(prompt).not.toContain('partial');
    expect(prompt).not.toContain('boom');
    expect(prompt).toContain('kept');
  });

  it('replays an earlier reply as its answer, without its <think> block', () => {
    const history = [
      msg('user', 'test de fonctionnement'),
      msg('mnemosyne', '<think>\nThe user asks: "test de fonctionnement". We have no memory.\n</think>\nTu peux préciser ?'),
    ];
    const prompt = buildContextPrompt(history, 'dis moi ce que tu sais sur nexus legal');
    expect(prompt).toBe('User: test de fonctionnement\nMnemosyne: Tu peux préciser ?\nUser: dis moi ce que tu sais sur nexus legal');
  });

  it('leaves out a reply stopped inside its thought, and keeps a user line that quotes a tag', () => {
    const history = [
      msg('user', 'what does <think> do?'),
      msg('mnemosyne', '<think>Let me check the'),
    ];
    const prompt = buildContextPrompt(history, 'new');
    expect(prompt).toBe('User: what does <think> do?\nUser: new');
  });

  it('injects the focused-node context block for the new message', () => {
    const node = { label: 'EmbedEngine', vaultId: 'dev', vaultName: 'DEV', spineType: 'ARCHITECTURE', vectorDim: '768', degree: 4 };
    const prompt = buildContextPrompt([], 'explain this', node);
    expect(prompt).toContain('[Focused Node Context]');
    expect(prompt).toContain('Label: EmbedEngine');
    expect(prompt).toContain('Spine Type: ARCHITECTURE');
  });
});

describe('composeInferencePrompts (RAG query must not be polluted by web)', () => {
  const webSources: WebSource[] = [
    { title: 'Generic NFT article', url: 'https://example.com/nft', snippet: 'lots of unrelated web text about NFTs '.repeat(50) },
  ];

  it('uses the question as the RAG query — never the web block nor the rolling context', () => {
    const question = '¿qué es el concepto de NFT de triple valor?';
    // basePrompt carries prior turns (e.g. the assistant greeting) — must NOT leak
    // into the RAG query, or the greeting dominates the query vector.
    const history = [{ role: 'mnemosyne' as const, content: 'Hola. Estoy despierta. ¿Qué ocupa tu mente?' }];
    const basePrompt = buildContextPrompt(history, question);
    const webBlock = buildWebContext('NFT triple value', webSources);
    const { prompt, ragQuery } = composeInferencePrompts(webBlock, basePrompt, question);

    // Regression: the memory search query is the user's question only.
    expect(ragQuery).toBe(question);
    expect(ragQuery).not.toContain('[WEB SEARCH RESULTS]');
    expect(ragQuery).not.toContain('Estoy despierta'); // no greeting / history pollution

    // The model, however, still receives the web context AND the rolling context.
    expect(prompt).toContain('[WEB SEARCH RESULTS]');
    expect(prompt).toContain(basePrompt);
  });

  it('prompt is the base prompt (no web) while the RAG query stays the question', () => {
    const question = 'plain question';
    const basePrompt = buildContextPrompt([], question);
    const { prompt, ragQuery } = composeInferencePrompts('', basePrompt, question);
    expect(prompt).toBe(basePrompt);
    expect(ragQuery).toBe(question);
  });
});

describe('applyKnowledgeMode (open mind must control behavior both ways)', () => {
  it('adds the OPEN MIND suffix when open mind is active', () => {
    const out = applyKnowledgeMode('SYS', true);
    expect(out).toContain('SYS');
    expect(out).toContain(OPEN_MIND_SUFFIX);
    expect(out).not.toContain(CLOSED_MIND_SUFFIX);
  });

  it('adds the VOICE MODE suffix only when voice mode is on', () => {
    const on = applyVoiceMode('SYS', true);
    expect(on).toContain('SYS');
    expect(on).toContain(VOICE_MODE_SUFFIX);
    expect(on).toContain('[VOICE MODE]');
    expect(applyVoiceMode('SYS', false)).toBe('SYS');
  });

  it('companion voice: applied for text replies, never doubled with voice mode', () => {
    // The recall voice reaches TEXT replies through applyCompanionVoice (default on).
    // Voice mode already embeds the same block — a caller stacking both would make the
    // model read the instruction twice, so the pair below pins the exclusivity contract
    // exactly as turnPrompt applies it: voice mode OR companion, never both.
    expect(COMPANION_VOICE_SUFFIX).toContain(RECALL_VOICE);
    const text = applyCompanionVoice('SYS', true);
    expect(text).toContain('[COMPANION VOICE]');
    expect(text.split('RECALL VOICE:').length - 1).toBe(1);
    expect(applyCompanionVoice('SYS', false)).toBe('SYS');
    const voiceThenCompanionOff = applyCompanionVoice(applyVoiceMode('SYS', true), false);
    expect(voiceThenCompanionOff.split('RECALL VOICE:').length - 1).toBe(1);
  });

  it('voice mode carries the RECALL VOICE (v1 companion) with its honesty bounds', () => {
    // The warm thinking-aloud voice recovered from the 2026-04 v1 runs. Two parts
    // are load-bearing and must never be separated: the voice itself, and the rule
    // that it changes DELIVERY only (a warm voice that invents a memory is worse
    // than a cold one). Stage directions would be read aloud by TTS — banned.
    const on = applyVoiceMode('SYS', true);
    expect(on).toContain('RECALL VOICE');
    expect(on).toContain('DELIVERY only');
    expect(on).toContain('stage directions');
    expect(applyVoiceMode('SYS', false)).not.toContain('RECALL VOICE');
  });

  it('adds the MEMORY ONLY (closed) suffix when open mind is inactive', () => {
    // Regression: "off" must positively forbid general knowledge, not just omit
    // the permission — otherwise the model still answers from training knowledge.
    const out = applyKnowledgeMode('SYS', false);
    expect(out).toContain('SYS');
    expect(out).toContain(CLOSED_MIND_SUFFIX);
    expect(out).toContain('[MEMORY ONLY]');
    expect(out).not.toContain('[OPEN MIND]');
  });
});

/**
 * Observed 2026-08-02: asked for tomorrow's weather in Caracas with the web skipped,
 * the model produced hour-by-hour figures and wrote "these data come from a web
 * search" — while the decision line on the same message read "web skipped". Both
 * knowledge modes forbid misattributing to MEMORY; neither said anything about
 * claiming a live source, and the model cannot know a search was skipped unless told.
 */
describe('applyExternalSourceMode (no live source must be stated, not assumed)', () => {
  it('warns the model when nothing live was fetched', () => {
    const out = applyExternalSourceMode('SYS', false);
    expect(out).toContain(NO_EXTERNAL_SOURCE_SUFFIX);
    expect(out.startsWith('SYS')).toBe(true);
  });

  it('stays silent when a web block or a consulted page IS in the prompt', () => {
    expect(applyExternalSourceMode('SYS', true)).toBe('SYS');
  });

  it('forbids the false citation itself, not merely inventing', () => {
    const s = NO_EXTERNAL_SOURCE_SUFFIX.toLowerCase();
    expect(s).toContain('no web search was run');
    expect(s).toMatch(/never state or imply/);
    expect(s).toContain('web search');
    expect(s).toContain('internet');
  });

  it('names the volatile topics and offers the way out, instead of just saying no', () => {
    const s = NO_EXTERNAL_SOURCE_SUFFIX.toLowerCase();
    expect(s).toContain('weather');
    expect(s).toContain('prices');
    expect(s).toMatch(/turning web search on/);
  });

  it('composes with either knowledge mode — the two rules are independent', () => {
    for (const openMind of [true, false]) {
      const out = applyExternalSourceMode(applyKnowledgeMode('SYS', openMind), false);
      expect(out).toContain(openMind ? OPEN_MIND_SUFFIX : CLOSED_MIND_SUFFIX);
      expect(out).toContain(NO_EXTERNAL_SOURCE_SUFFIX);
    }
  });

  // 🚨 The notice lists "schedules" among what cannot be looked up. With the
  // user's own agenda in the prompt ([TODAY], read from their disk), the model
  // answered "I cannot look up your schedule, turn web search on" — to a
  // question the block in front of it answered.
  describe('the [TODAY] block is the one exception, and never external context', () => {
    it('carves the schedule out of the notice when a day block rides the turn', () => {
      const out = applyExternalSourceMode('SYS', false, true);
      expect(out).toContain(NO_EXTERNAL_SOURCE_SUFFIX);
      expect(out).toContain(DAY_CONTEXT_EXCEPTION);
      // The exception follows the notice it amends, never precedes it.
      expect(out.indexOf(DAY_CONTEXT_EXCEPTION)).toBeGreaterThan(out.indexOf(NO_EXTERNAL_SOURCE_SUFFIX));
    });

    it('says nothing about the exception when there is no day block', () => {
      expect(applyExternalSourceMode('SYS', false)).not.toContain(DAY_CONTEXT_EXCEPTION);
      expect(applyExternalSourceMode('SYS', false, false)).not.toContain(DAY_CONTEXT_EXCEPTION);
    });

    it('does NOT count as external context — the notice still stands with it', () => {
      const out = applyExternalSourceMode('SYS', false, true);
      expect(out).toContain('No web search was run');
    });

    it('is moot when something live WAS fetched: the prompt is left as it is', () => {
      expect(applyExternalSourceMode('SYS', true, true)).toBe('SYS');
    });

    it('names the block and the two things it makes known', () => {
      const s = DAY_CONTEXT_EXCEPTION.toLowerCase();
      expect(DAY_CONTEXT_EXCEPTION).toContain('[TODAY]');
      expect(s).toContain('schedule');
      expect(s).toContain('tasks');
      expect(s).toMatch(/never say you cannot look up/);
    });
  });
});

/**
 * Observed 2026-08-09: asked about a positioning note ingested a few HOURS earlier,
 * the model opened with "le pivot que j'ai noté l'autre jour" — two fabrications in
 * six words. The note was hours old, not "the other day"; and the model did not write
 * it, the user did.
 *
 * The date was not missing: every injected memory carries a [vault · date · age] tag.
 * The model had today's date in front of it and narrated a shared past anyway, because
 * RECALL_VOICE rewards sounding like a friend who remembers and nothing bounded what
 * that voice could claim to remember.
 */
describe('MEMORY_PROVENANCE_SUFFIX (warmth may shape delivery, never invent history)', () => {
  // NOTE ON WHAT IS *NOT* TESTED HERE. An earlier version of this block asserted
  // that the constant contained phrases copied out of the constant itself ("the
  // other day", "as we discussed", …). Those tests detected nothing — the suffix
  // could be reworded into something a model ignores and stay green — while
  // failing on every legitimate reword, which is exactly the maintenance this file
  // exists to enable. They were deleted rather than kept for the count. Whether the
  // rule is APPLIED, and in what order, is covered in turnPrompt.test.ts; whether
  // it WORKS is a prompt-quality question no unit test can answer.

  it('leaves the blind-validated recall voice untouched', () => {
    // The tempting fix for the 2026-08-09 fabrication was to soften RECALL_VOICE.
    // That text is measured (17/24 best, 0 worst, at identical retrieval), so the
    // bound was added beside it instead. This guards that decision, not a wording.
    expect(RECALL_VOICE).not.toContain('MEMORY PROVENANCE');
    expect(RECALL_VOICE).not.toContain('the other day');
  });

  it('forbids pasting a memory tag into the reply (field 2026-09-27, M43)', () => {
    expect(MEMORY_PROVENANCE_SUFFIX).toMatch(/Never copy a tag itself into your reply/);
  });

  it('does not claim the user wrote every memory', () => {
    // Regression on a real falsehood, not on a phrasing: the first version stated
    // flatly that retrieved memories are "the user's own material". Several vaults
    // hold assistant-authored text — saved Conversations, dream syntheses, extracted
    // facts — so that rule told the model to attribute its own output to the user:
    // a fabrication in the opposite direction from the one being fixed.
    expect(MEMORY_PROVENANCE_SUFFIX).toMatch(/conversations|dream|extracted/i);
    expect(MEMORY_PROVENANCE_SUFFIX).not.toMatch(/never claim authorship/i);
  });

  it('resolves its own conflict with the recall voice, in the text the model reads', () => {
    // RECALL_VOICE prescribes openers like "you told me…"; this rule restricts channel
    // claims. Both are in the same prompt, so the reconciliation cannot live in a code
    // comment — the model never sees comments. It has to be stated where they collide.
    expect(RECALL_VOICE).toContain('you told me');
    expect(MEMORY_PROVENANCE_SUFFIX).toMatch(/overrides the RECALL VOICE/i);
  });

  it('scopes itself to retrieved memory, not to the live conversation', () => {
    // With RAG off there are no memories and no tags, and an unscoped "never say
    // 'as we discussed'" reads as a ban on referring to the conversation itself —
    // which produces stilted, amnesiac replies on a literal-minded local model.
    expect(MEMORY_PROVENANCE_SUFFIX).toMatch(/live conversation[^.]*freely/i);
  });
});
