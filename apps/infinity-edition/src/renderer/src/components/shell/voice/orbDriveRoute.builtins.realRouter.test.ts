// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The To-do, the Agenda and Notes by voice (doc 149 §19, 2026-10-13), through
 * the REAL router: the real built-in catalogue, the real dock and the
 * installed cartridge manifests (same shelf as orbDriveRoute.realRouter.test),
 * then interpretVoice, then driveCandidate. What should reach a built-in, what
 * must stay the instant open, the old task path or the chat.
 */
import { afterEach, describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { interpretVoice } from './voiceCommands';
import { driveCandidate, BUILTIN_APP_IDS, forgetRecentGestures, noteRecentGestures } from './orbDriveRoute';
import { builtinEntries, cartridgeLabel } from '../../../lib/intentCatalogue';
import { buildEntry, type IntentEntry } from '../../../lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary } from '../../../lib/intentDescription';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { AGENDA_CARTRIDGE_ID, AGENDA_MANIFEST, DOMAIN_WORDS, NOTES_CARTRIDGE_ID, NOTES_MANIFEST, TODO_CARTRIDGE_ID, TODO_MANIFEST } from '../../../../../shared/plugins/builtinAppsAgentActions';
import { words } from '../../../../../shared/orb/orbText';

const APPS_DIR = path.resolve(__dirname, '../../../../../../..');
const DOCK = ALL_BUILTIN_ITEMS.map(a => ({ id: a.id, label: a.label }));

function shelf(lang: 'fr' | 'en'): IntentEntry[] {
  const out: IntentEntry[] = [];
  for (const dir of fs.readdirSync(APPS_DIR).sort()) {
    const file = path.join(APPS_DIR, dir, 'mnemo-plugin.json');
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    const appId = typeof manifest.name === 'string' ? manifest.name : dir;
    out.push(buildEntry({
      id: `cartridge:${appId}`, label: cartridgeLabel(manifest, appId), icon: '🧩', kind: 'installed', appId,
      vocabulary: keywordVocabulary(manifest), description: descriptionVocabulary(manifest, lang),
    }));
  }
  return out;
}
const CAT = { fr: [...builtinEntries('fr'), ...shelf('fr')], en: [...builtinEntries('en'), ...shelf('en')] };

function route(text: string, lang: 'fr' | 'en' = 'fr') {
  const r = interpretVoice(text, DOCK, undefined, CAT[lang], undefined, 'Irina');
  return { r, d: driveCandidate(text, r, 'Irina') };
}
const line = (text: string, r: ReturnType<typeof route>['r'], d: ReturnType<typeof route>['d']) =>
  `${JSON.stringify(text)} → ${r.kind}${'id' in r && r.id ? ` ${r.id}` : ''} → drive ${d ? JSON.stringify(d) : 'null'}`;

const TODO = TODO_CARTRIDGE_ID;
const AGENDA = AGENDA_CARTRIDGE_ID;
const NOTES = NOTES_CARTRIDGE_ID;

describe('the To-do, the Agenda and Notes through the real router', () => {
  it('the router names the ids main declares', () => {
    expect(BUILTIN_APP_IDS).toEqual({ todo: TODO, agenda: AGENDA, notes: NOTES });
  });

  it('their sentences reach the built-in they are about, window open or not', () => {
    // [sentence, the appId the fast path gets (undefined = no id: main's scope picks by the words)]
    const cases: Array<[string, string | undefined, ('fr' | 'en')?]> = [
      ['ajoute "acheter du pain" à ma liste de courses', TODO],
      ['ajoute du lait à ma liste de courses', TODO],
      ['Irina, ajoute du pain à ma liste de courses', TODO],
      ['tu peux ajouter des œufs à la liste courses', TODO],
      ['montre la liste Courses', TODO],
      ['montre ce qu\'il me reste à faire dans mes tâches', TODO],
      ['ajoute une tâche acheter du pain à ma liste courses', TODO],
      ['coche acheter du pain', undefined],
      ['décoche appeler le garage', undefined],
      ['mets un rendez-vous chez le dentiste jeudi à 15 h', AGENDA],
      ['Irina, mets un rendez-vous chez le dentiste jeudi à 15 h', AGENDA],
      ['montre ma semaine', AGENDA],
      ['déplace le dentiste à vendredi', AGENDA],
      ['montre mes rendez-vous de demain', AGENDA],
      ['ajoute une réunion lundi à 10 h', AGENDA],
      ['rejoins ma réunion', AGENDA],
      ['Irina, synchronise mon agenda', AGENDA],
      ['join my meeting', AGENDA, 'en'],
      ['sync my calendar', AGENDA, 'en'],
      // Cancelling opens the card (doc 168 §12): the verb alone starts it, the noun says it is the Agenda's.
      ['annule le rendez-vous chez le dentiste', AGENDA],
      ['annule ma réunion de jeudi', AGENDA],
      ['cancel the dentist appointment', AGENDA, 'en'],
      ['ajoute un rendez-vous yoga tous les lundis à 18 h', AGENDA],
      ['ouvre ma note sur Lyon', NOTES],
      ['crée une note idées vidéo', NOTES],
      ['ajoute à ma note idées vidéo : un tuto sur la voix', NOTES],
      ['cherche Atlas dans mes notes', NOTES],
      ['Irina, cherche Atlas dans mes notes', NOTES],
      ['add bread to my shopping list', TODO, 'en'],
      ['show my week', AGENDA, 'en'],
      ['open my note about Lyon', NOTES, 'en'],
      ['search Atlas in my notes', NOTES, 'en'],
      // Field 2026-10-25 19:03 and 2026-10-26 11:20 (doc 168 §12.6): a greeting, a thank-you,
      // a courtesy or the name BEFORE the verb hid the gesture, and the chat talked back.
      ['Bonjour Irina, s\'il te plaît, ouvre mon agenda la journée de jeudi et dis-moi si j\'ai des rendez-vous.', AGENDA],
      ['Bien, merci. Ouvre mon agenda et dis-moi ce que j\'ai comme rendez-vous pour vendredi.', AGENDA],
      ['Bien, merci. Est-ce que tu peux ouvrir mon agenda, s\'il te plaît, me dire quels sont les rendez-vous pour aujourd\'hui ?', AGENDA],
      ['Ok merci, ajoute une réunion lundi à 10 h', AGENDA],
      ['Non, déplace le mécanicien à vendredi', AGENDA],
      ['Hello Irina, please add bread to my shopping list', TODO, 'en'],
    ];
    const bad: string[] = [];
    for (const [text, appId, lang] of cases) {
      const { r, d } = route(text, lang ?? 'fr');
      if (!d || d.appId !== appId || d.fromAsk !== true) bad.push(`${line(text, r, d)}   (wanted appId ${appId ?? 'none'}, fromAsk)`);
    }
    expect(bad).toEqual([]);
  });

  it('what stays: the bare open, the task with no list, the day questions (the chat has the day), the outward and the conversation', () => {
    const stay = [
      'ouvre mes notes', 'ouvre mon agenda', 'ouvre la to-do', 'montre mon agenda',
      'ouvre mes notes et range-les',
      'ajoute une tâche : rappeler Léa', 'ajoute une tâche acheter du pain',
      'qu\'est-ce que j\'ai demain', 'qu\'est-ce qu\'il me reste à faire', 'j\'ai quoi cette semaine',
      'ajoute une note et envoie-la à Léa', 'supprime la tâche acheter du pain', 'supprime ma note sur Lyon',
      'note bien que je pars demain', 'la liste est longue', 'ajoute un peu de sel',
      // A greeting or a thank-you alone, or followed by conversation, is still the orb's.
      'Bonjour Irina, comment ça va ?', 'Merci, c\'était parfait', 'Bien, merci.', 'Bonjour Irina, s\'il te plaît, ouvre mon agenda',
      // ⛔ Known gap (doc 168 §12.6): a correction with no gesture verb stays with the chat.
      'Non, je t\'ai dit pour vendredi',
    ];
    const bad: string[] = [];
    for (const s of stay) { const { r, d } = route(s); if (d) bad.push(`should stay: ${line(s, r, d)}`); }
    expect(bad).toEqual([]);
  });

  // A card must never promise a sentence its app cannot take: every sentence of the three cards, as written.
  it('every sentence on the To-do, Agenda and Notes cards reaches its app (or the old task path)', () => {
    const bad: string[] = [];
    for (const [id, m] of [[TODO, TODO_MANIFEST], [AGENDA, AGENDA_MANIFEST], [NOTES, NOTES_MANIFEST]] as const) {
      for (const lang of ['fr', 'en', 'es'] as const) {
        for (const s of m.voiceCommands[lang]) {
          const { r, d } = route(s, lang === 'en' ? 'en' : 'fr');
          // No id: main's scope brings the built-in in by the words (« coche … »).
          const scoped = !!d && d.appId === undefined && d.fromAsk === true && (DOMAIN_WORDS[id]?.test(` ${words(s).join(' ')} `) ?? false);
          if (d?.appId === id || scoped || r.kind === 'task') continue;
          bad.push(`${lang} ${line(s, r, d)}   (wanted ${id})`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

// Field 2026-10-25 19:03 (doc 168 §12.7): the day said one turn earlier, and the
// correction with no gesture verb, through the real router with the gestures
// main reported retained between the sentences.
describe('the scene of 2026-10-25 through the real router (doc 168 §12.7)', () => {
  afterEach(() => forgetRecentGestures());
  const ran = (action: string, args: Record<string, unknown>, out: Record<string, string | number | boolean>) => ({ cartridgeId: AGENDA, action, ok: true, ms: 5, args, out });
  const thursday = new Date(2026, 9, 29, 10, 0).toISOString();

  it('« la journée de jeudi », then an appointment with no day: the day rides as a default; then « non, vendredi » corrects it', () => {
    // « Bonjour Irina, s'il te plaît, ouvre mon agenda la journée de jeudi… » → the Agenda (showDay jeudi).
    const first = route('Bonjour Irina, s\'il te plaît, ouvre mon agenda la journée de jeudi et dis-moi si j\'ai des rendez-vous.');
    expect(first.d).toMatchObject({ appId: AGENDA, fromAsk: true });
    expect(first.d).not.toHaveProperty('defaults');
    noteRecentGestures({ steps: [ran('showDay', { day: 'jeudi' }, { day: '2026-10-29' })] });
    // « Rajoute un rendez-vous pour 10h, je dois aller chez le dentiste. » → the Agenda, Thursday as the default day.
    const second = route('Rajoute un rendez-vous pour 10h, je dois aller chez le dentiste.');
    expect(second.d).toMatchObject({ appId: AGENDA, fromAsk: true, defaults: [{ cartridgeId: AGENDA, action: 'add', args: { day: '2026-10-29' } }] });
    noteRecentGestures({ steps: [ran('add', { title: 'dentiste', time: '10h', day: '2026-10-29' }, { title: 'dentiste', start: thursday, allDay: false })] });
    // « Non, je t'ai dit pour vendredi » → a correction of that add, the gesture sent with it.
    const third = route('Non, je t\'ai dit pour vendredi');
    expect(third.r.kind).toBe('ask');
    expect(third.d).toEqual({
      text: 'Non, je t\'ai dit pour vendredi', appId: AGENDA, fromAsk: true,
      corrects: { cartridgeId: AGENDA, action: 'add', args: { title: 'dentiste', time: '10h', day: '2026-10-29' }, wrote: { title: 'dentiste', start: thursday, allDay: false }, by: ['move'] },
    });
  });

  it('the corrections of the scene and their kin reach the Agenda; what is not a correction stays', () => {
    noteRecentGestures({ steps: [ran('add', { title: 'mécanicien', time: '11h' }, { title: 'mécanicien', start: thursday, allDay: false })] });
    const yes = [
      'Non, je t\'ai dit pour vendredi',
      'Alors que je viens de te demander de mettre le rendez-vous pour vendredi pour le mécanicien',
      'plutôt à 11h', 'la semaine prochaine', 'vendredi', 'Irina, non, c\'est pour vendredi',
    ];
    const bad: string[] = [];
    for (const s of yes) {
      const { r, d } = route(s);
      if (!d || d.corrects?.wrote.title !== 'mécanicien' || d.appId !== AGENDA) bad.push(line(s, r, d));
    }
    expect(bad).toEqual([]);
    const stay = ['non merci', 'non, raconte-moi une blague', 'non, c\'est pas ça', 'Merci, c\'était parfait', 'qu\'est-ce que j\'ai vendredi'];
    const kept: string[] = [];
    for (const s of stay) { const { r, d } = route(s); if (d) kept.push(`should stay: ${line(s, r, d)}`); }
    expect(kept).toEqual([]);
  });

  it('two appointments just written and a correction naming neither: refused AMBIGUOUS, main is not called', () => {
    noteRecentGestures({ steps: [
      ran('add', { title: 'dentiste', time: '10h' }, { title: 'dentiste', start: thursday, allDay: false }),
      ran('add', { title: 'mécanicien', time: '11h' }, { title: 'mécanicien', start: thursday, allDay: false }),
    ] });
    expect(route('Non, je t\'ai dit pour vendredi').d).toMatchObject({ refused: { code: 'AMBIGUOUS', titles: ['dentiste', 'mécanicien'] } });
    expect(route('non, le dentiste c\'est vendredi').d?.corrects?.wrote.title).toBe('dentiste');
  });
});
