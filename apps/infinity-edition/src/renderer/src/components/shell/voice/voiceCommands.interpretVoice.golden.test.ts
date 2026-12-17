// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * interpretVoice, pinned before it is split (CONVENTIONS §4.3).
 *
 * A small catalogue built by hand (buildEntry), a dock, a few taught phrases,
 * and spoken sentences in French, English and Spanish. Sentences where two
 * rungs compete: a taught phrase that is also a weather question, the name
 * before a screen question, a picture to make said with and without the
 * name, a task said to the name, a long sentence that opens a window, a
 * window operation next to a system intent, courtesy and nothing else.
 * Recorded: the result and the translator keys asked, in order.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { interpretVoice, type VoiceActionItem } from './voiceCommands';
import { buildEntry } from '../../../lib/intentMatch';
import type { CustomCommand } from '../../../lib/customCommands';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const WIDGETS: VoiceActionItem[] = [
  { id: 'agenda', label: 'Agenda' }, { id: 'notes', label: 'Notes' }, { id: 'todo', label: 'To-do' }, { id: 'chat', label: 'Chat' },
];
const CATALOGUE = [
  buildEntry({ id: 'agenda', label: 'Agenda', icon: 'a', kind: 'builtin', vocabulary: 'calendrier, rendez-vous, calendar, calendario' }),
  buildEntry({ id: 'notes', label: 'Notes', icon: 'n', kind: 'builtin', vocabulary: 'note, carnet, notebook, nota' }),
  buildEntry({ id: 'todo', label: 'To-do', icon: 't', kind: 'builtin', vocabulary: 'tâches, liste, tasks, tareas' }),
  buildEntry({ id: 'atlas-widget', label: 'Atlas', icon: 'x', kind: 'installed', appId: '@mnemosyne-plugins/atlas', vocabulary: 'corps, anatomie, body' }),
];
const CUSTOM: CustomCommand[] = [
  { phrase: 'mode cinéma', op: 'fullscreen', target: null, label: 'Plein écran' },
  { phrase: 'quel temps fait-il à Paris', op: 'open', target: 'cartridge:@mnemosyne-plugins/meteo', label: 'Météo' },
  { phrase: 'lance spotify', op: 'launch', target: 'spotify', label: 'Spotify' },
  { phrase: 'ma routine du matin', op: 'routine' as CustomCommand['op'], target: 'r1', label: 'Routine' },
  { phrase: 'range le bureau', op: 'system', target: 'cmd.grid', label: 'Grille' },
  { phrase: 'ferme ça', op: 'close', target: 'cartridge:@mnemosyne-plugins/atlas', label: 'Fermé' },
];

interface Scenario { name: string; sentences: string[]; catalogue?: boolean; custom?: boolean; name2?: string; t?: boolean }

const SCENARIOS: Scenario[] = [
  { name: 'nothing said', sentences: ['', '   ', 'merci', 's\'il te plaît', 'please, thanks'] },
  {
    name: 'taught phrases come first',
    custom: true, catalogue: true, t: true,
    sentences: ['Quel temps fait-il à Paris ?', 'mode cinéma s\'il te plaît', 'lance spotify', 'ma routine du matin', 'range le bureau', 'ferme ça', 'Irina, mode cinéma', 'ajoute une tâche mode cinéma'],
  },
  {
    name: 'weather, screen and pictures, with and without the name',
    catalogue: true,
    sentences: [
      'quel temps fait-il à Lyon', 'Irina, quel temps fait-il demain', 'what is the weather in London',
      'qu\'est-ce que je regarde', 'Irina, qu\'est-ce que je regarde ?', 'what am I looking at',
      'crée une image de chat', 'Irina, crée une image de chat', 'dibuja un perro',
    ],
  },
  {
    name: 'said to the assistant',
    catalogue: true, custom: true, t: true,
    sentences: [
      'Irina, ouvre l\'agenda', 'Irina, ferme la fenêtre', 'Irina, ma routine du matin', 'Irina, nouvelle conversation',
      'Irina, ouvre l\'agenda et dis-moi ce que j\'ai demain matin avec mon équipe',
      'Irina, c\'est quoi la capitale de la France ?', 'Irina, réserve-moi une table pour ce soir',
      'Hermes ajoute une tâche acheter du pain', 'Hermes, open my notes',
    ],
  },
  { name: 'another assistant name', catalogue: true, name2: 'Nova', sentences: ['Nova, ouvre les notes', 'Nova, quelle heure est-il', 'Irina, ouvre les notes'] },
  {
    name: 'tasks',
    sentences: ['ajoute une tâche acheter du pain', 'add a task call mom', 'añade una tarea comprar leche', 'ajoute une tâche', 'crée une tâche : appeler le plombier demain matin avant dix heures sans faute'],
  },
  {
    name: 'long sentences, with and without an opening',
    catalogue: true,
    sentences: [
      'est-ce que tu peux ouvrir mon agenda et me montrer les rendez-vous que j\'ai pour aujourd\'hui',
      'ouvre les notes, puis explique-moi comment on écrit une liste à puces',
      'je me demande vraiment ce que je vais manger ce soir avec les enfants',
    ],
  },
  {
    name: 'window operations against system intents',
    catalogue: true, t: true,
    sentences: ['ferme l\'agenda', 'ferme la fenêtre', 'plein écran', 'organise en grille', 'ferme la grille', 'nouvelle conversation', 'active la sentinelle', 'désactive la garde', 'gouvernance'],
  },
  {
    name: 'system intents without a translator',
    sentences: ['nouvelle conversation', 'organise en grille'],
  },
  {
    name: 'opening windows',
    catalogue: true,
    sentences: ['ouvre l\'agenda', 'ouvre atlas', 'montre-moi le corps', 'open my notes', 'abre la agenda', 'agenda', 'ouvre le calendrier', 'quelle heure est-il'],
  },
  {
    name: 'opening windows without a catalogue',
    sentences: ['ouvre l\'agenda', 'open notes', 'ouvre atlas'],
  },
];

function play(s: Scenario): unknown {
  return s.sentences.map((sentence) => {
    const keys: string[] = [];
    const t = s.t ? (key: string) => { keys.push(key); return `T:${key}`; } : undefined;
    const result = interpretVoice(sentence, WIDGETS, t, s.catalogue ? CATALOGUE : undefined, s.custom ? CUSTOM : undefined, s.name2 ?? 'Irina');
    return { sentence, result, keys };
  });
}

const GOLDEN = join(__dirname, 'voiceCommands.interpretVoice.golden.json');

describe('interpretVoice, pinned (golden)', () => {
  it('every scripted sentence is interpreted exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
