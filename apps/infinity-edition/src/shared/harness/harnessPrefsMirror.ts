// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * harnessPrefsMirror.ts — main's copy of what Settings › Harness set (doc 207 §12.2).
 *
 * The choices live in the renderer (localStorage, read at every turn there).
 * Main needs them to answer an agent (`harness.state`, the report) and to know
 * a change asked by an agent was applied (`harness.set`). The renderer mirrors
 * its resolved choices here, the brick of `retrieval-prefs` (doc 87 §10.6).
 *
 * Memory only: the renderer sends them again at every mount. Before the first
 * send, there is NOTHING here, and that is said (« not read yet »), never
 * replaced by the defaults: absent is not a default.
 *
 * @module shared/harness/harnessPrefsMirror
 */

/** The manual's modes, as Settings › Harness offers them (the renderer's lists are these). */
export const MANUAL_MODES = ['always', 'asked', 'off'] as const;
/** The commands block's modes. */
export const COMMANDS_MODES = ['auto', 'full', 'short', 'off'] as const;
export type ManualMode = typeof MANUAL_MODES[number];
export type CommandsMode = typeof COMMANDS_MODES[number];

/** What the person set, as the renderer resolved it. */
export interface HarnessPrefs {
  chatManual: ManualMode;
  orbManual: ManualMode;
  chatCommands: CommandsMode;
  orbCommands: CommandsMode;
  /** Guided paths switched off, by id. */
  pathsOff: string[];
}

/** The mirror, dated. */
export interface MirroredPrefs extends HarnessPrefs { at: string }

let mirrored: MirroredPrefs | null = null;
const listeners = new Set<(p: MirroredPrefs) => void>();

/** A path id (userPaths' GUIDE_ID): letters, digits, `.`, `_`, `-`. */
export const PATH_ID = /^[A-Za-z0-9._-]{1,80}$/;
/** More switched-off paths than this is not a mirror, it is noise. */
const MAX_PATHS_OFF = 200;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | null =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;

/**
 * The prefs a message carries, or null when any field is unreadable. Whole or
 * nothing: a half-read mirror would show a default as if the person chose it.
 */
export function parseHarnessPrefs(raw: unknown): HarnessPrefs | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const chatManual = oneOf(r.chatManual, MANUAL_MODES);
  const orbManual = oneOf(r.orbManual, MANUAL_MODES);
  const chatCommands = oneOf(r.chatCommands, COMMANDS_MODES);
  const orbCommands = oneOf(r.orbCommands, COMMANDS_MODES);
  if (!chatManual || !orbManual || !chatCommands || !orbCommands || !Array.isArray(r.pathsOff)) return null;
  // Whole or nothing here too: an id dropped in silence would read as a path switched ON.
  if (r.pathsOff.length > MAX_PATHS_OFF || !r.pathsOff.every((g): g is string => typeof g === 'string' && PATH_ID.test(g))) return null;
  return { chatManual, orbManual, chatCommands, orbCommands, pathsOff: [...new Set(r.pathsOff as string[])].sort() };
}

/** Takes the renderer's mirror. False (and nothing kept) when it does not parse. */
export function mirrorHarnessPrefs(raw: unknown, now: Date = new Date()): boolean {
  const prefs = parseHarnessPrefs(raw);
  if (!prefs) return false;
  mirrored = { ...prefs, at: now.toISOString() };
  for (const l of listeners) l(mirrored);
  return true;
}

/** The last mirror, or null before the first. */
export function mirroredHarnessPrefs(): MirroredPrefs | null {
  return mirrored;
}

/** Called with each new mirror; returns the unsubscribe. */
export function onHarnessPrefsMirrored(listener: (p: MirroredPrefs) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Test seam. */
export function resetHarnessPrefsMirror(): void {
  mirrored = null;
  listeners.clear();
}
