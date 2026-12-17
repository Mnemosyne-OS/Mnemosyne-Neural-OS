// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * activeDesktop — which desktop the board shows, for readers outside the board
 * (doc 181 §2): the background wears that desktop's avatar, the Avatar Studio
 * lists the desktops to give avatars to.
 *
 * The board (SpatialCanvas, through useDesktops) publishes; nothing else
 * writes. Null until the board has said anything: readers then use the
 * default avatar.
 *
 * @module lib/activeDesktop
 */

export interface DesktopInfo {
  id: string;
  /** Its name; empty = never named, shown by its number. */
  name: string;
}

export interface ActiveDesktop {
  id: string;
  desktops: DesktopInfo[];
}

const CHANGED_EVENT = 'mnemo:active-desktop-changed';
let current: ActiveDesktop | null = null;
let currentKey = '';

/** What the board shows now, or null before it said. */
export function getActiveDesktop(): ActiveDesktop | null {
  return current;
}

/** The board says which desktop is shown and which exist; readers hear only a real change. */
export function publishActiveDesktop(next: ActiveDesktop): void {
  const key = JSON.stringify(next);
  if (key === currentKey) return;
  currentKey = key;
  current = { id: next.id, desktops: next.desktops.map(d => ({ id: d.id, name: d.name })) };
  window.dispatchEvent(new CustomEvent(CHANGED_EVENT));
}

/** Calls `fn` when the shown desktop or the list changes; returns the unsubscribe. */
export function onActiveDesktopChange(fn: () => void): () => void {
  window.addEventListener(CHANGED_EVENT, fn);
  return () => window.removeEventListener(CHANGED_EVENT, fn);
}

/** Tests only: as before the board said anything. */
export function __resetActiveDesktopForTests(): void {
  current = null;
  currentKey = '';
}
