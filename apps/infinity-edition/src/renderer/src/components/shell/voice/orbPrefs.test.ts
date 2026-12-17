// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbPrefs — the manual only when asked, and the vaults the orb searches
 * (doc 182 §11.8). The sentences come from a field journal of 27/10.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  asksTheManual, orbManualLocale, readOrbManualMode, readOrbVaults, writeOrbManualMode, writeOrbVaults,
} from './orbPrefs';
import { voiceRetrievalFields } from './voiceRetrieval';

beforeEach(() => { localStorage.clear(); });

describe('asksTheManual', () => {
  it.each([
    ['comment je crée une app ?', 'fr'],
    ['où sont les réglages de la voix', 'fr'],
    ['à quoi sert Muse', 'fr'],
    ['dis-moi ce que dit le manuel sur les coffres', 'fr'],
    ['how do I connect my coding agent', 'en'],
    ['cómo hago una copia de seguridad', 'es'],
  ])('« %s » asks about the product', (said, lang) => {
    expect(asksTheManual(said, lang)).toBe(true);
  });

  it.each([
    ['Je me suis surpris à avoir envie de parler avec toi.', 'fr'],
    ["Je peux modifier ta voix comme j'ai envie.", 'fr'],
    ['Raconte-moi une histoire, s\'il te plaît.', 'fr'],
    ['Il te manque un miroir, le fait de pouvoir te regarder en train d\'agir avec moi.', 'fr'],
    ['tell me a story', 'en'],
    ['cuéntame una historia', 'es'],
  ])('« %s » does not', (said, lang) => {
    expect(asksTheManual(said, lang)).toBe(false);
  });

  it('keeps the manual in a language with no list', () => {
    expect(asksTheManual('Erzähl mir eine Geschichte', 'de')).toBe(true);
  });
});

describe('the choices', () => {
  it('read the manual always by default, and only when asked once set', () => {
    expect(readOrbManualMode()).toBe('always');
    expect(orbManualLocale('raconte-moi une histoire', 'fr')).toBe('fr');
    writeOrbManualMode('asked');
    expect(orbManualLocale('raconte-moi une histoire', 'fr')).toBeUndefined();
    expect(orbManualLocale('comment je crée une app', 'fr')).toBe('fr');
  });

  it('search every vault by default, and the picked ones once set', () => {
    expect(readOrbVaults()).toEqual([]);
    writeOrbVaults(['vault-a', 'vault-b']);
    expect(readOrbVaults()).toEqual(['vault-a', 'vault-b']);
    writeOrbVaults([]);
    expect(localStorage.getItem('mnemo:orb_vaults')).toBeNull();
  });

  it('read an unreadable vault setting as every vault', () => {
    localStorage.setItem('mnemo:orb_vaults', '{broken');
    expect(readOrbVaults()).toEqual([]);
  });
});

describe('the spoken request', () => {
  it('carries the manual and every vault by default, byte for byte as before', () => {
    const f = voiceRetrievalFields('raconte-moi une histoire', undefined, 'fr');
    expect(f.manualLocale).toBe('fr');
    expect(f).not.toHaveProperty('vaultIds');
  });

  it('leaves the manual out of a chat sentence, and scopes to the picked vaults', () => {
    writeOrbManualMode('asked');
    writeOrbVaults(['vault-a']);
    const chat = voiceRetrievalFields('Je me suis surpris à avoir envie de parler avec toi.', undefined, 'fr');
    expect(chat).not.toHaveProperty('manualLocale');
    expect(chat.vaultIds).toEqual(['vault-a']);
    expect(voiceRetrievalFields('comment je crée une app', undefined, 'fr').manualLocale).toBe('fr');
  });
});
