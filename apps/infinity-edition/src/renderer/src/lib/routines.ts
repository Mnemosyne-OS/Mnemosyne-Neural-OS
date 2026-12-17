// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * routines — a phrase the person taught whose target is a CLOSED list of
 * steps (doc 154 lot 5): « mode travail » switches to the Work desktop, opens
 * the Agenda and Notes, launches Discord, plays a playlist.
 *
 * It is the taught-command dictionary of doc 121 with a list instead of one
 * action, and it is matched by the SAME matcher (`matchCustomCommand`, exact,
 * never a substring, courtesy folded on both sides): `useTaughtCommands`
 * projects every ENABLED routine as a command `{ op: 'routine', target: id }`
 * next to the stored commands, so a routine is read before the 7-word gate,
 * after « Irina, … », and its phrase reaches `[COMMANDS]` like any other.
 *
 * 🚨 Only the human writes it, from Settings › Commandes. No model composes a
 * routine, no cartridge or agent has a door here. Since doc 154 §5.2 an agent
 * or an IDE may PROPOSE one as a file of `~/.mnemosyne/routines`: the person
 * adopts it (off, no phrase), names its phrase and switches it on. No file
 * switches itself on, and the routine runs its adopted copy, never the file. Every step names an id the
 * app owns (a desktop, a window of the catalogue, a DECLARED board, a program
 * of the OS shelf that main re-checks at launch, MnemoPlayer's declared
 * `playPlaylist`); nothing typed here reaches an executor.
 *
 * Stored like the commands (localStorage, one changed event), and 🎭
 * re-normalised at every READ: a routine with ONE unreadable step is left out
 * WHOLE, never run with a hole in it (the rule of a declared board, doc 143).
 *
 * @module lib/routines
 */
import { useEffect, useMemo, useState } from 'react';
import {
  foldPhrase, useCustomCommands, type CustomCommand,
} from './customCommands';
import {
  PLAYLIST_NAME_MAX, ROUTINE_ACTION_APP_MAX, ROUTINE_ACTION_ARGS_MAX, ROUTINE_ACTION_NAME_MAX,
} from '../../../shared/plugins/routinePlaylist';

/** One step, from a closed list. Every target is an id the app owns. */
export type RoutineStep =
  /** Go to a desktop. `id` first, the name when that id is gone (re-created desktop). */
  | { kind: 'desktop'; id: string; name: string }
  /** Open a window: a built-in widget id, or `cartridge:<appId>`. */
  | { kind: 'open'; target: string; label: string }
  /** Open a board a cartridge DECLARES in its manifest (doc 143 §2). */
  | { kind: 'board'; pluginId: string; boardId: string; label: string }
  /** Launch a program of the OS shelf (doc 121): main re-checks the id at every launch. */
  | { kind: 'program'; appId: string; label: string }
  /** MnemoPlayer's declared `playPlaylist`, the playlist as the person names it. */
  | { kind: 'playlist'; name: string }
  /** Close a window of the desktop on screen, or every window of it (`all`). */
  | { kind: 'close'; target: string | 'all'; label: string };

export type RoutineStepKind = RoutineStep['kind'];
export const ROUTINE_STEP_KINDS: readonly RoutineStepKind[] = ['desktop', 'open', 'board', 'program', 'playlist', 'close'];

/**
 * An app action, from an ADOPTED routine file only (doc 154 §5.2): any action
 * the installed app declares, run by `daily.runAction`, never a spend.
 * 🚨 Kept OUT of RoutineStep and ROUTINE_STEP_KINDS on purpose: those are
 *    shared with the scenarios (doc 164), which travel between strangers in
 *    packs. A stranger's scenario must never run an app action.
 */
export interface RoutineActionStep {
  kind: 'action';
  cartridgeId: string;
  action: string;
  args: Record<string, unknown>;
  label: string;
}

/** A step of a routine: one of the closed list, or an app action from an adopted file. */
export type AnyRoutineStep = RoutineStep | RoutineActionStep;

/**
 * Where an adopted routine came from (doc 154 §5.2): the file's name in
 * `~/.mnemosyne/routines` and the hash of what it ran at adoption. The
 * routine runs its own copy; the hash only tells Settings the file changed.
 */
export interface RoutineSource {
  file: string;
  hash: string;
  /**
   * The hash of the version whose app actions the person confirmed ON SCREEN
   * (doc 154 §5.2). Absent, or another hash, = the next run asks first: an
   * app action can be irreversible (publish a site, close a deal) and a
   * misheard phrase must not do it unasked, the rule doc 121 §7 sets for
   * programs. Taking a new version drops it.
   */
  confirmed?: string;
}

export interface Routine {
  id: string;
  /** What the person calls it; said back when it runs. */
  name: string;
  /** The taught phrase, as typed. Empty = the routine runs only from Settings. */
  phrase: string;
  /** A disabled routine is never matched (the examples ship disabled). */
  enabled: boolean;
  steps: AnyRoutineStep[];
  /** Set for a routine adopted from a file; absent for one made by hand. */
  source?: RoutineSource;
  /**
   * The program ids the person confirmed for this routine (doc 121 §7: a
   * misheard sentence that lands on a taught phrase must not launch a program
   * unasked the first time). A step adding a program not in this list asks again.
   */
  confirmedPrograms: string[];
}

export const ROUTINES_KEY = 'mnemo:routines';
export const ROUTINES_CHANGED_EVENT = 'mnemo:routines-changed';
/** Set once the example routines were offered, so deleting them never brings them back. */
export const ROUTINES_SEEDED_KEY = 'mnemo:routines-seeded';
export const MAX_ROUTINES = 30;
export const MAX_STEPS = 12;
// MnemoPlayer's playlist name ceiling: one source, shared with main's door (pinned to its manifest by a test).
export { PLAYLIST_NAME_MAX } from '../../../shared/plugins/routinePlaylist';
const MAX_LABEL = 80;
const MAX_NAME = 60;

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** One stored step, or null when it cannot be trusted. */
export function normalizeStep(raw: unknown): RoutineStep | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case 'desktop': {
      const id = str(r.id, 80);
      const name = str(r.name, MAX_NAME);
      return id || name ? { kind: 'desktop', id, name } : null;
    }
    case 'open': {
      const target = str(r.target, 200);
      return target ? { kind: 'open', target, label: str(r.label, MAX_LABEL) || target } : null;
    }
    case 'board': {
      const pluginId = str(r.pluginId, 200);
      const boardId = str(r.boardId, 32);
      if (!pluginId || !/^[a-z0-9-]{1,32}$/i.test(boardId)) return null;
      return { kind: 'board', pluginId, boardId, label: str(r.label, MAX_LABEL) || boardId };
    }
    case 'program': {
      const appId = str(r.appId, 1000);
      return appId ? { kind: 'program', appId, label: str(r.label, MAX_LABEL) || appId } : null;
    }
    case 'playlist': {
      const name = str(r.name, PLAYLIST_NAME_MAX);
      return name ? { kind: 'playlist', name } : null;
    }
    case 'close': {
      const target = str(r.target, 200);
      return target ? { kind: 'close', target, label: str(r.label, MAX_LABEL) || target } : null;
    }
    default:
      return null;
  }
}

/** A short name for an app id: `@mnemosyne-plugins/mnemo-atlas` → `atlas`. */
export function shortAppName(cartridgeId: string): string {
  return cartridgeId.slice(cartridgeId.lastIndexOf('/') + 1).replace(/^mnemo-/, '') || cartridgeId;
}

/**
 * One app action step, or null when it cannot be trusted. Never truncated: an
 * app id or an action cut short would name another one. The bounds are main's
 * (`daily:runAction` refuses past them too).
 */
export function normalizeActionStep(raw: unknown): RoutineActionStep | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.kind !== 'action') return null;
  const cartridgeId = typeof r.cartridgeId === 'string' ? r.cartridgeId.trim() : '';
  const action = typeof r.action === 'string' ? r.action.trim() : '';
  if (!cartridgeId || cartridgeId.length > ROUTINE_ACTION_APP_MAX || !action || action.length > ROUTINE_ACTION_NAME_MAX) return null;
  const args = r.args === undefined || r.args === null ? {} : r.args;
  if (typeof args !== 'object' || Array.isArray(args)) return null;
  let size: number;
  try {
    size = JSON.stringify(args).length;
  } catch (err) {
    console.warn('[routines] an action step has arguments that are not JSON:', err);
    return null;
  }
  if (size > ROUTINE_ACTION_ARGS_MAX) return null;
  return { kind: 'action', cartridgeId, action, args: args as Record<string, unknown>, label: str(r.label, MAX_LABEL) || `${shortAppName(cartridgeId)} › ${action}` };
}

/** The source of an adopted routine, or undefined when absent or unreadable. */
function normalizeSource(raw: unknown): RoutineSource | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const file = typeof r.file === 'string' ? r.file.trim() : '';
  const hash = typeof r.hash === 'string' ? r.hash.trim() : '';
  if (!file || file.length > 200 || !/^[0-9a-f]{8,64}$/.test(hash)) return undefined;
  const confirmed = typeof r.confirmed === 'string' && /^[0-9a-f]{8,64}$/.test(r.confirmed) ? r.confirmed : undefined;
  return { file, hash, ...(confirmed ? { confirmed } : {}) };
}

/** One stored routine, or null when it cannot be trusted (any unreadable step drops it whole). */
export function normalizeRoutine(raw: unknown): Routine | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id, 80);
  const name = str(r.name, MAX_NAME);
  if (!id || !name || !Array.isArray(r.steps) || r.steps.length > MAX_STEPS) return null;
  const source = normalizeSource(r.source);
  const steps: AnyRoutineStep[] = [];
  for (const s of r.steps) {
    // 🚨 An app action comes from an ADOPTED file only: a routine without a source carrying one is set aside whole.
    const step = s && typeof s === 'object' && (s as { kind?: unknown }).kind === 'action'
      ? (source ? normalizeActionStep(s) : null)
      : normalizeStep(s);
    if (!step) return null;
    steps.push(step);
  }
  const confirmed = Array.isArray(r.confirmedPrograms)
    ? r.confirmedPrograms.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, MAX_STEPS)
    : [];
  return {
    id, name,
    phrase: str(r.phrase, 200),
    // Only an explicit `true` runs: a garbled flag must not switch a routine on.
    enabled: r.enabled === true,
    steps,
    confirmedPrograms: confirmed,
    ...(source ? { source } : {}),
  };
}

/** A routine file as main reads it (`daily.routineFiles`), reduced to what adoption needs. */
export interface ProposedRoutine {
  file: string;
  title: string;
  steps: Array<{ cartridgeId: string; action: string; args: Record<string, unknown> }>;
  hash: string;
}

/** The action steps of a routine file, normalised; null when one cannot be trusted. */
export function fileSteps(p: ProposedRoutine): RoutineActionStep[] | null {
  if (p.steps.length === 0 || p.steps.length > MAX_STEPS) return null;
  const out: RoutineActionStep[] = [];
  for (const s of p.steps) {
    const step = normalizeActionStep({ kind: 'action', ...s });
    if (!step) return null;
    out.push(step);
  }
  return out;
}

/**
 * The routine a file becomes when the person adopts it (doc 154 §5.2):
 * 🚨 OFF and without a phrase. The person gives the phrase and switches it
 * on, as for a routine made by hand; no file switches itself on.
 */
export function adoptFile(p: ProposedRoutine, id: string): Routine | null {
  const steps = fileSteps(p);
  const name = p.title.trim().slice(0, MAX_NAME);
  if (!steps || !name) return null;
  return { id, name, phrase: '', enabled: false, steps, confirmedPrograms: [], source: { file: p.file, hash: p.hash } };
}

/**
 * Takes the file's new version into an adopted routine: its steps and its
 * hash. The name, the phrase and the switch stay the person's.
 */
export function takeNewVersion(r: Routine, p: ProposedRoutine): Routine | null {
  const steps = fileSteps(p);
  if (!steps) return null;
  return { ...r, steps, source: { file: p.file, hash: p.hash } };
}

/**
 * Where an adopted routine stands against its file: the same, changed since
 * the adoption (a new version to take), unreadable now (an IDE broke it: the
 * routine keeps its copy), or gone. A routine made by hand has no file (`null`).
 */
export function fileState(r: Routine, files: ReadonlyArray<{ file: string; ok: boolean; hash?: string }>): 'same' | 'changed' | 'broken' | 'gone' | null {
  const source = r.source;
  if (!source) return null;
  const f = files.find((x) => x.file === source.file);
  if (!f) return 'gone';
  if (!f.ok) return 'broken';
  return f.hash === source.hash ? 'same' : 'changed';
}

/** The stored routines, re-normalised. A routine left out is SAID in the console. */
export function readRoutines(): Routine[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(localStorage.getItem(ROUTINES_KEY) || '[]');
  } catch (err) {
    console.warn('[routines] stored routines unreadable, starting empty:', err);
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: Routine[] = [];
  for (const raw of parsed.slice(0, MAX_ROUTINES)) {
    const r = normalizeRoutine(raw);
    if (!r) { console.warn('[routines] a stored routine was left out: one of its steps is unreadable'); continue; }
    if (out.some((o) => o.id === r.id)) continue;
    out.push(r);
  }
  return out;
}

/** Persists and notifies. A failed write is SAID (rule 7) and reported back. */
export function writeRoutines(routines: readonly Routine[]): boolean {
  try {
    localStorage.setItem(ROUTINES_KEY, JSON.stringify(routines.slice(0, MAX_ROUTINES)));
    window.dispatchEvent(new CustomEvent(ROUTINES_CHANGED_EVENT));
    return true;
  } catch (err) {
    console.error('[routines] could not save the routines:', err);
    return false;
  }
}

/** The routines, live: re-read on every change. */
export function useRoutines(): Routine[] {
  const [routines, setRoutines] = useState<Routine[]>(() => readRoutines());
  useEffect(() => {
    const onChange = () => setRoutines(readRoutines());
    window.addEventListener(ROUTINES_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(ROUTINES_CHANGED_EVENT, onChange);
  }, []);
  return routines;
}

/**
 * The routines as taught commands: ENABLED ones with a phrase only. A disabled
 * routine (the examples ship disabled) is never matched.
 */
export function routinesAsCommands(routines: readonly Routine[]): CustomCommand[] {
  return routines
    .filter((r) => r.enabled && foldPhrase(r.phrase).length > 0)
    .map((r) => ({ phrase: r.phrase, op: 'routine' as const, target: r.id, label: r.name }));
}

/**
 * Everything the person taught, as the routers read it: the stored commands
 * FIRST (so a phrase in both runs the command — the editors refuse that pair
 * anyway), then the enabled routines.
 */
export function taughtCommands(commands: readonly CustomCommand[], routines: readonly Routine[]): CustomCommand[] {
  return [...commands, ...routinesAsCommands(routines)];
}

/** The routers' list, live. Settings' command editor keeps `useCustomCommands` (it writes that store only). */
export function useTaughtCommands(): CustomCommand[] {
  const commands = useCustomCommands();
  const routines = useRoutines();
  // Stable between renders: the orb and the chat list it in callback deps.
  return useMemo(() => taughtCommands(commands, routines), [commands, routines]);
}

/**
 * Who already uses this phrase, folded: a command, another routine, or nobody.
 * `exceptRoutineId` = the routine being edited (its own phrase is not a clash).
 */
export function phraseOwner(
  phrase: string,
  commands: readonly CustomCommand[],
  routines: readonly Routine[],
  exceptRoutineId?: string,
): { kind: 'command'; label: string } | { kind: 'routine'; name: string } | null {
  const key = foldPhrase(phrase);
  if (!key) return null;
  const cmd = commands.find((c) => foldPhrase(c.phrase) === key);
  if (cmd) return { kind: 'command', label: cmd.label };
  const other = routines.find((r) => r.id !== exceptRoutineId && foldPhrase(r.phrase) === key);
  return other ? { kind: 'routine', name: other.name } : null;
}

/** The program steps whose program this routine has NOT been confirmed for. */
export function programsNeedingConfirm(r: Routine): Array<{ appId: string; label: string }> {
  const out: Array<{ appId: string; label: string }> = [];
  for (const s of r.steps) {
    if (s.kind === 'program' && !r.confirmedPrograms.includes(s.appId) && !out.some((o) => o.appId === s.appId)) {
      out.push({ appId: s.appId, label: s.label });
    }
  }
  return out;
}

/** Records these programs as confirmed for the routine (the ones its box showed). */
export function markProgramsConfirmed(id: string, appIds: readonly string[]): boolean {
  const all = readRoutines();
  const i = all.findIndex((r) => r.id === id);
  const r = all[i];
  if (!r) return false;
  // 🚨 Exactly the programs the box SHOWED, added to those already confirmed:
  // never every program the routine holds now (one may have been added since).
  all[i] = { ...r, confirmedPrograms: [...new Set([...r.confirmedPrograms, ...appIds])] };
  return writeRoutines(all);
}

/**
 * The app actions of a routine whose current version the person has not
 * confirmed on screen yet (doc 154 §5.2), by label. Empty when the routine has
 * no app action, or when this version was confirmed.
 */
export function actionsNeedingConfirm(r: Routine): string[] {
  const actions = r.steps.filter((s): s is RoutineActionStep => s.kind === 'action');
  if (actions.length === 0) return [];
  if (r.source && r.source.confirmed === r.source.hash) return [];
  return actions.map((s) => s.label);
}

/**
 * Records that the person confirmed the app actions of the version with this
 * hash. 🚨 Only when the routine still IS that version: a version taken while
 * the box sat on screen was never shown, and stays unconfirmed.
 */
export function markActionsConfirmed(id: string, hash: string): boolean {
  const all = readRoutines();
  const i = all.findIndex((r) => r.id === id);
  const r = all[i];
  if (!r || !r.source || r.source.hash !== hash) return false;
  all[i] = { ...r, source: { ...r.source, confirmed: hash } };
  return writeRoutines(all);
}

/** A fresh routine id. */
export function newRoutineId(): string {
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * The two examples (Tony, doc 154 lot 5): offered ONCE, DISABLED, on built-in
 * windows only (a « Travail » desktop or a program may not exist here). Nothing
 * runs before the person switches one on.
 */
export function exampleRoutines(t: (key: string) => string): Routine[] {
  return [
    {
      id: 'example-work', name: t('routines.example.workName'), phrase: t('routines.example.workPhrase'),
      enabled: false, confirmedPrograms: [],
      steps: [
        { kind: 'open', target: 'agenda', label: 'Agenda' },
        { kind: 'open', target: 'todo', label: 'To-do' },
        { kind: 'open', target: 'notes', label: 'Notes' },
      ],
    },
    {
      id: 'example-evening', name: t('routines.example.eveningName'), phrase: t('routines.example.eveningPhrase'),
      enabled: false, confirmedPrograms: [],
      steps: [
        { kind: 'close', target: 'all', label: t('routines.closeAll') },
        { kind: 'open', target: 'agenda', label: 'Agenda' },
      ],
    },
  ];
}

/**
 * Adds the examples the first time only. Returns whether anything was written.
 * The mark is written even when the person already has routines: deleting the
 * examples must never bring them back.
 */
export function seedExampleRoutines(t: (key: string) => string): boolean {
  try {
    if (localStorage.getItem(ROUTINES_SEEDED_KEY)) return false;
    localStorage.setItem(ROUTINES_SEEDED_KEY, new Date().toISOString());
  } catch (err) {
    console.warn('[routines] the examples could not be offered:', err);
    return false;
  }
  const current = readRoutines();
  const fresh = exampleRoutines(t).filter((e) => !current.some((r) => r.id === e.id));
  return fresh.length > 0 ? writeRoutines([...current, ...fresh]) : false;
}
