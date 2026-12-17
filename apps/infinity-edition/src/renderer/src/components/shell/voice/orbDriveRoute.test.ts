// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbDriveRoute — which sentences take the orb's fast path (doc 149 §19).
 * Sentences from a field journal of 2026-10-13.
 */
import { afterEach, describe, it, expect } from 'vitest';
import { declaredBy, driveCandidate, heldApp, HOLD_MS, noteDriveVoice, noteOpenAppCommands, notePendingDetail, pendingDetail, PENDING_DETAIL_MS, wordsBeyondOpening } from './orbDriveRoute';
import type { VoiceResult } from './voiceCommands';

const ATLAS_OPEN: VoiceResult = { kind: 'action', id: 'cartridge:@mnemosyne-plugins/mnemo-atlas', spoken: 'Atlas', appId: '@mnemosyne-plugins/mnemo-atlas' };

describe('an app that holds the next sentences (a review question waiting for its answer)', () => {
  const ATLAS = '@mnemosyne-plugins/mnemo-atlas';
  it('takes the answers that start with no gesture verb, then lets go when the app says so', () => {
    noteDriveVoice({ voice: { cartridgeId: ATLAS, hold: true }, apps: [ATLAS] });
    expect(driveCandidate('le foie', { kind: 'ask', text: 'le foie' })).toEqual({ text: 'le foie', appId: ATLAS, fromAsk: true });
    expect(driveCandidate('Irina, c’est le foie', { kind: 'hermes', text: 'c’est le foie' }, 'Irina')).toEqual({ text: 'c’est le foie', appId: ATLAS, fromAsk: true });
    // Opening another app is not an answer.
    expect(driveCandidate('ouvre Atlas', ATLAS_OPEN)).toBeNull();
    noteDriveVoice({ voice: { cartridgeId: ATLAS, hold: false }, apps: [ATLAS] });
    expect(heldApp()).toBeNull();
    expect(driveCandidate('le foie', { kind: 'ask', text: 'le foie' })).toBeNull();
  });

  it('a hold left on screen ends on its own; a drive of the holding app keeps it alive, another app’s does not', () => {
    noteDriveVoice({ voice: { cartridgeId: ATLAS, hold: true } }, 0);
    expect(heldApp(HOLD_MS - 1)).toBe(ATLAS);
    noteDriveVoice({ apps: ['@x/other'] }, HOLD_MS - 1);
    expect(heldApp(HOLD_MS + 1)).toBeNull();
    noteDriveVoice({ voice: { cartridgeId: ATLAS, hold: true } }, 0);
    noteDriveVoice({ apps: [ATLAS] }, HOLD_MS - 1);
    expect(heldApp(HOLD_MS + 1)).toBe(ATLAS);
    noteDriveVoice({ voice: { cartridgeId: ATLAS, hold: false } });
  });
});

describe('a question the planner asked for a missing detail (NEEDS_DETAIL, 2026-10-15)', () => {
  const VITRINE = '@mnemosyne-plugins/artisan-studio';
  const ATLAS = '@mnemosyne-plugins/mnemo-atlas';
  const REQUEST = { text: 'crée une nouvelle scène dans Jardin', appId: VITRINE, fromAsk: true };
  const ASKED = { error: 'NEEDS_DETAIL', ask: 'Quelle pièce ?' };
  afterEach(() => { notePendingDetail(null, undefined); noteDriveVoice({ voice: { cartridgeId: ATLAS, hold: false } }); });

  it('the next sentence taken for a question goes back to the drive with the request it answers', () => {
    notePendingDetail(REQUEST, ASKED);
    expect(driveCandidate('le vase bleu', { kind: 'ask', text: 'le vase bleu' })).toEqual({
      text: 'crée une nouvelle scène dans Jardin', appId: VITRINE, fromAsk: true, answers: [{ ask: 'Quelle pièce ?', answer: 'le vase bleu' }],
    });
    // Said with her name in front: the answer is what follows it.
    expect(driveCandidate('Irina, le vase bleu', { kind: 'hermes', text: 'le vase bleu' }, 'Irina')?.answers).toEqual([{ ask: 'Quelle pièce ?', answer: 'le vase bleu' }]);
    // A request that had no app keeps none: the scope is read on its words again.
    notePendingDetail({ text: 'crée une nouvelle scène', fromAsk: true }, ASKED);
    expect(driveCandidate('le vase bleu', { kind: 'ask', text: 'le vase bleu' })).not.toHaveProperty('appId');
  });

  it('a command is not an answer, and asking the router changes nothing (the agent door asks it as a predicate)', () => {
    notePendingDetail(REQUEST, ASKED);
    expect(driveCandidate('ouvre Atlas', ATLAS_OPEN)).toBeNull();
    expect(driveCandidate('le vase bleu', { kind: 'ask', text: 'le vase bleu' })?.answers).toHaveLength(1);
    expect(driveCandidate('le vase bleu', { kind: 'ask', text: 'le vase bleu' })?.answers).toHaveLength(1);
    expect(pendingDetail()?.ask).toBe('Quelle pièce ?');
  });

  it('comes before an app that holds the next sentences: it is the last thing the orb said', () => {
    noteDriveVoice({ voice: { cartridgeId: ATLAS, hold: true }, apps: [ATLAS] });
    notePendingDetail(REQUEST, ASKED);
    expect(driveCandidate('le vase bleu', { kind: 'ask', text: 'le vase bleu' })).toMatchObject({ appId: VITRINE, text: REQUEST.text });
  });

  it('a second question keeps the first answer: the planner reads them all', () => {
    notePendingDetail(REQUEST, ASKED);
    const first = driveCandidate('le vase bleu', { kind: 'ask', text: 'le vase bleu' })!;
    notePendingDetail(first, { error: 'NEEDS_DETAIL', ask: 'Quel univers ?' });
    expect(driveCandidate('bohème', { kind: 'ask', text: 'bohème' })?.answers).toEqual([
      { ask: 'Quelle pièce ?', answer: 'le vase bleu' },
      { ask: 'Quel univers ?', answer: 'bohème' },
    ]);
  });

  it('let go by any other answer of the drive, by a sentence that did not go there, and by an empty question', () => {
    for (const data of [{ ok: true }, { error: 'NO_STEPS' }, { error: 'STEP_REFUSED' }, undefined, { error: 'NEEDS_DETAIL', ask: '  ' }]) {
      notePendingDetail(REQUEST, ASKED);
      notePendingDetail(REQUEST, data);
      expect(pendingDetail()).toBeNull();
    }
    notePendingDetail(REQUEST, ASKED);
    notePendingDetail(null, ASKED);
    expect(pendingDetail()).toBeNull();
    expect(driveCandidate('le vase bleu', { kind: 'ask', text: 'le vase bleu' })).toBeNull();
  });

  it('a question left unanswered ends on its own', () => {
    notePendingDetail(REQUEST, ASKED, 0);
    expect(pendingDetail(PENDING_DETAIL_MS - 1)?.ask).toBe('Quelle pièce ?');
    expect(pendingDetail(PENDING_DETAIL_MS + 1)).toBeNull();
    expect(pendingDetail(0)).toBeNull();
  });
});

describe('the sentences the open apps declare (their « À dire » card)', () => {
  const EMBER = '@mnemosyne-plugins/mnemo-ember';
  const BREACH = '@mnemosyne-plugins/mnemo-breach';
  const ATLAS = '@mnemosyne-plugins/mnemo-atlas';
  it('a sentence that starts like a declared one goes to that app first, given back when it cannot take it', () => {
    noteOpenAppCommands([
      { appId: EMBER, sentences: ['j’ai fumé une clope', 'montre mes chiffres du jour'] },
      { appId: BREACH, sentences: ['c’est réglé pour la fuite Adobe'] },
      { appId: ATLAS, sentences: ['c’est le foie'] },
    ]);
    expect(driveCandidate('j’ai fumé deux clopes', { kind: 'ask', text: 'j’ai fumé deux clopes' })).toEqual({ text: 'j’ai fumé deux clopes', appId: EMBER, fromAsk: true });
    expect(driveCandidate('x', { kind: 'hermes', text: 'c’est réglé pour LinkedIn' }, 'Irina')).toEqual({ text: 'c’est réglé pour LinkedIn', appId: BREACH, fromAsk: true });
    // Only the words that carry something make the key: « c'est le week-end » is not « c'est le foie ».
    expect(driveCandidate('c’est le week-end', { kind: 'ask', text: 'c’est le week-end' })).toBeNull();
    expect(driveCandidate('j’ai faim', { kind: 'ask', text: 'j’ai faim' })).toBeNull();
    // An app closed takes nothing any more.
    noteOpenAppCommands([]);
    expect(driveCandidate('j’ai fumé deux clopes', { kind: 'ask', text: 'j’ai fumé deux clopes' })).toBeNull();
  });

  it('two open apps declaring the same start: no app is chosen, the planner sees the open ones', () => {
    noteOpenAppCommands([{ appId: 'a', sentences: ['ferme la fiche'] }, { appId: 'b', sentences: ['ferme la fiche de Léa'] }]);
    expect(declaredBy('ferme la fiche')).toBeNull();
    noteOpenAppCommands([]);
  });
});

describe('driveCandidate', () => {
  it('a bare open stays the instant, free open', () => {
    expect(driveCandidate('ouvre Atlas', ATLAS_OPEN)).toBeNull();
    expect(driveCandidate('Irina, ouvre-moi Atlas s’il te plaît', ATLAS_OPEN, 'Irina')).toBeNull();
    expect(driveCandidate('open the Atlas app', ATLAS_OPEN)).toBeNull();
  });

  it('an open with more to do goes to the fast path with the app, the name in front taken out', () => {
    expect(driveCandidate('ouvre Atlas et fais tourner le cœur', ATLAS_OPEN)).toEqual({ text: 'ouvre Atlas et fais tourner le cœur', appId: ATLAS_OPEN.appId });
    expect(driveCandidate('Irina, ouvre Atlas et montre le cœur', ATLAS_OPEN, 'Irina')).toEqual({ text: 'ouvre Atlas et montre le cœur', appId: ATLAS_OPEN.appId });
  });

  it('a request for the local agent takes the fast path only when it is an app gesture', () => {
    expect(driveCandidate('x', { kind: 'hermes', text: 'ouvre Atlas et montre-moi le cœur avec un zoom à 30% et qui tourne' })).toEqual({ text: 'ouvre Atlas et montre-moi le cœur avec un zoom à 30% et qui tourne' });
    expect(driveCandidate('x', { kind: 'hermes', text: 'cherche les horaires du musée' })).toBeNull();
    expect(driveCandidate('x', { kind: 'hermes', text: 'génère une image de chat' })).toBeNull();
  });

  it('a gesture said without a name tries the fast path and may be given back to the chat', () => {
    expect(driveCandidate('fais tourner le cœur', { kind: 'ask', text: 'fais tourner le cœur' })).toEqual({ text: 'fais tourner le cœur', fromAsk: true });
    expect(driveCandidate('Range mon bureau.', { kind: 'ask', text: 'Range mon bureau.' })).toEqual({ text: 'Range mon bureau.', fromAsk: true });
    expect(driveCandidate('éclate le corps à 50 %', { kind: 'ask', text: 'éclate le corps à 50 %' })).toMatchObject({ fromAsk: true });
  });

  it('a picture or a web search that starts like a gesture stays with its own route (journal, 2026-10-13)', () => {
    const image = 'créez-moi une image pour une publication Instagram qui explique aux professeurs d\'utiliser Nemosyne OS.';
    expect(driveCandidate(image, { kind: 'ask', text: image })).toBeNull();
    const search = 'fait une recherche sur les concurrents de Mnemosyne OS.';
    expect(driveCandidate(search, { kind: 'ask', text: search })).toBeNull();
    // Music is an app since MnemoPlayer (2026-10-13): it tries the player first, the chat gets it back otherwise.
    expect(driveCandidate('mets-moi de la musique', { kind: 'ask', text: 'mets-moi de la musique' })).toEqual({ text: 'mets-moi de la musique', fromAsk: true });
  });

  it('a question or a conversation stays with the chat', () => {
    expect(driveCandidate('comment tourne le cœur ?', { kind: 'ask', text: 'comment tourne le cœur ?' })).toBeNull();
    expect(driveCandidate('raconte une blague', { kind: 'ask', text: 'raconte une blague' })).toBeNull();
    expect(driveCandidate('je voudrais que le cœur tourne', { kind: 'ask', text: 'je voudrais que le cœur tourne' })).toBeNull();
  });

  it('other routes never reach it', () => {
    expect(driveCandidate('quel temps fait-il', { kind: 'weather', place: null })).toBeNull();
    expect(driveCandidate('ouvre mes notes et range-les', { kind: 'action', id: 'notes', spoken: 'Notes' })).toBeNull();
  });

  it('what remains of an opening is what to do in the app', () => {
    expect(wordsBeyondOpening('ouvre Atlas et fais tourner le cœur', 'Atlas')).toEqual(['fais', 'tourner', 'coeur']);
  });
});
