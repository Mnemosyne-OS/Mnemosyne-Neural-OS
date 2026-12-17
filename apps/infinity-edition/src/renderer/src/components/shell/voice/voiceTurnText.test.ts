// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceTurnText — the pure text rules a spoken turn runs on. Never had a test:
 * these are the only parts of the voice assistant reasoned about without a
 * microphone or a model, so they are exactly the ones cheap to pin down.
 */
import { describe, it, expect } from 'vitest';
import { takeSentence, stripRolePrefix, isMeaningful, EXIT_RE, buildSystemPrompt } from './voiceTurnText';

describe('takeSentence', () => {
  it('splits off the first sentence at real punctuation followed by whitespace', () => {
    const [sentence, rest] = takeSentence('Bonjour. Comment vas-tu ?', 0);
    expect(sentence).toBe('Bonjour.');
    expect(rest).toBe(' Comment vas-tu ?');
  });

  it('does not split on a decimal point', () => {
    const [sentence, rest] = takeSentence('Le score est 2.6 pour le moment.', 0);
    expect(sentence).toBe('Le score est 2.6 pour le moment.');
    expect(rest).toBe('');
  });

  it('with a realistic minimum, does not split on a short abbreviation like "M."', () => {
    // At min=0 the very first punctuation ends the sentence (see the next
    // test) — it is the caller's MIN_SENTENCE that keeps "M." from being
    // handed off on its own, exactly like the real streaming callers do.
    const [sentence] = takeSentence('M. Dupont est arrivé.', 14);
    expect(sentence).toBe('M. Dupont est arrivé.');
  });

  it('at min=0, the first punctuation IS the boundary — "M." splits alone', () => {
    const [sentence, rest] = takeSentence('M. Dupont est arrivé.', 0);
    expect(sentence).toBe('M.');
    expect(rest).toBe(' Dupont est arrivé.');
  });

  it('eats a run of ?!… as one boundary', () => {
    const [sentence, rest] = takeSentence('Vraiment?! Oui.', 0);
    expect(sentence).toBe('Vraiment?!');
    expect(rest).toBe(' Oui.');
  });

  it('returns null and the whole buffer when nothing meets the minimum length', () => {
    const [sentence, rest] = takeSentence('Ok.', 10);
    expect(sentence).toBeNull();
    expect(rest).toBe('Ok.');
  });

  it('a sentence ending at end-of-text (no trailing space) still counts as a boundary', () => {
    const [sentence, rest] = takeSentence('Bonjour.', 0);
    expect(sentence).toBe('Bonjour.');
    expect(rest).toBe('');
  });

  it('collapses internal whitespace/newlines in the returned sentence', () => {
    const [sentence] = takeSentence('Bonjour,\n  comment   vas-tu ?', 0);
    expect(sentence).toBe('Bonjour, comment vas-tu ?');
  });

  it('an ellipsis ends a sentence too', () => {
    const [sentence, rest] = takeSentence('Attends… je réfléchis.', 0);
    expect(sentence).toBe('Attends…');
    expect(rest).toBe(' je réfléchis.');
  });
});

describe('stripRolePrefix', () => {
  it('drops a leading role label the model sometimes echoes', () => {
    expect(stripRolePrefix('Assistant: Bien sûr.')).toBe('Bien sûr.');
    expect(stripRolePrefix('You: hello there')).toBe('hello there');
    expect(stripRolePrefix('mnemosyne:  hi')).toBe('hi');
  });

  it('leaves ordinary text untouched', () => {
    expect(stripRolePrefix('Il fait beau aujourd\'hui.')).toBe("Il fait beau aujourd'hui.");
  });

  it('never strips a role word that is not actually a prefix', () => {
    expect(stripRolePrefix('You are wonderful')).toBe('You are wonderful');
  });
});

describe('isMeaningful', () => {
  it('rejects empty and whitespace-only text', () => {
    expect(isMeaningful('')).toBe(false);
    expect(isMeaningful('   ')).toBe(false);
  });

  it('rejects filler/noise-only utterances', () => {
    for (const noise of ['euh', 'hmm', 'ah', 'bah', '...', 'mmm']) {
      expect(isMeaningful(noise)).toBe(false);
    }
  });

  it('accepts a real short utterance', () => {
    expect(isMeaningful('salut')).toBe(true);
    expect(isMeaningful('ok merci')).toBe(true);
  });

  it('rejects a single character (below the 2-character content floor)', () => {
    expect(isMeaningful('a')).toBe(false);
  });
});

describe('EXIT_RE — only a genuine goodbye ends the session', () => {
  it('matches plain farewells', () => {
    expect(EXIT_RE.test('au revoir')).toBe(true);
    expect(EXIT_RE.test('bye')).toBe(true);
    expect(EXIT_RE.test('stop')).toBe(true);
    expect(EXIT_RE.test('à bientôt')).toBe(true);
  });

  it('allows a single short politeness lead-in word', () => {
    expect(EXIT_RE.test('ok au revoir')).toBe(true);
    expect(EXIT_RE.test('bon, ferme-toi')).toBe(true);
  });

  it('does NOT match a sentence that merely contains the word', () => {
    // The regression this regex exists to fix: a reply that happens to contain
    // "stop" or "plus" must not end the conversation.
    expect(EXIT_RE.test("il y a plus de temps que prévu")).toBe(false);
    expect(EXIT_RE.test('ne stoppe pas le processus')).toBe(false);
    expect(EXIT_RE.test("j'aime beaucoup ce style")).toBe(false);
  });

  it('"c\'est bon" alone is not a farewell (too common as plain agreement)', () => {
    expect(EXIT_RE.test("c'est bon")).toBe(false);
  });
});

describe('buildSystemPrompt', () => {
  it('addresses the user by name when one is known', () => {
    expect(buildSystemPrompt('Tony', 'en', false)).toContain("The user's name is Tony;");
    // Field 2026-10-13: told « you are Mnemosyne », she answered « demande à Irina »; English notes turned a French answer English.
    const irina = buildSystemPrompt('Tony', 'fr', false, 'Irina');
    expect(irina).toMatch(/^You are Irina,/);
    expect(irina).toContain('Never tell the person to ask Irina: you are Irina.');
    expect(irina.trim().endsWith('even when the notes or sources you are given are in another language.')).toBe(true);
  });

  it('says nothing about a name when none is known', () => {
    expect(buildSystemPrompt('', 'en', false)).not.toContain("The user's name");
  });

  it('a developed answer gets room to reason; a plain chat reply stays terse', () => {
    const developed = buildSystemPrompt('', 'en', true);
    const terse = buildSystemPrompt('', 'en', false);
    expect(developed).toMatch(/reasoning/);
    expect(terse).toMatch(/1–2 short conversational sentences/);
  });

  it('always asks for a short opening sentence — that is what latency is paid for', () => {
    expect(buildSystemPrompt('', 'fr', true)).toContain('Make your FIRST sentence short');
  });

  // [DOC-159 §14] Tony, 2026-10-26: « je veux unlocker sa façon de me répondre,
  // que ça corresponde au modèle choisi : Grok sarcastique, Gemini autrement »,
  // and 2026-10-27: « c'est toujours le nom que donne l'user à son IA, c'est
  // juste ouvrir les autres modèles dans leur façon de répondre ».
  it('the free tone keeps the name the person gave her and opens the chosen model\'s character', () => {
    const free = buildSystemPrompt('Tony', 'fr', false, 'Irina', { freeTone: true, model: 'grok-4 (xAI)' });
    expect(free).toMatch(/^You are Irina, SPEAKING OUT LOUD/);
    expect(free).toContain('Irina is the name the user gave you; the model answering under that name is grok-4 (xAI).');
    expect(free).toContain('Speak with that model\'s own tone, humour and opinions');
    expect(free).toContain('Never tell the person to ask Irina: you are Irina.');
    expect(free).toContain("The user's name is Tony;");
    // No Mnemosyne persona, and memory as background rather than the only source.
    expect(free).not.toContain('warm, witty');
    expect(free).not.toContain('a little personable');
    expect(free).toContain('served as background');
    expect(free).toContain('for anything else, just answer');
    // The ear's rules stay: the short opener, the spoken style, the conversation rules.
    expect(free).toContain('Make your FIRST sentence short');
    expect(free).toContain('no markdown, no lists, no emojis');
    expect(free).toContain('In this spoken conversation:');
    // And the language still LAST (field 2026-10-13).
    expect(free.trim().endsWith('even when the notes or sources you are given are in another language.')).toBe(true);
  });

  it('the free tone names no model when none is known, rather than guessing one', () => {
    const free = buildSystemPrompt('', 'en', false, 'Irina', { freeTone: true, model: null });
    expect(free).toMatch(/^You are Irina, SPEAKING OUT LOUD/);
    expect(free).toContain('the model answering under that name is the one the user chose.');
    expect(free).not.toContain('null');
  });

  it('off, the Mnemosyne tone is what it was', () => {
    expect(buildSystemPrompt('Tony', 'fr', false, 'Irina', { freeTone: false })).toBe(buildSystemPrompt('Tony', 'fr', false, 'Irina'));
    expect(buildSystemPrompt('', 'en', false)).toContain('warm, witty');
  });

  // [DOC-159 §15] Tony, 2026-10-27: « mets les options ici comme dans le chat :
  // stricte, équilibré, ouvert, et l'esprit ouvert ».
  it('carries the chat\'s mode and knowledge policy, before the language line', () => {
    const open = buildSystemPrompt('', 'fr', false, 'Irina', { thinkingMode: 'balanced', openMind: true });
    expect(open).toContain('[OPEN MIND]');
    expect(open.trim().endsWith('even when the notes or sources you are given are in another language.')).toBe(true);
    expect(open.indexOf('[OPEN MIND]')).toBeLessThan(open.indexOf('Always answer in'));

    const closed = buildSystemPrompt('', 'fr', false, 'Irina', { thinkingMode: 'balanced', openMind: false });
    expect(closed).toContain('[MEMORY ONLY]');

    const rigorous = buildSystemPrompt('', 'fr', false, 'Irina', { thinkingMode: 'rigorous', openMind: true });
    expect(rigorous).toContain('[RIGOROUS MODE]');
    expect(rigorous).toContain('[MEMORY ONLY]');

    // Without a mode, the prompt is what it was: no policy block at all.
    const none = buildSystemPrompt('', 'fr', false, 'Irina');
    expect(none).not.toContain('[OPEN MIND]');
    expect(none).not.toContain('[MEMORY ONLY]');
  });

  it('in the model\'s own tone the mode applies, the knowledge policy is the tone\'s own', () => {
    const free = buildSystemPrompt('', 'fr', false, 'Irina', { freeTone: true, thinkingMode: 'visionary', openMind: false });
    expect(free).toContain('[VISIONARY MODE]');
    expect(free).not.toContain('[MEMORY ONLY]');
    expect(free).not.toContain('[OPEN MIND]');
    expect(free).toContain('served as background');
  });

  // Tony, 2026-10-26: keep « some features are in beta, it is normal that it
  // fails at times »; the bug report must not be offered all the time.
  it('both tones carry the beta line, with the bug report rare and never a closing reflex', () => {
    for (const p of [buildSystemPrompt('', 'fr', false, 'Irina'), buildSystemPrompt('', 'fr', false, 'Irina', { freeTone: true })]) {
      expect(p).toContain('still in beta');
      expect(p).toContain('at most once in a conversation');
      expect(p).toContain('never as a reflex at the end of an answer');
      // The orb cannot open the report: it is said as something the person does.
      expect(p).toContain('bug button of any window');
    }
  });
});
