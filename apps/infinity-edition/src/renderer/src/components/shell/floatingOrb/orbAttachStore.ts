// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbAttachStore — the app the orb is ATTACHED to (2026-10-21).
 *
 * Called from an app (`orb.summon`, « Parler à Irina » in God's Eye View), the
 * orb works for that app: every sentence she would answer or hand to the agent
 * goes to its actions first (orbDriveRoute), and main shows the planner that
 * app alone (driveScope with an appId). A sentence the app cannot take is
 * given back to her usual route, so nothing becomes unreachable.
 *
 * Called from the rail, she is free: the rail detaches. The chip under her
 * names the app and its × detaches. Never persisted: a restart frees her.
 */
import { useSyncExternalStore } from 'react';

export interface OrbAttachment {
  appId: string;
  /** The app's display name, for the chip. */
  name: string;
}

/** The rail's orb button frees her (SpatialCanvas sends it as a literal, to stay out of the boot graph). */
export const ORB_RELEASE_APP_EVENT = 'mnemo:orb-detach';

let current: OrbAttachment | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

/** Attach the orb to an app (a summon from inside it). */
export function attachOrb(appId: string, name: string): void {
  const id = appId.trim();
  if (!id) return;
  current = { appId: id, name: name.trim() || id };
  emit();
}

/** Free the orb (the chip's ×, a summon from the rail). */
export function detachOrb(): void {
  if (!current) return;
  current = null;
  emit();
}

/** The app the orb works for, or null. */
export function orbAttachment(): OrbAttachment | null {
  return current;
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** The app the orb works for, re-read on every change; null while she is free. */
export function useOrbAttachment(): OrbAttachment | null {
  return useSyncExternalStore(subscribe, orbAttachment, orbAttachment);
}

// Listened for as soon as anything attached her: before that there is nothing to free.
if (typeof window !== 'undefined') window.addEventListener(ORB_RELEASE_APP_EVENT, () => detachOrb());
