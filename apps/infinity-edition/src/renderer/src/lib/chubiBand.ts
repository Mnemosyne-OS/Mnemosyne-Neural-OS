// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chubiBand — which chubi come for the agent conversations (doc 265 §6, « My band »).
 *
 * The person ticks the members of their band in Settings › Notifications ›
 * Chubi: the named chubi (Chubi, One, Chuba) and/or `random` (a look drawn
 * from the conversation's key). Each conversation takes one ticked member and
 * keeps it (`lookFor` in chubiDraw).
 *
 * An empty band reads as `random`: unticking everything must not make the
 * creatures vanish (that is the « off » level's job, in mascotRights).
 *
 * ⚠️ PER MACHINE, carried in the layout file (deskPrefs, doc 194).
 *
 * @module lib/chubiBand
 */
import { useSyncExternalStore } from 'react';

/** The named chubi, in the order Settings shows them. */
export const CHUBI_PRESETS = ['chubi', 'one', 'chuba'] as const;
export type ChubiPreset = (typeof CHUBI_PRESETS)[number];

/** A member of the band: a named chubi, or a look drawn from the conversation. */
export const BAND_MEMBERS = [...CHUBI_PRESETS, 'random'] as const;
export type BandMember = (typeof BAND_MEMBERS)[number];

export const DEFAULT_CHUBI_BAND: readonly BandMember[] = BAND_MEMBERS;

export const CHUBI_BAND_KEY = 'mnemo_chubi_band';
export const CHUBI_BAND_EVENT = 'mnemo:chubi-band-changed';

/** The stored value as a band, in the canonical order, without duplicates. Empty → `random`. */
export function parseChubiBand(v: unknown): readonly BandMember[] | null {
  if (!Array.isArray(v)) return null;
  const set = new Set(v.filter((m): m is string => typeof m === 'string'));
  const band = BAND_MEMBERS.filter((m) => set.has(m));
  return band.length > 0 ? band : ['random'];
}

/** Cached: useSyncExternalStore compares snapshots by reference. */
let cached: readonly BandMember[] | null = null;

export function readChubiBand(): readonly BandMember[] {
  if (cached) return cached;
  try {
    const raw = window.localStorage.getItem(CHUBI_BAND_KEY);
    cached = (raw ? parseChubiBand(JSON.parse(raw)) : null) ?? DEFAULT_CHUBI_BAND;
  } catch (err) {
    console.warn('[ChubiBand] stored band unreadable, default used:', err);
    cached = DEFAULT_CHUBI_BAND;
  }
  return cached;
}

/** Ticks or unticks one member and tells every listener. Never throws. */
export function setBandMember(member: BandMember, on: boolean): void {
  const now = new Set(readChubiBand());
  if (on) now.add(member);
  else now.delete(member);
  const next = parseChubiBand([...now]) ?? DEFAULT_CHUBI_BAND;
  cached = next;
  try {
    window.localStorage.setItem(CHUBI_BAND_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[ChubiBand] could not store the band:', err);
  }
  try {
    window.dispatchEvent(new CustomEvent(CHUBI_BAND_EVENT));
  } catch (err) {
    console.warn('[ChubiBand] could not announce the change:', err);
  }
}

function subscribe(fn: () => void): () => void {
  // Another window of the app (Settings detached) writes the same storage.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== CHUBI_BAND_KEY) return;
    cached = null;
    fn();
  };
  window.addEventListener(CHUBI_BAND_EVENT, fn);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHUBI_BAND_EVENT, fn);
    window.removeEventListener('storage', onStorage);
  };
}

/** The live band: re-renders when a member is ticked anywhere in the app. */
export function useChubiBand(): readonly BandMember[] {
  return useSyncExternalStore(subscribe, readChubiBand);
}

/** Test seam: drops the cached snapshot. */
export function resetChubiBand(): void {
  cached = null;
}
