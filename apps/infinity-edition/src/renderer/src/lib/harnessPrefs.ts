// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * harnessPrefs — what the person lets surround the model (doc 207 lot 3):
 * the manual in the chat, and the [COMMANDS] block in the chat and the orb.
 * The orb's own manual choice stays in `orbPrefs` (doc 182 §11.8), which this
 * page reads and writes too: one setting, one place.
 *
 * Kept in localStorage like the orb's choices. Only the renderer reads them
 * (each surface builds its own request), so main needs no mirror. An unreadable
 * store reads as the default, which is the behaviour before this page existed:
 * the manual always, the commands block as the model's size decides.
 *
 * @module lib/harnessPrefs
 */
import { asksTheManual } from '../components/shell/voice/orbPrefs';
import { MANUAL_MODES, COMMANDS_MODES as MAIN_COMMANDS_MODES } from '../../../shared/harness/harnessPrefsMirror';

/** `always`: every turn reads the manual. `asked`: only a question about the app. `off`: never. */
export type ChatManualMode = 'always' | 'asked' | 'off';
/** main's own list (harnessPrefsMirror): the page and the mirror cannot drift apart. */
export const CHAT_MANUAL_MODES: readonly ChatManualMode[] = MANUAL_MODES;

/**
 * `auto`: the full block, or the short one for a small local model (as before).
 * `full`, `short`: that block whatever the model. `off`: no block.
 */
export type CommandsMode = 'auto' | 'full' | 'short' | 'off';
export const COMMANDS_MODES: readonly CommandsMode[] = MAIN_COMMANDS_MODES;
export type CommandsSurface = 'chat' | 'orb';

const CHAT_MANUAL_KEY = 'mnemo:chat_manual_mode';
const PATHS_OFF_KEY = 'mnemo:harness_paths_off';
const COMMANDS_KEY: Record<CommandsSurface, string> = {
  chat: 'mnemo:chat_commands_mode',
  orb: 'mnemo:orb_commands_mode',
};
/** Said to this window when a choice changes; other windows hear a `storage` event. */
export const HARNESS_PREFS_EVENT = 'mnemo:harness-prefs';

function store(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = store()?.getItem(key);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  } catch (err) {
    console.warn(`[harness] the setting ${key} could not be read, the default holds:`, err);
    return fallback;
  }
}

/** Writes a choice; the default is stored as nothing. False when it could not be saved. */
function write(key: string, value: string, fallback: string): boolean {
  try {
    const st = store();
    if (!st) return false;
    if (value === fallback) st.removeItem(key); else st.setItem(key, value);
  } catch (err) {
    console.warn(`[harness] the setting ${key} could not be saved:`, err);
    return false;
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(HARNESS_PREFS_EVENT));
  return true;
}

export function readChatManualMode(): ChatManualMode {
  return read(CHAT_MANUAL_KEY, CHAT_MANUAL_MODES, 'always');
}

export function writeChatManualMode(mode: ChatManualMode): boolean {
  return write(CHAT_MANUAL_KEY, mode, 'always');
}

export function readCommandsMode(surface: CommandsSurface): CommandsMode {
  return read(COMMANDS_KEY[surface], COMMANDS_MODES, 'auto');
}

export function writeCommandsMode(surface: CommandsSurface, mode: CommandsMode): boolean {
  return write(COMMANDS_KEY[surface], mode, 'auto');
}

/**
 * The manual's locale for one chat turn, or undefined to leave it out.
 *
 * @param question - What the person asked this turn
 * @param lang - The UI language, which is the manual read
 */
export function chatManualLocale(question: string, lang: string): string | undefined {
  const mode = readChatManualMode();
  if (mode === 'off') return undefined;
  if (mode === 'asked') return asksTheManual(question, lang) ? lang : undefined;
  return lang;
}

/**
 * The [COMMANDS] block a surface sends.
 *
 * @param mode - The person's choice
 * @param compactModel - The model reads the short prompt (`compactChatModel` / `compactVoice`)
 */
export function resolveCommands(mode: CommandsMode, compactModel: boolean): 'full' | 'short' | 'off' {
  if (mode === 'auto') return compactModel ? 'short' : 'full';
  return mode;
}

/** The guided paths switched off (doc 207 lot 4): their ids. `[]` = every path on, the default. */
export function readPathsOff(): string[] {
  try {
    const raw = store()?.getItem(PATHS_OFF_KEY);
    if (!raw) return [];
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  } catch (err) {
    console.warn('[harness] the paths switched off could not be read, every path is on:', err);
    return [];
  }
}

/** Switches one path on or off. False when it could not be saved. */
export function writePathOn(guide: string, on: boolean): boolean {
  const off = new Set(readPathsOff());
  if (on) off.delete(guide); else off.add(guide);
  return write(PATHS_OFF_KEY, off.size ? JSON.stringify([...off].sort()) : '', '');
}
