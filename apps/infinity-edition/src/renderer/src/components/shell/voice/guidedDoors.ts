// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * guidedDoors — the orb walks a guided path written beside the manual
 * (doc 182), and learns from the answers (doc 183).
 *
 * After an answer that read one of a path's pages, the orb asks the path's
 * offer (« tu veux que je t'explique ? »). Each next sentence is matched
 * against the question waiting, with NO model call: yes, no, one of the
 * options, « passe », « ça ne m'intéresse pas cette app ». Anything else lets
 * the path go and takes its normal route: a path that swallowed a sentence
 * about something else would open the nearest app, and the person would not
 * know why (doc 182 §5).
 *
 * Module state, like the planner's pending question (orbDriveRoute): the orb
 * gains no hook. It lets go after DOORS_WAIT_MS, on a new opening of the orb
 * (resetGuide), and on a sentence it does not take.
 *
 * @module components/shell/voice/guidedDoors
 */
import { words } from '../../../../../shared/orb/orbText';
import { MANUAL_DOORS } from '../../../../../shared/manual/manualDoors.generated';
import type { DoorGesture, DoorNode, DoorSettings, DoorsTree } from '../../../../../shared/types/manual/manualDoors';
import {
  OFFER_KEY, PREFERRED_AFTER, chosenCount, forget, has, isAppKey, learn, openKey, readLearned, type LearnedStore,
} from './guideLearned';
import { readPathsOff } from '../../../lib/harnessPrefs';

/** A question left unanswered this long captures nothing said later (the planner's rule, orbDriveRoute). */
export const DOORS_WAIT_MS = 2 * 60_000;

type Lang = 'fr' | 'en' | 'es';

/** Words that carry nothing in an answer (« je veux faire un site » is « site »). */
const FILLERS: Record<Lang, ReadonlySet<string>> = {
  fr: new Set(['je', 'j', 'veux', 'voudrais', 'aimerais', 'bien', 'faire', 'creer', 'un', 'une', 'des', 'le', 'la', 'les', 'l', 'c', 'est', 'ce', 'ca', 'plutot', 'alors', 'euh', 'ben', 'bah', 'moi', 'me', 'm', 'mon', 'ma', 'mes', 'pour', 'de', 'du', 'd', 'en', 'a', 'merci', 'stp', 'svp', 'genre', 'disons', 'peut', 'etre', 'quelque', 'chose', 'comme', 'mais', 'tu', 'te', 't', 'y', 'hmm', 'ah', 'oh',
    'ton', 'ta', 'tes', 'avec', 'suis', 'es', 'par']),
  en: new Set(['i', 'd', 'want', 'would', 'like', 'to', 'make', 'create', 'build', 'a', 'an', 'the', 'some', 'maybe', 'something', 'please', 'thanks', 'thank', 'you', 'it', 's', 'that', 'for', 'my', 'me', 'just', 'um', 'uh', 'well', 'actually', 'rather', 'of', 'oh', 'ah', 'hmm', 'm', 'think', 'am', 'with', 'your', 'by']),
  es: new Set(['yo', 'quiero', 'quisiera', 'me', 'gustaria', 'hacer', 'crear', 'un', 'una', 'unos', 'unas', 'el', 'la', 'los', 'las', 'algo', 'como', 'por', 'favor', 'gracias', 'mi', 'pues', 'bueno', 'eh', 'de', 'del', 'en', 'a', 'para', 'mejor', 'te', 'lo', 'tu', 'ah', 'oh', 'soy', 'con', 'tus']),
};
const YES: Record<Lang, ReadonlySet<string>> = {
  fr: new Set(['oui', 'ouais', 'ouaip', 'vas', 'go', 'ok', 'okay', 'accord', 'volontiers', 'carrement', 'allez', 'sur', 'evidemment', 'parfait', 'super', 'yes', 'ouvre', 'ouvres', 'ouvrez', 'ouvrir',
    // The verb of the question said back (« explique-moi », first real test 27/10).
    'explique', 'expliques', 'expliquez', 'expliquer', 'montre', 'montres', 'montrez', 'raconte', 'dis', 'dites']),
  en: new Set(['yes', 'yeah', 'yep', 'yup', 'sure', 'ok', 'okay', 'go', 'ahead', 'please', 'course', 'right', 'definitely', 'absolutely', 'great', 'open',
    'explain', 'show', 'tell']),
  es: new Set(['si', 'claro', 'vale', 'venga', 'dale', 'ok', 'okay', 'vamos', 'bueno', 'perfecto', 'porfa', 'supuesto', 'adelante', 'abre', 'abrela', 'abrelo',
    'explica', 'explicame', 'explicamelo', 'muestra', 'muestrame', 'dime', 'cuentame']),
};
const NO: Record<Lang, ReadonlySet<string>> = {
  fr: new Set(['non', 'nan', 'pas', 'maintenant', 'laisse', 'tomber', 'plus', 'tard', 'jamais', 'rien']),
  en: new Set(['no', 'nope', 'not', 'now', 'later', 'never', 'nah', 'nothing']),
  es: new Set(['no', 'ahora', 'luego', 'nunca', 'nada', 'deja', 'despues']),
};
const SKIP: Record<Lang, ReadonlySet<string>> = {
  fr: new Set(['passe', 'passer', 'saute', 'sauter', 'suivant', 'sais', 'deja', 'connais']),
  en: new Set(['skip', 'next', 'know', 'already', 'pass']),
  es: new Set(['salta', 'saltar', 'paso', 'siguiente', 'se', 'ya', 'conozco']),
};
/**
 * Words that ask to MAKE something. The path's own page answers « comment je
 * supprime une app » too (measured 27/10: the page is the top hit for delete,
 * update, publish, install): only a question about creating is a request for
 * the path.
 */
const CREATE: Record<Lang, ReadonlySet<string>> = {
  fr: new Set(['creer', 'cree', 'crees', 'creez', 'creerai', 'fabriquer', 'fabrique', 'faire', 'fais', 'construire', 'construis', 'developper', 'coder', 'programmer', 'concevoir']),
  en: new Set(['create', 'make', 'build', 'develop', 'code', 'program', 'design']),
  es: new Set(['crear', 'creo', 'creas', 'hacer', 'hago', 'construir', 'programar', 'desarrollar', 'disenar']),
};
/** Whole answers that mean yes or no but carry a word of the other set (« pourquoi pas »). Folded. */
const YES_PHRASES: Record<Lang, readonly string[]> = {
  fr: ['pourquoi pas', 'ca marche', 'marche', 'avec plaisir', 'volontiers'],
  en: ['why not', 'sounds good', 'of course', 'go for it'],
  es: ['por que no', 'claro que si', 'me parece bien', 'con gusto'],
};
const NO_PHRASES: Record<Lang, readonly string[]> = {
  fr: ['pas du tout', 'non pas du tout', 'pas vraiment', 'non pas vraiment', 'sans facon'],
  en: ['not really', 'no thanks', 'no thank you', 'not at all'],
  es: ['la verdad no', 'para nada', 'no gracias', 'en absoluto'],
};
/** « ça ne m'intéresse pas cette app »: word sequences, folded. */
const REFUSE: Record<Lang, readonly string[]> = {
  fr: ['m interesse pas', 'interesse pas', 'pas interesse', 'ne me la propose plus', 'ne me le propose plus', 'ne me propose plus', 'propose plus'],
  en: ['not interested', 'don t suggest', 'dont suggest', 'stop suggesting', 'no interest'],
  es: ['no me interesa', 'no me la propongas', 'no me lo propongas', 'deja de proponer', 'no me propongas'],
};
/** « repropose-moi Muse »: word sequences, folded. */
const AGAIN: Record<Lang, readonly string[]> = {
  fr: ['repropose moi', 'repropose', 'propose moi a nouveau', 'propose moi de nouveau', 'reproposer'],
  en: ['suggest again', 'again suggest', 'suggest it again'],
  es: ['vuelve a proponerme', 'vuelve a proponer', 'proponme de nuevo', 'proponme otra vez'],
};

const langOf = (lang: string | undefined): Lang | null => {
  const base = (lang ?? '').toLowerCase().split(/[-_]/)[0];
  return base === 'fr' || base === 'en' || base === 'es' ? base : null;
};

/** The words a sentence carries, the assistant's name and the fillers taken out. */
function content(text: string, lang: Lang, assistantName: string): string[] {
  const name = new Set(words(assistantName));
  return words(text).filter(w => !name.has(w) && !FILLERS[lang].has(w));
}

/** True when the folded sentence holds one of the phrases as consecutive words. */
function holds(text: string, phrases: readonly string[]): boolean {
  const said = ` ${words(text).join(' ')} `;
  // « ça m'intéresse pas mal » means it does: the refusal is not a refusal then.
  return phrases.some((p) => {
    const at = said.indexOf(` ${p} `);
    return at >= 0 && !said.slice(at + p.length + 2).startsWith('mal ');
  });
}

const within = (said: readonly string[], set: ReadonlySet<string>) => said.length > 0 && said.every(w => set.has(w));
/** The answer is one of these whole phrases, with or without its fillers. */
const isPhrase = (text: string, said: readonly string[], phrases: readonly string[]) => {
  const all = words(text).join(' ');
  const kept = said.join(' ');
  return phrases.some(p => p === all || p === kept);
};

interface Walk {
  tree: DoorsTree;
  node: string;
  until: number;
  /** The app an `onOpen` offer is about (its no is kept under `@open:<app>`). */
  openedApp?: string;
}
let walk: Walk | null = null;
/** Offers already made this session: `<guide>@offer`, `<guide>@open:<app>`. */
const offered = new Set<string>();

/** The path waiting for an answer, if any (tests). */
export function guideWaiting(now = Date.now()): { guide: string; node: string } | null {
  if (walk && now > walk.until) walk = null;
  return walk ? { guide: walk.tree.guide, node: walk.node } : null;
}

/** Lets the path go: a new opening of the orb. The once-per-session offers stay made. */
export function resetGuide(): void {
  walk = null;
}

/** Tests only: a new session. */
export function __resetGuideSession(): void {
  walk = null;
  offered.clear();
}

/**
 * The person's own paths (doc 207 lot 4), as main read and checked them in
 * ~/.mnemosyne/harness. Set when the orb mounts and when Settings › Harness
 * reads the folder again; empty until then.
 */
let userTrees: Record<string, DoorsTree[]> = {};

/** Replaces the person's paths (main's `harness:userPaths` answer). */
export function setUserTrees(trees: Record<string, DoorsTree[]>): void {
  userTrees = trees;
}

/** How long a read of the person's paths may take before the last ones are kept. */
const USER_PATHS_READ_MS = 15_000;

/**
 * Reads the person's paths again and keeps the walkable ones (live, approved).
 * Each window holds its own copy (module state): the orb calls this at EVERY
 * opening, so a pinned orb sees an approval withdrawn or a file changed in
 * Settings (verifier pass, 07/11). A failed or slow read keeps what it had.
 */
export async function refreshUserTrees(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), USER_PATHS_READ_MS); });
  try {
    const res = await Promise.race([window.mnemo.harness?.userPaths?.() ?? Promise.resolve(null), late]);
    if (res?.success && res.data) setUserTrees(res.data.trees as Record<string, DoorsTree[]>);
    else console.warn('[orb] your own paths could not be read, the last ones are kept:', res ? res.error : 'TIMEOUT');
  } catch (err) {
    console.warn('[orb] your own paths could not be read, the last ones are kept:', err);
  } finally {
    clearTimeout(timer);
  }
}

/** The paths of this language: the shipped ones, then the person's (the card of what they learned reads them too). */
export function treesFor(lang: string | undefined): DoorsTree[] {
  const l = langOf(lang);
  return l ? [...(MANUAL_DOORS[l] ?? []), ...(userTrees[l] ?? [])] : [];
}

/** The paths the orb may walk: every path of the language but those switched off in Settings › Harness. */
export function liveTreesFor(lang: string | undefined): DoorsTree[] {
  const off = new Set(readPathsOff());
  return treesFor(lang).filter(t => !off.has(t.guide));
}

/** The app a node is about: the one its yes opens. */
function appOfNode(n: DoorNode): string | undefined {
  return n.yes?.open;
}

/** The app an option leads to, directly or through the node it goes to. */
function appOfOption(tree: DoorsTree, g: DoorGesture): string | undefined {
  if (g.open) return g.open;
  const next = g.go ? tree.nodes[g.go] : undefined;
  return next ? appOfNode(next) : undefined;
}

/** The options still offered, the preferred ones first (doc 183 §4). A refused app is left out. */
export function visibleOptions(tree: DoorsTree, nodeId: string, s?: LearnedStore | null) {
  const n = tree.nodes[nodeId];
  const learned = readLearned(tree.guide, s);
  const shown = (n?.options ?? []).filter((o) => {
    const app = appOfOption(tree, o.then);
    return !app || !has(learned, 'door.refused', app);
  });
  const rank = (id: string) => {
    const c = chosenCount(learned, `${nodeId}:${id}`);
    return c >= PREFERRED_AFTER ? c : 0;
  };
  // Stable: options never preferred keep the order the page wrote.
  return shown.map((o, i) => ({ o, i })).sort((a, b) => rank(b.o.id) - rank(a.o.id) || a.i - b.i).map(x => x.o);
}

/** « a, b or c » in the path's language. */
function listOf(labels: string[], or: string): string {
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} ${or} ${labels[labels.length - 1]}`;
}

/** What the orb says on reaching a node: its words, then its question. */
function nodeLine(tree: DoorsTree, nodeId: string, s?: LearnedStore | null): string {
  const n = tree.nodes[nodeId];
  if (!n) return '';
  const ask = n.ask.includes('{options}')
    ? n.ask.replace('{options}', listOf(visibleOptions(tree, nodeId, s).map(o => o.label), tree.or))
    : n.ask;
  return [n.say, refusedNotes(tree, nodeId, s), ask].filter(Boolean).join(' ');
}

/**
 * « Je ne te propose pas Muse, tu m'avais dit que ça ne t'intéressait pas »
 * (doc 183 §5): an app left out of the choice is SAID, once per session, so a
 * refusal from a tired day never hides an app without a word.
 */
function refusedNotes(tree: DoorsTree, nodeId: string, s?: LearnedStore | null): string {
  if (!tree.refusedNote) return '';
  const learned = readLearned(tree.guide, s);
  const out: string[] = [];
  for (const o of tree.nodes[nodeId]?.options ?? []) {
    const app = appOfOption(tree, o.then);
    const key = `${tree.guide}@noted:${app}`;
    if (!app || !has(learned, 'door.refused', app) || offered.has(key)) continue;
    offered.add(key);
    out.push(tree.refusedNote.replace('{app}', tree.names[app] ?? app));
  }
  return out.join(' ');
}

/** A gesture the orb carries out: open an app, maybe on one of its screens. */
export interface GuideAct {
  app: string;
  /** Set when the gesture runs an action: main reads it from the tree at this place (doors:run). */
  at?: { locale: string; page: string; node: string; branch: string };
}

/** What a sentence did to the path. */
export type GuideAnswer =
  | { kind: 'none' }
  | { kind: 'released' }
  | { kind: 'step'; say: string; act?: GuideAct; settings?: DoorSettings; learned?: string };

/**
 * Arrives on a node: a question the person skipped before is passed again
 * (question.skipped). `seen` stops a ring of skipped questions.
 */
function arrive(tree: DoorsTree, nodeId: string, now: number, s: LearnedStore | null | undefined, said: string[], seen: Set<string>): GuideAnswer {
  const n = tree.nodes[nodeId];
  const mark = `${tree.guide}:${nodeId}`;
  if (!n || seen.has(mark)) {
    walk = null;
    return { kind: 'step', say: said.join(' ') };
  }
  seen.add(mark);
  if (n.skip && has(readLearned(tree.guide, s), 'question.skipped', nodeId)) {
    return take(tree, nodeId, 'skip', n.skip, now, s, said, seen);
  }
  if (n.options && visibleOptions(tree, nodeId, s).length === 0) {
    // Every app it offered was refused: nothing left to ask.
    walk = null;
    return { kind: 'step', say: [...said, ...(n.say ? [n.say] : [])].join(' ') };
  }
  walk = { tree, node: nodeId, until: now + DOORS_WAIT_MS };
  return { kind: 'step', say: [...said, nodeLine(tree, nodeId, s)].filter(Boolean).join(' ') };
}

/** Carries out a gesture: another node, an app, another path, or the last words. */
function take(tree: DoorsTree, nodeId: string, branch: string, g: DoorGesture, now: number, s: LearnedStore | null | undefined, prefix: string[] = [], seen = new Set<string>()): GuideAnswer {
  const said = [...prefix, ...(g.say ? [g.say] : [])];
  if (g.go) return arrive(tree, g.go, now, s, said, seen);
  if (g.guide) {
    // A path switched off is not entered through another one either.
    const next = liveTreesFor(tree.locale).find(t => t.guide === g.guide);
    if (next) return arrive(next, next.start, now, s, said, seen);
    walk = null;
    return { kind: 'step', say: said.join(' ') };
  }
  walk = null;
  if (g.open) {
    return {
      kind: 'step', say: said.join(' '),
      act: { app: g.open, ...(g.action ? { at: { locale: tree.locale, page: tree.page, node: nodeId, branch } } : {}) },
    };
  }
  if (g.settings) return { kind: 'step', say: said.join(' '), settings: g.settings };
  return { kind: 'step', say: said.join(' ') };
}

/** Arms a node as a question, once per session for this key, never after a no kept under it. */
function offerAt(tree: DoorsTree, nodeId: string, key: string, now: number, s: LearnedStore | null | undefined, openedApp?: string): string | null {
  const sessionKey = `${tree.guide}${key}`;
  if (offered.has(sessionKey)) return null;
  if (has(readLearned(tree.guide, s), 'door.refused', key)) return null;
  offered.add(sessionKey);
  walk = { tree, node: nodeId, until: now + DOORS_WAIT_MS, ...(openedApp ? { openedApp } : {}) };
  return nodeLine(tree, nodeId, s);
}

/**
 * Why a turn ended with an offer, the choice, or nothing (doc 182 §11.6). Said
 * on EVERY spoken turn: a `null` with no reason left the first real test
 * (27/10 20:05) with two creation questions and no way to tell why neither
 * asked anything.
 */
export type OfferWhy =
  | 'no-pages' | 'no-lang' | 'no-path'
  | 'choice' | 'choice-asked-this-session'
  | 'offer' | 'offer-made-this-session' | 'offer-declined' | 'top-not-trigger';

/** The decision after an answer, with its reason. `line` is null when nothing is said. */
export function offerDecision(pages: readonly string[] | undefined, lang: string | undefined, asked: string, now = Date.now(), s?: LearnedStore | null): { line: string | null; why: OfferWhy } {
  const l = langOf(lang);
  if (!pages?.length) return { line: null, why: 'no-pages' };
  if (!l) return { line: null, why: 'no-lang' };
  const trees = liveTreesFor(lang);
  if (trees.length === 0) return { line: null, why: 'no-path' };
  const creates = words(asked).some(w => CREATE[l].has(w));
  let askedAlready = false;
  for (const tree of trees) {
    // The answer read the path's OWN page AND the question asks to make
    // something (« comment je crée une app »): a request, not an offer. No kept
    // no, no « tu veux que je t'explique ? » — the choice is asked. Once per
    // session all the same: a full-sentence reply the path lets go goes to the
    // model, which reads the page again, and the choice came back word for word
    // (verifier, on Tony's own sentences of 27/10).
    if (!creates || !pages.includes(tree.page) || !tree.nodes[tree.start]) continue;
    const askKey = `${tree.guide}@ask`;
    if (offered.has(askKey)) { askedAlready = true; continue; }
    offered.add(askKey);
    walk = { tree, node: tree.start, until: now + DOORS_WAIT_MS };
    return { line: nodeLine(tree, tree.start, s), why: 'choice' };
  }
  // An offer follows an answer whose FIRST page is one of the path's: a page
  // ranked third read « what time is it » as an app question (measured 27/10).
  const top = pages[0] ?? '';
  let why: OfferWhy = askedAlready ? 'choice-asked-this-session' : 'top-not-trigger';
  for (const tree of trees) {
    if (!tree.offer || !tree.offer.after.includes(top)) continue;
    if (offered.has(`${tree.guide}${OFFER_KEY}`)) { why = 'offer-made-this-session'; continue; }
    if (has(readLearned(tree.guide, s), 'door.refused', OFFER_KEY)) { why = 'offer-declined'; continue; }
    const line = offerAt(tree, tree.offer.node, OFFER_KEY, now, s);
    if (line) return { line, why: 'offer' };
  }
  return { line: null, why };
}

/**
 * After an answer that read these manual pages: the question of the path whose
 * own page it read, else the offer of the first path whose trigger pages
 * include one of them, or null.
 *
 * @param pages - The page ids main says the answer read (`manualPages`)
 */
export function offerAfterAnswer(pages: readonly string[] | undefined, lang: string | undefined, asked: string, now = Date.now(), s?: LearnedStore | null): string | null {
  return offerDecision(pages, lang, asked, now, s).line;
}

/** After the orb opened an app: the path's offer for that app (doc 183 decision 2), or null. */
export function offerOnOpen(appId: string, lang: string | undefined, now = Date.now(), s?: LearnedStore | null): string | null {
  for (const tree of liveTreesFor(lang)) {
    const entry = tree.onOpen?.find(o => o.app === appId);
    if (!entry) continue;
    // An app the person said did not interest them is not offered on its opening either.
    if (has(readLearned(tree.guide, s), 'door.refused', appId)) continue;
    const line = offerAt(tree, entry.node, openKey(appId), now, s, appId);
    if (line) return line;
  }
  return null;
}

/** The UI's translator, as the orb passes it (`{{name}}` placeholders). */
export type GuideT = (key: string, vars?: Record<string, string | number>) => string;

/**
 * The sentence answers the question waiting, or lets the path go.
 *
 * @returns `none` when no path waits, `released` when the sentence is not an answer
 */
export function answerGuide(text: string, lang: string | undefined, assistantName: string, t: GuideT, now = Date.now(), s?: LearnedStore | null): GuideAnswer {
  if (walk && now > walk.until) walk = null;
  const l = langOf(lang);
  if (!walk || !l) return { kind: 'none' };
  const { tree, node: nodeId, openedApp } = walk;
  const n = tree.nodes[nodeId];
  if (!n) { walk = null; return { kind: 'released' }; }
  const said = content(text, l, assistantName);
  const app = appOfNode(n);
  const refusal = holds(text, REFUSE[l]);
  const ok = (r: GuideAnswer): GuideAnswer => (r.kind === 'step' && !r.say ? { ...r, say: t('guide.line.ok') } : r);
  const turn: GuideTurn = { text, l, t, now, s, tree, nodeId, n, openedApp, said, app, refusal, ok };

  const answer = refusedApp(turn) ?? refusedByName(turn) ?? skipped(turn) ?? chosen(turn) ?? declined(turn);
  if (answer) return answer;
  walk = null;
  return { kind: 'released' };
}

/** One sentence said to the question waiting: what each reader of `answerGuide` needs. */
interface GuideTurn {
  text: string;
  l: Lang;
  t: GuideT;
  now: number;
  s: LearnedStore | null | undefined;
  tree: DoorsTree;
  nodeId: string;
  n: DoorNode;
  openedApp: string | undefined;
  /** The sentence's words, the name and the fillers taken out. */
  said: string[];
  /** The app the node offers, if any. */
  app: string | undefined;
  refusal: boolean;
  /** A step that says nothing says « ok ». */
  ok: (r: GuideAnswer) => GuideAnswer;
}

/**
 * « ça ne m'intéresse pas cette app » on a node offering an app: never offered again.
 * On an app the person just opened, it is a no to the company, not to the app.
 */
function refusedApp(turn: GuideTurn): GuideAnswer | null {
  const { tree, app, t } = turn;
  if (turn.refusal && app && !turn.openedApp && learn(tree.guide, tree.learns, 'door.refused', app, turn.now, turn.s)) {
    walk = null;
    return { kind: 'step', say: t('guide.line.refused', { app: tree.names[app] ?? app }), learned: `door.refused ${app}` };
  }
  return null;
}

/** « ne me propose plus Muse » at the choice: the app is NAMED, not offered by the node. */
function refusedByName(turn: GuideTurn): GuideAnswer | null {
  const { tree, nodeId, now, s, t } = turn;
  if (!(turn.refusal && turn.n.options && !turn.openedApp)) return null;
  const heard = new Set(words(turn.text));
  const apps = [...new Set(visibleOptions(tree, nodeId, s).map(o => appOfOption(tree, o.then)).filter((a): a is string => !!a))]
    .filter(a => { const name = words(tree.names[a] ?? ''); return name.length > 0 && name.every(w => heard.has(w)); });
  const refused = apps.length === 1 ? apps[0] : undefined;
  if (refused && learn(tree.guide, tree.learns, 'door.refused', refused, now, s)) {
    // The choice is asked again, without it; the refusal line already says why.
    offered.add(`${tree.guide}@noted:${refused}`);
    const r = arrive(tree, nodeId, now, s, [t('guide.line.refused', { app: tree.names[refused] ?? refused })], new Set());
    return r.kind === 'step' ? { ...r, learned: `door.refused ${refused}` } : r;
  }
  return null;
}

/** « passe », « je sais déjà » on a question that may be skipped. */
function skipped(turn: GuideTurn): GuideAnswer | null {
  const { tree, nodeId, n, now, s } = turn;
  if (!(n.skip && within(turn.said, SKIP[turn.l]))) return null;
  // An entry question (the offer, an app's opening) is asked as itself, never
  // passed on arrival: a skip there is taken, not kept.
  const entry = nodeId === tree.offer?.node || (tree.onOpen ?? []).some(o => o.node === nodeId);
  // A skip that ENDS the path is taken, never kept: kept, it would end every
  // later walk at this question, a request included (verifier, 27/10).
  const leads = !!(n.skip.go || n.skip.open || n.skip.guide);
  const kept = !entry && leads && learn(tree.guide, tree.learns, 'question.skipped', nodeId, now, s);
  const r = turn.ok(take(tree, nodeId, 'skip', n.skip, now, s));
  return r.kind === 'step' && kept ? { ...r, learned: `question.skipped ${nodeId}` } : r;
}

/** One option named and nothing else, or a yes to a node that asks yes or no. */
function chosen(turn: GuideTurn): GuideAnswer | null {
  const { tree, nodeId, n, now, s, said, l } = turn;
  if (n.options) {
    const shown = visibleOptions(tree, nodeId, s);
    // An option is named by its words or by its app's name (« Muse », « Vitrine Studio »).
    const wordsOf = (o: typeof shown[number]): string[] => {
      const app = appOfOption(tree, o.then);
      return [...o.match, ...(app ? words(tree.names[app] ?? '') : [])];
    };
    const named = shown.filter(o => wordsOf(o).some(w => said.includes(w)));
    const known = new Set(shown.flatMap(wordsOf));
    const o = named.length === 1 ? named[0] : undefined;
    if (o && said.every(w => known.has(w))) {
      learn(tree.guide, tree.learns, 'option.preferred', `${nodeId}:${o.id}`, now, s);
      return turn.ok(take(tree, nodeId, o.id, o.then, now, s));
    }
  } else if (n.yes && (within(said, YES[l]) || isPhrase(turn.text, said, YES_PHRASES[l]))) {
    return turn.ok(take(tree, nodeId, 'yes', n.yes, now, s));
  }
  return null;
}

/** A no, a no phrase, or a refusal no reader above took. */
function declined(turn: GuideTurn): GuideAnswer | null {
  const { tree, nodeId, n, now, s, said, l, openedApp } = turn;
  if (!(within(said, NO[l]) || isPhrase(turn.text, said, NO_PHRASES[l]) || turn.refusal)) return null;
  // A no to an offer is kept: the offer is never made again (doc 182 §6).
  const key = nodeId === tree.offer?.node ? OFFER_KEY : openedApp ? openKey(openedApp) : null;
  if (key) learn(tree.guide, tree.learns, 'door.refused', key, now, s);
  if (n.no) return turn.ok(take(tree, nodeId, 'no', n.no, now, s));
  walk = null;
  return { kind: 'step', say: turn.t('guide.line.ok') };
}

/**
 * « repropose-moi Muse »: forgets a refusal the sentence names, in any path of
 * this language. Null when the sentence is not that, or names no refused app
 * (it then takes its normal route).
 */
export function againFromSentence(text: string, lang: string | undefined, t: GuideT, s?: LearnedStore | null): { say: string; guide: string; app: string } | null {
  const l = langOf(lang);
  if (!l || !holds(text, AGAIN[l])) return null;
  const said = new Set(words(text));
  // A path switched off never offers again, so it may not promise to (doc 207).
  for (const tree of liveTreesFor(lang)) {
    for (const e of readLearned(tree.guide, s)) {
      if (e.kind !== 'door.refused' || !isAppKey(e.key)) continue;
      const name = tree.names[e.key] ?? '';
      if (name && words(name).every(w => said.has(w)) && forget(tree.guide, 'door.refused', e.key, s)) {
        return { say: t('guide.line.again', { app: name }), guide: tree.guide, app: e.key };
      }
    }
  }
  return null;
}

/** How a path of this language says an app, or null when no path names it. */
export function guideAppName(appId: string, lang: string | undefined): string | null {
  for (const tree of treesFor(lang)) {
    const name = tree.names[appId];
    if (name) return name;
  }
  return null;
}
