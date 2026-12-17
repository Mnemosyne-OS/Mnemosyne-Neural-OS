// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * « Qu'est-ce que je regarde ? » (doc 154 lot 7): a closed list of openings,
 * no model; a phrase inside a longer sentence is conversation.
 */
import { describe, it, expect } from 'vitest';
import { interpretVoice, screenLookRequest } from './voiceCommands';

describe('screenLookRequest', () => {
  it('hears the openings in the three languages', () => {
    for (const s of [
      'Qu’est-ce que je regarde ?', "qu'est ce que je regarde", 'Regarde mon écran', "Qu'est-ce qu'il y a sur mon écran ?",
      'What am I looking at?', "what's on my screen", 'Look at my screen please',
      '¿Qué estoy mirando?', 'Mira mi pantalla',
    ]) expect(screenLookRequest(s), s).toBe(true);
  });

  it('keeps a following question in the same request', () => {
    expect(screenLookRequest('regarde mon écran et dis-moi ce que fait ce bouton')).toBe(true);
  });

  it('a phrase inside a sentence, or a long one, is conversation', () => {
    for (const s of [
      "je sais pas qu'est-ce que je regarde ce soir à la télé",
      'what am I looking at for dinner tonight, I really cannot decide between three restaurants in town',
      'mon écran est cassé',
      'regarde',
      '',
    ]) expect(screenLookRequest(s), s).toBe(false);
  });

  it('the orb routes it, with or without the assistant\'s name, and keeps the words', () => {
    expect(interpretVoice('Qu’est-ce que je regarde ?', [])).toEqual({ kind: 'screen', text: 'Qu’est-ce que je regarde ?' });
    const named = interpretVoice('Irina, regarde mon écran', [], undefined, undefined, undefined, 'Irina');
    expect(named.kind).toBe('screen');
  });
});
