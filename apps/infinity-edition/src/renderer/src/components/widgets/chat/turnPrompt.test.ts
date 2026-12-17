// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * turnPrompt.test.ts — the policy stack for one turn, and the single-assembler rule.
 *
 * Every policy in composeTurnSystemPrompt was added after a specific failure, and each
 * is trivially droppable when a caller re-stacks the policies inline. That is not
 * hypothetical: the alt-regeneration path did exactly that and had already lost the
 * cognitive lens and the document instruction. (It has since moved out of
 * ChatWidget into chat/useAltResponse — the guard below follows BOTH callers, since
 * a guard pointed at a file that no longer holds the code passes for the wrong
 * reason.)
 *
 * So this file pins two things:
 *  1. the stack itself — every policy present, in the order that makes the bounds win;
 *  2. the drift guard — no caller re-assembles the stack by hand.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { composeTurnSystemPrompt, buildTypedCommandsBlock, type TurnPromptOptions } from './turnPrompt';
import { OPEN_VERBS, OPEN_VERBS_BY_LANG, MAX_COMMAND_WORDS } from '../../shell/voice/voiceCommands';
import {
  MEMORY_PROVENANCE_SUFFIX,
  NO_EXTERNAL_SOURCE_SUFFIX,
  DAY_CONTEXT_EXCEPTION,
  CLOSED_MIND_SUFFIX,
  OPEN_MIND_SUFFIX,
} from './promptBuilders';

const base: TurnPromptOptions = {
  profile: { userName: 'Tony', ai: { name: 'Mnemosyne' } },
  lang: 'fr',
  thinkingMode: 'balanced',
  openMind: false,
  voiceMode: false,
  hasExternalContext: false,
  question: 'que peux-tu me dire de la souveraineté hybride ?',
};

describe('composeTurnSystemPrompt — the stack', () => {
  it('carries the persona and every policy for a default turn', () => {
    const out = composeTurnSystemPrompt(base);
    expect(out).toContain('Tu es Mnemosyne');
    expect(out).toContain(CLOSED_MIND_SUFFIX);
    expect(out).toContain(NO_EXTERNAL_SOURCE_SUFFIX);
    expect(out).toContain(MEMORY_PROVENANCE_SUFFIX);
  });

  it('places the persona and lens BEFORE the rules that bind them', () => {
    const out = composeTurnSystemPrompt({ ...base, personaBlock: '[SOUL]', lensBlock: '[LENS]' });
    expect(out.indexOf('[SOUL]')).toBeLessThan(out.indexOf('[LENS]'));
    expect(out.indexOf('[LENS]')).toBeLessThan(out.indexOf('[MEMORY PROVENANCE]'));
  });

  it('puts the provenance bound AFTER the recall voice, so it has the last word', () => {
    // The recall voice is what makes the model sound like it remembers; the bound on
    // what it may claim to remember must come after it, not before.
    const out = composeTurnSystemPrompt({ ...base, companionVoice: true });
    expect(out).toContain('RECALL VOICE');
    expect(out.indexOf('RECALL VOICE')).toBeLessThan(out.indexOf('[MEMORY PROVENANCE]'));
  });
});

/**
 * Observed on the first real local run (2026-08-09): French question, French UI,
 * answer in English. Every instruction said "reply in the user's language" — an
 * inference a 9B model makes and a 2B does not, especially when the whole policy
 * stack it just read is written in English.
 */
describe('the day block exception reaches the assembled prompt', () => {
  it('is present only when the caller says a [TODAY] block rides the turn', () => {
    expect(composeTurnSystemPrompt({ ...base, hasDayContext: true })).toContain(DAY_CONTEXT_EXCEPTION);
    expect(composeTurnSystemPrompt(base)).not.toContain(DAY_CONTEXT_EXCEPTION);
    expect(composeTurnSystemPrompt({ ...base, hasDayContext: false })).not.toContain(DAY_CONTEXT_EXCEPTION);
  });

  it('never turns the day block into external context', () => {
    const out = composeTurnSystemPrompt({ ...base, hasDayContext: true });
    expect(out).toContain(NO_EXTERNAL_SOURCE_SUFFIX);
    expect(out).toContain(DAY_CONTEXT_EXCEPTION);
    // With something live fetched the notice — and its exception — are moot.
    const live = composeTurnSystemPrompt({ ...base, hasDayContext: true, hasExternalContext: true });
    expect(live).not.toContain(NO_EXTERNAL_SOURCE_SUFFIX);
    expect(live).not.toContain(DAY_CONTEXT_EXCEPTION);
  });
});

describe('the answer language is named, not inferred', () => {
  it('names the language explicitly for each supported locale', () => {
    const expected: Array<[string, string]> = [
      ['fr', 'French'], ['en', 'English'], ['es', 'Spanish'],
      ['de', 'German'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['zh', 'Chinese'],
    ];
    for (const [lang, name] of expected) {
      const out = composeTurnSystemPrompt({ ...base, lang });
      expect(out, `${lang}`).toContain(`[ANSWER LANGUAGE] Write your answer in ${name}`);
    }
  });

  it('comes LAST, after every other policy', () => {
    // The renderer's prompt is followed main-side by the memory block, whose closing
    // line now defers to this one instead of restating "the user's language".
    const out = composeTurnSystemPrompt({ ...base, companionVoice: true });
    const pin = out.indexOf('[ANSWER LANGUAGE]');
    expect(pin).toBeGreaterThan(out.indexOf('[MEMORY PROVENANCE]'));
    expect(pin).toBeGreaterThan(out.indexOf('RECALL VOICE'));
    expect(out.trimEnd().endsWith('explicitly asks you to.')).toBe(true);
  });

  it('tells the model to ignore the language of the instructions themselves', () => {
    // The failure mode was not "no instruction", it was "an English wall of text".
    expect(composeTurnSystemPrompt(base)).toMatch(/whatever language these instructions/i);
  });

  it('still allows an explicit switch asked for by the user', () => {
    expect(composeTurnSystemPrompt(base)).toMatch(/Only switch if the user explicitly asks/i);
  });

  it('falls back silently for an unknown code rather than naming nonsense', () => {
    expect(composeTurnSystemPrompt({ ...base, lang: 'xx' })).not.toContain('[ANSWER LANGUAGE]');
  });
});

describe('memory provenance is unconditional', () => {
  // A rule gated on a toggle is a rule that silently stops holding. The 2026-08-09
  // fabrication ("le pivot que j'ai noté l'autre jour") must be forbidden in every
  // configuration the user can reach, not only the warm ones.
  const toggles = [
    { name: 'companion voice off', o: { companionVoice: false } },
    { name: 'companion voice on', o: { companionVoice: true } },
    { name: 'voice mode on', o: { voiceMode: true } },
    { name: 'open mind on', o: { openMind: true } },
    { name: 'rigorous mode', o: { thinkingMode: 'rigorous' as const } },
    { name: 'external context present', o: { hasExternalContext: true } },
  ];

  for (const { name, o } of toggles) {
    it(`holds with ${name}`, () => {
      expect(composeTurnSystemPrompt({ ...base, ...o })).toContain(MEMORY_PROVENANCE_SUFFIX);
    });
  }

  it('appears exactly once — never stacked twice', () => {
    const out = composeTurnSystemPrompt({ ...base, voiceMode: true, companionVoice: true });
    expect(out.split('[MEMORY PROVENANCE]').length - 1).toBe(1);
  });

  it('rigorous mode still overrides open mind, with the bound intact', () => {
    const out = composeTurnSystemPrompt({ ...base, openMind: true, thinkingMode: 'rigorous' });
    expect(out).toContain(CLOSED_MIND_SUFFIX);
    expect(out).not.toContain(OPEN_MIND_SUFFIX);
    expect(out).toContain(MEMORY_PROVENANCE_SUFFIX);
  });
});

/**
 * Drift guard — the "two hosts" rule: a guard must iterate every path that sends a
 * turn, never a single file. ChatWidget has two send paths (main send, alt
 * regeneration); the second used to re-stack the policies inline and drifted.
 */
describe('single-assembler rule (no caller re-stacks the policies by hand)', () => {
  /** Every file that builds a system prompt for a turn: the send path and the
   *  alt-regeneration path. Add a file here the day a third turn appears. */
  const CALLERS = [
    resolve(__dirname, '../ChatWidget.tsx'),
    resolve(__dirname, './useAltResponse.ts'),
  ];

  for (const file of CALLERS) {
    const name = file.split(/[\\/]/).pop();
    const source = readFileSync(file, 'utf8');

    it(`${name} never calls the low-level policy appliers directly`, () => {
      for (const forbidden of [
        'applyKnowledgeMode',
        'applyVoiceMode',
        'applyCompanionVoice',
        'applyExternalSourceMode',
        'applyThinkingMode',
        'buildSystemPrompt',
      ]) {
        expect(source, `${forbidden} must go through composeTurnSystemPrompt`).not.toContain(forbidden);
      }
    });

    it(`every system prompt ${name} sends comes from composeTurnSystemPrompt`, () => {
      const assembled = source.match(/composeTurnSystemPrompt\(/g) ?? [];
      const assigned = source.match(/(const|let)\s+systemPrompt\s*=/g) ?? [];
      // This file assembles at least once, and never assigns systemPrompt any other way.
      expect(assembled.length).toBeGreaterThan(0);
      expect(assigned.length).toBe(assembled.length);
    });
  }
});

describe('buildTypedCommandsBlock — the chat knows its own commands (field 2026-09-17)', () => {
  it('names every window and derives verbs and the word cap from the router, never by hand', () => {
    const block = buildTypedCommandsBlock({ windowLabels: ['Agenda', 'Todo Backlog', 'Notes'], lang: 'en' });
    expect(block).toContain('[COMMANDS]');
    for (const name of ['Agenda', 'Todo Backlog', 'Notes']) expect(block).toContain(name);
    for (const verb of OPEN_VERBS_BY_LANG.en) expect(block).toContain(verb);
    expect(block).toContain(`at most ${MAX_COMMAND_WORDS} words`);
  });

  // The router reads OPEN_VERBS; the prompt names a per-language slice of it.
  // A verb the router reads with no language would never be named to any model.
  it('the per-language verbs are exactly the verbs the router reads', () => {
    const union = new Set(Object.values(OPEN_VERBS_BY_LANG).flat());
    expect([...union].sort()).toEqual([...new Set(OPEN_VERBS)].sort());
  });

  // Doc 207 lot 0: one request (07/11) carried 63 verbs in 7 languages.
  it('names the open verbs of the UI language only, never another language', () => {
    const fr = buildTypedCommandsBlock({ windowLabels: ['Agenda'], lang: 'fr' });
    for (const verb of OPEN_VERBS_BY_LANG.fr) expect(fr).toContain(verb);
    // The frame is English (« opens that window »), so English is probed by « go to ».
    for (const verb of ['go to', 'muestra', 'öffne', 'открой', '打开', 'exibir']) expect(fr).not.toContain(verb);
    const de = buildTypedCommandsBlock({ windowLabels: ['Agenda'], lang: 'de-DE' });
    expect(de).toContain('öffne');
    expect(de).not.toContain('ouvre');
  });

  it('tells the model what it must NOT say: that windows cannot be opened, or that it opened one', () => {
    const block = buildTypedCommandsBlock({ windowLabels: ['Agenda'], lang: 'en' });
    expect(block).toContain('never say windows cannot be opened');
    expect(block).toContain('never claim you opened one');
    expect(block).toContain('You cannot open windows yourself');
  });

  it('is empty with no catalogue — a block naming zero windows would describe a feature that is not there', () => {
    expect(buildTypedCommandsBlock({ windowLabels: [], lang: 'en' })).toBe('');
    expect(buildTypedCommandsBlock({ windowLabels: ['  ', ''], lang: 'en' })).toBe('');
  });

  it('rides the turn prompt when given, and is absent otherwise', () => {
    const block = buildTypedCommandsBlock({ windowLabels: ['Agenda'], lang: 'en' });
    expect(composeTurnSystemPrompt({ ...base, commandsBlock: block })).toContain('[COMMANDS]');
    expect(composeTurnSystemPrompt(base)).not.toContain('[COMMANDS]');
  });

  it('quotes its examples in the UI language: French gets French, German gets English, never French', () => {
    expect(buildTypedCommandsBlock({ windowLabels: ['Agenda'], lang: 'fr' })).toContain('« ouvre mon agenda »');
    const de = buildTypedCommandsBlock({ windowLabels: ['Agenda'], lang: 'de' });
    expect(de).toContain('"open my agenda"');
    expect(de).not.toContain('« ouvre');
  });

  it('cannot be built without a language: forgetting it is a compile error at the call site', () => {
    // @ts-expect-error — `lang` is required (verification pass 2026-10-17, mutant M64)
    expect(buildTypedCommandsBlock({ windowLabels: ['Agenda'] })).toContain('[COMMANDS]');
  });

  it('a compact model gets the short typed block, without the window list or the « Irina, » order line (field 2026-11-06)', () => {
    const block = buildTypedCommandsBlock({ windowLabels: ['Agenda', 'Notes'], assistantName: 'Irina', lang: 'fr', compact: true });
    expect(block).toContain('[COMMANDS] The app runs short typed commands itself');
    expect(block).toContain('« ouvre mon agenda »');
    expect(block).toContain('reply with the short command to type');
    expect(block).not.toContain('Irina');
    expect(block).not.toContain('Notes');
    expect(buildTypedCommandsBlock({ windowLabels: ['Agenda'], assistantName: 'Irina', lang: 'fr' })).toContain('« Irina, »');
  });

  it('sits after the source policies and before the provenance bound', () => {
    const out = composeTurnSystemPrompt({ ...base, commandsBlock: buildTypedCommandsBlock({ windowLabels: ['Agenda'], lang: 'en' }) });
    expect(out.indexOf(NO_EXTERNAL_SOURCE_SUFFIX)).toBeLessThan(out.indexOf('[COMMANDS]'));
    expect(out.indexOf('[COMMANDS]')).toBeLessThan(out.indexOf('[MEMORY PROVENANCE]'));
  });
});

describe('an unknown language never opens the prompt in French (field 2026-10-17)', () => {
  it('falls back to the English persona, matching the English answer pin', () => {
    const out = composeTurnSystemPrompt({ ...base, lang: undefined });
    expect(out).not.toContain('Réponds en français');
    expect(out).toContain('Reply in English by default');
    expect(out).toContain('[ANSWER LANGUAGE] Write your answer in English');
  });
});
