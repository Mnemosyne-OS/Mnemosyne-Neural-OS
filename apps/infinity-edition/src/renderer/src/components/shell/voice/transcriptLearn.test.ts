// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * transcriptLearn (doc 158 §23.4): a repair teaches a pair, the pair applies
 * from the second repair on, and only where it changes what the orb does.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  applyLearned, correctTranscript, LEARN_AFTER, LEARNED_MAX, markUsed, normalizeLearned, noteRepair,
  readLearned, removeLearned, repairOf, REPAIR_WINDOW_MS, STT_LEARNED_EVENT, STT_LEARNED_KEY, writeLearned,
  type LearnedRule,
} from './transcriptLearn';
import { phoneticKey, vocabularyOf } from './transcriptFix';

const at = (text: string, ms = 0) => ({ text, at: 1_000_000 + ms });
const rule = (from: string, to: string, seen = LEARN_AFTER, used = 0): LearnedRule => ({ from, to, seen, used, lastAt: 1 });

describe('repairOf', () => {
  it('« Ouvre à classe » then « Ouvre Atlas »: the garble and the name', () => {
    expect(repairOf(at('Ouvre à classe.'), at('Ouvre Atlas.', 5000))).toEqual({ from: 'à classe', to: 'Atlas' });
  });

  it('the assistant\'s name in front is not part of the comparison', () => {
    expect(repairOf(at('Ouvre à classe.'), at('Irina, ouvre Atlas.', 5000), 'Irina')).toEqual({ from: 'à classe', to: 'Atlas' });
  });

  it('a change of mind teaches nothing: the middles do not sound alike', () => {
    expect(repairOf(at('Ouvre la météo.'), at('Ouvre Atlas.', 5000))).toBeNull();
    expect(repairOf(at('Est-ce que tu m\'entends ?'), at('Ouvre Atlas.', 5000))).toBeNull();
  });

  it('too late, or the same words, teaches nothing', () => {
    expect(repairOf(at('Ouvre à classe.'), at('Ouvre Atlas.', REPAIR_WINDOW_MS + 1))).toBeNull();
    expect(repairOf(at('Ouvre Atlas.'), at('ouvre atlas', 5000))).toBeNull();
  });

  it('a garble of three sounds is never a target', () => {
    expect(repairOf(at('Ouvre la classe.'), at('Ouvre la cass.', 5000))).toBeNull();
  });

  it('a middle longer than three words is a new sentence, not a repair', () => {
    expect(repairOf(at('Ouvre le grand livre des classes'), at('Ouvre Atlas', 5000))).toBeNull();
  });
});

describe('the store', () => {
  beforeEach(() => { localStorage.clear(); });

  it('a pair is counted once more on each repair, and the second one makes it apply', () => {
    let rules: LearnedRule[] = [];
    rules = noteRepair(rules, { from: 'à classe', to: 'Atlas' }, 10).rules;
    expect(applyLearned('Ouvre à classe', rules).fixes).toEqual([]);
    const second = noteRepair(rules, { from: 'À Classe', to: 'Atlas' }, 20);
    expect(second.rule.seen).toBe(2);
    expect(second.rules).toHaveLength(1);
    expect(applyLearned('Ouvre à classe', second.rules)).toEqual({ text: 'Ouvre Atlas', fixes: [{ from: 'à classe', to: 'Atlas' }] });
  });

  it('written and read back; an unreadable row is dropped, never invented', () => {
    let heard = 0;
    const onChange = () => { heard++; };
    window.addEventListener(STT_LEARNED_EVENT, onChange);
    try {
      expect(writeLearned([rule('à classe', 'Atlas', 2, 3)])).toBe(true);
      expect(heard).toBe(1);
      expect(readLearned()).toEqual([rule('à classe', 'Atlas', 2, 3)]);
      localStorage.setItem(STT_LEARNED_KEY, JSON.stringify([{ from: '', to: 'x', seen: 2 }, { from: 'a', to: 'b', seen: 0 }, { from: 'Sangha', to: 'sanguin', seen: 1.5 }, 'x']));
      expect(readLearned()).toEqual([]);
      localStorage.setItem(STT_LEARNED_KEY, '{oops');
      expect(readLearned()).toEqual([]);
    } finally {
      window.removeEventListener(STT_LEARNED_EVENT, onChange);
    }
  });

  it('a missing count of uses is zero, an unknown date is 0', () => {
    expect(normalizeLearned([{ from: 'à classe', to: 'Atlas', seen: 1 }])).toEqual([{ from: 'à classe', to: 'Atlas', seen: 1, used: 0, lastAt: 0 }]);
  });

  it('past the cap, pending rules leave before applied ones, oldest first', () => {
    const many = Array.from({ length: LEARNED_MAX }, (_, i) => ({ ...rule(`garble${i}`, `name${i}`, 2), lastAt: i + 1 }));
    many[0] = { ...rule('pending old', 'x name', 1), lastAt: 5 };
    const out = noteRepair(many, { from: 'brand new', to: 'branded new' }, 999).rules;
    expect(out).toHaveLength(LEARNED_MAX);
    expect(out.some((r) => r.from === 'pending old')).toBe(false);
    expect(out.some((r) => r.from === 'brand new')).toBe(true);
    expect(out.some((r) => r.from === 'garble1')).toBe(true);
  });

  it('forgotten by the person', () => {
    expect(removeLearned([rule('à classe', 'Atlas'), rule('Sangha', 'sanguin')], 'À classe', 'atlas')).toEqual([rule('Sangha', 'sanguin')]);
  });

  it('counted once more when used', () => {
    expect(markUsed([rule('à classe', 'Atlas', 2, 1), rule('Sangha', 'sanguin')], [{ from: 'à classe', to: 'Atlas' }], 50))
      .toEqual([{ ...rule('à classe', 'Atlas', 2, 2), lastAt: 50 }, rule('Sangha', 'sanguin')]);
  });
});

describe('applyLearned', () => {
  it('a tie between two names for one garble corrects nothing', () => {
    expect(applyLearned('ouvre à classe', [rule('à classe', 'Atlas'), rule('à classe', 'Atlasse')]).fixes).toEqual([]);
  });

  it('word for word, never inside a word', () => {
    expect(applyLearned('les classes de Sanghai', [rule('Sangha', 'sanguin')]).fixes).toEqual([]);
    expect(applyLearned('le système Sangha', [rule('Sangha', 'sanguin')]).text).toBe('le système sanguin');
  });
});

describe('correctTranscript: the route guard', () => {
  const vocab = vocabularyOf(['Atlas', 'Neural Map']);
  // A stand-in router: « ouvre <name> » acts, anything else is a question.
  const routeOf = (s: string) => ({ kind: /^ouvre (atlas|neural map)\b/i.test(s) ? 'action' : 'ask', acts: false });

  it('a learned rule that makes the sentence act is kept, and says it was learned', () => {
    const r = correctTranscript('ouvre a classeur', vocab, [rule('a classeur', 'Atlas')], routeOf);
    expect(r).toEqual({ text: 'ouvre Atlas', fixes: [], learned: [{ from: 'a classeur', to: 'Atlas' }] });
  });

  it('🚨 a learned rule that leaves a question a question is not applied', () => {
    expect(correctTranscript('il a classeur les dossiers', vocab, [rule('a classeur', 'Atlas')], routeOf)).toBeNull();
  });

  it('a rule seen once is never applied', () => {
    expect(correctTranscript('ouvre a classeur', vocab, [rule('a classeur', 'Atlas', 1)], routeOf)).toBeNull();
  });

  it('a sentence that already acts is never touched', () => {
    expect(correctTranscript('ouvre Neural Map à classe', vocab, [rule('à classe', 'Atlas')], routeOf)).toBeNull();
  });
});

describe('phoneticKey: « gu » before e/i is a hard g', () => {
  it('« sanguin » keeps its g (« sanghin » is the same sound), « sanjin » is not', () => {
    expect(phoneticKey('sanguin')).toBe(phoneticKey('sanghin'));
    expect(phoneticKey('sanguin')).not.toBe(phoneticKey('sanjin'));
    expect(phoneticKey('guitare')).toBe(phoneticKey('ghitarre'));
  });
});
