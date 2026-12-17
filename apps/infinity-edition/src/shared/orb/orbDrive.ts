// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbDrive — the orb drives the apps itself (doc 149 §19).
 *
 * 2026-10-13: the local agent only added time here. A
 * sentence that asks an app for more than opening (« ouvre Atlas et fais
 * tourner le cœur ») took 21 s through the local agent: five model turns to
 * find its tool, read the catalog twice, act, and write a receipt. Here it is
 * ONE call to a fast model holding the named app's declared actions, then the
 * steps run through the door the agents use (runCartridgeAction: arguments
 * checked against the installed manifest, a closed app opened, NOT_READY
 * waited).
 *
 * 🚨 A step that SPENDS credits is refused: a misheard sentence must never buy
 *    a picture. Spend actions are not even shown to the model.
 * 🎭 The planner sees the apps the sentence NAMES, else the apps open on
 *    screen, the To-do / Agenda / Notes when the sentence is about them, and
 *    the board (driveScope). Nothing named, nothing open, nothing
 *    about the board: NOT_DRIVABLE before any model call, the orb keeps its
 *    old route and nothing was spent.
 * ⏱ The whole drive has a budget (DRIVE_TOTAL_MS): each step gets what is
 *    left, and past it the drive stops with TIMEOUT (rule 9) — an app step
 *    alone may wait two minutes on the agents' door.
 * A gesture that worked is replayed without a model (orbRecipes).
 * ❓ A gesture the request leaves a required detail out of is NEEDS_DETAIL,
 *    never NO_STEPS: the orb asks the planner's question, and the answer
 *    comes back with the request (DriveRequest.answers, at most
 *    MAX_DETAIL_ROUNDS). Such a run reads and keeps no recipe.
 *
 * Pure apart from its deps (list, plan, run, warm, the recipe book).
 *
 * @module shared/orb/orbDrive
 */
import type { AgentAction, AgentParam } from '../plugins/cartridgeAgentActions';
import { appsSignature, recipeKey } from './orbRecipes';
import { fold, words } from './orbText';
import { BOARD_CARTRIDGE_ID } from '../plugins/boardAgentActions';
import { DOMAIN_WORDS } from '../plugins/builtinAppsAgentActions';
import { capabilityApps, type CapabilitySearch, type CapabilityVocabulary } from './orbCapabilities';

/** The apps' declarations, as the door lists them (listCartridgeActions). */
export interface DriveApp {
  cartridgeId: string;
  name: string;
  open: boolean;
  actions?: AgentAction[];
  guide?: string;
  error?: string;
  /** Its search words, from its manifest (orbCapabilities): how a closed app is found by what it does. */
  vocabulary?: CapabilityVocabulary;
}

export interface DriveRequest {
  text: string;
  /** The person's language, for the line said back. */
  lang?: string;
  /** The app the orb's router already recognised (« ouvre Atlas … »). */
  appId?: string;
  /**
   * The questions the planner asked for a missing detail (NEEDS_DETAIL) and
   * what the person answered, oldest first. `text` stays the request they
   * answer: the scope is read on it (« le vase bleu » alone names no app).
   */
  answers?: DetailAnswer[];
  /**
   * The sentence CORRECTS the gesture done just before (doc 168 §12.7: « Non,
   * je t'ai dit pour vendredi » ten seconds after an appointment was written).
   * The orb sends the gesture as it ran and what it wrote; the planner is told
   * to plan the one step that makes what was written match the sentence, and
   * the code refuses any step outside `by`.
   */
  corrects?: CorrectedGesture;
  /**
   * Argument values that hold when a planned step leaves them out, taken from
   * the gestures done just before (doc 168 §12.7: the day named one turn
   * earlier is the day of an appointment added with no day). Applied by the
   * CODE after the plan, never by the planner: the planner copies the words
   * said, the context is the app's.
   */
  defaults?: StepDefault[];
}

/** One question the planner asked, and the person's answer to it. */
export interface DetailAnswer { ask: string; answer: string }

/**
 * A gesture done just before, as it ran: the app, the action, its arguments,
 * what the app reported written (`wrote`: the step result's primitives), and
 * the actions that may correct it (`by`: for an appointment, `move` — never
 * another `add`, never a delete).
 */
export interface CorrectedGesture {
  cartridgeId: string;
  action: string;
  args: Record<string, unknown>;
  wrote: Record<string, string | number | boolean>;
  by: string[];
}

/** Values for the arguments a step of this app and action leaves out. */
export interface StepDefault { cartridgeId: string; action: string; args: Record<string, string | number | boolean> }

export interface DriveStepResult {
  cartridgeId: string;
  action: string;
  ok: boolean;
  error?: string;
  detail?: string;
  ms: number;
  /** The arguments the step ran with (after the defaults), so the orb can retain the gesture (doc 168 §12.7). */
  args?: Record<string, unknown>;
  /**
   * What the app reported for a step that ran: the primitives of its result
   * (an appointment's `title` and `start`), `say` and `voice` left out. Absent
   * on a refused step, and when the app reported nothing.
   */
  out?: Record<string, string | number | boolean>;
}

export type DriveError = 'NOT_DRIVABLE' | 'NO_STEPS' | 'NEEDS_DETAIL' | 'PLAN_FAILED' | 'BAD_PLAN' | 'SPEND_REFUSED' | 'STEP_REFUSED' | 'TIMEOUT';

export interface DriveAnswer {
  ok: boolean;
  error?: DriveError;
  detail?: string;
  /** What the model wrote to say back, in the person's language. */
  say?: string;
  /** The apps the request was matched to. */
  apps: string[];
  steps: DriveStepResult[];
  planMs: number;
  runMs: number;
  /** The steps came from a remembered recipe: no model call. */
  replayed?: boolean;
  /** A step was refused and a second planner call, told why, planned the rest. */
  repaired?: boolean;
  /**
   * A line the APP wrote for the person, said instead of the planner's: a step's
   * result `say`, or the words of a TO_PERSON refusal. Never kept in a recipe
   * (it is this run's state: the question asked, the verdict).
   */
  spoken?: string;
  /** The app asked to hear the next sentences (`voice: "hold"`) or let them go (`"release"`). */
  voice?: { cartridgeId: string; hold: boolean };
  /**
   * NEEDS_DETAIL: the planner's question for what the request lacks, in the
   * person's language. The orb says it, and the next sentence comes back with
   * the request (DriveRequest.answers).
   */
  ask?: string;
  /** Apps that joined the scope because their declarations hold the request (orbCapabilities), not because they were named or open. */
  found?: string[];
  /**
   * The wider search, when no app could take the sentence (NOT_DRIVABLE), or
   * the found apps planned nothing (NO_STEPS): what was searched, and what the
   * orb can name but not drive.
   */
  searched?: CapabilitySearch;
}

export interface DriveStep { cartridgeId: string; action: string; args: Record<string, unknown> }

export interface DriveDeps {
  list: () => { success: true; cartridges: DriveApp[] } | { success: false; error: string };
  /** One model call: the system prompt holds the apps, the prompt the request. */
  plan: (system: string, prompt: string) => Promise<string>;
  /** Runs one step with at most `msLeft` of the drive's budget. */
  run: (step: DriveStep, msLeft: number) => Promise<{ ok: true; result: unknown } | { ok: false; error: string; detail?: string }>;
  /** Starts opening a closed app (the run waits for it before its first step). */
  warm?: (cartridgeId: string) => Promise<unknown>;
  /** The recipe book (orbRecipes): what worked before for the same words. */
  recall?: (key: string) => { steps: DriveStep[]; say: string } | null;
  remember?: (key: string, steps: DriveStep[], say: string) => void;
  forget?: (key: string) => void;
  /**
   * The wider search (orbCapabilities.searchElsewhere over the cached sources):
   * `apps` is how many installed apps were searched. Absent = not searched,
   * and the answer carries no `searched`.
   */
  elsewhere?: (text: string, apps: number) => CapabilitySearch | Promise<CapabilitySearch>;
  now?: () => number;
}

/** The longest line an app may have the orb say. */
export const SPOKEN_MAX = 400;
/**
 * A refusal meant for the person, never for the repair call: « that is not one
 * of the choices: A, B, C or D ». 🚨 The repair planner reads a refusal and
 * picks from its list: on a review question that is the model answering in
 * the person's place.
 */
const TO_PERSON = /^TO_PERSON\b:?\s*/;

/** At most this many steps from one sentence. */
export const MAX_DRIVE_STEPS = 8;
/** The whole drive, from the sentence to its last step: past it, TIMEOUT. */
export const DRIVE_TOTAL_MS = 40_000;
/** A step is not started with less than this left. */
export const MIN_STEP_MS = 1_000;
/** A refused step gets a second planner call only with this much of the drive left (a plan, then its steps). */
export const REPAIR_MIN_MS = 12_000;

/**
 * At most this many questions for one request. With this many answers the
 * planner is no longer offered to ask: it plans, or says it cannot.
 */
export const MAX_DETAIL_ROUNDS = 3;
/** The longest question the planner may have the orb ask, and the longest answer sent back. */
export const DETAIL_TEXT_MAX = 300;

/** Built-ins are never named by a sentence: the orb driving itself is a loop, and « Mnemosyne » names the assistant. */
const NEVER_NAMED = /^@mnemosyne\//;

/**
 * What the window sent on `orb:drive`, kept to the fields the drive reads and
 * bounded; null when there is no text. A field the window may send and this
 * does not copy never reaches the planner.
 */
export function readDriveRequest(raw: unknown): DriveRequest | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = typeof r.text === 'string' ? r.text.trim().slice(0, 500) : '';
  if (!text) return null;
  const answers = readAnswers(r.answers);
  const corrects = readCorrected(r.corrects);
  const defaults = readDefaults(r.defaults);
  return {
    text,
    ...(typeof r.lang === 'string' && r.lang ? { lang: r.lang.slice(0, 8) } : {}),
    ...(typeof r.appId === 'string' && r.appId ? { appId: r.appId.slice(0, 200) } : {}),
    ...(answers.length ? { answers } : {}),
    ...(corrects ? { corrects } : {}),
    ...(defaults.length ? { defaults } : {}),
  };
}

/** At most this many arguments copied from the window for one gesture, each text cut to this length. */
export const GESTURE_ARGS_MAX = 12;
export const GESTURE_TEXT_MAX = 200;
/** At most this many defaults for one request. */
export const DEFAULTS_MAX = 4;

/** The primitives of a record (text cut to GESTURE_TEXT_MAX), at most GESTURE_ARGS_MAX of them; other values dropped. */
function primitives(raw: unknown, except: ReadonlySet<string> = new Set()): Record<string, string | number | boolean> {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(o)) {
    if (Object.keys(out).length >= GESTURE_ARGS_MAX) break;
    if (except.has(k) || !k) continue;
    if (typeof v === 'string') { if (v.trim()) out[k.slice(0, 60)] = v.slice(0, GESTURE_TEXT_MAX); }
    else if ((typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean') out[k.slice(0, 60)] = v;
  }
  return out;
}

/** The gesture a correction names, bounded; null when it names no app, no action, or no action that may correct it. */
export function readCorrected(raw: unknown): CorrectedGesture | null {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const cartridgeId = typeof o.cartridgeId === 'string' ? o.cartridgeId.trim().slice(0, 200) : '';
  const action = typeof o.action === 'string' ? o.action.trim().slice(0, 80) : '';
  const by = Array.isArray(o.by) ? o.by.filter((b): b is string => typeof b === 'string' && !!b.trim()).map((b) => b.trim().slice(0, 80)).slice(0, 8) : [];
  if (!cartridgeId || !action || !by.length) return null;
  return { cartridgeId, action, args: primitives(o.args), wrote: primitives(o.wrote), by };
}

/** The defaults sent with a request, bounded: an app, an action and at least one value each, at most DEFAULTS_MAX. */
export function readDefaults(raw: unknown): StepDefault[] {
  if (!Array.isArray(raw)) return [];
  const out: StepDefault[] = [];
  for (const item of raw) {
    const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const cartridgeId = typeof o.cartridgeId === 'string' ? o.cartridgeId.trim().slice(0, 200) : '';
    const action = typeof o.action === 'string' ? o.action.trim().slice(0, 80) : '';
    const args = primitives(o.args);
    if (cartridgeId && action && Object.keys(args).length) out.push({ cartridgeId, action, args });
  }
  return out.slice(0, DEFAULTS_MAX);
}

/** What a step's result reports, for the orb to retain: its primitives, the spoken line and the hold left out. */
const NOT_REPORTED = new Set(['say', 'voice']);
export function stepOut(result: unknown): Record<string, string | number | boolean> | undefined {
  const out = primitives(result, NOT_REPORTED);
  return Object.keys(out).length ? out : undefined;
}

/**
 * The steps with the defaults filled in: an argument the plan left out (absent
 * or empty text) takes the value sent for that app and action; one the plan
 * holds is never replaced. Returns what was filled, for the journal.
 */
export function applyDefaults(steps: DriveStep[], defaults: readonly StepDefault[] | undefined): string[] {
  const filled: string[] = [];
  if (!defaults?.length) return filled;
  for (const step of steps) {
    for (const d of defaults) {
      if (d.cartridgeId !== step.cartridgeId || d.action !== step.action) continue;
      for (const [k, v] of Object.entries(d.args)) {
        const cur = step.args[k];
        if (cur === undefined || cur === null || (typeof cur === 'string' && !cur.trim())) {
          // A new record, never a write into the old one: a replayed recipe's args ARE the recipe book's.
          step.args = { ...step.args, [k]: v };
          filled.push(`${step.action}.${k}=${String(v)}`);
        }
      }
    }
  }
  return filled;
}

/**
 * A correction may only run the actions the gesture declares correct it, on
 * the app that did it: a second `add` would write a second appointment next
 * to the wrong one, and a delete is never a voice gesture (doc 168 §12.1).
 */
export function checkCorrection(steps: readonly DriveStep[], corrects: CorrectedGesture): { ok: true } | { ok: false; error: DriveError; detail: string } {
  for (const [i, s] of steps.entries()) {
    if (s.cartridgeId !== corrects.cartridgeId) return { ok: false, error: 'BAD_PLAN', detail: `step ${i + 1}: a correction of ${corrects.cartridgeId} › ${corrects.action} may not drive ${s.cartridgeId}` };
    if (!corrects.by.includes(s.action)) return { ok: false, error: 'BAD_PLAN', detail: `step ${i + 1}: a correction of ${corrects.action} may only ${corrects.by.join(' / ')}, not ${s.action}` };
  }
  return { ok: true };
}

/** The question-and-answer pairs of a request: both sides non-empty text, at most MAX_DETAIL_ROUNDS. */
export function readAnswers(raw: unknown): DetailAnswer[] {
  if (!Array.isArray(raw)) return [];
  const out: DetailAnswer[] = [];
  for (const item of raw) {
    const o = (item && typeof item === 'object' ? item : {}) as { ask?: unknown; answer?: unknown };
    const ask = typeof o.ask === 'string' ? o.ask.trim().slice(0, DETAIL_TEXT_MAX) : '';
    const answer = typeof o.answer === 'string' ? o.answer.trim().slice(0, DETAIL_TEXT_MAX) : '';
    if (ask && answer) out.push({ ask, answer });
  }
  return out.slice(0, MAX_DETAIL_ROUNDS);
}

/** The short names an app is called by: « Atlas » for MnemoAtlas, « vitrine » for Vitrine Studio. */
export function appNames(app: Pick<DriveApp, 'cartridgeId' | 'name'>): string[] {
  const names = new Set<string>();
  const display = fold(app.name).trim();
  names.add(display);
  names.add(display.replace(/^mnemo\s*/, ''));
  const tail = fold(app.cartridgeId.slice(app.cartridgeId.lastIndexOf('/') + 1));
  names.add(tail.replace(/^mnemo-/, '').replace(/-/g, ' '));
  // A two-word name is also called by its first word when that word is not generic.
  const first = words(display.replace(/^mnemo\s*/, ''))[0];
  if (first && first.length >= 4 && !GENERIC.has(first)) names.add(first);
  return [...names].filter((n) => n.length >= 3);
}
const GENERIC = new Set(['studio', 'memory', 'explorer', 'console', 'board', 'cloud', 'watch', 'tools']);

/** The apps a sentence names (or the one the router recognised), among those that declare actions. */
export function namedApps(text: string, apps: readonly DriveApp[], appId?: string): DriveApp[] {
  const usable = apps.filter((a) => !a.error && (a.actions ?? []).length > 0);
  if (appId) {
    // The router's own id, never a sentence naming « Mnemosyne »: a built-in it
    // resolved (« ouvre ma note sur Lyon » → Notes) is taken (2026-10-13).
    const hit = usable.find((a) => a.cartridgeId === appId && (!NEVER_NAMED.test(a.cartridgeId) || a.cartridgeId in DOMAIN_WORDS));
    if (hit) return [hit];
  }
  const drivable = usable.filter((a) => !NEVER_NAMED.test(a.cartridgeId));
  const said = ` ${words(text).join(' ')} `;
  return drivable.filter((a) => appNames(a).some((n) => said.includes(` ${words(n).join(' ')} `)));
}

/** Words that are about the board itself (« range mon bureau », a clock, a shortcut). */
const BOARD_WORDS = /\b(?:bureaux?|fenetres?|ecran|horloge|raccourcis?|desktops?|windows?|screen|clock|shortcuts?|escritorios?|ventanas?|pantalla|reloj)\b/;
/**
 * Closing a window brings the board in next to a named app (a named app opens on
 * its own): « ferme Atlas et ouvre la vitrine » named two apps and no window
 * word, so the board's closeWindow was never shown (NO_STEPS, 2026-10-13).
 */
const WINDOW_VERBS = /\b(?:ferme|fermez|close|cierra)\b/;

/**
 * The apps the planner is shown. Named apps first; when the sentence names
 * none, the apps OPEN on screen (« fais tourner le cœur » with Atlas open) —
 * at most three. The board joins when the sentence is about it or names no
 * app. Then the apps FOUND by what they declare they do (orbCapabilities),
 * closed ones included: « mets de la musique relaxante » names no app and
 * MnemoPlayer declares « joue ma musique » (field 2026-10-16). Nothing named,
 * nothing open, not about the board, nothing found: no scope at all, and the
 * orb keeps its old route before any model call.
 */
export function driveScope(req: Pick<DriveRequest, 'text' | 'appId'>, apps: readonly DriveApp[]): { apps: DriveApp[]; named: boolean; found?: string[] } {
  const named = namedApps(req.text, apps, req.appId);
  const board = apps.find((a) => a.cartridgeId === BOARD_CARTRIDGE_ID && !a.error && (a.actions ?? []).length > 0);
  const said = ` ${words(req.text).join(' ')} `;
  const aboutBoard = BOARD_WORDS.test(said);
  const windowed = WINDOW_VERBS.test(said);
  if (named.length) return { apps: board && (aboutBoard || windowed) ? [...named, board] : named, named: true };
  const open = apps.filter((a) => a.open && !a.error && (a.actions ?? []).length > 0 && !NEVER_NAMED.test(a.cartridgeId)).slice(0, 3);
  // The To-do, the Agenda and Notes join on the words of their domain, window open or not.
  const domain = domainApps(said, apps);
  // A sentence about the board or a built-in's domain already has its app; a found one would only crowd the planner.
  const found = aboutBoard || domain.length ? [] : capabilityApps(req.text, apps).found.filter((a) => !open.includes(a));
  if (!open.length && !aboutBoard && !domain.length && !found.length) return { apps: [], named: false };
  return {
    apps: [...open, ...domain, ...found, ...(board ? [board] : [])],
    named: false,
    ...(found.length ? { found: found.map((a) => a.cartridgeId) } : {}),
  };
}

/** The built-ins whose domain the sentence (folded words, padded with spaces) is about. */
export function domainApps(said: string, apps: readonly DriveApp[]): DriveApp[] {
  return apps.filter((a) => !a.error && (a.actions ?? []).length > 0 && DOMAIN_WORDS[a.cartridgeId]?.test(said));
}

function paramLine(name: string, p: AgentParam, required: boolean): string {
  const kind = p.type === 'string' && p.enum ? `one of ${p.enum.join('|')}`
    : p.type === 'number' ? `number${p.minimum !== undefined || p.maximum !== undefined ? ` ${p.minimum ?? ''}..${p.maximum ?? ''}` : ''}`
    : p.type === 'boolean' ? 'true|false'
    : p.type === 'string' ? 'text'
    : p.type === 'object' ? 'object'
    : `list of at most ${p.maxItems}`;
  return `${name} (${kind}${required ? ', required' : ''}): ${p.description}`;
}

/** One app as the planner reads it: its guide, then each action it may use. `found`: it is here by the words of the request. */
export function appBlock(app: DriveApp, found = false): string {
  const usable = (app.actions ?? []).filter((a) => a.effect !== 'spend');
  const lines = [`App "${app.name}" — id ${app.cartridgeId}${found ? ' — found by the words of the request' : ''}`];
  if (app.guide) lines.push(`How to drive it: ${app.guide.replace(/\s*\n\s*/g, ' ')}`);
  for (const a of usable) {
    const args = Object.entries(a.params).map(([n, p]) => paramLine(n, p, a.required.includes(n)));
    // The details carry what a summary cannot (Atlas' system ids: without them the planner invented « cardiovascular »).
    lines.push(`- ${a.id}: ${a.summary}${a.details ? ` ${a.details}` : ''}${args.length ? ` Args: ${args.join('; ')}` : ''}`);
  }
  return lines.join('\n');
}

/**
 * The planner's instructions and the apps it may use; the request goes in the
 * prompt. `canAsk`: it may answer with a question for a missing detail (off
 * for a repair, and once MAX_DETAIL_ROUNDS were answered). `followUp`: the
 * prompt carries its earlier questions and the person's answers.
 * `correction`: the request corrects the gesture done just before, given in
 * the prompt (doc 168 §12.7); the planner plans the step that makes what was
 * written match the sentence, with that gesture's correcting actions only.
 */
export function driveSystemPrompt(apps: readonly DriveApp[], lang = 'en', named = true, mode: { canAsk?: boolean; followUp?: boolean; found?: readonly string[]; correction?: CorrectedGesture | null } = {}): string {
  const { canAsk = true, followUp = false, found = [], correction = null } = mode;
  return [
    'You turn one spoken request into steps for the apps of Mnemosyne OS. Reply with JSON only, no prose, no code fence:',
    '{"steps":[{"app":"<app id>","action":"<action id>","args":{}}],"say":"<what was done, said back to the person>"}',
    'Rules:',
    `- Use only the apps and actions below, with their exact ids and argument names. At most ${MAX_DRIVE_STEPS} steps, in the order they must run.`,
    '- A closed app opens by itself on its first step: never add a step only to open it.',
    '- Follow each app\'s "How to drive it".',
    `- "say" is in the person's language (${lang}), at most 10 words, and tells what will be on screen.`,
    '- When these actions cannot do the request, or it is a question or a conversation rather than a gesture on these apps, reply {"steps":[],"say":"<why, in a few words>"}.',
    ...(canAsk ? [
      // 🚨 Never guessed: an invented piece is a scene of something nobody named (2026-10-15, « crée une nouvelle scène dans Jardin »).
      `- When the request IS a gesture on these apps but an argument marked required is not in it, never guess its value. If another action does the request without it, use that one. Otherwise reply {"steps":[],"ask":"<one short question for what is missing>"}, in the person's language (${lang}), at most 12 words, asking for everything missing at once. Never ask about a question or a conversation.`,
    ] : []),
    ...(followUp ? [
      '- After the request come the questions you asked and the person\'s answers: plan the request with those answers. When the last answer is not about your question (another request, a question, a conversation), reply {"steps":[],"say":"<why, in a few words>"}.',
    ] : []),
    ...(correction ? [
      // 🚨 A correction is read against the gesture, never as a fresh request: « non, je t'ai dit pour vendredi »
      // alone names nothing. The code refuses any step outside `by` (checkCorrection); this tells the planner first.
      `- The request CORRECTS the gesture done just before, given after it: the action, its arguments and what the app wrote. Plan the one step that makes what was written match what the person says now, with ${correction.by.map((b) => `"${b}"`).join(' or ')} only, naming what was written by its title. Keep what the person does not correct (a new day keeps the time, a new time keeps the day). Never "${correction.action}" again, never delete. When the request is not a correction of that gesture, reply {"steps":[],"say":"<why, in a few words>"}.`,
    ] : []),
    ...(named ? [] : found.length
      // 🚨 A found app is a guess from words: the planner is told so, and an app it cannot use is answered with empty steps.
      ? ['- The person named no app: the apps below are the ones open on screen, the board, and the apps marked "found by the words of the request". Use a found app only if its actions really do the request, and name it in "say".']
      : ['- The person named no app: the apps below are the ones open on screen, and the board.']),
    '',
    ...apps.map((a) => appBlock(a, found.includes(a.cartridgeId))),
  ].join('\n');
}

/**
 * The planner's prompt: the request, then each question it asked for a missing
 * detail and the answer, then the gesture the request corrects (as it ran, and
 * what the app wrote), when it corrects one.
 */
export function requestPrompt(text: string, answers: readonly DetailAnswer[] = [], corrects: CorrectedGesture | null = null): string {
  return [
    `Request: ${text}`,
    ...answers.flatMap((a) => [`You asked: ${a.ask}`, `The person answered: ${a.answer}`]),
    ...(corrects ? [`The gesture done just before: app ${corrects.cartridgeId}, action ${corrects.action} ${JSON.stringify(corrects.args)} → the app wrote ${JSON.stringify(corrects.wrote)}`] : []),
  ].join('\n');
}

/**
 * Checks steps against the apps' declarations: the app by id or by name, an
 * action it declares, never a spend. Used on a fresh plan AND on a remembered
 * recipe (an update may have removed an action since).
 */
export function checkSteps(raw: readonly unknown[], apps: readonly DriveApp[]): { ok: true; steps: DriveStep[] } | { ok: false; error: DriveError; detail: string } {
  if (raw.length > MAX_DRIVE_STEPS) return { ok: false, error: 'BAD_PLAN', detail: `${raw.length} steps, at most ${MAX_DRIVE_STEPS}` };
  const steps: DriveStep[] = [];
  for (const [i, s] of raw.entries()) {
    const step = (s && typeof s === 'object' ? s : {}) as { app?: unknown; cartridgeId?: unknown; action?: unknown; args?: unknown };
    const want = typeof step.app === 'string' ? step.app : typeof step.cartridgeId === 'string' ? step.cartridgeId : '';
    const app = apps.find((a) => a.cartridgeId === want) ?? apps.find((a) => fold(a.name) === fold(want));
    if (!app) return { ok: false, error: 'BAD_PLAN', detail: `step ${i + 1}: unknown app "${want}"` };
    const action = (app.actions ?? []).find((a) => a.id === step.action);
    if (!action) return { ok: false, error: 'BAD_PLAN', detail: `step ${i + 1}: ${app.name} has no action "${String(step.action)}"` };
    // 🚨 Never from a sentence: the model was not shown them, and is not believed if it names one.
    if (action.effect === 'spend') return { ok: false, error: 'SPEND_REFUSED', detail: `step ${i + 1}: ${app.name} › ${action.id} spends credits` };
    const args = step.args && typeof step.args === 'object' && !Array.isArray(step.args) ? step.args as Record<string, unknown> : {};
    steps.push({ cartridgeId: app.cartridgeId, action: action.id, args });
  }
  return { ok: true, steps };
}

/**
 * Reads the planner's answer: the steps it may run, or why it may not. An
 * empty plan may carry `ask`, the question for a missing detail; next to
 * steps it is dropped (the steps run).
 */
export function parsePlan(raw: string, apps: readonly DriveApp[]): { ok: true; steps: DriveStep[]; say: string; ask?: string } | { ok: false; error: DriveError; detail: string } {
  const text = String(raw ?? '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, error: 'BAD_PLAN', detail: `no JSON in the answer: ${text.slice(0, 120)}` };
  let obj: unknown;
  try {
    obj = JSON.parse(text.slice(start, end + 1));
  } catch (err) {
    return { ok: false, error: 'BAD_PLAN', detail: `unreadable JSON: ${err instanceof Error ? err.message : String(err)}` };
  }
  const o = (obj && typeof obj === 'object' ? obj : {}) as { steps?: unknown; say?: unknown; ask?: unknown };
  const say = typeof o.say === 'string' ? o.say.trim().slice(0, 200) : '';
  const ask = typeof o.ask === 'string' ? o.ask.trim().slice(0, DETAIL_TEXT_MAX) : '';
  if (!Array.isArray(o.steps)) return { ok: false, error: 'BAD_PLAN', detail: 'no steps list' };
  const checked = checkSteps(o.steps, apps);
  if (!checked.ok) return checked;
  return { ok: true, steps: checked.steps, say, ...(ask && !checked.steps.length ? { ask } : {}) };
}

/**
 * Plans the request with one model call — or replays the recipe that worked
 * for the same words — then runs the steps in order, stopping at the first
 * refusal. A closed app starts opening WHILE the planner thinks.
 */
export async function driveOrb(req: DriveRequest, deps: DriveDeps): Promise<DriveAnswer> {
  const now = deps.now ?? Date.now;
  const base = { apps: [] as string[], steps: [] as DriveStepResult[], planMs: 0, runMs: 0 };
  const listed = deps.list();
  if (!listed.success) return { ...base, ok: false, error: 'NOT_DRIVABLE', detail: listed.error };
  const scope = driveScope(req, listed.cartridges);
  const apps = scope.apps;
  // The wider search (orbCapabilities): what was searched is said, never a bare « I can't ».
  const searchedApps = listed.cartridges.filter((a) => !a.error && (a.actions ?? []).length > 0 && !NEVER_NAMED.test(a.cartridgeId)).length;
  const elsewhere = async (): Promise<{ searched?: CapabilitySearch }> => {
    if (!deps.elsewhere) return {};
    try {
      return { searched: await deps.elsewhere(req.text, searchedApps) };
    } catch (err) {
      // Not searched is said as « not searched »: the answer carries no `searched`, the orb keeps its old route.
      console.warn('[ORB-DRIVE] the wider search failed:', err instanceof Error ? err.message : String(err));
      return {};
    }
  };
  if (!apps.length) {
    return { ...base, ok: false, error: 'NOT_DRIVABLE', detail: 'the sentence names no app that declares actions, none is open, it is not about the board, and no app declares what it asks', ...(await elsewhere()) };
  }
  const found = scope.found ?? [];
  const answer: DriveAnswer = { ...base, ok: false, apps: apps.map((a) => a.cartridgeId), ...(found.length ? { found } : {}) };
  const key = recipeKey(req.text, answer.apps, appsSignature(apps));
  const started = now();
  const answers = (req.answers ?? []).slice(0, MAX_DETAIL_ROUNDS);
  const canAsk = answers.length < MAX_DETAIL_ROUNDS;
  const followUp = answers.length > 0;
  const correction = req.corrects ?? null;
  // 🚨 A correction and its answers are this run's state: « non, je t'ai dit pour vendredi »
  // remembered as a recipe would move whatever was written the NEXT time it is said.
  const oneOff = followUp || correction !== null;

  // The app loads while the planner thinks (Atlas: about a second of its 3D body).
  // 🚨 Never a FOUND app: it is a guess from words, and a window opened for a plan
  // that ends empty is the movement nobody asked for (doc 59 §6.10). Its first step opens it.
  const warming = startWarming(deps, apps, found);

  const run: DriveRun = { req, deps, now, apps, named: scope.named, found, answer, key, started, answers, canAsk, followUp, correction, oneOff, elsewhere };
  const planned = await planOrReplay(run);
  if (!planned.ok) return planned.answer;
  const steps = planned.steps;
  // The context the orb sent (the day named one turn earlier) fills what the plan — or the recipe — left out.
  const filled = applyDefaults(steps, req.defaults);
  if (filled.length) answer.detail = `defaults applied: ${filled.join(', ')}`;
  // 🚨 A run that took a default keeps no recipe: the steps that ran carry the
  // day of THAT turn, and the key is the bare sentence's — « rajoute un
  // rendez-vous pour 10h » would replay next week with a date already passed.
  let contextApplied = filled.length > 0;

  // Never a second open racing the first: the run starts once the app is asked.
  await Promise.all(warming);
  const t1 = now();
  const done: DriveStep[] = [];
  const runAll = async (list: DriveStep[]): Promise<RunAllResult> => {
    for (const step of list) {
      const left = DRIVE_TOTAL_MS - (now() - started);
      if (left < MIN_STEP_MS) return { ok: false, error: 'TIMEOUT', step, detail: `the drive's ${DRIVE_TOTAL_MS / 1000} s were spent before ${step.action}` };
      const s0 = now();
      const r = await deps.run(step, left);
      const result: DriveStepResult = { cartridgeId: step.cartridgeId, action: step.action, ok: r.ok, ms: now() - s0, args: { ...step.args } };
      if (!r.ok) { result.error = r.error; if (r.detail) result.detail = r.detail; }
      answer.steps.push(result);
      if (!r.ok) {
        const told = TO_PERSON.test(r.detail ?? '') ? (r.detail ?? '').replace(TO_PERSON, '').trim() : '';
        if (told) answer.spoken = told.slice(0, SPOKEN_MAX);
        return { ok: false, error: 'STEP_REFUSED', step, detail: `${step.action}: ${r.error}${r.detail ? ` (${r.detail})` : ''}`, ...(told ? { toPerson: true } : {}) };
      }
      const out = r.result && typeof r.result === 'object' ? r.result as { say?: unknown; voice?: unknown } : null;
      if (out && typeof out.say === 'string' && out.say.trim()) answer.spoken = out.say.trim().slice(0, SPOKEN_MAX);
      if (out && (out.voice === 'hold' || out.voice === 'release')) answer.voice = { cartridgeId: step.cartridgeId, hold: out.voice === 'hold' };
      // What the app wrote travels back to the orb, which retains the gesture for a correction (doc 168 §12.7).
      const reported = stepOut(r.result);
      if (reported) result.out = reported;
      done.push(step);
    }
    return { ok: true };
  };

  let ran = await runAll(steps);
  if (!ran.ok && ran.error === 'STEP_REFUSED' && !ran.toPerson) {
    const repair = await repairRefusal(run, ran, done, runAll);
    if (repair.ran) ran = repair.ran;
    if (repair.contextApplied) contextApplied = true;
  }
  answer.runMs = now() - t1;
  if (!ran.ok) return { ...answer, error: ran.error, detail: ran.detail };
  if (!oneOff && !contextApplied) deps.remember?.(key, done, answer.say ?? '');
  return { ...answer, ok: true };
}

/** Starts opening every closed app of the scope but the found ones; a failure is said, never thrown. */
function startWarming(deps: DriveDeps, apps: DriveApp[], found: string[]): Array<Promise<unknown>> {
  return deps.warm
    ? apps.filter((a) => !a.open && !found.includes(a.cartridgeId)).map((a) => deps.warm!(a.cartridgeId).catch((err: unknown) => {
      console.warn(`[ORB-DRIVE] could not start opening ${a.cartridgeId}:`, err instanceof Error ? err.message : String(err));
    }))
    : [];
}

/** How a run of steps ended: all done, or stopped at one (out of time, or refused). */
type RunAllResult = { ok: true } | { ok: false; error: 'TIMEOUT' | 'STEP_REFUSED'; step: DriveStep; detail: string; toPerson?: boolean };

/** One drive's state, shared by its planning and its repair. */
interface DriveRun {
  req: DriveRequest;
  deps: DriveDeps;
  now: () => number;
  apps: DriveApp[];
  named: boolean;
  found: string[];
  answer: DriveAnswer;
  key: string;
  started: number;
  answers: DetailAnswer[];
  canAsk: boolean;
  followUp: boolean;
  correction: CorrectedGesture | null;
  oneOff: boolean;
  elsewhere: () => Promise<{ searched?: CapabilitySearch }>;
}

/** The steps to run: the remembered recipe when it still fits the apps, else one planner call; or the answer that ends the drive. */
async function planOrReplay(run: DriveRun): Promise<{ ok: true; steps: DriveStep[] } | { ok: false; answer: DriveAnswer }> {
  const { req, deps, now, apps, answer, key, answers, canAsk, followUp, found, correction } = run;
  // 🚨 Answers are this run's state, and the key is the bare sentence's: kept,
  // « crée une scène dans Jardin » would replay « le vase bleu » with no question.
  const known = run.oneOff ? null : deps.recall?.(key) ?? null;
  const replay = known ? checkSteps(known.steps, apps) : null;
  if (known && replay?.ok) {
    const steps = replay.steps;
    answer.say = known.say;
    answer.replayed = true;
    return { ok: true, steps };
  }
  if (known) deps.forget?.(key); // its steps no longer match the apps' declarations
  const t0 = now();
  let raw: string;
  try {
    raw = await deps.plan(driveSystemPrompt(apps, req.lang, run.named, { canAsk, followUp, found, correction }), requestPrompt(req.text, answers, correction));
  } catch (err) {
    return { ok: false, answer: { ...answer, planMs: now() - t0, error: 'PLAN_FAILED', detail: err instanceof Error ? err.message : String(err) } };
  }
  answer.planMs = now() - t0;
  const plan = parsePlan(raw, apps);
  if (!plan.ok) return { ok: false, answer: { ...answer, error: plan.error, detail: plan.detail } };
  answer.say = plan.say;
  // A gesture missing a detail is never « the apps cannot do it »: given back to the chat, it was answered « dis Irina… ».
  if (!plan.steps.length && plan.ask && canAsk) return { ok: false, answer: { ...answer, error: 'NEEDS_DETAIL', ask: plan.ask, detail: `asked «${plan.ask}»` } };
  // The found apps could not do it after all: what else was searched goes with the answer.
  if (!plan.steps.length) return { ok: false, answer: { ...answer, error: 'NO_STEPS', detail: 'the apps cannot do this request', ...(found.length ? await run.elsewhere() : {}) } };
  // A correction runs the correcting actions only, on the app that did the gesture (never a second add, never a delete).
  if (correction) {
    const allowed = checkCorrection(plan.steps, correction);
    if (!allowed.ok) return { ok: false, answer: { ...answer, error: allowed.error, detail: allowed.detail } };
  }
  return { ok: true, steps: plan.steps };
}

/**
 * A refused step: the recipe that led to it is forgotten, and when time is
 * left, one more planner call, told what the app answered, plans the rest.
 * `ran` is set when the repair ran; `contextApplied` when it took a default.
 */
async function repairRefusal(
  run: DriveRun,
  refused: Extract<RunAllResult, { ok: false }>,
  done: DriveStep[],
  runAll: (list: DriveStep[]) => Promise<RunAllResult>,
): Promise<{ ran?: RunAllResult; contextApplied: boolean }> {
  const { req, deps, now, apps, answer, key, answers, followUp, found, correction } = run;
  let ran: RunAllResult | undefined;
  let contextApplied = false;
  if (answer.replayed) deps.forget?.(key); // a recipe the app refuses is not kept
  // One more planner call, told what the app answered: the refusal holds what
  // the plan lacked (field 2026-10-13: « affiche les poumons » → focus
  // « lung », refused as AMBIGUOUS with left lung, right lung and the lobes).
  if (DRIVE_TOTAL_MS - (now() - run.started) >= REPAIR_MIN_MS) {
    const t2 = now();
    let raw: string | null = null;
    try {
      // No question here: steps may already have run, and a fresh plan from the answer would run them again.
      raw = await deps.plan(driveSystemPrompt(apps, req.lang, run.named, { canAsk: false, followUp, found, correction }), repairPrompt(req.text, done, refused.step, refused.detail, answers, correction));
    } catch (err) {
      console.warn('[ORB-DRIVE] the repair plan failed:', err instanceof Error ? err.message : String(err));
    }
    answer.planMs += now() - t2;
    const fix = raw === null ? null : parsePlan(raw, apps);
    // A repaired correction is held to the same actions as the first plan.
    const fixAllowed = fix?.ok && correction ? checkCorrection(fix.steps, correction) : { ok: true as const };
    if (fix?.ok && fix.steps.length && fixAllowed.ok) {
      answer.repaired = true;
      if (fix.say) answer.say = fix.say;
      if (applyDefaults(fix.steps, req.defaults).length) contextApplied = true;
      ran = await runAll(fix.steps);
    } else if (fix?.ok && !fixAllowed.ok) {
      console.warn(`[ORB-DRIVE] the repair plan was refused: ${fixAllowed.detail}`);
    }
  }
  return { ran, contextApplied };
}

/** The second planner prompt: the request (and the answers it got, the gesture it corrects), what already ran, and the app's refusal. */
export function repairPrompt(text: string, done: readonly DriveStep[], refused: DriveStep, detail: string, answers: readonly DetailAnswer[] = [], corrects: CorrectedGesture | null = null): string {
  const fmt = (s: DriveStep) => `${s.action} ${JSON.stringify(s.args)}`;
  return [
    requestPrompt(text, answers, corrects),
    done.length ? `Already done, do not repeat: ${done.map(fmt).join('; ')}` : 'Nothing has run yet.',
    `The app refused ${fmt(refused)}: ${detail.slice(0, 600)}`,
    'Plan what is left. Use what the refusal offers: one of the names it lists that fits the request, or another action that shows the same thing. Empty steps if nothing can.',
  ].join('\n');
}
