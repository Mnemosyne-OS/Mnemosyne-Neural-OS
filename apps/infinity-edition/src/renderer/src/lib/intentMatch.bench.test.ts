// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The bench. Not a unit test: a MEASUREMENT of the real vocabulary against
 * sentences a person would actually type, run through the same code the app runs.
 *
 * It measures the two things that decide whether this feature is honest:
 *   1. does a real request reach the right window,
 *   2. does an unrelated sentence produce SILENCE.
 *
 * The second is the hard half. A nearest-match always has an answer; the manual
 * channel had to prove the same property before it shipped (32/32 found, 8/8
 * off-topic refused, doc 102).
 *
 * ⚠️ Written by the same reading that wrote the vocabulary, so it proves the
 * table is self-consistent, not that it is right for strangers. Only en/fr are
 * exercised here — es shares the mechanism, and de/pt/ru/zh have never been run
 * against real sentences (intentVocabulary says so too).
 */
import { describe, it, expect } from 'vitest';
import { builtinEntries } from './intentCatalogue';
import { matchIntent } from './intentMatch';

const fr = builtinEntries('fr');
const en = builtinEntries('en');

/** What a person types, and the window it must reach. */
const ON_TOPIC: Array<{ q: string; want: string; entries: typeof fr }> = [
  { q: 'je veux envoyer mes pdf pour qu ils soient traités', want: 'vault', entries: fr },
  { q: 'faire un résumé de mes documents', want: 'chat', entries: fr },
  { q: 'prendre des notes pendant la réunion', want: 'notes', entries: fr },
  { q: 'ajouter un rendez-vous dans mon calendrier', want: 'agenda', entries: fr },
  { q: 'enregistrer l appel de demain', want: 'recorder', entries: fr },
  { q: 'retrouver mes photos de vacances', want: 'gallery', entries: fr },
  { q: 'générer une illustration', want: 'image-studio', entries: fr },
  { q: 'sauvegarder cette page web', want: 'webcapture', entries: fr },
  { q: 'afficher la carte neurale de mes connexions', want: 'neural', entries: fr },
  { q: 'installer une nouvelle application', want: 'mnemohub', entries: fr },
  { q: 'combien de crédits il me reste', want: 'wallet', entries: fr },
  { q: 'l application est lente et je veux un diagnostic', want: 'dev-diagnostics', entries: fr },
  { q: 'ajouter une tâche à ma liste', want: 'todo', entries: fr },
  { q: 'consulter les logs', want: 'dev-logs', entries: fr },
  { q: 'surveiller un dossier de cours', want: 'vault', entries: fr },
  { q: 'record this meeting', want: 'recorder', entries: en },
  { q: 'I want to write a note', want: 'notes', entries: en },
  { q: 'show me my pictures', want: 'gallery', entries: en },
  { q: 'install an app', want: 'mnemohub', entries: en },
  { q: 'ask a question about my documents', want: 'chat', entries: en },
  /*
   * These two exist to make the bench depend on the plural fold. Without them a
   * mutation that removes the fold entirely leaves every row green, because the
   * vocabulary happens to spell most plurals out — the fold was doing no work
   * this bench could see. "brouillons" and "drafts" are declared in the singular
   * only, so they only land if folding happens on both sides.
   */
  { q: 'je cherche mes brouillons', want: 'notes', entries: fr },
  { q: 'where are my drafts', want: 'notes', entries: en },
];

/** Sentences this app has no window for. Every one must return NOTHING. */
const OFF_TOPIC: Array<{ q: string; entries: typeof fr }> = [
  { q: 'quelle est la recette de la tarte tatin', entries: fr },
  { q: 'combien font deux plus deux', entries: fr },
  { q: 'il fait beau aujourd hui', entries: fr },
  { q: 'je voudrais réserver un billet de train', entries: fr },
  { q: 'raconte moi une blague', entries: fr },
  { q: 'what is the capital of France', entries: en },
  { q: 'how do I cook pasta', entries: en },
  { q: 'my flight lands at noon', entries: en },
];

function propose(q: string, entries: typeof fr) {
  const out = matchIntent(q, entries);
  if (out.state !== 'searched') throw new Error(`expected a search for "${q}"`);
  return out.matches;
}

describe('intent bench — finding', () => {
  it('every request reaches its window', () => {
    // Collected, then asserted ONCE. An expect inside the loop lets the first
    // wrong row hide every row after it, so a table test reports one failure
    // when it has eleven.
    const misses = ON_TOPIC.filter(row => !propose(row.q, row.entries).some(m => m.entry.id === row.want));
    expect(misses.map(m => `${m.q} -> ${m.want}`)).toEqual([]);
  });

  it('and reaches it FIRST at least four times out of five', () => {
    const atOne = ON_TOPIC.filter(row => propose(row.q, row.entries)[0]?.entry.id === row.want);
    // A floor, not an equality: this measures a vocabulary that will be edited,
    // and pinning the exact number would turn every future keyword into a test
    // failure. The number itself is printed by the report below.
    expect(atOne.length / ON_TOPIC.length).toBeGreaterThanOrEqual(0.8);
  });
});

describe('intent bench — silence', () => {
  it('an unrelated sentence proposes nothing at all', () => {
    const noisy = OFF_TOPIC
      .map(row => ({ q: row.q, got: propose(row.q, row.entries).map(m => m.entry.id) }))
      .filter(row => row.got.length > 0);
    expect(noisy).toEqual([]);
  });
});

describe('intent bench — the known false positive', () => {
  /*
   * "chat" is French for "cat" and the LABEL of the chat window, so a sentence
   * about a pet proposes the chat. Pinned rather than hidden: it is a real cost
   * of matching on labels, it is why every card says WHICH word put it there
   * ("because you said « chat »"), and if it is ever fixed this test says so by
   * failing instead of the behaviour changing unnoticed.
   */
  it('a French sentence about a cat still proposes the chat window', () => {
    const got = propose('mon chat a faim', fr);
    expect(got[0]?.entry.id).toBe('chat');
    expect(got[0]?.because).toEqual(['chat']);
  });
});
