// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * harnessPrefsMirror — sends the Harness settings to main (doc 207 §12.2).
 *
 * The settings live here (localStorage, read at every turn). Main needs them
 * to answer an agent (`harness.state`, the report) and to confirm an agent's
 * change (`harness.set`). This window mirrors them when it mounts and every
 * time a choice changes: from the page, the orb's own page, or another window
 * (`storage`). One brick, two halves: `orbPrefs` holds the orb's manual,
 * `harnessPrefs` the rest.
 *
 * @module lib/harnessPrefsMirror
 */
import { useEffect } from 'react';
import {
  CHAT_MANUAL_MODES, COMMANDS_MODES, HARNESS_PREFS_EVENT, readChatManualMode, readCommandsMode, readPathsOff,
  writeChatManualMode, writeCommandsMode, writePathOn, type ChatManualMode, type CommandsMode,
} from './harnessPrefs';
import { ORB_MANUAL_MODES, ORB_PREFS_EVENT, readOrbManualMode, writeOrbManualMode, type OrbManualMode } from '../components/shell/voice/orbPrefs';

/** The settings as this window reads them now. */
export function currentHarnessPrefs() {
  return {
    chatManual: readChatManualMode(),
    orbManual: readOrbManualMode(),
    chatCommands: readCommandsMode('chat'),
    orbCommands: readCommandsMode('orb'),
    pathsOff: readPathsOff(),
  };
}

/** Sends them. A failure is said in the console: main then answers « not read yet », never a guess. */
export function mirrorHarnessPrefsNow(): void {
  const send = window.mnemo?.harness?.mirrorPrefs;
  if (!send) return;
  send(currentHarnessPrefs())
    .then((res) => { if (!res?.success) console.warn('[harness] settings not mirrored to main:', res?.error); })
    .catch((err: unknown) => console.warn('[harness] settings not mirrored to main:', err));
}

/** An agent's change, as main pushes it (`harness:applyPrefs`). */
interface HarnessChangeIn {
  chatManual?: string; orbManual?: string; chatCommands?: string; orbCommands?: string;
  paths?: Record<string, boolean>;
}

/**
 * Applies an agent's change through the page's own functions, so every open
 * page and window hears it as if the person had clicked. A value outside the
 * closed lists is ignored here: main already refused it, this is the last guard.
 * The mirror then tells main what was applied (each write dispatches its event).
 */
export function applyAgentHarnessChange(change: HarnessChangeIn): void {
  const ok = <T extends string>(v: string | undefined, allowed: readonly T[]): v is T => typeof v === 'string' && (allowed as readonly string[]).includes(v);
  if (ok<ChatManualMode>(change.chatManual, CHAT_MANUAL_MODES)) writeChatManualMode(change.chatManual);
  if (ok<OrbManualMode>(change.orbManual, ORB_MANUAL_MODES)) writeOrbManualMode(change.orbManual);
  if (ok<CommandsMode>(change.chatCommands, COMMANDS_MODES)) writeCommandsMode('chat', change.chatCommands);
  if (ok<CommandsMode>(change.orbCommands, COMMANDS_MODES)) writeCommandsMode('orb', change.orbCommands);
  for (const [guide, on] of Object.entries(change.paths ?? {})) {
    if (typeof on === 'boolean') writePathOn(guide, on);
  }
}

/** The localStorage keys the mirror reads: another window's change to any other key does not wake it. */
const MIRRORED_KEYS: ReadonlySet<string> = new Set(['mnemo:chat_manual_mode', 'mnemo:orb_manual_mode', 'mnemo:chat_commands_mode', 'mnemo:orb_commands_mode', 'mnemo:harness_paths_off']);

/**
 * Mirrors at mount and on every change of a Harness setting, in this window or
 * another, and applies an agent's change. Held by ONE kind of window (App):
 * the board and the pinned orb; `enabled: false` for a cartridge's own window.
 */
export function useHarnessPrefsMirror(enabled = true): void {
  useEffect(() => (enabled ? startHarnessPrefsBridge() : undefined), [enabled]);
}

/**
 * Starts the bridge in this window: mirrors now, then on every change, and
 * applies an agent's change. Returns the stop. App starts it after the first
 * paint through a dynamic import, so the boot graph does not carry it.
 */
export function startHarnessPrefsBridge(): () => void {
  mirrorHarnessPrefsNow();
  const on = () => mirrorHarnessPrefsNow();
  const onStorage = (e: StorageEvent) => { if (e.key === null || MIRRORED_KEYS.has(e.key)) mirrorHarnessPrefsNow(); };
  window.addEventListener(HARNESS_PREFS_EVENT, on);
  window.addEventListener(ORB_PREFS_EVENT, on);
  window.addEventListener('storage', onStorage);
  // [DOC-207 §12.2] An agent's change (harness.set) arrives here and is applied like a click.
  const offApply = window.mnemo?.harness?.onApplyPrefs?.((change) => applyAgentHarnessChange(change)) ?? (() => {});
  return () => {
    offApply();
    window.removeEventListener(HARNESS_PREFS_EVENT, on);
    window.removeEventListener(ORB_PREFS_EVENT, on);
    window.removeEventListener('storage', onStorage);
  };
}
