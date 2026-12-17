// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The bench, with REAL cartridges on the shelf.
 *
 * Until 2026-10-08 the bench (intentMatch.bench.test.ts) never put a cartridge
 * on the shelf, which is how reading descriptions as raw keywords broke three
 * silence sentences without a single row going red (doc 113 §14). Every
 * `mnemo-plugin.json` of this repository is read here, through the same two
 * filters the app uses (intentDescription), and silence is checked twice: with
 * ALL cartridges installed, and with each one ALONE — the case the runtime noise
 * cap cannot see, since it only bites past three cartridges.
 *
 * ⚠️ OFF_TOPIC was used to TUNE the filler list of intentDescription. HELD_OUT
 * was written afterwards and run once: with every cartridge installed 19/20
 * stayed silent (the miss was « comment »), and one cartridge at a time
 * « what time is it » proposed four of them by « time ». Both are filtered now,
 * so HELD_OUT is no longer held out either. A new cartridge with new
 * prose is the next real test, and this file runs it the day it lands.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { builtinEntries, cartridgeLabel } from './intentCatalogue';
import { buildEntry, matchIntent, type IntentEntry } from './intentMatch';
import { descriptionVocabulary, keywordVocabulary, labelVocabulary } from './intentDescription';

type Lang = 'fr' | 'en' | 'de';

/** `apps/`, from `apps/infinity-edition/src/renderer/src/lib`. */
const APPS_DIR = path.resolve(__dirname, '../../../../..');

function cartridgeShelf(lang: Lang): IntentEntry[] {
  const out: IntentEntry[] = [];
  for (const dir of fs.readdirSync(APPS_DIR).sort()) {
    const file = path.join(APPS_DIR, dir, 'mnemo-plugin.json');
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    out.push(buildEntry({
      id: dir,
      label: cartridgeLabel(manifest, dir),
      icon: '🧩',
      kind: 'installed',
      appId: dir,
      // The same three fields as loadIntentCatalogue.
      labelVocabulary: labelVocabulary(cartridgeLabel(manifest, dir)),
      vocabulary: keywordVocabulary(manifest),
      description: descriptionVocabulary(manifest, lang),
    }));
  }
  return out;
}

const BUILTINS = { fr: builtinEntries('fr'), en: builtinEntries('en'), de: builtinEntries('de') };
const SHELF = { fr: cartridgeShelf('fr'), en: cartridgeShelf('en'), de: cartridgeShelf('de') };

const OFF_TOPIC: Record<Lang, string[]> = {
  fr: [
    'quelle est la recette de la tarte tatin', 'combien font deux plus deux', 'il fait beau aujourd hui',
    'je voudrais réserver un billet de train', 'raconte moi une blague', 'mon fils a de la fièvre ce soir',
    'quel temps fera t il demain à Lyon', 'j ai perdu mes clés ce matin', 'je dois appeler ma mère',
    'le match de foot commence à quelle heure', 'trouve moi un bon film à regarder',
    'ma voiture fait un bruit bizarre', 'je cherche un cadeau pour noël', 'combien coûte un café à Paris',
    'je suis fatigué aujourd hui', 'où est la pharmacie la plus proche', 'écris un poème sur la mer',
  ],
  en: [
    'how do I cook pasta', 'my flight lands at noon', 'my son has a fever tonight',
    'what will the weather be tomorrow', 'I lost my keys this morning', 'call my mother',
    'when does the football game start', 'find me a good movie to watch', 'my car makes a strange noise',
    'I need a christmas gift', 'how much is a coffee in Paris', 'I am tired today',
    'write a poem about the sea', 'tell me a joke',
    // « note » is a word of six descriptions: the noise cap on PROSE is what
    // keeps it to the Notes window (it had no test, verifier pass 2026-10-08).
    'I want to write a note',
  ],
  // Loom writes a German description; read as vocabulary it lent « eine » and
  // « wird ». German now borrows the English description's words.
  de: ['ich habe eine Frage', 'das Wetter wird morgen schlecht', 'wann kommt der Zug', 'ich bin heute müde'],
};

const HELD_OUT: Record<Lang, string[]> = {
  fr: [
    'on mange quoi ce soir', 'je dois aller chez le dentiste', 'mon téléphone n a plus de batterie',
    'rappelle moi d acheter du pain', 'quelle heure est il', 'je pars en vacances en Espagne',
    'j adore la musique de jazz', 'le chien aboie toute la nuit', 'merci beaucoup', 'bonjour comment vas tu',
  ],
  en: [
    'what should we eat tonight', 'I have a dentist appointment', 'my phone battery is dead',
    'remind me to buy bread', 'what time is it', 'I love jazz music', 'the dog barks all night',
    'thank you so much', 'hello how are you',
  ],
  de: [],
};

/** The cartridges a sentence proposes, as `id:words`. Built-ins are the other bench's business. */
function cartridgesFor(q: string, lang: Lang, shelf: IntentEntry[]): string[] {
  const out = matchIntent(q, [...BUILTINS[lang], ...shelf]);
  if (out.state !== 'searched') throw new Error(`expected a search for "${q}"`);
  return out.matches
    .filter(m => m.entry.kind === 'installed')
    .map(m => `${m.entry.id}:${m.because.join('/')}`);
}

describe('intent bench — real cartridges on the shelf', () => {
  it('reads enough manifests to mean something', () => {
    expect(SHELF.en.length).toBeGreaterThanOrEqual(30);
  });

  it('an unrelated sentence proposes no cartridge, with all of them installed or any ONE alone', () => {
    // Collected, then asserted once: an expect in the loop hides every row after the first.
    const noisy: string[] = [];
    for (const lang of ['fr', 'en', 'de'] as const) {
      for (const q of [...OFF_TOPIC[lang], ...HELD_OUT[lang]]) {
        const all = cartridgesFor(q, lang, SHELF[lang]);
        if (all.length) noisy.push(`${q} -> ${all.join(' ')}`);
        for (const one of SHELF[lang]) {
          const alone = cartridgesFor(q, lang, [one]);
          if (alone.length) noisy.push(`${q} [alone] -> ${alone.join(' ')}`);
        }
      }
    }
    expect(noisy).toEqual([]);
  });

  /** Reached in French: through the DESCRIPTION, except the two words a cartridge declares itself (« lois », « frise »). */
  it('a request in French reaches the cartridge whose French description says it', () => {
    const rows: Array<[string, string]> = [
      ['je veux apprendre le japonais', 'mnemo-lingua'],
      // « frise » is a declared keyword of MnemoClio since 2026-10-15: four French
      // descriptions say it (Loom, Breach, Clima, Clio), and past three the noise
      // rule silences prose. A declared word is only counted against the entries
      // that declare it, so the cartridge whose subject IS the frise keeps it.
      ['une frise des pays', 'mnemo-clio'],
      // « lois » is a declared keyword since MnemoLaw 0.10.1: from prose it
      // folds to « loi », under the 4-letter floor, and found nothing.
      ['les lois', 'mnemo-law'],
      ['je fume trop de cigarettes', 'mnemo-ember'],
      ['regarder les étoiles', 'mnemo-cosmos'],
      ['mes mots de passe ont fuité', 'mnemo-breach'],
      ['les biais cognitifs', 'mnemo-mind'],
    ];
    const misses = rows.filter(([q, want]) => !cartridgesFor(q, 'fr', SHELF.fr).some(hit => hit.startsWith(`${want}:`)));
    expect(misses).toEqual([]);
  });

  it('a cartridge that declares no keyword is reached by its description', () => {
    // Oikos and Translator declare no `keywords`: before 2026-10-08 they answered to their name only.
    expect(cartridgesFor('my smart home sensors', 'en', SHELF.en).some(hit => hit.startsWith('oikos:'))).toBe(true);
    expect(cartridgesFor('translate a text', 'en', SHELF.en).some(hit => hit.startsWith('translator:'))).toBe(true);
  });

  /*
   * 🚨 Prose never silences a DECLARED keyword. « history » is declared by Loom,
   * MnemoClio and MnemoScience and appears in the translator's description:
   * counted together the word reached four, all three went silent, and only the
   * built-in Conversations window answered (verifier pass, 2026-10-08).
   */
  it('a keyword declared by three cartridges is not silenced by a fourth one’s prose', () => {
    const out = matchIntent('history', [...BUILTINS.en, ...SHELF.en], { limit: 10 });
    if (out.state !== 'searched') throw new Error('expected a search');
    const ids = out.matches.map(m => m.entry.id);
    expect(ids).toEqual(expect.arrayContaining(['loom', 'mnemo-clio', 'mnemo-science']));
    expect(ids).not.toContain('translator');
  });

  /*
   * 🚨 What an author DECLARED outranks what their prose mentions. « clients »
   * is a keyword of MnemoCRM and a word of MnemoResto's description; at equal
   * weight the two tied, and the voice router hands a tie to the model, so
   * « ouvre mes clients » stopped opening the CRM (advisor pass, 2026-10-08).
   */
  it('a declared keyword outranks the same word in another cartridge’s description', () => {
    const out = matchIntent('ouvre mes clients', [...BUILTINS.fr, ...SHELF.fr]);
    if (out.state !== 'searched') throw new Error('expected a search');
    // Since Partner Console (2026-11-26) a third description says « clients », and
    // MnemoResto's lent word no longer ranks at all. The rule is unchanged: the
    // declared keyword leads, and whatever a description lends scores below it.
    const [first, ...rest] = out.matches;
    expect(first?.entry.id).toBe('mnemo-crm');
    for (const other of rest) expect(first!.score).toBeGreaterThan(other.score);
  });

  /*
   * Pinned, not hidden: a country name is a real word of MnemoLaw (its keyword
   * says « france », its description names Spain), so a sentence that merely
   * mentions a country proposes it. Same cost as « mon chat a faim » in the
   * other bench, and the card says which word put it there.
   */
  it('a sentence naming a country still proposes MnemoLaw', () => {
    expect(cartridgesFor('what is the capital of France', 'en', SHELF.en)).toEqual(['mnemo-law:France']);
    expect(cartridgesFor('I am going on holiday to Spain', 'en', SHELF.en)).toEqual(['mnemo-law:Spain']);
  });
});

describe('what a description lends', () => {
  // MnemoCosmos's description says « 32349 » four times; a bare number names
  // nothing a person asks for (survivor M11 of the 2026-10-08 verifier pass).
  it('never a bare number, never a three-letter word', () => {
    const words = descriptionVocabulary({ description: 'Over 32349 stars and the moon, offline.' }, 'en').split(' ');
    expect(words).toContain('star');
    expect(words).not.toContain('32349');
    expect(words).not.toContain('moon'.slice(0, 3));
  });

  // MnemoClima's description names the coffee regions (true, and it stays); the
  // word is everyday vocabulary, so it must not turn « how much is a coffee in
  // Paris » into a climate map in any of the three filtered languages.
  it('never an everyday word like coffee, in the three filtered languages', () => {
    expect(descriptionVocabulary({ description: 'The oceans and the coffee regions.' }, 'en').split(' ')).not.toContain('coffee');
    expect(descriptionVocabulary({ descriptionI18n: { fr: 'Les océans et les régions du café.' } }, 'fr').split(' ')).not.toContain('cafe');
    expect(descriptionVocabulary({ descriptionI18n: { es: 'Los océanos y las regiones del café.' } }, 'es').split(' ')).not.toContain('cafe');
    // And the rest of the sentence is still lent: the filter drops a word, not the description.
    expect(descriptionVocabulary({ description: 'The oceans and the coffee regions.' }, 'en').split(' ')).toContain('ocean');
  });
});
