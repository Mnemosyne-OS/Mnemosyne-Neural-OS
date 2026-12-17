// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbDriveRoute through the REAL router (doc 149 §19; first written as a probe
 * by the verifier pass of 2026-10-13) — the fast-path router fed
 * what the app really feeds it: the real built-in catalogue (fr/en), the real
 * dock, and the installed cartridge manifests under apps/ (same shelf builder
 * as intentMatch.cartridges.bench.test.ts, identity = manifest.name as
 * loadIntentCatalogue reads it from the installed row), then the sentences of
 * §19.1 and the journal of the night, through the REAL interpretVoice before
 * driveCandidate.
 *
 * orbDriveRoute.test.ts hands driveCandidate a VoiceResult written by hand; the
 * first bug of the night (the 7-word gate dropping the rest of the sentence)
 * lived exactly between the router and this function.
 */
import { afterEach, describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { interpretVoice } from './voiceCommands';
import { driveCandidate, notePendingDetail, BUILTIN_APP_IDS } from './orbDriveRoute';
import { builtinEntries, cartridgeLabel } from '../../../lib/intentCatalogue';
import { buildEntry, type IntentEntry } from '../../../lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary } from '../../../lib/intentDescription';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { cleanTranscript } from '../../widgets/chat/sttCorrections';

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
const ATLAS = '@mnemosyne-plugins/mnemo-atlas';

function route(text: string, lang: 'fr' | 'en' = 'fr') {
  const r = interpretVoice(text, DOCK, undefined, CAT[lang], undefined, 'Irina');
  return { r, d: driveCandidate(text, r, 'Irina') };
}
const line = (text: string, r: ReturnType<typeof route>['r'], d: ReturnType<typeof route>['d']) =>
  `${JSON.stringify(text)} → ${r.kind}${'id' in r && r.id ? ` ${r.id}` : ''}${'alsoAsk' in r && r.alsoAsk ? ' +alsoAsk' : ''} → drive ${d ? JSON.stringify(d) : 'null'}`;

describe('the measured sentences, through the real router', () => {
  it('the sentences of §19.1 and of the night reach the fast path as the doc says, « ouvre Atlas » alone does not', () => {
    const cases: Array<[string, unknown]> = [
      ['ouvre Atlas et fais tourner le cœur', { text: 'ouvre Atlas et fais tourner le cœur', appId: ATLAS }],
      ['Irina, ouvre Atlas et montre-moi le cœur avec un zoom à 30% et qui tourne', { text: expect.stringContaining('zoom') }],
      ['ouvre Atlas et affiche le système sanguin à 30% et fais-le tourner', { appId: ATLAS }],
      ['fais tourner le cœur', { text: 'fais tourner le cœur', fromAsk: true }],
      // Journal 2026-10-16: « ah oui, tiens » in front, and Whisper's « met » for « mets ».
      ['Ah oui, tiens, mets de la musique relaxante', { text: 'Ah oui, tiens, mets de la musique relaxante', fromAsk: true }],
      ['met de la musique relaxante', { text: 'met de la musique relaxante', fromAsk: true }],
      ['pose une horloge de Tokyo sur mon bureau', { fromAsk: true }],
      ['ouvre Atlas et commande une pizza', { appId: ATLAS }],
      ['ouvre Atlas', null],
      ['arrête la rotation', { fromAsk: true }],
      ['ouvre Atlas, vue de face', { appId: ATLAS }],
      ['ouvre Atlas et montre le foie', { appId: ATLAS }],
      ['montre le foie', { fromAsk: true }],
      ['éclate le corps à 40%', { fromAsk: true }],
      ['Irina, ouvre-moi Atlas s’il te plaît', null],
      // Field, 2026-10-13 morning: « affiche » named the image studio (a poster), so this opened it.
      ['affiche le cœur et fait le tourner.', { fromAsk: true }],
    ];
    const rows: string[] = [];
    const bad: string[] = [];
    for (const [text, want] of cases) {
      const { r, d } = route(text);
      rows.push(line(text, r, d));
      if (want === null ? d !== null : !(d && Object.entries(want as object).every(([k, v]) => (typeof v === 'object' && v && 'asymmetricMatch' in v) ? (v as { asymmetricMatch: (x: unknown) => boolean }).asymmetricMatch((d as unknown as Record<string, unknown>)[k]) : (d as unknown as Record<string, unknown>)[k] === v))) {
        bad.push(`${line(text, r, d)}   (wanted ${JSON.stringify(want)})`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('Vitrine Studio by voice (2026-10-13): looking, changing a piece, previewing reach the fast path; publishing does not', () => {
    const VITRINE = '@mnemosyne-plugins/artisan-studio';
    const cases: Array<[string, unknown]> = [
      ['Irina, montre la scène du vase bleu', { text: expect.stringContaining('vase bleu') }],
      ['Irina, mets le vase bleu en vendu', { text: expect.stringContaining('vendu') }],
      ['Irina, change le prix du vase bleu à 40 euros', { text: expect.stringContaining('prix') }],
      ['Irina, prévisualise le site', { text: expect.stringContaining('site') }],
      ['ouvre Vitrine et montre le vase bleu', { appId: VITRINE }],
      ['mets le vase bleu en vendu', { fromAsk: true }],
      // Outward: publishing stays with the confirmation of the assistant's route.
      ['Irina, publie le site', null],
    ];
    const bad: string[] = [];
    for (const [text, want] of cases) {
      const { r, d } = route(text);
      const ok = want === null ? d === null : !!d && Object.entries(want as object).every(([k, v]) => (typeof v === 'object' && v && 'asymmetricMatch' in v)
        ? (v as { asymmetricMatch: (x: unknown) => boolean }).asymmetricMatch((d as unknown as Record<string, unknown>)[k])
        : (d as unknown as Record<string, unknown>)[k] === v);
      if (!ok) bad.push(`${line(text, r, d)}   (wanted ${JSON.stringify(want)})`);
    }
    expect(bad).toEqual([]);
  });

  it('the nine cartridges by voice (2026-10-13): their sentences reach the fast path, conversation does not', () => {
    const drive = [
      'Irina, isole le roulement', 'Irina, cache le carter', 'Irina, réaffiche le carter', 'filtre les pièces vis',
      'Irina, zoome sur la molécule', 'dézoome deux fois', 'Irina, montre-moi un sucre au hasard',
      'Irina, coche le projet mnemosyne', 'déplie les lignes', 'Irina, rouvre l\'affaire du vase bleu',
      'Irina, sélectionne la vis', 'Irina, ajoute 5 au stock des tasses bleues',
      'Irina, montre l\'El Niño de 1997',
      'avance la frise de 50 ans', 'Irina, révise-moi le système digestif, dix questions', 'interroge-moi sur le squelette', 'fais-moi un quiz sur le cœur', 'Réduit l’éclatement à 0% et fait un zoom à 35%.', 'réduis l’éclatement à 10 %', 'Tu peux superposer le système sanguin et le système nerveux sur la même vue ?', 'peux-tu afficher le cœur', 'Irina, tu peux montrer le foie ?', 'crée une nouvelle scène dans le jardin', 'Trouve moi une musique électronique type jazzy', 'lance une chanson de jazz', 'mets ma playlist Jazz du dimanche', 'Crée, crée moi une nouvelle scène dans Jardin', 'Irina, mets la frise en pause', 'Irina, montre-moi la table quatre',
    ];
    const stay = [
      'Irina, je suis libre ce soir', 'Irina, interroge ma mémoire sur Lyon', 'raconte-moi le siècle des lumières',
      'va te coucher', 'tu peux me dire comment tu vas', 'tu peux me raconter une blague', 'Irina, cherche les horaires du musée',
    ];
    const bad: string[] = [];
    for (const s of drive) { const { r, d } = route(s); if (!d) bad.push(`should drive: ${line(s, r, d)}`); }
    for (const s of stay) { const { r, d } = route(s); if (d) bad.push(`should stay: ${line(s, r, d)}`); }
    expect(bad).toEqual([]);
  });

  // No app id is asserted: the globe lives in a nested clone the monorepo ignores, so the
  // shelf here may not hold it. What is held is the route: these reach the drive at all.
  it('God\'s Eye View by voice (2026-10-19): switching a view and moving the camera reach the fast path', () => {
    const drive: Array<[string, 'fr' | 'en']> = [
      ['Irina, allume les satellites', 'fr'], ['allume les satellites', 'fr'], ['Irina, éteins les avions militaires', 'fr'],
      ['Irina, vole vers Tokyo', 'fr'], ['survole Paris', 'fr'], ['Irina, emmène-moi à Lyon', 'fr'],
      ['Irina, passe en vision thermique', 'fr'], ['bascule en mode cockpit', 'fr'], ['enciende los satélites', 'fr'],
      ['fly to Tokyo', 'en'], ['enable the satellites', 'en'], ['switch to thermal vision', 'en'],
    ];
    const stay: Array<[string, 'fr' | 'en']> = [
      ['qu\'est-ce qui se passe', 'fr'], ['Irina, quelles sont mes activités de la semaine', 'fr'],
      ['Irina, comment ça se passe au travail', 'fr'], ['passe une bonne journée', 'fr'],
      // Heard this month (verifier, 2026-10-20): the gesture camera, and two sentences of conversation.
      ['active la webcam', 'fr'], ['Irina, active la webcam', 'fr'], ["Irina, je t'ai activé", 'fr'],
      ["Irina, je vais t'emmener avec mon ordinateur", 'fr'],
    ];
    const bad: string[] = [];
    for (const [s, lang] of drive) { const { r, d } = route(s, lang); if (!d) bad.push(`should drive: ${line(s, r, d)}`); }
    for (const [s, lang] of stay) { const { r, d } = route(s, lang); if (d) bad.push(`should stay: ${line(s, r, d)}`); }
    expect(bad).toEqual([]);
  });

  // Each sentence left here pays one planner call before the chat answers, and only when an app is open
  // or it is about the board: the planner returns no steps and the sentence goes back to the chat.
  it('conversation that starts with a gesture verb: only the known residue reaches the planner', () => {
    const r2: string[] = [];
    const costly: string[] = [];
    const fr = [
      'montre-moi une image de chat', 'mets-moi de la musique', 'passe une bonne journée', 'pose-moi une question',
      'ajoute un peu de sel', 'ferme les yeux et imagine', 'montre-moi comment faire une tarte', 'mets le son plus fort',
      'tourne-toi vers la fenêtre', 'range tes affaires', 'Irina, cherche les horaires du musée', 'Irina, génère une image de chat',
      'ouvre mes notes et range-les', 'raconte une blague', 'quelle heure est-il',
    ];
    const en = ['show me a picture of a cat', 'put on some music', 'turn off the lights'];
    for (const [lang, list] of [['fr', fr], ['en', en]] as const) {
      for (const s of list) {
        const { r, d } = route(s, lang);
        r2.push(line(s, r, d));
        if (d) costly.push(s);
      }
    }
    expect(r2).toHaveLength(fr.length + en.length);
    // Music is an app since MnemoPlayer (2026-10-13): asking for some is a gesture now, given back when no player can take it.
    expect(costly).toEqual(['mets-moi de la musique', 'ferme les yeux et imagine', 'put on some music', 'turn off the lights']);
  });
});

/**
 * A sentence said twice at its start (field 2026-10-14: « demande à Hermes de,
 * demande à Hermes de faire X »). Raw, the router took each of these for a
 * question and the chat's model asked to say it again; the listener cleans
 * every transcript (cleanTranscript) before the router sees it, so the router
 * gets the sentence said once and routes it like the clean one.
 */
describe('a restarted sentence, cleaned before the real router', () => {
  it.each<[string, string, Record<string, unknown>]>([
    ['demande à Hermes de, demande à Hermes de générer une image de chat', 'demande à Hermes de générer une image de chat', { kind: 'hermes', text: 'générer une image de chat' }],
    ['ouvre, ouvre Atlas et fais tourner le cœur', 'ouvre Atlas et fais tourner le cœur', { kind: 'action', appId: ATLAS }],
    ['mets en plein écran, mets en plein écran Atlas', 'mets en plein écran Atlas', { kind: 'window', op: 'fullscreen', appId: ATLAS }],
    ['Irina, Irina, ouvre Atlas et fais tourner le cœur', 'Irina, ouvre Atlas et fais tourner le cœur', { kind: 'action', appId: ATLAS }],
  ])('« %s » routes like « %s »', (said, once, want) => {
    const heard = cleanTranscript(said, {});
    expect(heard).toBe(once);
    const cleaned = route(heard);
    expect(cleaned.r).toMatchObject(want);
    expect(cleaned).toEqual(route(once));
  });

  it('the fast path gets the gesture of a restarted sentence, with its app', () => {
    expect(route(cleanTranscript('ouvre, ouvre Atlas et fais tourner le cœur', {})).d)
      .toEqual({ text: 'ouvre Atlas et fais tourner le cœur', appId: ATLAS });
  });
});

/**
 * The answer to a question the planner asked (NEEDS_DETAIL, 2026-10-15): a
 * short noun phrase, which the real router must hand to the drive as an
 * answer. If it took « le vase bleu » for a command, the question would be
 * asked and its answer lost.
 */
describe('the answer to the planner question, through the real router', () => {
  const VITRINE = '@mnemosyne-plugins/artisan-studio';
  afterEach(() => { notePendingDetail(null, undefined); });

  it('short answers reach the drive with the request; a command still takes its own route', () => {
    const answers = ['le vase bleu', 'Jardin', 'la tasse rouge', 'bohème', 'Irina, le vase bleu', 'celle avec les fleurs'];
    const bad: string[] = [];
    for (const said of answers) {
      notePendingDetail({ text: 'crée une nouvelle scène dans Jardin', appId: VITRINE, fromAsk: true }, { error: 'NEEDS_DETAIL', ask: 'Quelle pièce ?' });
      const { r, d } = route(said);
      if (d?.text !== 'crée une nouvelle scène dans Jardin' || d.answers?.length !== 1) bad.push(line(said, r, d));
    }
    expect(bad).toEqual([]);
    notePendingDetail({ text: 'crée une nouvelle scène dans Jardin', appId: VITRINE, fromAsk: true }, { error: 'NEEDS_DETAIL', ask: 'Quelle pièce ?' });
    expect(route('ouvre Atlas').d).toBeNull();
  });
});

describe('what Whisper writes around an order (field 2026-10-15)', () => {
  it('« Ouvres » and « on affiche » are the same orders as « Ouvre » and « affiche », conversation stays conversation', () => {
    const cases: Array<[string, unknown]> = [
      // Tony's two sentences of 22:43, as the log has them.
      ['Ouvres Atlas, affiche le cœur, vu éclater 15%, plein écran.', { appId: ATLAS }],
      ['on affiche le système sanguin.', { text: 'on affiche le système sanguin.', fromAsk: true }],
      // The same forms elsewhere.
      ['Affiches le système sanguin', { fromAsk: true }],
      ['Ouvrez Atlas et montre le foie', { appId: ATLAS }],
      ['alors fais tourner le cœur', { fromAsk: true }],
      ['bon, éclate le corps à 40%', { fromAsk: true }],
      // A built-in's order too (the To-do).
      ['on ajoute acheter du pain à ma liste de courses', { appId: BUILTIN_APP_IDS.todo, fromAsk: true }],
      // An opening alone is the instant open, never the planner.
      ['Ouvres Atlas', null],
      // Words of a conversation that start like the fillers never drive.
      ['on se voit demain', null],
      ['et alors, ça va ?', null],
      ['bon courage', null],
      ['alors comment tu vas ?', null],
    ];
    const bad: string[] = [];
    for (const [text, want] of cases) {
      const { r, d } = route(text);
      const ok = want === null ? d === null : !!d && Object.entries(want as object).every(([k, v]) => (d as unknown as Record<string, unknown>)[k] === v);
      if (!ok) bad.push(`${line(text, r, d)}   (wanted ${JSON.stringify(want)})`);
    }
    expect(bad).toEqual([]);
  });

  it('« Ouvres Atlas » is an opening for the router itself, not a question to the model', () => {
    expect(route('Ouvres Atlas').r).toMatchObject({ kind: 'action', appId: ATLAS });
  });
});

