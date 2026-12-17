// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * MnemoBudget by voice (doc 177 §5 and lot 0), through the REAL router: what
 * a person says about money spent, planned or left must reach the ledger,
 * window open or closed; the traps (a number that is not money, an order to
 * pay, a conversion, the To-do, the agenda) must not.
 *
 * The sentences are the brief's own (a person with a restaurant, a clothes
 * shop, a cleaner, a dog, children abroad, rents) said the way people talk,
 * Whisper's spelling included (« 80 € » is often written « 80 euros »).
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { interpretVoice } from './voiceCommands';
import { BUDGET_CARTRIDGE_ID, budgetRoute, driveCandidate } from './orbDriveRoute';
import { builtinEntries, cartridgeLabel } from '../../../lib/intentCatalogue';
import { buildEntry, type IntentEntry } from '../../../lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary } from '../../../lib/intentDescription';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { TODO_CARTRIDGE_ID, AGENDA_CARTRIDGE_ID } from '../../../../../shared/plugins/builtinAppsAgentActions';

const APPS_DIR = path.resolve(__dirname, '../../../../../../..');
const DOCK = ALL_BUILTIN_ITEMS.map(a => ({ id: a.id, label: a.label }));

function shelf(): IntentEntry[] {
  const out: IntentEntry[] = [];
  for (const dir of fs.readdirSync(APPS_DIR).sort()) {
    const file = path.join(APPS_DIR, dir, 'mnemo-plugin.json');
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    const appId = typeof manifest.name === 'string' ? manifest.name : dir;
    out.push(buildEntry({
      id: `cartridge:${appId}`, label: cartridgeLabel(manifest, appId), icon: '🧩', kind: 'installed', appId,
      vocabulary: keywordVocabulary(manifest), description: descriptionVocabulary(manifest, 'fr'),
    }));
  }
  return out;
}
const CAT = [...builtinEntries('fr'), ...shelf()];
const drive = (text: string) => driveCandidate(text, interpretVoice(text, DOCK, undefined, CAT, undefined, 'Irina'), 'Irina');

describe('MnemoBudget through the real router — reaches the ledger', () => {
  it.each([
    // Paid
    "J'ai payé 80 € de croquettes pour le chien",
    "J'ai payé 80 euros de croquettes pour le chien",
    "j'ai dépensé 45 euros de courses hier",
    "Hier j'ai claqué 30 balles au resto",
    "La femme de ménage, je lui ai donné 60 euros",
    "J'ai acheté des pyjamas pour le magasin, 420 euros",
    "j'ai réglé la facture d'électricité du restaurant, 186,40 €",
    "Le vétérinaire m'a coûté 95 euros",
    "J'ai envoyé 2 000 dirhams aux enfants pour l'école",
    "On a dépensé 12 euros de pain pour le resto ce matin",
    "J'ai payé le loyer du magasin, 1 200 euros",
    "Note 25 € d'essence",
    "Ajoute 18 euros pour le chien",
    'Irina, j\'ai payé 80 euros de croquettes',
    // Planned
    'Je prévois 300 euros pour les enfants en décembre',
    'Le loyer du magasin c\'est 1200 euros tous les 5 du mois',
    'Le loyer de l\'appartement est de 950 tous les mois',
    'La femme de ménage, 60 euros chaque mardi',
    'Prévois 150 € pour l\'anniversaire de ma fille le 12 novembre',
    'Mets un budget de 120 euros pour le chien',
    'Mets un plafond de 500 euros par mois sur les courses',
    // Questions
    "Combien j'ai dépensé ce mois-ci ?",
    "Combien j'ai dépensé pour le chien en octobre",
    "J'ai dépensé combien pour le restaurant ce mois-ci",
    'Combien il me reste pour le chien ?',
    "Combien il me reste sur le budget courses",
    'Montre-moi mes dépenses du mois',
    "Où en est mon budget ?",
    // English and Spanish
    'I paid 80 euros of dog food for the dog',
    'I spent 45 dollars on groceries yesterday',
    'How much did I spend this month?',
    'How much is left in my budget for the dog?',
    'Pagué 80 euros de pienso para el perro',
    '¿Cuánto he gastado este mes?',
    '¿Cuánto me queda para el perro este mes?',
  ])('« %s »', (text) => {
    expect(drive(text)).toMatchObject({ appId: BUDGET_CARTRIDGE_ID, fromAsk: true });
  });
});

describe('MnemoBudget through the real router — the traps stay elsewhere', () => {
  it.each([
    "J'ai 3 enfants",
    'Le resto ouvre à 19 h',
    'Quelle heure est-il ?',
    'Rappelle-moi de sortir le chien à 18 h',
    'Convertis 80 euros en dirhams',
    'Combien font 80 euros en dollars ?',
    'Paie 80 euros à Léa',
    'Envoie 50 euros à Marc',
    "Qu'est-ce que j'ai à faire aujourd'hui",
    'Ajoute acheter des croquettes à ma liste de courses',
    'Mets un rendez-vous chez le vétérinaire vendredi',
    'Combien de tâches à trier',
    "C'est quoi un budget base zéro ?",
    "Raconte-moi l'histoire de l'euro",
    'Le chien a 4 ans',
    'Il fait 18 degrés dehors',
    'Ouvre Atlas et montre le cœur',
    "J'ai couru 10 kilomètres",
    'How much is 80 euros in dollars?',
    'Pay 80 dollars to Leo',
    'What time is it?',
    '¿Qué hora es?',
    'Combien il me reste à faire aujourd\'hui',
  ])('« %s »', (text) => {
    expect(drive(text)?.appId).not.toBe(BUDGET_CARTRIDGE_ID);
  });

  it('the To-do and the agenda keep their own sentences', () => {
    expect(drive('Ajoute acheter des croquettes à ma liste de courses')?.appId).toBe(TODO_CARTRIDGE_ID);
    expect(drive('Mets un rendez-vous chez le vétérinaire vendredi')?.appId).toBe(AGENDA_CARTRIDGE_ID);
  });

  it('a second clause that leaves the machine is never the ledger\'s', () => {
    expect(budgetRoute("j'ai dépensé 45 euros de courses et envoie-le à Léa")).toBeNull();
    expect(budgetRoute('combien j\'ai dépensé ce mois et partage-le')).toBeNull();
  });
});
