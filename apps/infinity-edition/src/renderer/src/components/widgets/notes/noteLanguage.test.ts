// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Language detection for read-aloud: script settles the unambiguous scripts,
 * stopwords settle the Latin ones, and an unclear text answers NULL — the
 * configured voice is the honest fallback, never a guess.
 */
import { describe, it, expect } from 'vitest';
import { detectNoteLanguage } from './noteLanguage';

describe('detectNoteLanguage', () => {
  it('recognizes the app languages by their words', () => {
    expect(detectNoteLanguage(
      'Cette note est une réflexion sur le protocole et les données que nous avons pour la suite du projet, avec des pistes.',
    )).toBe('fr');
    expect(detectNoteLanguage(
      'The architecture of the system is built for sovereignty, and this note describes it with the details that we have.',
    )).toBe('en');
    expect(detectNoteLanguage(
      'El protocolo permite invertir en las tierras agrícolas del país, con una verificación por los datos que no dependen de nadie.',
    )).toBe('es');
    expect(detectNoteLanguage(
      'Der Speicher ist das Herz von dem System, und die Notizen werden mit einer Karte auf den Vektoren nicht verloren.',
    )).toBe('de');
    expect(detectNoteLanguage(
      'As notas são um mapa da memória, e você pode ler mais sobre o protocolo com os dados do sistema para não perder nada.',
    )).toBe('pt');
  });

  it('settles non-Latin scripts without scoring', () => {
    expect(detectNoteLanguage('Память системы хранит все заметки локально, и ничего не покидает машину без разрешения человека.')).toBe('ru');
    expect(detectNoteLanguage('这个系统的记忆完全保存在本地，所有笔记都不会离开你的机器，除非你自己允许。')).toBe('zh');
  });

  it('answers null rather than guessing', () => {
    expect(detectNoteLanguage('')).toBe(null);
    expect(detectNoteLanguage('x = f(y) + 3; // TODO refactor')).toBe(null);
  });
});
