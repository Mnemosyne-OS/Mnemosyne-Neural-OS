// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * customCommands — the phrases the person TAUGHT, each mapped to one action
 * from the closed catalogue (open a window, act on the front window, a system
 * command). Field, Tony, 2026-09-18: « une interface de calibrage… en gros ça
 * serait éduquer Mnemosyne OS ».
 *
 * It is a dictionary the human writes, not a model that learns: exact phrase
 * → one action, read by the command routers BEFORE their own vocabulary, so a
 * taught phrase wins over everything, including the 7-word gate — the person
 * chose those words on purpose.
 *
 * 🚨 Only the human writes it, from Settings › Voice. No cartridge, no agent,
 * no model has a door here, and no entry ever carries anything to EXECUTE:
 * the action is an id from a list the app already owns (the 1.4.5 lesson —
 * a phrase that launched a script would be that hole through another door).
 *
 * Stored like the keybindings (localStorage, one changed event), and
 * 🎭 re-normalised at every READ: a hand-edited file cannot park an unknown
 * op or an empty phrase behind a friendly label.
 *
 * @module lib/customCommands
 */
import { useEffect, useState } from 'react';

/**
 * `routine` is never STORED here (a stored row with it is refused below): a
 * routine owns its phrase in lib/routines, which projects it into the list the
 * routers read (`useTaughtCommands`), so the two never disagree on a phrase.
 */
export type CustomCommandOp = 'open' | 'close' | 'fullscreen' | 'restore' | 'system' | 'launch' | 'routine';

export interface CustomCommand {
  /** As the person typed it. */
  phrase: string;
  op: CustomCommandOp;
  /**
   * `open`: a widget id or `cartridge:<appId>`. `system`: a `cmd.*` id.
   * `launch`: the id of an entry of the OS launcher shelf (main re-checks it
   * against the shelf at launch time — a stored path is never a trusted path).
   * Window ops: null = the front window (the only target the editor offers).
   */
  target: string | null;
  /** Said or written back when it runs. */
  label: string;
}

export const CUSTOM_COMMANDS_KEY = 'mnemo:custom-commands';
export const CUSTOM_COMMANDS_CHANGED_EVENT = 'mnemo:custom-commands-changed';

const OPS: ReadonlySet<string> = new Set(['open', 'close', 'fullscreen', 'restore', 'system', 'launch']);

/**
 * The comparison form of a phrase: lower-case, accents folded, punctuation
 * gone, one space between words. The same folding the routers apply to what
 * was heard or typed, so « Ouvre Discord ! » and "ouvre discord" are one
 * phrase. Idempotent.
 */
export function foldPhrase(s: string): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** One stored row → a command, or null when the row cannot be trusted. */
function normalizeRow(raw: unknown): CustomCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const phrase = typeof r.phrase === 'string' ? r.phrase.trim() : '';
  const op = typeof r.op === 'string' && OPS.has(r.op) ? (r.op as CustomCommandOp) : null;
  if (!phrase || !foldPhrase(phrase) || !op) return null;
  const target = typeof r.target === 'string' && r.target.trim() ? r.target.trim() : null;
  // An open or a system command with nothing to open or run is not a command.
  if ((op === 'open' || op === 'system' || op === 'launch') && !target) return null;
  if (op === 'system' && !(target ?? '').startsWith('cmd.')) return null;
  const label = typeof r.label === 'string' && r.label.trim() ? r.label.trim() : (target ?? phrase);
  return { phrase, op, target, label };
}

export function readCustomCommands(): CustomCommand[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(localStorage.getItem(CUSTOM_COMMANDS_KEY) || '[]');
  } catch (err) {
    console.warn('[customCommands] stored commands unreadable, starting empty:', err);
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: CustomCommand[] = [];
  const seen = new Set<string>();
  for (const row of parsed) {
    const cmd = normalizeRow(row);
    if (!cmd) continue;
    // One action per phrase: the LAST written wins, as the editor replaces.
    const key = foldPhrase(cmd.phrase);
    if (seen.has(key)) {
      const i = out.findIndex(c => foldPhrase(c.phrase) === key);
      if (i >= 0) out[i] = cmd;
      continue;
    }
    seen.add(key);
    out.push(cmd);
  }
  return out;
}

/** Persists and notifies. A failed write is SAID (rule 7): the person would
 *  otherwise teach a phrase that forgets itself at the next boot. */
export function writeCustomCommands(commands: readonly CustomCommand[]): boolean {
  try {
    localStorage.setItem(CUSTOM_COMMANDS_KEY, JSON.stringify(commands));
    window.dispatchEvent(new CustomEvent(CUSTOM_COMMANDS_CHANGED_EVENT));
    return true;
  } catch (err) {
    console.error('[customCommands] could not save the commands:', err);
    return false;
  }
}

/**
 * The taught command whose phrase IS this text (both folded), or null.
 * `text` is what the router has already normalised and stripped of courtesy;
 * folding it again is harmless, and it is what makes a phrase taught with
 * punctuation match a transcript without it.
 */
export function matchCustomCommand(
  text: string,
  commands: readonly CustomCommand[],
  /** Applied to BOTH sides before folding. The routers pass their courtesy
   *  strip here: they strip it from what was heard, so a stored phrase that
   *  keeps its « merci » could never match (verifier pass, 2026-09-25). */
  prepare: (s: string) => string = s => s,
): CustomCommand | null {
  const key = foldPhrase(prepare(text));
  if (!key) return null;
  for (const cmd of commands) {
    if (foldPhrase(prepare(cmd.phrase)) === key) return cmd;
  }
  return null;
}

/** The taught commands, live: re-read on every change the editor writes. */
export function useCustomCommands(): CustomCommand[] {
  const [commands, setCommands] = useState<CustomCommand[]>(() => readCustomCommands());
  useEffect(() => {
    const onChange = () => setCommands(readCustomCommands());
    window.addEventListener(CUSTOM_COMMANDS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(CUSTOM_COMMANDS_CHANGED_EVENT, onChange);
  }, []);
  return commands;
}
