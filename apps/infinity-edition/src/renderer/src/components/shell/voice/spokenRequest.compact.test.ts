// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The compact spoken prompt for a small local model (`compactVoice`, measured on
 * LFM3 1.7B): the header-only day block stays out, a detailed one stays in, and
 * the commands block is the short one. A model that is not compact gets the full
 * prompt, byte for byte.
 */
import { describe, it, expect } from 'vitest';
import { buildSpokenRequest, type SpokenTurnInputs } from './spokenRequest';
import { nameTurnLine } from './nameRhythm';

// Whether this first turn may say the name is nameRhythm's call, tested there.
const NAME_OK = nameTurnLine([], 'Tony');
const HEADER = '[TODAY] header only\nNow: 2026-11-04 01:47 (today).\nTo-do: 144 open tasks.\n[END TODAY]\n';
const base: SpokenTurnInputs = {
  text: "Est-ce que tu m'entends ?", history: [], lang: 'fr', userName: 'Tony', assistantName: 'Irina',
  freeTone: false, modelIdentity: null, thinkingMode: 'balanced', openMind: true, lens: 'off',
  commandLabels: ['Agenda', 'Notes'], customPhrases: [], dayBlock: HEADER, dayDetailed: false, address: null,
};

describe('buildSpokenRequest — compact prompt for a small local model', () => {
  const NAMES = `You are Irina, in an ongoing conversation with Tony.\n${NAME_OK}`;

  it('leaves the header-only day block out, and keeps only its clock line', () => {
    const req = buildSpokenRequest({ ...base, compact: true });
    expect(req.prompt).toBe(`${NAMES}Now: 2026-11-04 01:47 (today).\n\n${base.text}`);
  });

  it('sends the names and the question alone when there was no day block at all', () => {
    expect(buildSpokenRequest({ ...base, compact: true, dayBlock: '' }).prompt).toBe(`${NAMES}${base.text}`);
  });

  it('keeps the day block when the question is about the day', () => {
    const req = buildSpokenRequest({ ...base, compact: true, dayDetailed: true });
    expect(req.prompt).toBe(`${NAMES}${HEADER}\n${base.text}`);
  });

  it('hands main the sentence alone for the talk gate, and only when compact', () => {
    const history = [{ role: 'user', content: 'Une phrase avant.' }];
    const req = buildSpokenRequest({ ...base, compact: true, history }) as { talkGate?: { sentence: string }; ragQuery: string };
    expect(req.talkGate).toEqual({ sentence: base.text });
    expect(req.ragQuery).toContain('Une phrase avant.'); // the search keeps its context; the gate reads one sentence
    expect('talkGate' in buildSpokenRequest({ ...base, history })).toBe(false);
  });

  it('names only the assistant when the user has no name', () => {
    const req = buildSpokenRequest({ ...base, compact: true, dayBlock: '', userName: '' });
    expect(req.prompt).toBe(`You are Irina.\n${base.text}`);
  });

  it('replays only the first sentence of its own past answers, and the user lines whole', () => {
    const history = [
      { role: 'user', content: 'On discute ? Juste un peu.' },
      { role: 'assistant', content: 'Oui, je suis là ! Tu veux que je creuse `lib/useLicensed.ts` ?' },
    ];
    const req = buildSpokenRequest({ ...base, compact: true, history });
    expect(req.systemPrompt).toContain('User: On discute ? Juste un peu.\nYou: Oui, je suis là !');
    expect(req.systemPrompt).not.toContain('useLicensed');
    // A model that is not compact keeps its answers whole.
    expect(buildSpokenRequest({ ...base, history }).systemPrompt).toContain('useLicensed');
  });

  it('keeps its closing question when the person answers it, on the last answer only', () => {
    const history = [
      { role: 'assistant', content: 'Bonjour. Tu veux une blague ?' },
      { role: 'user', content: 'Non.' },
      { role: 'assistant', content: 'Je regarde ton agenda. Deux tâches sont dues. Tu veux que je te montre tes tâches ?' },
    ];
    const req = buildSpokenRequest({ ...base, compact: true, history, text: 'Oui, montre-moi.' });
    expect(req.systemPrompt).toContain('You: Je regarde ton agenda. … Tu veux que je te montre tes tâches ?');
    expect(req.systemPrompt).not.toContain('Deux tâches sont dues'); // the middle stays cut
    expect(req.systemPrompt).toContain('You: Bonjour.\n'); // an older answer keeps its first sentence
    // A long new sentence does not bring it back.
    const long = buildSpokenRequest({ ...base, compact: true, history, text: "Non, parle-moi plutôt du film qu'on a monté hier soir pour le site" });
    expect(long.systemPrompt).not.toContain('montre tes tâches');
  });

  it('gives the short commands block: no window list, no « Irina, » order line', () => {
    const req = buildSpokenRequest({ ...base, compact: true });
    expect(req.systemPrompt).toContain('[COMMANDS] The app runs short spoken commands itself');
    expect(req.systemPrompt).not.toContain('Windows: Agenda, Notes');
    expect(req.systemPrompt).not.toContain('« Irina, »');
  });

  it('changes nothing for a model that is not compact', () => {
    const full = buildSpokenRequest(base);
    expect(full.prompt).toBe(`${NAME_OK}${HEADER}\n${base.text}`);
    expect(full.systemPrompt).toContain('Windows: Agenda, Notes');
    expect(buildSpokenRequest({ ...base, compact: false })).toEqual(full);
  });
});

// Doc 207 lot 3: Settings › Harness sets the commands block apart from the model's size.
describe('buildSpokenRequest — the commands block the person chose', () => {
  it('none: no [COMMANDS] at all, the rest of the prompt unchanged', () => {
    const off = buildSpokenRequest({ ...base, commands: 'off' });
    expect(off.systemPrompt).not.toContain('[COMMANDS]');
    expect(off.prompt).toBe(buildSpokenRequest(base).prompt);
  });

  it('full on a small model, short on a large one', () => {
    expect(buildSpokenRequest({ ...base, compact: true, commands: 'full' }).systemPrompt).toContain('Windows: Agenda, Notes');
    expect(buildSpokenRequest({ ...base, compact: false, commands: 'short' }).systemPrompt).not.toContain('Windows: Agenda, Notes');
  });
});

describe('buildSpokenRequest — the kept question is never written twice', () => {
  it('a one-sentence answer with a dot in a number is replayed once, whole', () => {
    const history = [{ role: 'assistant', content: 'Il est 14.30, tu veux un rappel ?' }];
    const req = buildSpokenRequest({ ...base, compact: true, history, text: 'Oui.' });
    expect(req.systemPrompt).toContain('You: Il est 14.30, tu veux un rappel ?');
    expect(req.systemPrompt).not.toContain('rappel ? …');
  });
});
