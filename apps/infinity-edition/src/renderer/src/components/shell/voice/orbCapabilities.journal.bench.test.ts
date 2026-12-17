// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The orb's capability search on the journal (doc 149 §19.5) — every sentence
 * of the app journal (2026-10-11 → 2026-10-16) that reached the drive with no
 * app named, none in a built-in's domain, and that ended NOT_DRIVABLE once the
 * apps were closed. Each goes through the REAL router (interpretVoice →
 * driveCandidate) and the drive's scope on the REAL manifests under apps/,
 * every app closed (a real state, 2026-10-16). Sentences that
 * fold to the same words are kept once (46 rows).
 *
 * Each row is labelled by hand with the app that does it, or null when no
 * installed app does. Three numbers, kept apart:
 *   - wrong: an app found that is not the label. Must stay 0: a found app is
 *     planned for, and a wrong one would open a window nobody asked for.
 *   - silence: a null row that finds nothing. Must stay complete.
 *   - hits: a labelled row that finds its app. 32 of 40 when written
 *     (2026-10-16); the 8 misses are body parts Atlas does not DECLARE in French
 *     (« poumons » ×4, « hanches », « organes intérieurs », « éclatement ») and a
 *     misheard name (« ouvre la classe »). A miss stays NOT_DRIVABLE: the old
 *     route, never a wrong app.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { interpretVoice } from './voiceCommands';
import { driveCandidate } from './orbDriveRoute';
import { builtinEntries, cartridgeLabel } from '../../../lib/intentCatalogue';
import { buildEntry, type IntentEntry } from '../../../lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary } from '../../../lib/intentDescription';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { driveScope, type DriveApp } from '../../../../../shared/orb/orbDrive';
import { capabilityVocabulary } from '../../../../../shared/orb/orbCapabilities';
import { agentActionsFromManifest } from '../../../../../shared/plugins/cartridgeAgentActions';
import { BUILTIN_APPS } from '../../../../../shared/plugins/builtinAppsAgentActions';
import { BOARD_CARTRIDGE_ID, BOARD_DISPLAY_NAME, BOARD_MANIFEST } from '../../../../../shared/plugins/boardAgentActions';

const APPS_DIR = path.resolve(__dirname, '../../../../../../..');
const DOCK = ALL_BUILTIN_ITEMS.map(a => ({ id: a.id, label: a.label }));
const manifests = fs.readdirSync(APPS_DIR).sort().flatMap((dir) => {
  const file = path.join(APPS_DIR, dir, 'mnemo-plugin.json');
  return fs.existsSync(file) ? [JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>] : [];
});
const SHELF: IntentEntry[] = [...builtinEntries('fr'), ...manifests.map((m) => {
  const appId = String(m.name);
  return buildEntry({ id: `cartridge:${appId}`, label: cartridgeLabel(m, appId), icon: '🧩', kind: 'installed', appId, vocabulary: keywordVocabulary(m), description: descriptionVocabulary(m, 'fr') });
})];

function driveApp(id: string, name: string, manifest: Record<string, unknown>): DriveApp[] {
  const a = agentActionsFromManifest(manifest);
  return a.ok && a.value.length ? [{ cartridgeId: id, name, open: false, actions: a.value, vocabulary: capabilityVocabulary(manifest) }] : [];
}
/** What the door lists: the board, the four built-ins, then every installed cartridge that declares actions. */
const APPS: DriveApp[] = [
  ...driveApp(BOARD_CARTRIDGE_ID, BOARD_DISPLAY_NAME, BOARD_MANIFEST as unknown as Record<string, unknown>),
  ...BUILTIN_APPS.flatMap((b) => driveApp(b.id, b.manifest.displayName, b.manifest as unknown as Record<string, unknown>)),
  ...manifests.flatMap((m) => driveApp(String(m.name), String(m.displayName ?? m.name), m)),
];

const ATLAS = 'mnemo-atlas';
const STUDIO = 'artisan-studio';
const PLAYER = 'mnemo-youtube';

/** As Whisper heard them, with the assistant's name when it was said. */
const ROWS: Array<[string, string | null]> = [
  ['Affiche le coeur', ATLAS],
  ['affiche le cœur et fait le tourner.', ATLAS],
  ['affiche le système sanguin dans la classe', ATLAS],
  ['affiche le système sanguin.', ATLAS],
  ['Irina ouvre à classe et affiche le cœur en vue éclatée 15%.', ATLAS],
  ['affiche le système sanguin et fait le tourner.', ATLAS],
  ['Affiche le système Sangha.', ATLAS],
  ['Irina affiche le cœur en vue éclatée 15%.', ATLAS],
  ['Irina affiche le squelette et en particulier la partie centrale', ATLAS],
  ['Irina affiche le cœur en vue éclatée 8%', ATLAS],
  ['Montre-moi le système sanguin.', ATLAS],
  ['Irina affiche le système sanguin.', ATLAS],
  ['Montre-moi le squelette', ATLAS],
  ['Affiche le système nerveux.', ATLAS],
  ['Tu peux superposer le système sanguin et le système nerveux sur la même vue ?', ATLAS],
  ['Affiche le système nerveux et le système sanguin en même temps.', ATLAS],
  ['Montre le cœur en vue éclatée, 20%.', ATLAS],
  ['Montre le système nerveux avec le système sanguin avec une vue éclatée à 12%.', ATLAS],
  ['augmente la rotation à 50 tours secondes', ATLAS],
  ['Affiche le cœur et est vu éclater à 12%.', ATLAS],
  ['...et affiche le cœur en vue éclatée 15%.', ATLAS],
  ['Affiche le cœur avec une vue éclatée à 15%.', ATLAS],
  ['Affiche le cœur en vue éclatée 15%', ATLAS],
  ['Interroge-moi sur des parties du corps humain.', ATLAS],
  ['on affiche le système sanguin.', ATLAS],
  ['Affiche les poumons en vue éclatée 5%.', ATLAS],
  ['Irina affiche les poumons.', ATLAS],
  ['Irina, affiche les hanches.', ATLAS],
  ['Affiche les poumons et fais un zoom à 35%.', ATLAS],
  ['Réduit l\'éclatement à 0% et fait un zoom à 35%.', ATLAS],
  ['Affiche les organes intérieurs.', ATLAS],
  ['Affiche les poumons.', ATLAS],
  ['Irina, ouvre la classe.', ATLAS],
  ['Affiche les scènes.', STUDIO],
  ['Crée, crée moi une nouvelle scène dans Jardin', STUDIO],
  ['crée une nouvelle scène dans Jardin.', STUDIO],
  ['crée une nouvelle scène dans le jardin.', STUDIO],
  ['Trouve moi un mix de musique électronique, jazz s\'il te plait', PLAYER],
  ['Ah oui, tiens, mets de la musique relaxante', PLAYER],
  ['Irina met de la musique relaxante', PLAYER],
  ['Irina affiche', null],
  ['Show me is here', null],
  ['Affiche LED', null],
  ['Irina, Ouvre, Noralmat', null],
  ['Irina, ouvre mes bells.', null],
  ['Affiche l\'emplacement où je peux mettre une empreinte vocale.', null],
];

/** What the drive would put in front of the planner for a sentence, with the given apps. */
function found(heard: string, apps: readonly DriveApp[]): string[] | 'not-a-drive' | 'named-or-domain' {
  const v = interpretVoice(heard, DOCK, undefined, SHELF, undefined, 'Irina');
  const d = driveCandidate(heard, v, 'Irina');
  if (!d) return 'not-a-drive';
  const scope = driveScope(d, apps);
  if (scope.apps.length && !scope.found) return 'named-or-domain';
  return (scope.found ?? []).map((id) => id.slice(id.lastIndexOf('/') + 1));
}

describe('the capability search on the journal, every app closed', () => {
  it('never a wrong app, silence on every row no app does, and at least 32 of 40 found', () => {
    const wrong: string[] = [];
    const loud: string[] = [];
    const notReached: string[] = [];
    let hits = 0;
    let labelled = 0;
    for (const [heard, want] of ROWS) {
      const got = found(heard, APPS);
      if (typeof got === 'string') { notReached.push(`${heard} → ${got}`); continue; }
      if (want === null) { if (got.length) loud.push(`${heard} → ${got.join(',')}`); continue; }
      labelled += 1;
      if (got.some((id) => id !== want)) wrong.push(`${heard} → ${got.join(',')} (want ${want})`);
      if (got.includes(want)) hits += 1;
    }
    console.info(`[bench] capability search on the journal: ${hits}/${labelled} found, ${wrong.length} wrong, ${loud.length} loud of ${ROWS.length - labelled} silent rows`);
    expect(notReached).toEqual([]);
    expect(wrong).toEqual([]);
    expect(loud).toEqual([]);
    expect(labelled).toBe(40);
    expect(hits).toBeGreaterThanOrEqual(32);
  });

  it('the music of 03:04 finds MnemoPlayer by both routes, and an open Atlas does not keep it out', () => {
    expect(found('Ah oui, tiens, mets de la musique relaxante', APPS)).toEqual([PLAYER]);
    expect(found('Irina met de la musique relaxante', APPS)).toEqual([PLAYER]);
    const atlasOpen = APPS.map((a) => (a.cartridgeId.endsWith(ATLAS) ? { ...a, open: true } : a));
    expect(found('Ah oui, tiens, mets de la musique relaxante', atlasOpen)).toEqual([PLAYER]);
  });

  it('a gesture an OPEN app takes finds nothing more: « fais tourner le cœur » with Atlas open stays with Atlas', () => {
    const atlasOpen = APPS.map((a) => (a.cartridgeId.endsWith(ATLAS) ? { ...a, open: true } : a));
    expect(found('fais tourner le cœur', atlasOpen)).toBe('named-or-domain');
  });
});
