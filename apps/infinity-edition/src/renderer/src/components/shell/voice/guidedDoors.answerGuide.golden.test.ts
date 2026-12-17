// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * answerGuide, pinned before it is split (CONVENTIONS §4.3).
 *
 * The shipped paths are replaced by two hand-written ones (the person's own,
 * through setUserTrees), so the reference does not move when the manual
 * does. Each scenario is a conversation: a path is armed (an offer after an
 * answer, an offer on an app's opening), then sentences answer it. After
 * every step the record holds what the step returned, the question still
 * waiting, and what the path learned (the store, whole). Sentences where two
 * rungs compete: a refusal that names an app on a node that offers one, a
 * refusal on an app just opened, a skip on an entry question and on a
 * question that ends the path, a yes phrase holding a no word, an option
 * named by its app, two options named at once, a path that may not learn.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import {
  answerGuide, guideWaiting, offerDecision, offerOnOpen, setUserTrees, __resetGuideSession, type GuideT,
} from './guidedDoors';
import type { LearnedStore } from './guideLearned';
import type { DoorsTree } from '../../../../../shared/types/manual/manualDoors';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

vi.mock('../../../../../shared/manual/manualDoors.generated', () => ({ MANUAL_DOORS: {} }));

const VITRINE = '@mnemosyne-plugins/vitrine';
const MUSE = '@mnemosyne-plugins/muse';
const ATLAS = '@mnemosyne-plugins/atlas';

const CREATE: DoorsTree = {
  guide: 'create-apps', page: 'manual/create', title: 'Créer', locale: 'fr', or: 'ou', start: 'choice',
  offer: { after: ['manual/create', 'manual/apps'], node: 'offer' },
  onOpen: [{ app: MUSE, node: 'museOpen' }],
  refusedNote: 'Je ne te propose pas {app}.',
  learns: ['door.refused', 'option.preferred', 'question.skipped'],
  names: { [VITRINE]: 'Vitrine Studio', [MUSE]: 'Muse' },
  nodes: {
    offer: { ask: 'Tu veux que je t\'explique ?', yes: { go: 'choice' }, no: { say: 'Pas de souci.' }, skip: { go: 'choice', say: 'On passe.' } },
    choice: {
      say: 'Tu peux créer plusieurs choses.',
      ask: 'Tu veux faire {options} ?',
      options: [
        { id: 'site', label: 'un site', match: ['site', 'web'], then: { open: VITRINE, action: 'newSite', say: 'J\'ouvre Vitrine.' } },
        { id: 'music', label: 'une musique', match: ['musique', 'chanson'], then: { go: 'muse' } },
        { id: 'app', label: 'une app', match: ['app', 'application'], then: { guide: 'other-path', say: 'Autre chemin.' } },
        { id: 'agent', label: 'un agent', match: ['agent'], then: { settings: { page: 'harness', tab: 'paths' } } },
        { id: 'off', label: 'un chemin éteint', match: ['eteint'], then: { guide: 'switched-off' } },
      ],
      skip: { go: 'end' },
    },
    muse: { ask: 'J\'ouvre Muse ?', yes: { open: MUSE }, no: { go: 'choice' }, skip: { say: 'Bon.' } },
    end: { ask: 'Autre chose ?', yes: { say: 'Super.' } },
    museOpen: { ask: 'Je te montre Muse ?', yes: { say: 'Voilà.' }, no: { say: 'Ok.' } },
    broken: { ask: 'Cassé', yes: { go: 'nowhere' } },
  },
};

/** A path that may only learn a preference: its refusals and skips are never kept. */
const OTHER: DoorsTree = {
  guide: 'other-path', page: 'manual/other', title: 'Autre', locale: 'fr', or: 'ou', start: 'q',
  offer: { after: ['manual/other'], node: 'q' },
  learns: ['option.preferred'],
  names: { [ATLAS]: 'Atlas' },
  nodes: {
    q: { ask: 'Laquelle ?', options: [{ id: 'a', label: 'Atlas', match: ['atlas'], then: { open: ATLAS } }], skip: { go: 'q2' } },
    q2: { ask: 'Encore ?', yes: { go: 'q' }, no: { go: 'q' } },
  },
};

const T0 = 1_000_000_000;

type Step =
  | ['offer', string[], string]
  | ['open', string]
  | ['say', string, string?]
  | ['wait', number]
  | ['store', string, unknown];

interface Scenario { name: string; steps: Step[] }

const OFFER: Step = ['offer', ['manual/create'], 'comment ça marche'];

const SCENARIOS: Scenario[] = [
  { name: 'nothing waiting', steps: [['say', 'oui']] },
  { name: 'offer, yes, a site', steps: [OFFER, ['say', 'oui'], ['say', 'je veux faire un site web']] },
  { name: 'offer, a yes phrase, the music, no, the choice again', steps: [OFFER, ['say', 'pourquoi pas'], ['say', 'une chanson'], ['say', 'non pas du tout'], ['say', 'Irina, une app']] },
  { name: 'offer, no: the offer is kept declined', steps: [OFFER, ['say', 'non merci'], OFFER, ['wait', 1], OFFER] },
  { name: 'offer, a no phrase', steps: [OFFER, ['say', 'pas vraiment']] },
  { name: 'offer, a refusal on the offer itself', steps: [OFFER, ['say', 'ça ne m\'intéresse pas']] },
  { name: 'skip on the entry question is taken, not kept', steps: [OFFER, ['say', 'passe']] },
  { name: 'skip on the choice is kept, then passed on arrival', steps: [OFFER, ['say', 'oui'], ['say', 'je sais déjà'], ['say', 'oui'], ['wait', 1], ['store', 'reset-walk', null], ['open', MUSE], ['say', 'non'], OFFER, ['say', 'ok']] },
  { name: 'skip that ends the path is taken, not kept', steps: [OFFER, ['say', 'oui'], ['say', 'musique'], ['say', 'passe']] },
  { name: 'a refusal of the app the node offers', steps: [OFFER, ['say', 'oui'], ['say', 'musique'], ['say', 'ça ne m\'intéresse pas'], OFFER, ['say', 'oui']] },
  { name: 'a refusal naming an app at the choice, then the choice without it', steps: [OFFER, ['say', 'oui'], ['say', 'ne me propose plus Muse'], ['say', 'musique'], ['say', 'web']] },
  { name: 'a refusal naming two apps at the choice', steps: [OFFER, ['say', 'oui'], ['say', 'ne me propose plus Muse ni Vitrine Studio']] },
  { name: 'a refusal naming no app at the choice', steps: [OFFER, ['say', 'oui'], ['say', 'ça ne m\'intéresse pas']] },
  { name: 'an offer on opening an app, then a refusal: a no to the company', steps: [['open', MUSE], ['say', 'ça ne m\'intéresse pas'], ['open', MUSE]] },
  { name: 'an offer on opening an app, then yes', steps: [['open', MUSE], ['say', 'vas-y']] },
  { name: 'an offer on opening an app, then no', steps: [['open', MUSE], ['say', 'non']] },
  { name: 'an option named by its app name', steps: [OFFER, ['say', 'oui'], ['say', 'vitrine studio']] },
  { name: 'two options named at once', steps: [OFFER, ['say', 'oui'], ['say', 'site ou musique']] },
  { name: 'an option and a word it does not know', steps: [OFFER, ['say', 'oui'], ['say', 'un site pour ma boulangerie']] },
  { name: 'the settings option, then the switched-off path', steps: [OFFER, ['say', 'oui'], ['say', 'un agent'], OFFER, ['say', 'oui']] },
  { name: 'another path, and a refusal it may not keep', steps: [OFFER, ['say', 'oui'], ['say', 'une application'], ['say', 'ça ne m\'intéresse pas atlas']] },
  { name: 'another path: its skip may not be kept, its option is', steps: [['offer', ['manual/other'], 'quoi'], ['say', 'passe'], ['say', 'oui'], ['say', 'atlas']] },
  { name: 'a node with no no: a no ends the path', steps: [OFFER, ['say', 'oui'], ['say', 'je sais'], ['say', 'non']] },
  { name: 'a sentence about something else lets the path go', steps: [OFFER, ['say', 'quelle heure est-il'], ['say', 'oui']] },
  { name: 'the question expires', steps: [OFFER, ['wait', 2 * 60_000 + 1], ['say', 'oui']] },
  { name: 'another language', steps: [OFFER, ['say', 'yes', 'en'], OFFER, ['say', 'si', 'es-ES'], ['say', 'ja', 'de']] },
  { name: 'a preference after three choices reorders the choice', steps: [OFFER, ['say', 'oui'], ['say', 'musique'], ['say', 'non'], ['say', 'musique'], ['say', 'non'], ['say', 'musique'], ['say', 'non']] },
  { name: 'every app of the choice refused before', steps: [['store', 'mnemo:guide-learned:create-apps', [{ kind: 'door.refused', key: VITRINE, at: 1 }, { kind: 'door.refused', key: MUSE, at: 1 }]], OFFER, ['say', 'oui'], ['say', 'web']] },
  { name: 'a node that leads nowhere', steps: [['store', 'walk-broken', null], ['say', 'oui']] },
];

function memoryStore(): LearnedStore & { dump(): Record<string, unknown> } {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); },
    dump: () => Object.fromEntries([...m].map(([k, v]) => [k, JSON.parse(v) as unknown])),
  };
}

const t: GuideT = (key, vars) => (vars ? `${key}(${Object.values(vars).join(',')})` : key);

function play(s: Scenario): unknown {
  __resetGuideSession();
  setUserTrees({ fr: [CREATE, OTHER, { ...OTHER, guide: 'switched-off', page: 'manual/off', offer: undefined }] });
  localStorage.setItem('mnemo:harness_paths_off',JSON.stringify(['switched-off']));
  const store = memoryStore();
  let now = T0;
  return s.steps.map((step) => {
    let out: unknown = null;
    switch (step[0]) {
      case 'offer': out = offerDecision(step[1], 'fr', step[2], now, store); break;
      case 'open': out = offerOnOpen(step[1], 'fr', now, store); break;
      case 'say': out = answerGuide(step[1], step[2] ?? 'fr', 'Irina', t, now, store); break;
      case 'wait': now += step[1]; break;
      case 'store':
        if (step[1] === 'reset-walk') { out = answerGuide('quelle heure est-il', 'fr', 'Irina', t, now, store); break; }
        if (step[1] === 'walk-broken') {
          // A path whose start names a node it does not have.
          setUserTrees({ fr: [{ ...CREATE, guide: 'broken', start: 'missing', offer: { after: ['manual/broken'], node: 'missing' } }] });
          out = offerDecision(['manual/broken'], 'fr', 'quoi', now, store);
          break;
        }
        store.setItem(step[1], JSON.stringify(step[2]));
        break;
    }
    now += 1000;
    return { step: step.slice(0, 2), out, waiting: guideWaiting(now), learned: store.dump() };
  });
}

const GOLDEN = join(__dirname, 'guidedDoors.answerGuide.golden.json');

describe('answerGuide, pinned (golden)', () => {
  it('every scripted conversation walks the path exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
