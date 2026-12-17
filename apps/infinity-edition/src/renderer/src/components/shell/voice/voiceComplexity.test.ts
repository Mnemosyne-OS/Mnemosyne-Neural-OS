// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { classifyVoiceRoute, voiceRagQuery, FOLLOW_UP_WORD_THRESHOLD } from './voiceComplexity';

describe('classifyVoiceRoute', () => {
  it('routes short chitchat / greetings / commands to local', () => {
    expect(classifyVoiceRoute('ça va ?')).toBe('local');
    expect(classifyVoiceRoute('salut')).toBe('local');
    expect(classifyVoiceRoute('quelle heure est-il')).toBe('local');
    expect(classifyVoiceRoute('merci beaucoup')).toBe('local');
    expect(classifyVoiceRoute('how are you')).toBe('local');
    expect(classifyVoiceRoute('hola qué tal')).toBe('local');
  });

  it('escalates explicit reasoning/creation asks to cloud (accent-insensitive)', () => {
    expect(classifyVoiceRoute('réfléchis et donne-moi des alternatives')).toBe('cloud');
    expect(classifyVoiceRoute('reflechis a ce post reddit')).toBe('cloud');
    expect(classifyVoiceRoute('analyse ça')).toBe('cloud');
    expect(classifyVoiceRoute('pourquoi le ciel est bleu')).toBe('cloud');
    expect(classifyVoiceRoute('compare A et B')).toBe('cloud');
    expect(classifyVoiceRoute('write me a poem')).toBe('cloud');
    expect(classifyVoiceRoute('explica la teoria')).toBe('cloud');
    expect(classifyVoiceRoute('code une fonction')).toBe('cloud');
  });

  it('escalates long utterances even without a keyword', () => {
    const long = 'dis donc je me demandais ce que tu penses de la situation actuelle avec mon projet et mes idees pour la suite';
    expect(classifyVoiceRoute(long)).toBe('cloud');
  });

  it('does not escalate common casual words it must NOT treat as reasoning', () => {
    expect(classifyVoiceRoute('comment ça va aujourd’hui')).toBe('local'); // "comment" is not a trigger
    expect(classifyVoiceRoute('ouvre le chat')).toBe('local');
  });

  it('handles empty / whitespace as local', () => {
    expect(classifyVoiceRoute('')).toBe('local');
    expect(classifyVoiceRoute('   ')).toBe('local');
  });
});

describe('voiceRagQuery', () => {
  it('searches a short follow-up together with the previous sentence', () => {
    expect(voiceRagQuery("C'est en cours, c'est en train de faire", 'Où en est la release 1.7 ?'))
      .toBe("Où en est la release 1.7 ?\nC'est en cours, c'est en train de faire");
  });
  it('keeps the current sentence whole and last', () => {
    const q = voiceRagQuery('et la 1.7', 'combien de téléchargements sur la 1.6');
    expect(q.endsWith('et la 1.7')).toBe(true);
  });
  it('leaves a sentence long enough to carry its own topic alone', () => {
    const long = 'Est-ce que tu peux me rappeler ce que nous avons décidé pour la release';
    expect(voiceRagQuery(long, 'bonjour')).toBe(long);
  });
  it('searches the sentence alone when there is no previous one', () => {
    expect(voiceRagQuery('et la 1.7', undefined)).toBe('et la 1.7');
    expect(voiceRagQuery('et la 1.7', '   ')).toBe('et la 1.7');
  });
  it('switches at the threshold exactly', () => {
    const nine = Array.from({ length: FOLLOW_UP_WORD_THRESHOLD - 1 }, (_, i) => `mot${i}`).join(' ');
    const ten = `${nine} dix`;
    expect(voiceRagQuery(nine, 'avant')).toBe(`avant\n${nine}`);
    expect(voiceRagQuery(ten, 'avant')).toBe(ten);
  });
});
