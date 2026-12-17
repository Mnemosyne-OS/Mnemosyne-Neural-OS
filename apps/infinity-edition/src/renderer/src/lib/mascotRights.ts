// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mascotRights — which agent moment sends chubi onto the board, and how many (doc 265 §6).
 *
 * Three sources (an agent works, waits for the person, has finished) and three
 * levels: `off` (nobody comes), `single` (one chubi per conversation), `swarm`
 * (a chubi left waiting brings friends, one more every few minutes). Only the
 * waiting moment can swarm: a working or finished agent asks nothing.
 *
 * 🎭 A value it cannot trust is the default, like notificationPrefs: this is
 * localStorage, anything may be in it. The lot-0 levels (`discreet`, `ask`,
 * `interrupt`) are read as their nearest new level, and `off` stays `off`:
 * a person who silenced a source never gets it back from an update.
 *
 * ⚠️ PER MACHINE. The key rides in the layout file (deskPrefs) so a Chromium
 * storage wipe does not reset the person's choices (doc 194).
 *
 * @module lib/mascotRights
 */
import { useSyncExternalStore } from 'react';

/** The agent moments that can send chubi. */
export const MASCOT_SOURCES = ['agent-waiting', 'agent-done', 'agent-working'] as const;
export type MascotSource = (typeof MASCOT_SOURCES)[number];

/** From silent to loudest. */
export const MASCOT_LEVELS = ['off', 'single', 'swarm'] as const;
export type MascotLevel = (typeof MASCOT_LEVELS)[number];

/** The levels each source offers: only a waiting agent may bring a band. */
export const LEVELS_OF: Record<MascotSource, readonly MascotLevel[]> = {
  'agent-waiting': ['off', 'single', 'swarm'],
  'agent-done': ['off', 'single'],
  'agent-working': ['off', 'single'],
};

export type MascotRights = Record<MascotSource, MascotLevel>;

export const DEFAULT_MASCOT_RIGHTS: MascotRights = {
  'agent-waiting': 'swarm',
  'agent-done': 'single',
  'agent-working': 'single',
};

export const MASCOT_RIGHTS_KEY = 'mnemo_mascot_rights';
export const MASCOT_RIGHTS_EVENT = 'mnemo:mascot-rights-changed';

/** Lot 0 stored four levels (doc 265 §1); each maps to the nearest new one. */
const LOT0_LEVELS: Record<string, MascotLevel> = { discreet: 'single', ask: 'swarm', interrupt: 'swarm' };

/** A stored value as this source's level, or null when it means nothing here. */
export function levelFor(source: MascotSource, v: unknown): MascotLevel | null {
  if (typeof v !== 'string') return null;
  const level = (MASCOT_LEVELS as readonly string[]).includes(v) ? (v as MascotLevel) : LOT0_LEVELS[v];
  if (!level) return null;
  // A source that cannot swarm takes one chubi instead.
  if (!LEVELS_OF[source].includes(level)) return level === 'swarm' ? 'single' : null;
  return level;
}

/** Cached: useSyncExternalStore compares snapshots by reference. */
let cached: MascotRights | null = null;

export function readMascotRights(): MascotRights {
  if (cached) return cached;
  try {
    const raw = window.localStorage.getItem(MASCOT_RIGHTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    const o = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    const next = { ...DEFAULT_MASCOT_RIGHTS };
    for (const s of MASCOT_SOURCES) {
      const v = levelFor(s, o[s]);
      if (v) next[s] = v;
    }
    cached = next;
  } catch (err) {
    console.warn('[MascotRights] stored rights unreadable, defaults used:', err);
    cached = DEFAULT_MASCOT_RIGHTS;
  }
  return cached;
}

/** Sets one source's level and tells every listener. A level the source does not offer is refused. Never throws. */
export function writeMascotRight(source: MascotSource, level: MascotLevel): void {
  if (!LEVELS_OF[source].includes(level)) {
    console.warn(`[MascotRights] ${source} has no level ${level}; unchanged`);
    return;
  }
  const next: MascotRights = { ...readMascotRights(), [source]: level };
  cached = next;
  try {
    window.localStorage.setItem(MASCOT_RIGHTS_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[MascotRights] could not store rights:', err);
  }
  try {
    window.dispatchEvent(new CustomEvent(MASCOT_RIGHTS_EVENT));
  } catch (err) {
    console.warn('[MascotRights] could not announce the change:', err);
  }
}

function subscribe(fn: () => void): () => void {
  window.addEventListener(MASCOT_RIGHTS_EVENT, fn);
  return () => window.removeEventListener(MASCOT_RIGHTS_EVENT, fn);
}

/** The live rights: re-renders when a level changes anywhere in this window. */
export function useMascotRights(): MascotRights {
  return useSyncExternalStore(subscribe, readMascotRights);
}

/** Test seam: drops the cached snapshot. */
export function resetMascotRights(): void {
  cached = null;
}

/** Settings' « Try » button: the board's layer answers with a test band of that source. */
export const MASCOT_TEST_EVENT = 'mnemo:mascot-test';

export interface MascotTestRequest {
  source: MascotSource;
}

export function askMascotTest(source: MascotSource): void {
  try {
    window.dispatchEvent(new CustomEvent<MascotTestRequest>(MASCOT_TEST_EVENT, { detail: { source } }));
  } catch (err) {
    console.warn('[MascotRights] could not ask for a test visit:', err);
  }
}
