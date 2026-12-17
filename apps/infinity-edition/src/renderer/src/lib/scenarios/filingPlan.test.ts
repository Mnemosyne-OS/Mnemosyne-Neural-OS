// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { placeByName, placeByText, placeFile, subjectTerms, baseNameOf } from './filingPlan';

// The two subjects of the measured folder (doc 164 §12.1): same field, one shared word.
const SUBJECTS = ['méthodologie', 'introduction au droit'];

describe('placeByName', () => {
  it('reads the subject in the name, accents and case aside', () => {
    expect(placeByName('Cours de méthodologie.docx', SUBJECTS)).toBe('méthodologie');
    expect(placeByName('INTRODUCTION AU DROIT 1.pdf', SUBJECTS)).toBe('introduction au droit');
  });

  it('reads an abbreviation of five letters or more', () => {
    expect(placeByName('livre méthodo vol.2.pdf', SUBJECTS)).toBe('méthodologie');
    expect(placeByName('cours de meth.pdf', SUBJECTS)).toBeNull();
  });

  it('🚨 reads a subject she abbreviated (« stats ») in the full word of the name', () => {
    // Found by the lot 1 verification: the half-named second subject won by name.
    expect(placeByName('Introduction à la statistique descriptive.pdf', ['stats', 'introduction au droit'])).toBe('stats');
    expect(placeByName('Cours de mathématiques 3.pdf', ['maths', 'physique'])).toBe('maths');
    // Three letters are not an abbreviation: « art » never reads « artisanat ».
    expect(placeByName('histoire de l artisanat.pdf', ['art', 'droit'])).toBeNull();
  });

  it('🚨 repairs an accent lost on the way (« m_thodologie »)', () => {
    expect(placeByName('Transcriptions images - Cours de m_thodologie.txt', SUBJECTS)).toBe('méthodologie');
  });

  it('a subject only half named does not beat one fully named', () => {
    // « droit » covers half of « introduction au droit », « méthodologie » all of its own.
    expect(placeByName('Definitions - methodologie du droit.txt', SUBJECTS)).toBe('méthodologie');
  });

  it('leaves a tie and a name that says nothing unplaced', () => {
    // Both subjects fully named: the name cannot choose, she does.
    expect(placeByName('TD maths et physique.pdf', ['maths', 'physique'])).toBeNull();
    expect(placeByName('liste sujet possible lors de l_examen.pdf', SUBJECTS)).toBeNull();
  });

  it('drops grammar words from a subject', () => {
    expect(subjectTerms('introduction au droit')).toEqual(['introduction', 'droit']);
    expect(baseNameOf('C:\\a\\b\\notes.final.md')).toBe('notes.final');
  });
});

describe('placeByText', () => {
  it('🚨 the field\'s loose word is not the subject: the phrase is', () => {
    // « droit » is everywhere, « introduction au droit » never appears.
    const text = 'Méthodologie. Le droit, le droit, le droit et encore le droit. Méthodologie juridique.';
    expect(placeByText(text, SUBJECTS)).toBe('méthodologie');
  });

  it('needs a clear lead over the next subject', () => {
    expect(placeByText('méthodologie méthodologie introduction au droit', SUBJECTS)).toBe('méthodologie');
    expect(placeByText('méthodologie introduction au droit', SUBJECTS)).toBeNull();
    expect(placeByText('rien à voir', SUBJECTS)).toBeNull();
  });
});

describe('placeFile', () => {
  it('the name first: the text never overrides a name that decided', () => {
    const text = 'introduction au droit '.repeat(20);
    expect(placeFile('cours de méthodologie.pdf', text, SUBJECTS)).toEqual({ topic: 'méthodologie', by: 'name' });
  });

  it('the text only when the name says nothing', () => {
    expect(placeFile('liste sujet possible.pdf', 'Méthodologie : sujets possibles', SUBJECTS)).toEqual({ topic: 'méthodologie', by: 'text' });
    expect(placeFile('liste sujet possible.pdf', null, SUBJECTS)).toEqual({ topic: null, by: null });
  });
});
