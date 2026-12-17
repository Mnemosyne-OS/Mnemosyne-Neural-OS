// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Verification probes for doc 177 lot 0 (pass of 2026-10-24): the REAL
 * manifest sentences (voiceCommands, 21 of them) through the real router, a
 * few traps the bench never fed it, the recipe key with a currency SIGN, and
 * what the router does with the answer to a TO_PERSON question.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { interpretVoice } from './voiceCommands';
import { BUDGET_CARTRIDGE_ID, driveCandidate, notePendingDetail } from './orbDriveRoute';
import { builtinEntries, cartridgeLabel } from '../../../lib/intentCatalogue';
import { buildEntry, type IntentEntry } from '../../../lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary } from '../../../lib/intentDescription';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { recipeKey } from '../../../../../shared/orb/orbRecipes';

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

const manifest = JSON.parse(fs.readFileSync(path.join(APPS_DIR, 'mnemo-budget', 'mnemo-plugin.json'), 'utf8')) as { voiceCommands: Record<string, string[]> };
const SENTENCES = Object.entries(manifest.voiceCommands).flatMap(([lang, list]) => list.map((s) => [lang, s] as const));

beforeEach(() => notePendingDetail(null, undefined));

describe('the 21 sentences the card shows (mnemo-plugin.json › voiceCommands) reach the ledger', () => {
  it.each(SENTENCES)('[%s] « %s »', (_lang, text) => {
    expect(drive(text)).toMatchObject({ appId: BUDGET_CARTRIDGE_ID, fromAsk: true });
  });
  it('there are 21 of them', () => expect(SENTENCES).toHaveLength(21));
});

describe('traps the verifier fed the route (2026-10-24): none is an expense', () => {
  it.each([
    'Rappelle-moi de payer 80 euros de loyer demain',
    "J'ai gagné 100 euros de pourboire",
    'Le loyer a augmenté de 10 pour cent',
    'Combien il me reste de temps ce mois-ci',
    "J'ai trouvé 20 euros par terre",
    "J'ai 50 euros sur moi",
    'I earned 200 dollars this week',
  ])('« %s » does not reach the ledger', (text) => {
    expect(drive(text)?.appId).not.toBe(BUDGET_CARTRIDGE_ID);
  });
  it('a bill with a sum still does', () => {
    expect(drive('Mon abonnement Netflix est à 18 euros')).toMatchObject({ appId: BUDGET_CARTRIDGE_ID });
  });
});

describe('the recipe key and a currency sign', () => {
  it('fixed (doc 177 §11): « 80 € » and « 80 $ » are two keys, « 80€ » and « 80 euro » one', () => {
    const apps = [BUDGET_CARTRIDGE_ID];
    expect(recipeKey("j'ai payé 80 € de croquettes pour le chien", apps)).not.toBe(recipeKey("j'ai payé 80 $ de croquettes pour le chien", apps));
    expect(recipeKey("j'ai payé 80€ de croquettes", apps)).toBe(recipeKey("j'ai payé 80 euro de croquettes", apps));
    expect(recipeKey("j'ai payé 80 euros de croquettes", apps)).not.toBe(recipeKey("j'ai payé 80 dollars de croquettes", apps));
  });
});

describe('the answer to « Dans quelle poche ? »', () => {
  const asked = { text: "j'ai payé 30 euros", appId: BUDGET_CARTRIDGE_ID, fromAsk: true as const };
  it('fixed (doc 177 §11): the app own question (a TO_PERSON refusal ending with « ? ») sends « Maison » back with the request', () => {
    notePendingDetail(asked, { error: 'STEP_REFUSED', spoken: 'Maison, Famille, Pro : dans quelle poche ?' });
    expect(drive('Maison')).toMatchObject({ appId: BUDGET_CARTRIDGE_ID, text: "j'ai payé 30 euros", answers: [{ ask: 'Maison, Famille, Pro : dans quelle poche ?', answer: 'Maison' }] });
  });
  it('a refusal that is not a question holds nothing', () => {
    notePendingDetail(asked, { error: 'STEP_REFUSED', spoken: 'Rien de prévu à payer ce mois-ci.' });
    expect(drive('Maison')?.appId).not.toBe(BUDGET_CARTRIDGE_ID);
    notePendingDetail(asked, { error: 'STEP_REFUSED' });
    expect(drive('Maison')?.appId).not.toBe(BUDGET_CARTRIDGE_ID);
  });
  it('control: after a planner NEEDS_DETAIL, « Maison » IS sent back with the request', () => {
    notePendingDetail(asked, { error: 'NEEDS_DETAIL', ask: 'Dans quelle poche ?' });
    expect(drive('Maison')).toMatchObject({ appId: BUDGET_CARTRIDGE_ID, text: "j'ai payé 30 euros", answers: [{ ask: 'Dans quelle poche ?', answer: 'Maison' }] });
  });
});
