// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The IDE Timeline by voice (doc 158 §23.2), through the REAL router: the
 * sentences Tony said on 2026-10-16 (app journal) must reach the IDE
 * Timeline's summary, and a question about agents in general must not.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { interpretVoice } from './voiceCommands';
import { driveCandidate, ideTimelineRoute } from './orbDriveRoute';
import { builtinEntries, cartridgeLabel } from '../../../lib/intentCatalogue';
import { buildEntry, type IntentEntry } from '../../../lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary } from '../../../lib/intentDescription';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { IDE_TIMELINE_CARTRIDGE_ID } from '../../../../../shared/plugins/builtinAppsAgentActions';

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

describe('the IDE Timeline through the real router', () => {
  it.each([
    'Fais-moi un résumé des agents dans IDE Timeline',
    'Fais-moi un résumé du travail des agents',
    'Dis-moi si des agents m\'attendent',
    'Où en sont mes agents ?',
    'Fais-moi un rapport de mes sous-agents',
    'Est-ce que des agents attendent quelque chose ?',
  ])('« %s » reaches the summary', (text) => {
    expect(drive(text)).toMatchObject({ appId: IDE_TIMELINE_CARTRIDGE_ID, fromAsk: true });
  });

  it.each([
    'Qu\'est-ce qu\'un agent IA ?',
    'Explique-moi le système d\'agents de Mnemosyne',
    'Quelle heure est-il ?',
  ])('« %s » stays with the chat', (text) => {
    expect(drive(text)?.appId).not.toBe(IDE_TIMELINE_CARTRIDGE_ID);
  });

  it('a second clause that leaves the machine is never the timeline\'s', () => {
    expect(ideTimelineRoute('fais un résumé de mes agents et envoie-le à Léa')).toBeNull();
  });
});
