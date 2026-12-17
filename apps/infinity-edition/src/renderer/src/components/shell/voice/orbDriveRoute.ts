// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbDriveRoute — which sentences the orb hands to its fast path (doc 149 §19),
 * main's `orb:drive`: one call to a fast model plans the steps, the agents'
 * door runs them. Pure, shared by the turn and by its agent door (which must
 * know a sentence would reach the model before it says yes to it).
 *
 * Three entries, measured on Tony's own sentences (journal, 2026-10-13):
 *   - the router opened an app and DROPPED the rest of the sentence:
 *     « ouvre Atlas et fais tourner le cœur » → Atlas opened, nothing turned;
 *   - the name in front sent it to the local agent: 21 s for an app gesture;
 *   - the router took a gesture for a question (« fais tourner le cœur »,
 *     « range mon bureau ») and the model only talked back.
 *
 * 🚨 A bare « ouvre Atlas » stays the instant, free open: no model call.
 * 🎭 Main answers NOT_DRIVABLE when no app can take the sentence; the orb then
 *    keeps its old route, nothing spent. A sentence of the third entry also
 *    goes back to the chat when the apps cannot do it (NO_STEPS).
 * ❓ A question the planner asked for a missing detail (NEEDS_DETAIL) takes
 *    the next sentence, sent with the request it answers (pendingDetail).
 *
 * @module components/shell/voice/orbDriveRoute
 */
import type { VoiceResult } from './voiceCommands';
import { extractHermesRequest } from './voiceCommands';
import { vocabularyOf, type Entry } from './transcriptFix';
import { classifyAssistantAction } from '../../../lib/assistantDelegate';
import { words as foldedWords } from '../../../../../shared/orb/orbText';
import { AGENDA_CARTRIDGE_ID, IDE_TIMELINE_CARTRIDGE_ID, NOTES_CARTRIDGE_ID, TODO_CARTRIDGE_ID } from '../../../../../shared/plugins/builtinAppsAgentActions';
import type { CorrectedGesture, DetailAnswer, DriveStepResult, StepDefault } from '../../../../../shared/orb/orbDrive';
import { dayKeyOf } from '../../canvas/builtinApps/voiceDate';
import { detachOrb, orbAttachment } from '../floatingOrb/orbAttachStore';

/**
 * `fromAsk`: the router took it for a question; main may give it back to be answered.
 * `answers`: the sentence answers a question the planner asked (NEEDS_DETAIL);
 * `text` is then the request it answers.
 * `corrects`: the sentence corrects the gesture done just before (doc 168
 * §12.7); `defaults`: values for the arguments a planned step leaves out, from
 * the gestures done just before. `refused`: the sentence is a correction that
 * could apply to several gestures and names none — the orb says so, main is
 * not called.
 */
export interface DriveCandidate {
  text: string;
  appId?: string;
  fromAsk?: boolean;
  answers?: DetailAnswer[];
  corrects?: CorrectedGesture;
  defaults?: StepDefault[];
  refused?: { code: 'AMBIGUOUS'; titles: string[] };
}

const words = (s: string) => foldedWords(s).filter((w) => w.length >= 2);

/** The words of « open X »: the opening verb, politeness, articles — never what to do in the app. */
const OPEN_WORDS = new Set([
  'ouvre', 'ouvrir', 'ouvrez', 'ouvres', 'lance', 'lancer', 'lancez', 'lances', 'affiche', 'afficher', 'affiches', 'affichez', 'demarre', 'demarrer',
  'open', 'launch', 'start', 'show', 'run', 'up',
  'abre', 'abrir', 'lanza', 'lanzar', 'muestra', 'inicia', 'iniciar',
  'moi', 'me', 'mon', 'ma', 'mes', 'le', 'la', 'les', 'du', 'de', 'des', 'un', 'une', 'et', 'stp', 'svp', 'il', 'te', 'plait',
  'my', 'the', 'an', 'and', 'please', 'app', 'application', 'appli',
  'mi', 'el', 'los', 'las', 'por', 'favor', 'y',
]);

/** The rest of an opening sentence once the opening is taken out: what the person wants done in the app. */
export function wordsBeyondOpening(text: string, label: string, appId?: string): string[] {
  const name = new Set([...words(label), ...words((appId ?? '').slice((appId ?? '').lastIndexOf('/') + 1).replace(/^mnemo-/, ''))]);
  return words(text).filter((w) => !OPEN_WORDS.has(w) && !name.has(w));
}

/**
 * A sentence that STARTS with a gesture on the screen: « fais tourner le
 * cœur », « range mon bureau », « éclate le corps ». The router took them for
 * questions and the model only talked back.
 */
const GESTURE_START = new RegExp(
  String.raw`^(?:fais|fait|faites|arrete|arretez|range|rangez|cree|creez|eclate|eclatez|zoome?|isole|isolez|montre|montrez|affiche|affichez|tourne|tournez|ferme|fermez|mets|met|mettez|passe|bascule|remets|reinitialise|pose|ajoute|enleve|retire`
  + String.raw`|change|changez|modifie|modifiez|renomme|renommez|retourne|previsualise|valide|validez|deplace|deplacez`
  + String.raw`|cache|cachez|masque|masquez|selectionne|choisis|filtre|reaffiche|coche|decoche|deplie|replie|reviens|rouvre|marque|planifie|dezoome|compare|va|avance|avancez|recule|reculez|joue|revise|revisez|quiz|interroge|reduis|reduit|reduisez|augmente|augmentez|diminue|diminuez|agrandis|agrandit|recentre|centre|vide|lance|lancez|joue|jouez|trouve|trouvez|ecoute|ecoutez|play|find|pon`
  // Switching a view on or off and moving the camera (God's Eye View by voice, 2026-10-19): « allume les
  // satellites », « vole vers Tokyo », « emmène-moi à Paris ». Main gives the sentence back when no app can take it.
  // ⛔ Never « active » (verifier, 2026-10-20: « active la webcam » means the gesture camera, doc 106, and opened the globe).
  + String.raw`|allume|allumez|eteins|eteignez|vole|volez|survole|survolez|emmene|emmenez`
  + String.raw`|turn|rotate|stop|arrange|create|explode|zoom|isolate|show|close|put|switch|reset|spin|add|remove|change|edit|rename|preview|move|set|mark`
  + String.raw`|enable|disable|fly`
  + String.raw`|hide|select|filter|tick|untick|expand|collapse|reopen|unzoom|compare`
  + String.raw`|gira|para|ordena|crea|muestra|cierra|pon|cambia|anade|quita|edita|renombra|mueve|marca|oculta|selecciona|filtra|avanza|acerca|aleja|vuelve|enciende|apaga|vuela)s?\b`,
);

/**
 * Words said BEFORE the gesture that change nothing about it. Field
 * 2026-10-15: Whisper heard « on affiche le système sanguin » and the orb
 * answered it as a question, when « Affiche le système sanguin » had driven
 * Atlas a minute before. Taken off the START only, before the gesture test.
 * The trailing « s » above is the same field: Whisper writes « Affiches ».
 * « ah oui, tiens » (2026-10-16): « Ah oui, tiens, mets de la musique
 * relaxante » never reached the drive, and Whisper's « met » (for « mets ») is
 * in the gesture list since.
 */
const LEAD_FILLER = /^(?:(?:on|alors|bon|euh|et|donc|ok|okay|maintenant|allez|puis|ensuite|bah|ben|ah|oh|eh|oui|ouais|tiens|voila|so|now|then|and|yes|yeah|ahora|pues|vale|bueno)\s+)+/;

/**
 * A request asked politely: « tu peux superposer… », « peux-tu montrer… »,
 * « could you… ». It IS an order (field 2026-10-13: routed to the chat, which
 * answered « demande à Irina »). Matched on the folded words.
 */
const POLITE_ASK = /^(?:est ce que |est ce qu )?(?:tu peux|tu pourrais|peux tu|pourrais tu|tu veux bien|vous pouvez|pouvez vous|can you|could you|would you|puedes|podrias)(?: me| moi)? /;

/**
 * A greeting, a thank-you, the person's agreement or a courtesy said BEFORE
 * the gesture, taken off the start like LEAD_FILLER. Field 2026-10-25 19:03
 * (a demo of the orb, filmed): « Bien, merci. Ouvre mon agenda et dis-moi ce
 * que j'ai comme rendez-vous pour vendredi » and « Bonjour Irina, s'il te
 * plaît, ouvre mon agenda la journée de jeudi… » never reached the Agenda. The
 * gesture test reads the FIRST word, and the first word was the greeting; the
 * sentences went to the chat, which talked back, and the appointment said
 * next landed on the wrong day. Folded words (« s il te plait »), longest
 * spelling first. « non » / « no » are here for the correction that names its
 * gesture (« non, déplace-le à vendredi »); one that does not is still lost.
 */
const GREETING_LEAD = /^(?:(?:bonjour|bonsoir|salut|coucou|hello|hi|hey|hola|buenos dias|buenas tardes|buenas|bien sur|tres bien|bien|merci beaucoup|merci|thank you|thanks|gracias|parfait|super|genial|great|perfect|cool|d accord|okay|ok|oui|yes|non|no|s il te plait|s il vous plait|stp|svp|please|por favor)\s+)+/;

/**
 * The start of a folded sentence without what says nothing about the gesture:
 * the greeting, the filler, the polite ask and the assistant's name, in any
 * order and as many times as they stack (« Bonjour Irina, s'il te plaît,
 * ouvre… », « Ok merci, bon, ajoute… »). The name is folded like the sentence
 * (letters and spaces), so it needs no escaping.
 */
function stripLead(folded: string, assistantName?: string): string {
  const name = assistantName ? foldedWords(assistantName).join(' ') : '';
  const nameRe = name ? new RegExp(`^${name}\\s+`) : null;
  let cur = folded;
  for (let i = 0; i < 6; i++) {
    let next = cur.replace(GREETING_LEAD, '').replace(LEAD_FILLER, '').replace(POLITE_ASK, '');
    if (nameRe) next = next.replace(nameRe, '');
    if (next === cur) return cur;
    cur = next;
  }
  return cur;
}

/** Words of a sentence said to the assistant as a person, or of a question (verifier pass, 2026-10-13). */
const TALKING_TO_HER = new RegExp(String.raw` (?:toi|tu|tes|ton|ta|comment|pourquoi|how|why|yourself|your) `);

/**
 * An app that holds the next sentences (doc 149 §19, the review by voice): a
 * question waits for its answer, and « c'est le foie », « je sais pas, passe »
 * start with no gesture verb. Held until the app lets go, or for HOLD_MS after
 * the last sentence it took — a review left on screen never captures the orb
 * for the rest of the day. Module state, so the orb gains no hook.
 */
export const HOLD_MS = 15 * 60_000;
let held: { appId: string; until: number } | null = null;

/** What main said about the app's hold after one drive; a drive of the holding app that says nothing keeps the hold alive. */
export function noteDriveVoice(data: { voice?: { cartridgeId: string; hold: boolean }; apps?: readonly string[] } | undefined, now = Date.now()): void {
  const voice = data?.voice;
  if (voice) { held = voice.hold ? { appId: voice.cartridgeId, until: now + HOLD_MS } : null; return; }
  if (held && data?.apps?.includes(held.appId)) held = { ...held, until: now + HOLD_MS };
}

/** The app holding the next sentences, if any. */
export function heldApp(now = Date.now()): string | null {
  if (held && now > held.until) held = null;
  return held?.appId ?? null;
}

/**
 * A question the planner asked for a missing detail (NEEDS_DETAIL, doc 149
 * §19.4): « crée une nouvelle scène dans Jardin » → « Quelle pièce ? ». The
 * next sentence the router takes for a question or for the assistant goes
 * back to the drive WITH the request it answers (« le vase bleu » alone names
 * nothing). The planner gives back what is not an answer: « quelle heure
 * est-il » ends NO_STEPS and is answered by the chat.
 *
 * Let go by the next drive answer that is not a new question, by a sentence
 * the turn routes elsewhere (it calls notePendingDetail(null)), by a new
 * opening of the orb, and after PENDING_DETAIL_MS: a question left unanswered
 * never captures a sentence said later about something else. The two exits
 * the turn takes before its route (closing the orb, stopping a Hermes run)
 * leave it to the next opening and to the clock. Module state, so the orb
 * gains no hook.
 */
export const PENDING_DETAIL_MS = 2 * 60_000;
let pending: { text: string; appId?: string; answers: DetailAnswer[]; ask: string; until: number } | null = null;

/**
 * After a turn: hold the question main's drive asked, or let the previous one
 * go. `drive` is the candidate that was sent (null: the sentence did not go
 * to the drive); `data` main's answer, undefined when it was not said (a
 * failed door, a tap, the orb closing).
 *
 * The APP may ask too (doc 177 §11): a step refused with words for the person
 * (`spoken`, a TO_PERSON refusal) that end with a question mark is a question
 * for a missing detail, held the same way. MnemoBudget's « Maison, Famille,
 * Pro : dans quelle poche ? » was said, and « Maison » then went to the chat.
 * A refusal that is not a question (« ce n'est pas un des choix ») holds nothing.
 */
export function notePendingDetail(drive: DriveCandidate | null, data: { error?: string; ask?: string; spoken?: string } | undefined, now = Date.now()): void {
  const appAsked = data?.error === 'STEP_REFUSED' && typeof data.spoken === 'string' && /[?？]\s*$/.test(data.spoken) ? data.spoken.trim() : '';
  const ask = data?.error === 'NEEDS_DETAIL' ? (data.ask ?? '').trim() : appAsked;
  pending = drive && ask
    ? { text: drive.text, ...(drive.appId ? { appId: drive.appId } : {}), answers: drive.answers ?? [], ask, until: now + PENDING_DETAIL_MS }
    : null;
}

/** The question waiting for its answer, if any. */
export function pendingDetail(now = Date.now()): { text: string; appId?: string; answers: readonly DetailAnswer[]; ask: string } | null {
  if (pending && now > pending.until) pending = null;
  return pending;
}

/**
 * The sentences the OPEN apps declare (their « À dire » card, manifest
 * `voiceCommands`): « j'ai fumé une clope », « c'est réglé pour Adobe »,
 * « j'ai appelé Léa » start with no gesture verb, and they are the most natural
 * thing to say to those apps (field 2026-10-13, nine agent reports). A
 * sentence that starts like one of them goes to that app first, given back
 * when it cannot take it. Published by the card layer; module state, so the
 * orb gains no hook.
 *
 * The key is the first two words that carry something: « c'est le foie » is
 * « est foie », so « c'est le week-end » never reaches Atlas.
 */
const KEY_FILLER = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'mon', 'ma', 'mes', 'ce', 'cet', 'cette', 'ces', 'en', 'au', 'aux', 'et', 'moi', 'me', 'ca', 'pour', 'sur', 'dans', 'a',
  'the', 'an', 'my', 'of', 'to', 'me', 'for', 'on', 'in', 'and', 'it',
  'el', 'los', 'las', 'unos', 'unas', 'mi', 'mis', 'del', 'al', 'y', 'por', 'para',
]);
function sentenceKey(s: string): string | null {
  const content = words(s).filter((w) => !KEY_FILLER.has(w));
  return content.length >= 2 ? `${content[0]} ${content[1]}` : null;
}
let declared: Array<{ appId: string; keys: Set<string> }> = [];
/** The open apps' own words, for the corrector (§23.5). */
let appWords: Array<{ appId: string; vocab: Entry[] }> = [];

/** The open apps, the sentences their cards show and the words they declare (the card layer calls this). */
export function noteOpenAppCommands(list: ReadonlyArray<{ appId: string; sentences: readonly string[]; vocabulary?: readonly string[]; vocabularyLang?: string }>): void {
  declared = list.map((a) => ({ appId: a.appId, keys: new Set(a.sentences.map(sentenceKey).filter((k): k is string => k !== null)) }))
    .filter((a) => a.keys.size > 0);
  appWords = list.map((a) => ({ appId: a.appId, vocab: vocabularyOf(a.vocabulary ?? [], a.vocabularyLang) })).filter((a) => a.vocab.length > 0);
  // The app the orb works for has no window left: she is free again. Kept,
  // she would send its orders to a closed app, and the agent door OPENS a
  // closed app to run a step: a window back with no gesture (verifier, 2026-10-21).
  const attached = orbAttachment();
  if (attached && !list.some((a) => a.appId === attached.appId)) detachOrb();
}

/**
 * The words of the open app a sentence goes to, or of every open app when the
 * drive names none (main then picks among them). Empty when none declares any.
 */
export function openAppVocabulary(appId: string | undefined): Entry[] {
  return (appId ? appWords.filter((a) => a.appId === appId) : appWords).flatMap((a) => a.vocab);
}

/** The open app whose declared sentences start like this one: its id, null when several do, undefined when none. */
export function declaredBy(said: string): string | null | undefined {
  const key = sentenceKey(said);
  if (!key) return undefined;
  const hits = declared.filter((a) => a.keys.has(key));
  const [one] = hits;
  return hits.length === 1 && one ? one.appId : hits.length > 1 ? null : undefined;
}

/**
 * The To-do, the Agenda and Notes by voice (doc 149 §19, 2026-10-13): a
 * sentence that STARTS with a gesture and is ABOUT tasks, appointments or
 * notes goes to that built-in, its window open or not. Decided before the
 * request's kind: « ajoute "acheter du pain" à ma liste de courses » reads as a
 * purchase to the assistant's word list, and the task text is not an order.
 * When the planner cannot make it a gesture it is given back (fromAsk).
 */
const BUILTIN_ROUTES: ReadonlyArray<{ window: 'todo' | 'agenda' | 'notes'; start: RegExp; about: RegExp }> = [
  {
    window: 'todo',
    // passe / start / deja (doc 170): « passe la tâche 12 en cours », « start task 12 », « deja la tarea 7 para más tarde ».
    start: /^(?:ajoute|ajouter|rajoute|mets|met|coche|cocher|decoche|montre|affiche|ouvre|passe|demarre|commence|add|put|tick|untick|check|show|open|start|anade|agrega|pon|marca|desmarca|muestra|abre|deja|empieza)\b/,
    about: /\b(?:listes?|courses|taches?|todo|to do|lists?|tasks?|shopping|listas?|tareas?|compras?|reste a faire|left to do|queda por hacer|a trier|to triage|por revisar)\b/,
  },
  {
    window: 'agenda',
    // rejoins / synchronise (doc 153): the meeting's own link, a read of Google Calendar.
    // annule / cancel (doc 168 §12): opens the appointment's card, the person deletes it there.
    // ouvrir / montrer / afficher / mettre / déplacer: the infinitive a polite ask leaves (« est-ce que tu peux ouvrir mon agenda »).
    start: /^(?:mets|met|mettre|ajoute|ajouter|rajoute|cree|planifie|prends|programme|deplace|deplacer|decale|decaler|repousse|avance|recule|montre|montrer|affiche|afficher|ouvre|ouvrir|rejoins|rejoindre|synchronise|synchroniser|annule|annuler|put|add|schedule|create|move|show|open|join|sync|synchronize|cancel|pon|anade|agrega|crea|programa|mueve|muestra|abre|unete|unirme|sincroniza|sincronizar|cancela|cancelar)\b/,
    about: /\b(?:rendez vous|rdv|reunions?|agenda|calendrier|semaine|appointments?|meetings?|calendar|week|citas?|reuniones|calendario|semana)\b/,
  },
  {
    window: 'notes',
    start: /^(?:ouvre|montre|affiche|cree|ajoute|ajouter|rajoute|ecris|cherche|trouve|open|show|create|add|write|search|find|abre|muestra|crea|anade|agrega|escribe|busca)\b/,
    about: /\b(?:notes?|notas?)\b/,
  },
];
/** Moving an appointment names a day, not the agenda: « déplace le dentiste à vendredi ». */
const MOVE_START = /^(?:deplace|decale|repousse|move|mueve)\b/;
const DAY_WORD = /\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain|aujourd hui|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|hoy)\b/;
/** Ticking a task needs no other word (« coche acheter du pain »); an open cartridge may take it too. */
const TICK_START = /^(?:coche|decoche|tick|untick|marca|desmarca)\b/;
/** A second clause that leaves the machine (« … et envoie-le à Léa ») is never a built-in's: it keeps the assistant's route. */
const EXTERNAL_CLAUSE = /(?:^|,| et | puis | ensuite | and | then | y )\s*(?:envoie|envoyer|publie|publier|partage|supprime|efface|paie|paye|achete|commande|reserve|send|publish|share|delete|remove|erase|pay|buy|order|book|envia|publica|comparte|borra|elimina|paga|compra|reserva)\b/;
/** A window's own name: « ouvre mes notes » is an opening, not a gesture in Notes. */
const WINDOW_NOUNS = new Set(['note', 'notes', 'nota', 'notas', 'agenda', 'calendrier', 'calendar', 'calendario', 'todo', 'tache', 'taches', 'tarea', 'tareas', 'task', 'tasks', 'liste', 'listes', 'list', 'lists', 'lista', 'listas']);
/** Words that link, never a target: « ouvre ma note SUR Lyon ». */
const LINK_WORDS = new Set(['sur', 'pour', 'a', 'au', 'aux', 'dans', 'en', 'avec', 'about', 'on', 'for', 'to', 'in', 'with', 'of', 'sobre', 'para', 'con', 'en', 'del', 'al', 'les', 'la', 'le', 'them', 'it']);
/** The built-in a window id is (the ids main declares). */
export const BUILTIN_APP_IDS: Readonly<Record<'todo' | 'agenda' | 'notes', string>> = { todo: TODO_CARTRIDGE_ID, agenda: AGENDA_CARTRIDGE_ID, notes: NOTES_CARTRIDGE_ID };
/** A task that names its list (« … à ma liste courses ») is the To-do's, not the default list's. */
const LIST_TARGET = /\b(?:a|dans|sur|to|in|on|en)\s+(?:(?:ma|la|mes|mi|my|the)\s+)?(?:listes?|lists?|listas?)\b/;

/**
 * The gestures done just before (doc 168 §12.7). Field 2026-10-25 19:03, a
 * filmed demo: « rajoute un rendez-vous pour 10h » was written, and « Non, je
 * t'ai dit pour vendredi » ten seconds later went to the chat — no gesture
 * verb, and the planner sees one sentence, never the one before. Retained
 * from main's answer: the app, the action, the arguments the step ran with
 * and what the app reported written (`out`: an appointment's title and start).
 * Two uses, both decided by code, never by the model:
 *   - a short correction (correctionOf) becomes a `move` of the appointment
 *     just written, sent to the planner WITH that gesture (`corrects`);
 *   - the day the person NAMED in a gesture (recentDayKey) is the day of an
 *     appointment added with no day, before today / tomorrow (`defaults`).
 *
 * ⚖️ RECENT_GESTURE_MS: measured on the scene, 10 s between the add and the
 * first correction, 45 s to the second one (a failed correction and a
 * `showDay` in between). A correction said two minutes later is about
 * something else. A show gesture never erases a write: only the clock does,
 * or a newer write of the SAME title (the correction's own move replaces the
 * add it corrects, so a second correction corrects the moved one). Module
 * state, so the orb gains no hook. Only the Agenda is retained today.
 */
export const RECENT_GESTURE_MS = 90_000;
export const RECENT_GESTURE_MAX = 4;
export interface RecentGesture { appId: string; action: string; args: Record<string, unknown>; out: Record<string, string | number | boolean>; at: number }
let recent: RecentGesture[] = [];
/** The apps whose gestures are retained, the actions that WRITE something a correction may move, and the actions that correct them. */
const RETAINED: Readonly<Record<string, { writes: ReadonlySet<string>; by: readonly string[] }>> = {
  [AGENDA_CARTRIDGE_ID]: { writes: new Set(['add', 'move']), by: ['move'] },
};
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

const stillRecent = (list: RecentGesture[], now: number) => list.filter((g) => now - g.at <= RECENT_GESTURE_MS);

/** After a drive: retain the steps that ran on a retained app and reported something. */
export function noteRecentGestures(data: { steps?: readonly DriveStepResult[] } | undefined, now = Date.now()): void {
  for (const s of data?.steps ?? []) {
    if (!s.ok || !s.out || !RETAINED[s.cartridgeId]) continue;
    const title = typeof s.out.title === 'string' ? s.out.title : null;
    // The same appointment written twice (an add, then the move that corrects it) is ONE gesture: the newer replaces the older.
    if (title) recent = recent.filter((g) => !(g.appId === s.cartridgeId && g.out.title === title));
    recent.push({ appId: s.cartridgeId, action: s.action, args: { ...(s.args ?? {}) }, out: { ...s.out }, at: now });
  }
  recent = stillRecent(recent, now).slice(-RECENT_GESTURE_MAX);
}

/** The gestures still recent, oldest first. */
export function recentGestures(now = Date.now()): readonly RecentGesture[] {
  recent = stillRecent(recent, now);
  return recent;
}

/** For tests: nothing was done just before. */
export function forgetRecentGestures(): void {
  recent = [];
}

/** The appointments written just before, oldest first: what a short correction may move. */
export function recentWrites(now = Date.now()): RecentGesture[] {
  return recentGestures(now).filter((g) => RETAINED[g.appId]?.writes.has(g.action) && typeof g.out.title === 'string' && typeof g.out.start === 'string');
}

/**
 * The day the person NAMED in the newest recent gesture, as the app computed
 * it (YYYY-MM-DD), or null. Named: the step ran with a `day` argument (« la
 * journée de jeudi », « pour vendredi »); a day the app chose by its own rule
 * (today, tomorrow) was named by nobody and carries nothing.
 */
export function recentDayKey(now = Date.now()): string | null {
  for (const g of [...recentGestures(now)].reverse()) {
    if (typeof g.args.day !== 'string' || !g.args.day.trim()) continue;
    if (typeof g.out.day === 'string' && DAY_KEY.test(g.out.day)) return g.out.day;
    if (typeof g.out.start === 'string') {
      const d = new Date(g.out.start);
      if (!Number.isNaN(d.getTime())) return dayKeyOf(d);
    }
  }
  return null;
}

/**
 * How a correction starts, on the folded words with the filler taken off (the
 * greeting is KEPT: « non » is the correction). « Non, je t'ai dit pour
 * vendredi », « plutôt à 11h », « alors que je viens de te demander de mettre
 * le rendez-vous pour vendredi » (« alors » is filler, « que je viens de »
 * opens it). A bare « non merci » carries no day or time and never reaches here.
 */
const CORRECTION_START = /^(?:non|no|nan|pas|plutot|mais|c est pour|c etait pour|c est pas|ce n est pas|je t ai dit|je te disais|je t avais dit|je viens de te dire|je viens de te demander|je viens de dire|je viens de demander|que je viens de|que je t ai dit|j ai dit|j avais dit|i said|i told you|i asked|i meant|not|rather|instead|actually|te dije|te pedi|dije|era para|es para|mejor|no es)(?:\s|$)/;
/** « La semaine prochaine », « next week »: a day said relative to the one written (the app shifts it by seven). */
const NEXT_WEEK = /\b(?:semaine prochaine|semaine suivante|semaine d apres|next week|the week after|following week|proxima semana|semana que viene|semana siguiente|semana proxima)\b/;
/** « 11h », « 11 h 30 », « 9:45 », « 3 pm », « midi ». */
const TIME_SAID = /\b\d{1,2}\s*(?:h|heures?|hs|pm|am|uhr)\b|\b\d{1,2}(?:h|:)\d{2}\b|\b(?:midi|minuit|noon|midnight|mediodia|medianoche)\b/;
const MONTHS = 'janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre';
const MONTH_WORD = new RegExp(String.raw`\b(?:${MONTHS})\b`);
/** « Le 16 », « the 16th », « el 16 », « 16 octobre ». */
const DATE_SAID = new RegExp(String.raw`\b(?:le|the|el) \d{1,2}(?:st|nd|rd|th|er)?\b|\b\d{1,2} (?:${MONTHS})\b`);
/** The sentence carries a day or a time: without one, nothing says where to move the appointment. */
const WHEN_SAID = new RegExp([DAY_WORD.source, NEXT_WEEK.source, TIME_SAID.source, DATE_SAID.source].join('|'));
/** The words a sentence made only of a day or a time may hold around it (« plutôt à 11 h », « pour vendredi », « la semaine prochaine »). */
const WHEN_LINK = new Set([
  'a', 'au', 'pour', 'le', 'la', 'les', 'de', 'du', 'des', 'et', 'plutot', 'vers', 'en', 'prochain', 'prochaine', 'suivant', 'suivante', 'semaine', 'apres', 'h', 'hs', 'heure', 'heures', 'demie', 'quart', 'matin', 'soir', 'ce', 'cet', 'cette',
  'at', 'on', 'for', 'the', 'next', 'week', 'after', 'following', 'rather', 'instead', 'in', 'morning', 'evening', 'afternoon', 'pm', 'am', 'oclock', 'this',
  'el', 'las', 'los', 'para', 'por', 'proxima', 'semana', 'que', 'viene', 'siguiente', 'mejor', 'tarde', 'noche', 'este', 'esta',
]);
function onlyWhen(s: string): boolean {
  return s.split(' ').every((w) => WHEN_LINK.has(w) || /^\d/.test(w) || DAY_WORD.test(` ${w} `) || MONTH_WORD.test(` ${w} `) || TIME_SAID.test(` ${w} `));
}
/** The words of a title that can name it in a sentence (« Réunion client » → réunion, client). */
const titleWords = (g: RecentGesture) => words(String(g.out.title)).filter((w) => w.length >= 3 && !KEY_FILLER.has(w));

/**
 * The correction a sentence is, of the appointments written just before, or
 * null when it is not one: it must OPEN like a correction (CORRECTION_START)
 * or be nothing but a day or a time, AND carry a day or a time. « Non merci »,
 * « non, raconte-moi une blague » and a sentence with no day or time stay
 * with the chat. Among several appointments the one the sentence names by its
 * title words; naming none of several is refused AMBIGUOUS, never a guess
 * (doc 168 §12.1: a wrong move is a calendar that lies).
 */
export function correctionOf(said: string, writes: readonly RecentGesture[], assistantName?: string): DriveCandidate | null {
  if (!writes.length) return null;
  const name = assistantName ? foldedWords(assistantName).join(' ') : '';
  let s = foldedWords(said).join(' ');
  if (name) s = s.replace(new RegExp(`^${name}\\s+`), '');
  s = s.replace(LEAD_FILLER, '');
  // « Non, envoie-le à Léa pour vendredi » leaves the machine: tested with and without the opening word.
  if (!s || EXTERNAL_CLAUSE.test(s) || EXTERNAL_CLAUSE.test(s.replace(CORRECTION_START, '')) || !WHEN_SAID.test(s)) return null;
  if (!CORRECTION_START.test(s) && !onlyWhen(s)) return null;
  const padded = ` ${s} `;
  const named = writes.filter((g) => titleWords(g).some((w) => padded.includes(` ${w} `)));
  // « La réunion » names two: the one whose every title word is said, when there is exactly one.
  const whole = named.length > 1 ? named.filter((g) => titleWords(g).every((w) => padded.includes(` ${w} `))) : named;
  const pick = whole.length === 1 ? whole[0] : named.length === 1 ? named[0] : !named.length && writes.length === 1 ? writes[0] : null;
  const first = writes[0];
  if (!pick || !first) {
    return { text: said, appId: first?.appId ?? AGENDA_CARTRIDGE_ID, fromAsk: true, refused: { code: 'AMBIGUOUS', titles: writes.map((g) => String(g.out.title)) } };
  }
  const by = RETAINED[pick.appId]?.by ?? [];
  return { text: said, appId: pick.appId, fromAsk: true, corrects: { cartridgeId: pick.appId, action: pick.action, args: pick.args, wrote: pick.out, by: [...by] } };
}

/** The built-in a sentence does something in, or null. Folded words, the greeting, the polite prefix and the name taken off. */
export function builtinRoute(said: string, assistantName?: string): DriveCandidate | null {
  const s = stripLead(foldedWords(said).join(' '), assistantName);
  if (EXTERNAL_CLAUSE.test(s)) return null;
  // Opening the window and nothing more (« ouvre la to-do ») stays the instant open.
  const rest = s.split(' ').filter((w) => w.length >= 2 && !OPEN_WORDS.has(w) && !WINDOW_NOUNS.has(w) && !LINK_WORDS.has(w) && w !== 'to' && w !== 'do');
  if (!rest.length) return null;
  const hits = BUILTIN_ROUTES.filter((r) => r.start.test(s) && (r.about.test(s) || (r.window === 'agenda' && MOVE_START.test(s) && DAY_WORD.test(s))));
  const only = hits.length === 1 ? hits[0] : undefined;
  if (only) return { text: said, appId: BUILTIN_APP_IDS[only.window], fromAsk: true };
  // Two domains (« crée une note pour la réunion ») or a bare tick: main's scope brings in each one the words name.
  if (hits.length > 1 || TICK_START.test(s)) return { text: said, fromAsk: true };
  return null;
}

/**
 * The To-do asked a question (doc 170 §6): « qu'est-ce que j'ai à faire
 * aujourd'hui », « combien de tâches à trier », « what tasks do I have today ».
 * No gesture verb starts these, so the gesture routes above never took them
 * and they went to the memory chat, which does not read the backlog. A
 * sentence reaches the To-do when it is about the person's tasks FOR TODAY,
 * or about the tasks waiting to be triaged. « Qu'est-ce que j'ai aujourd'hui »
 * names no task and stays with the day (the agenda, the briefing).
 */
// « à faire / dois faire / tâches … aujourd'hui | du jour », « on my plate /
// should I do / to-do list … today », « por hacer / tengo que hacer / tareas … hoy »,
// « Qu'est-ce qu'il me reste à faire » with no day stays with the chat, which has the whole day (orbDriveRoute.builtins.realRouter.test).
const TODO_TODAY = /\b(?:a faire|dois faire|faut faire|taches?)\b.*\b(?:aujourd hui|du jour|ce jour)\b|\b(?:to do|todo|to-do|on my plate|should i do|need to do|have to do|tasks?)\b.*\btoday\b|\b(?:por hacer|que hacer|tengo que hacer|tareas?)\b.*\bhoy\b/;
const TODO_TRIAGE = /\b(?:a trier|to triage|por revisar)\b/;

/** The To-do a question is about, or null. Folded words, the greeting, the polite prefix and the name taken off. */
export function todoQuestionRoute(said: string, assistantName?: string): DriveCandidate | null {
  const s = stripLead(foldedWords(said).join(' '), assistantName);
  if (EXTERNAL_CLAUSE.test(s)) return null;
  return TODO_TODAY.test(s) || TODO_TRIAGE.test(s) ? { text: said, appId: TODO_CARTRIDGE_ID, fromAsk: true } : null;
}

/**
 * The IDE Timeline by voice (doc 158 §23.2). Its one action READS, so a
 * question is its natural form and no gesture verb starts it: measured
 * 2026-10-16, « où en sont mes agents ? » reached it (it is a sentence of the
 * window's card) while « fais-moi un résumé du travail des agents » and
 * « dis-moi si des agents m'attendent » went to the memory chat. A sentence
 * reaches it, window open or closed, when it is about the person's OWN agents
 * (« mes agents », « mes sessions », the IDE Timeline by name), or about agents
 * with a state (« m'attendent », « en cours », « travaillent ») or a report
 * (« résumé », « rapport », « point »). « Qu'est-ce qu'un agent IA ? » names no
 * agent of the person and stays with the chat; a sentence the action cannot
 * answer is given back (fromAsk).
 */
const TIMELINE_MINE = /\b(?:mes|my|mis|nos|our|nuestros)\s+(?:sous\s+)?(?:agents?|agentes?|subagents?|sessions?|sesiones)\b|\bide timeline\b|\bchantier\b/;
const TIMELINE_AGENTS = /\b(?:agents?|agentes?|subagents?)\b/;
const TIMELINE_STATE = /\b(?:m attend(?:ent)?|attend(?:ent)? quelque chose|en cours|travaillent|bossent|font|waiting for me|waiting|working|in progress|me esperan|esperan|en curso|trabajan)\b/;
const TIMELINE_REPORT = /\b(?:resume|resumes|rapport|point|bilan|etat|statut|nouvelles|summary|summari[sz]e|report|status|update|resumen|informe|estado)\b/;

/** The IDE Timeline a sentence asks about, or null. Folded words, the greeting, the polite prefix and the name taken off. */
export function ideTimelineRoute(said: string, assistantName?: string): DriveCandidate | null {
  const s = stripLead(foldedWords(said).join(' '), assistantName);
  if (EXTERNAL_CLAUSE.test(s)) return null;
  const about = TIMELINE_MINE.test(s) || (TIMELINE_AGENTS.test(s) && (TIMELINE_STATE.test(s) || TIMELINE_REPORT.test(s)));
  return about ? { text: said, appId: IDE_TIMELINE_CARTRIDGE_ID, fromAsk: true } : null;
}

/** The cartridge MnemoBudget is: its manifest's `name`. */
export const BUDGET_CARTRIDGE_ID = '@mnemosyne-plugins/mnemo-budget';
/** A currency sign next to a figure, read on the RAW sentence: folding drops the sign. */
const MONEY_SIGN = /\d\s*(?:€|\$|£)|(?:€|\$|£)\s*\d/;
/** A figure followed by a currency word, on the folded words (« 80,50 euros » is « 80 50 euros »). */
const MONEY_WORD = /\b\d+(?: \d{1,3})*\s*(?:euros?|eur|balles|dollars?|usd|livres?|pounds?|francs?|chf|dirhams?|mad|dinars?|cfa|pesos?|reales?|reais|yens?|bahts?)\b/;
/** A bill named with a figure and no currency: « le loyer c'est 1200 tous les 5 ». */
const BILL_FIGURE = /\b(?:loyer|facture|femme de menage|menage|abonnement|rent|bill|subscription|cleaner|alquiler|factura|suscripcion|limpieza)\b.*\b\d{2,}\b|\b\d{2,}\b.*\b(?:de loyer|of rent|de alquiler)\b/;
/**
 * A verb of spending or planning, or a bill, which a sum must come with to be
 * a line of the ledger. ⛔ No linking word (« de », « pour », « for »): with
 * them every sum passed (verifier, 2026-10-24: « j'ai 50 euros sur moi »).
 */
const SPEND_CUE = /\b(?:paye|payes|paie|payer|depense|depenses|depenser|claque|achete|regle|coute|coutent|donne|envoye|verse|file|loyer|facture|courses|abonnement|prevois|prevoit|prevu|prevue|prevoir|budget|plafond|mets|met|note|ajoute|rajoute|compte|paid|pay|pays|spent|spend|bought|buy|cost|costs|gave|sent|rent|bill|plan|planned|put|add|log|pague|pago|paga|pagar|gaste|gastado|gastar|compre|cuesta|costo|di|envie|alquiler|factura|preveo|prevision|presupuesto|pon|anade|apunta)\b/;
/** An order to MOVE money, or a conversion: never a line of the ledger. */
const PAY_ORDER = /^(?:paie|paye|payez|vire|virer|transfere|transferer|envoie|envoyer|rembourse|pay|send|transfer|wire|refund|paga|envia|transfiere|devuelve)\b/;
// « How much is LEFT » is a question about the budget: only « how much is 80 … » is a conversion.
const CONVERSION = /\b(?:convertis|convertir|convertit|convert|conversion|convierte|taux|exchange rate|tipo de cambio|(?:combien (?:font|fait|vaut|valent)|how much (?:is|are)|cuanto (?:es|son|vale|valen)) \d)/;
/** Money that came IN is not spent (« j'ai gagné 100 € de pourboire »): the ledger holds expenses only. */
const INCOME = /\b(?:gagne|recu|touche|encaisse|trouve|earned|received|won|found|gane|recibi|cobre|encontre)\b/;
/** A reminder belongs to the To-do and the agenda (« rappelle-moi de payer 80 € de loyer demain »). */
const REMINDER = /^(?:rappelle|rappeler|remind|recuerdame|recuerda)\b/;
/** A share, not a sum (« le loyer a augmenté de 10 pour cent »). */
const PERCENT = /\b(?:pour cent|pourcent|percent|por ciento)\b/;
/** What is left of TIME, not of money (« combien il me reste de temps ce mois-ci »). */
const TIME_LEFT = /\b(?:temps|minutes?|heures?|jours?|semaines?|time|hours?|days?|weeks?|tiempo|horas?|dias?)\b/;
/** A question about the person's own money. */
const MONEY_QUESTION = new RegExp([
  String.raw`\bcombien\b.*\b(?:j ai|ai je|on a|avons nous|nous avons|tu m as|j avais)\s+(?:depense|paye|claque)\b`,
  String.raw`\b(?:j ai|on a)\s+(?:depense|paye|claque)\s+combien\b`,
  String.raw`\bcombien\b.*\b(?:il me reste|il nous reste|me reste t il|reste t il|il reste)\b.*\b(?:budget|mois|semaine|euros?|argent|sous|pour)\b`,
  String.raw`\b(?:mes depenses|nos depenses|mon budget|notre budget|ma depense|mes frais)\b`,
  String.raw`\bhow much\b.*\b(?:did i|have i|did we|have we|i ve|we ve)\s+(?:spend|spent|pay|paid)\b`,
  String.raw`\bhow much\b.*\b(?:left|remaining)\b.*\b(?:budget|month|week|for|money)\b`,
  String.raw`\b(?:my spending|my expenses|our expenses|my budget|our budget)\b`,
  String.raw`\bcuanto\b.*\b(?:he|hemos|habia)\s+(?:gastado|pagado)\b`,
  String.raw`\bcuanto\b.*\b(?:me queda|nos queda|queda)\b.*\b(?:presupuesto|mes|semana|euros?|dinero|para)\b`,
  String.raw`\b(?:mis gastos|nuestros gastos|mi presupuesto|nuestro presupuesto)\b`,
].join('|'));
/** A second clause that leaves the machine (send, publish, share, delete); paying is the sentence's own subject here. */
const BUDGET_EXTERNAL = /(?:^|,| et | puis | ensuite | and | then | y )\s*(?:envoie|envoyer|publie|publier|partage|supprime|efface|send|publish|share|delete|erase|envia|publica|comparte|borra|elimina)\b/;

/**
 * MnemoBudget by voice (doc 177 §5, §9.3). What a person says about money
 * starts with no gesture verb (« j'ai payé 80 € de croquettes pour le chien »,
 * « combien j'ai dépensé ce mois-ci »), so every route above sent it to the
 * memory chat, which does not read the ledger. A sentence reaches MnemoBudget,
 * window open or closed, when it carries an AMOUNT WITH A CURRENCY and a verb
 * of spending, a bill with a figure, or asks how much was spent or is left.
 * A number alone is not money (« j'ai 3 enfants », « le resto ouvre à 19 h »).
 * Main gives back (NOT_DRIVABLE when the cartridge is not installed, NO_STEPS
 * when the planner sees no expense) what MnemoBudget cannot take: then the
 * chat answers.
 * 🚨 An order to pay (« paie 80 € à Léa », « envoie 50 € ») is never the
 *    ledger's: it writes down what was spent, it moves no money. Neither is
 *    money earned, a reminder, a percentage, or time left.
 */
export function budgetRoute(said: string): DriveCandidate | null {
  const s = foldedWords(said).join(' ').replace(LEAD_FILLER, '').replace(POLITE_ASK, '');
  // A task for a list (« ajoute "payer 80 € de loyer" à ma liste ») stays the To-do's.
  if (!s || BUDGET_EXTERNAL.test(s) || PAY_ORDER.test(s) || CONVERSION.test(s) || LIST_TARGET.test(s)) return null;
  if (INCOME.test(s) || REMINDER.test(s) || PERCENT.test(s) || /%/.test(said)) return null;
  const money = (MONEY_SIGN.test(said) || MONEY_WORD.test(s)) && SPEND_CUE.test(s);
  const question = MONEY_QUESTION.test(s) && !TIME_LEFT.test(s);
  return money || BILL_FIGURE.test(s) || question ? { text: said, appId: BUDGET_CARTRIDGE_ID, fromAsk: true } : null;
}

/**
 * Whether a sentence reads as an order to an app (« montre les satellites »,
 * « tu peux afficher le cœur »), never conversation (« c'est l'app du globe »,
 * « comment tu marches »): the test the free `ask` route applies, shared with
 * the attached orb.
 */
export function looksLikeAppOrder(text: string): boolean {
  const folded = words(text).join(' ');
  if (POLITE_ASK.test(`${folded} `)) return classifyAssistantAction(text) === 'app';
  if (TALKING_TO_HER.test(` ${folded} `)) return false;
  return GESTURE_START.test(folded.replace(LEAD_FILLER, '')) && classifyAssistantAction(text) === 'app';
}

/** The sentence the fast path gets, or null when the orb keeps its own route. */
export function driveCandidate(text: string, result: VoiceResult, assistantName?: string): DriveCandidate | null {
  const route = routeOf(text, result, assistantName);
  return route ? withDefaults(route) : null;
}

/**
 * The day named one turn earlier rides with a sentence for the Agenda (doc 168
 * §12.7): main fills it into an `add` that says no day, by code. A correction
 * moves what exists and takes none.
 */
function withDefaults(c: DriveCandidate): DriveCandidate {
  if (c.appId !== AGENDA_CARTRIDGE_ID || c.corrects || c.refused) return c;
  const day = recentDayKey();
  // 🚨 Today never travels as a default: the app already takes today for an
  // appointment with no day, AND moves it to tomorrow once the time has passed
  // (doc 168 §5.5). Sent, « aujourd'hui » then « ajoute un rdv à 10h » at 19 h
  // would land in the past again, the defect of 2026-10-25.
  if (!day || day === dayKeyOf(new Date())) return c;
  return { ...c, defaults: [{ cartridgeId: AGENDA_CARTRIDGE_ID, action: 'add', args: { day } }] };
}

function routeOf(text: string, result: VoiceResult, assistantName?: string): DriveCandidate | null {
  const first = byRoute(text, result, assistantName);
  if (first || (result.kind !== 'ask' && result.kind !== 'hermes')) return first;
  // Said the way an open app's card says it: to that app first, given back when it cannot take it.
  const said = result.kind === 'hermes' ? result.text : text;
  const app = declaredBy(said);
  if (app === undefined) return null;
  return { text: said, ...(app ? { appId: app } : {}), fromAsk: true };
}

function byRoute(text: string, result: VoiceResult, assistantName?: string): DriveCandidate | null {
  // A builtin window opened with nothing left to do returns null in its own
  // rung; every later rung wants another kind, so the chain still ends there.
  return heldRoute(text, result, assistantName)
    ?? builtinAskRoute(text, result, assistantName)
    ?? listOrWindowRoute(text, result, assistantName)
    ?? spokenRoute(text, result, assistantName);
}

/** What the orb holds, read every time and in this order: a question it asked, a write to correct, its attachment, a held app. */
function heldRoute(text: string, result: VoiceResult, assistantName?: string): DriveCandidate | null {
  // A question the planner just asked comes before an app's hold: it is the most recent thing the orb said.
  const asked = pendingDetail();
  if (asked && (result.kind === 'ask' || result.kind === 'hermes')) {
    const answer = result.kind === 'hermes' ? result.text : text;
    return { text: asked.text, ...(asked.appId ? { appId: asked.appId } : {}), fromAsk: true, answers: [...asked.answers, { ask: asked.ask, answer }] };
  }
  // A correction of the appointment written just before (« non, je t'ai dit pour vendredi »): the most recent thing the orb DID (see correctionOf).
  if (result.kind === 'ask' || result.kind === 'hermes') {
    const fix = correctionOf(result.kind === 'hermes' ? result.text : text, recentWrites(), assistantName);
    if (fix) return fix;
  }
  // Attached to an app (called from inside it): that app first, the way a hold does; main gives back what it cannot take.
  const attached = orbAttachment();
  if (attached && (result.kind === 'ask' || result.kind === 'hermes')) {
    const said = result.kind === 'hermes' ? result.text : text;
    // An ORDER only, by the same test her free route uses: a sentence of
    // conversation sent to the planner cost 28 s and ended in « je n'ai pas
    // réussi » (journal, 2026-10-21). Conversation stays hers.
    if (looksLikeAppOrder(said)) return { text: said, appId: attached.appId, fromAsk: true };
  }
  const holder = heldApp();
  // Held: a sentence the router took for a question or for the assistant goes to that app first; main gives it back when the app cannot take it.
  if (holder && (result.kind === 'ask' || result.kind === 'hermes')) {
    return { text: result.kind === 'hermes' ? result.text : text, appId: holder, fromAsk: true };
  }
  return null;
}

/** A question or a sentence for the assistant that a builtin app takes: the budget first, then the windows, then questions about them. */
function builtinAskRoute(text: string, result: VoiceResult, assistantName?: string): DriveCandidate | null {
  // The To-do, the Agenda and Notes (see builtinRoute).
  if (result.kind === 'ask' || result.kind === 'hermes') {
    // The words after the name when the router found it there; the name is
    // also taken off inside the routes, for a name said after a greeting the
    // router's trigger does not know (« Bonjour Irina, … »).
    const said = result.kind === 'hermes' ? result.text : (extractHermesRequest(text, assistantName) ?? text);
    // MnemoBudget first: « mets un plafond de 500 € sur les courses » names the To-do's « courses » (see budgetRoute).
    const budget = budgetRoute(said);
    if (budget) return budget;
    const builtin = builtinRoute(said, assistantName);
    if (builtin) return builtin;
    // The To-do asked a QUESTION about the person's own tasks (see todoQuestionRoute).
    const todoAsk = todoQuestionRoute(said, assistantName);
    if (todoAsk) return todoAsk;
    // The IDE Timeline: a question about the person's agents (see ideTimelineRoute).
    const timeline = ideTimelineRoute(said, assistantName);
    if (timeline) return timeline;
  }
  return null;
}

/** A task for a list, or a builtin window opened with something left to do in it. */
function listOrWindowRoute(text: string, result: VoiceResult, assistantName?: string): DriveCandidate | null {
  if (result.kind === 'task' && LIST_TARGET.test(foldedWords(text).join(' '))) {
    // Given back to the task path (the default list) when the To-do cannot take it.
    return { text, appId: BUILTIN_APP_IDS.todo, fromAsk: true };
  }
  if (result.kind === 'action' && !result.appId && (result.id === 'todo' || result.id === 'agenda' || result.id === 'notes')) {
    // « ouvre ma note sur Lyon »: the window's name taken out, something is left to do in it.
    const said = extractHermesRequest(text, assistantName) ?? text;
    // A gesture verb alone is no target (« ouvre mes notes et range-les » stays the instant open);
    // nor are a greeting or the name before the verb (« Bonjour Irina, s'il te plaît, ouvre mon agenda »).
    const beyond = wordsBeyondOpening(stripLead(foldedWords(said).join(' '), assistantName), result.spoken).filter((w) => !WINDOW_NOUNS.has(w) && !LINK_WORDS.has(w) && !GESTURE_START.test(w));
    return beyond.length > 0 ? { text: said, appId: BUILTIN_APP_IDS[result.id], fromAsk: true } : null;
  }
  return null;
}

/** An app gesture given to the assistant, an app opened with more said, a polite order. */
function spokenRoute(text: string, result: VoiceResult, assistantName?: string): DriveCandidate | null {
  if (result.kind === 'hermes') {
    // Only an app gesture: a web search, a picture or a mail stays with the local agent.
    return classifyAssistantAction(result.text) === 'app' ? { text: result.text } : null;
  }
  if (result.kind === 'action' && result.appId) {
    const said = extractHermesRequest(text, assistantName) ?? text;
    return wordsBeyondOpening(said, result.spoken, result.appId).length > 0 ? { text: said, appId: result.appId } : null;
  }
  if (result.kind === 'ask') {
    // Asked politely, a gesture verb first, never talking TO her (« tourne-toi »);
    // « créez-moi une image… » starts like a gesture and is not an app gesture
    // (journal, 2026-10-13). Main gives back (NOT_DRIVABLE, NO_STEPS) what no
    // app on screen can do: then it is answered as before.
    return looksLikeAppOrder(text) ? { text, fromAsk: true } : null;
  }
  return null;
}
