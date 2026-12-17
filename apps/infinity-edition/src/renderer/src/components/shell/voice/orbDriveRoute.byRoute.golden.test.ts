// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * byRoute (through `driveCandidate`, its only door), pinned before it is
 * split (CONVENTIONS §4.3).
 *
 * Each scenario is a short session of the orb: the module state the route
 * reads is set by its own doors (a question the planner asked, the gestures
 * just done, an app's hold, an attached orb, the open apps' sentences), then
 * turns are routed. The router's results are built by hand (never by
 * interpretVoice, which is split on its own). The clock is fixed at noon.
 * Recorded: the candidate of every turn. Turns where two routes compete: a
 * pending question and a correction, an attached orb and a held app, an
 * expired hold that a later drive must not revive, the budget and a list,
 * a built-in gesture and a To-do question.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeAll, afterAll } from 'vitest';
import { join } from 'node:path';
import {
  driveCandidate, forgetRecentGestures, notePendingDetail, noteDriveVoice, noteOpenAppCommands, noteRecentGestures,
  HOLD_MS, type DriveCandidate,
} from './orbDriveRoute';
import type { VoiceResult } from './voiceCommands';
import { attachOrb, detachOrb } from '../floatingOrb/orbAttachStore';
import { AGENDA_CARTRIDGE_ID } from '../../../../../shared/plugins/builtinAppsAgentActions';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const ATLAS = '@mnemosyne-plugins/atlas';
const MUSE = '@mnemosyne-plugins/muse';
const CLOPE = '@mnemosyne-plugins/clope';
const NOON = new Date(2026, 11, 11, 12, 0, 0);

const ask = (text: string): VoiceResult => ({ kind: 'ask', text });
const hermes = (text: string): VoiceResult => ({ kind: 'hermes', text });
const task = (text: string): VoiceResult => ({ kind: 'task', text, spoken: text });
const action = (id: string, spoken: string, appId?: string): VoiceResult => ({ kind: 'action', id, spoken, ...(appId ? { appId } : {}) });

const wrote = (title: string, day: string | null, out: Record<string, string>) => ({
  cartridgeId: AGENDA_CARTRIDGE_ID, action: 'add', ok: true,
  args: { title, ...(day ? { day } : {}) }, out: { title, ...out },
});

type Step =
  | ['turn', string, VoiceResult, string?]
  | ['hold', string, boolean]
  | ['drove', string[]]
  | ['pending', DriveCandidate | null, { error?: string; ask?: string; spoken?: string } | undefined]
  | ['gestures', unknown[]]
  | ['attach', string]
  | ['detach']
  | ['declare', Array<{ appId: string; sentences: string[] }>]
  | ['wait', number];

interface Scenario { name: string; steps: Step[] }

const turns = (...list: Array<[string, VoiceResult, string?]>): Step[] => list.map(([t, r, n]) => (n ? ['turn', t, r, n] : ['turn', t, r]));

const SCENARIOS: Scenario[] = [
  {
    name: 'questions and gestures with nothing held',
    steps: turns(
      ['fais tourner le cœur', ask('fais tourner le cœur')],
      ['comment tu vas', ask('comment tu vas')],
      ['tourne-toi', ask('tourne-toi')],
      ['tu peux afficher le cœur', ask('tu peux afficher le cœur')],
      ['On affiche le système sanguin', ask('On affiche le système sanguin')],
      ['créez-moi une image de chat', ask('créez-moi une image de chat')],
      ['quelle heure est-il', ask('quelle heure est-il')],
    ),
  },
  {
    name: 'the assistant\'s requests',
    steps: turns(
      ['Irina ouvre Atlas et fais tourner le cœur', hermes('ouvre Atlas et fais tourner le cœur'), 'Irina'],
      ['Irina cherche sur le web la météo de Lyon', hermes('cherche sur le web la météo de Lyon'), 'Irina'],
      ['Irina envoie un mail à Léa', hermes('envoie un mail à Léa'), 'Irina'],
      ['Irina ajoute du pain à ma liste de courses', hermes('ajoute du pain à ma liste de courses'), 'Irina'],
    ),
  },
  {
    name: 'money against lists and orders to pay',
    steps: turns(
      ['mets un plafond de 500 € sur les courses', ask('mets un plafond de 500 € sur les courses')],
      ['ajoute "acheter du pain" à ma liste de courses', ask('ajoute "acheter du pain" à ma liste de courses')],
      ['j\'ai payé 80 € de croquettes pour le chien', ask('j\'ai payé 80 € de croquettes pour le chien')],
      ['paie 80 € à Léa', ask('paie 80 € à Léa')],
      ['combien j\'ai dépensé ce mois-ci', ask('combien j\'ai dépensé ce mois-ci')],
      ['I spent 20 dollars on lunch', ask('I spent 20 dollars on lunch')],
      ['ajoute payer 80 € de loyer à ma liste', ask('ajoute payer 80 € de loyer à ma liste')],
      ['Irina, mets 30 euros de courses', ask('Irina, mets 30 euros de courses'), 'Irina'],
    ),
  },
  {
    name: 'built-ins against the To-do question and the timeline',
    steps: turns(
      ['qu\'est-ce que j\'ai à faire aujourd\'hui', ask('qu\'est-ce que j\'ai à faire aujourd\'hui')],
      ['montre mes tâches du jour', ask('montre mes tâches du jour')],
      ['montre mes tâches à faire aujourd\'hui', ask('montre mes tâches à faire aujourd\'hui')],
      ['crée une note pour la réunion', ask('crée une note pour la réunion')],
      ['coche acheter du pain', ask('coche acheter du pain')],
      ['ouvre la to-do', ask('ouvre la to-do')],
      ['déplace le dentiste à vendredi', ask('déplace le dentiste à vendredi')],
      ['où en sont mes agents', ask('où en sont mes agents')],
      ['fais-moi un résumé du travail des agents', ask('fais-moi un résumé du travail des agents')],
      ['what tasks do I have today', ask('what tasks do I have today')],
      ['ajoute un rendez-vous à mon agenda et envoie-le à Léa', ask('ajoute un rendez-vous à mon agenda et envoie-le à Léa')],
      ['Bonjour Irina, s\'il te plaît, ajoute du lait à ma liste', ask('Bonjour Irina, s\'il te plaît, ajoute du lait à ma liste'), 'Irina'],
    ),
  },
  {
    name: 'tasks and openings',
    steps: turns(
      ['ajoute du lait à ma liste courses', task('du lait')],
      ['ajoute du lait', task('du lait')],
      ['ouvre ma note sur Lyon', action('notes', 'Notes')],
      ['ouvre mes notes', action('notes', 'Notes')],
      ['ouvre mes notes et range-les', action('notes', 'Notes')],
      ['Bonjour Irina, s\'il te plaît, ouvre mon agenda', action('agenda', 'Agenda'), 'Irina'],
      ['ouvre mon agenda la journée de jeudi', action('agenda', 'Agenda')],
      ['ouvre Atlas et fais tourner le cœur', action('open-app', 'Atlas', ATLAS)],
      ['ouvre Atlas', action('open-app', 'Atlas', ATLAS)],
      ['ouvre la grille', action('grid', 'Grille')],
      ['quel temps fait-il', { kind: 'weather', place: null }],
      ['ferme la fenêtre', { kind: 'window', op: 'close', spoken: 'ok' } as VoiceResult],
    ),
  },
  {
    name: 'a pending question comes before a correction, then the correction',
    steps: [
      ['gestures', [wrote('Dentiste', 'jeudi', { start: '2026-12-17T10:00:00', day: '2026-12-17' })]],
      ['pending', { text: 'crée une scène dans Jardin', appId: ATLAS }, { error: 'NEEDS_DETAIL', ask: 'Quelle pièce ?' }],
      ['turn', 'non, pour vendredi', ask('non, pour vendredi')],
      ['turn', 'le vase bleu', hermes('le vase bleu')],
      ['pending', null, undefined],
      ['turn', 'non, pour vendredi', ask('non, pour vendredi')],
      ['turn', 'non merci', ask('non merci')],
      ['turn', 'plutôt à 11h', hermes('plutôt à 11h')],
      ['turn', 'non, envoie-le à Léa pour vendredi', ask('non, envoie-le à Léa pour vendredi')],
    ],
  },
  {
    name: 'a question the app asked, then one that is no question',
    steps: [
      ['pending', { text: 'j\'ai payé 30 €', appId: '@mnemosyne-plugins/mnemo-budget', answers: [{ ask: 'Combien ?', answer: '30' }] }, { error: 'STEP_REFUSED', spoken: 'Maison, Famille, Pro : dans quelle poche ?' }],
      ['turn', 'Maison', ask('Maison')],
      ['turn', 'Maison', task('Maison')],
      ['pending', { text: 'x' }, { error: 'STEP_REFUSED', spoken: 'ce n\'est pas un des choix' }],
      ['turn', 'Maison', ask('Maison')],
      ['pending', { text: 'x' }, { error: 'NEEDS_DETAIL', ask: 'Laquelle ?' }],
      ['wait', 2 * 60_000 + 1],
      ['turn', 'la bleue', ask('la bleue')],
    ],
  },
  {
    name: 'corrections among several appointments',
    steps: [
      ['gestures', [
        wrote('Réunion client', 'lundi', { start: '2026-12-14T09:00:00', day: '2026-12-14' }),
        wrote('Réunion équipe', null, { start: '2026-12-11T15:00:00' }),
        wrote('Dentiste', null, { start: 'not a date' }),
      ]],
      ['turn', 'non, plutôt à 11h', ask('non, plutôt à 11h')],
      ['turn', 'non, le dentiste à 11h', ask('non, le dentiste à 11h')],
      ['turn', 'non, la réunion à 11h', ask('non, la réunion à 11h')],
      ['turn', 'non, la réunion client à 11h', ask('non, la réunion client à 11h')],
      ['turn', 'la semaine prochaine', ask('la semaine prochaine')],
      ['turn', 'Irina, je t\'ai dit le 16', hermes('je t\'ai dit le 16'), 'Irina'],
      ['wait', 91_000],
      ['turn', 'non, plutôt à 11h', ask('non, plutôt à 11h')],
    ],
  },
  {
    name: 'an attached orb and a held app',
    steps: [
      ['attach', ATLAS],
      ['hold', MUSE, true],
      ['turn', 'montre le cœur', ask('montre le cœur')],
      ['turn', 'c\'est le foie', ask('c\'est le foie')],
      ['turn', 'montre le cœur', hermes('montre le cœur')],
      ['detach'],
      ['turn', 'montre le cœur', ask('montre le cœur')],
      ['turn', 'ajoute du pain à ma liste', ask('ajoute du pain à ma liste')],
      ['turn', 'ajoute du lait à ma liste courses', task('du lait')],
      ['hold', MUSE, false],
      ['turn', 'c\'est le foie', ask('c\'est le foie')],
    ],
  },
  {
    name: 'an expired hold is let go before a drive could revive it',
    steps: [
      ['hold', MUSE, true],
      ['wait', HOLD_MS + 1],
      ['turn', 'ouvre Atlas', action('open-app', 'Atlas', ATLAS)],
      ['drove', [MUSE]],
      ['turn', 'c\'est le foie', ask('c\'est le foie')],
    ],
  },
  {
    name: 'a hold kept alive by its drives',
    steps: [
      ['hold', MUSE, true],
      ['wait', HOLD_MS - 1000],
      ['drove', [MUSE]],
      ['wait', 5000],
      ['turn', 'c\'est le foie', ask('c\'est le foie')],
    ],
  },
  {
    name: 'sentences the open apps declare',
    steps: [
      ['declare', [{ appId: CLOPE, sentences: ['j\'ai fumé une clope', 'c\'est réglé pour Adobe'] }, { appId: ATLAS, sentences: ['c\'est le foie'] }]],
      ['turn', 'J\'ai fumé deux clopes', ask('J\'ai fumé deux clopes')],
      ['turn', 'Irina c\'est réglé pour Netflix', hermes('c\'est réglé pour Netflix'), 'Irina'],
      ['turn', 'c\'est le week-end', ask('c\'est le week-end')],
      ['turn', 'j\'ai fumé', task('fumé')],
      ['declare', [{ appId: CLOPE, sentences: ['j\'ai fumé une clope'] }, { appId: MUSE, sentences: ['j\'ai fumé trop'] }]],
      ['turn', 'j\'ai fumé encore', ask('j\'ai fumé encore')],
    ],
  },
  {
    name: 'the day named just before rides with the agenda',
    steps: [
      ['gestures', [{ cartridgeId: AGENDA_CARTRIDGE_ID, action: 'showDay', ok: true, args: { day: 'vendredi' }, out: { day: '2026-12-18' } }]],
      ['turn', 'ajoute un rendez-vous dentiste à mon agenda', ask('ajoute un rendez-vous dentiste à mon agenda')],
      ['turn', 'non, plutôt à 11h', ask('non, plutôt à 11h')],
      ['gestures', [{ cartridgeId: AGENDA_CARTRIDGE_ID, action: 'showDay', ok: true, args: { day: 'aujourd\'hui' }, out: { day: '2026-12-11' } }]],
      ['turn', 'ajoute un rendez-vous dentiste à mon agenda', ask('ajoute un rendez-vous dentiste à mon agenda')],
      ['gestures', [{ cartridgeId: AGENDA_CARTRIDGE_ID, action: 'showDay', ok: true, args: { day: 'lundi' }, out: { start: '2026-12-14T08:00:00' } }]],
      ['turn', 'ajoute un rendez-vous dentiste à mon agenda', ask('ajoute un rendez-vous dentiste à mon agenda')],
      ['gestures', [{ cartridgeId: ATLAS, action: 'turn', ok: true, args: {}, out: { title: 'x' } }, { cartridgeId: AGENDA_CARTRIDGE_ID, action: 'add', ok: false, args: {}, out: {} }]],
      ['turn', 'ajoute un rendez-vous dentiste à mon agenda', ask('ajoute un rendez-vous dentiste à mon agenda')],
    ],
  },
];

function reset(): void {
  vi.setSystemTime(NOON);
  forgetRecentGestures();
  notePendingDetail(null, undefined);
  noteDriveVoice({ voice: { cartridgeId: 'none', hold: false } });
  noteOpenAppCommands([]);
  detachOrb();
}

function play(s: Scenario): unknown {
  reset();
  const out: unknown[] = [];
  for (const step of s.steps) {
    switch (step[0]) {
      case 'turn': out.push([step[1], driveCandidate(step[1], step[2], step[3])]); break;
      case 'hold': noteDriveVoice({ voice: { cartridgeId: step[1], hold: step[2] } }); break;
      case 'drove': noteDriveVoice({ apps: step[1] }); break;
      case 'pending': notePendingDetail(step[1], step[2]); break;
      case 'gestures': noteRecentGestures({ steps: step[1] as never }); break;
      case 'attach': attachOrb(step[1], 'App'); break;
      case 'detach': detachOrb(); break;
      case 'declare': noteOpenAppCommands(step[1]); break;
      case 'wait': vi.setSystemTime(Date.now() + step[1]); break;
    }
  }
  reset();
  return out;
}

const GOLDEN = join(__dirname, 'orbDriveRoute.byRoute.golden.json');

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
afterAll(() => { vi.useRealTimers(); });

describe('byRoute, pinned (golden)', () => {
  it('every scripted turn is routed exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
