// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The tolerant reading of the name (doc 165 §12.5), on transcripts Whisper
 * small really wrote in the lot 0 bench (stage3.json, 2026-10-22).
 */
import { describe, it, expect } from 'vitest';
import { matchWakeName } from './wakeNameMatch';

describe('matchWakeName: the misspellings Whisper really wrote are the name', () => {
  it('Irina', () => {
    expect(matchWakeName('Ilina ouvre l’agenda.', 'Irina', '')).toEqual({ rest: 'ouvre l’agenda.' });
    expect(matchWakeName('et Irina ouvre mes notes.', 'Irina', '')).toEqual({ rest: 'ouvre mes notes.' });
    expect(matchWakeName('Irina, quelle heure est-il ?', 'Irina', '')).toEqual({ rest: 'quelle heure est-il ?' });
  });

  it('Léa, with « hé » glued to it', () => {
    expect(matchWakeName('Eléa, ouvre mes notes.', 'Léa', '')).toEqual({ rest: 'ouvre mes notes.' });
    expect(matchWakeName('Léa, ferme cette fenêtre.', 'Léa', '')).toEqual({ rest: 'ferme cette fenêtre.' });
  });

  it('🚨 the product’s default name, through its spelling', () => {
    expect(matchWakeName('Némozine, montre-moi la météo.', 'Mnemosyne', 'némo zine')).toEqual({ rest: 'montre-moi la météo.' });
    expect(matchWakeName('Mnémosine, quelle heure est-il ?', 'Mnemosyne', 'némo zine')).toEqual({ rest: 'quelle heure est-il ?' });
    expect(matchWakeName('Némo zine, ouvre l’agenda', 'Mnemosyne', 'némo zine')).toEqual({ rest: 'ouvre l’agenda' });
  });

  it('the name alone', () => {
    expect(matchWakeName('Irina.', 'Irina', '')).toEqual({ rest: '' });
  });
});

describe('matchWakeName: what must never confirm', () => {
  it('a one-word name is never glued to the next word (« Iris à Fleury » is not Irina)', () => {
    expect(matchWakeName('Iris à Fleury.', 'Irina', '')).toBeNull();
  });

  it('a short name tolerates nothing: « la », « le » are not Léa', () => {
    expect(matchWakeName('La toupie est la boule.', 'Léa', '')).toBeNull();
    expect(matchWakeName('Le mai ne lui plaît pas.', 'Léa', '')).toBeNull();
  });

  it('the name inside the sentence', () => {
    expect(matchWakeName('J’ai parlé à Irina hier soir.', 'Irina', '')).toBeNull();
  });

  it('only the chosen name: another assistant’s name is a sentence like any other', () => {
    expect(matchWakeName('Hermes, ouvre l’agenda.', 'Irina', '')).toBeNull();
  });

  it('two edits on a five-letter name is another name', () => {
    expect(matchWakeName('Marina est partie tôt.', 'Irina', '')).toBeNull();
    expect(matchWakeName('Irène arrive ce soir.', 'Irina', '')).toBeNull();
  });

  it('nothing said', () => {
    expect(matchWakeName('  ', 'Irina', '')).toBeNull();
  });
});
