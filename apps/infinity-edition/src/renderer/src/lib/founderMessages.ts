// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * founderMessages — the renderer's half of "the founder answers you in the
 * app" (doc 101 §14): the deep link that opens the Messages window. Its door is
 * a system button in the rail (NavBar), beside the settings, always there.
 *
 * Same shape as `plannerDeepLink`: the sender (the arrival card) knows neither
 * where the window is parked nor whether it is open, so the canvas reveals it
 * and brings it into view. A constant rather than a string typed twice, because
 * a mistyped event name is a button that silently does nothing.
 *
 * @module lib/founderMessages
 */
/** Raised by the arrival card and the bug modal; the canvas reveals Messages. */
export const OPEN_MESSAGES_EVENT = 'mnemo:open-founder-messages';
/** The window's id on the plane, in the rail, and in RETIRED_BUILTIN_IDS. */
export const MESSAGES_WIDGET_ID = 'founder-messages';
/** The pseudo-thread that holds the founder's announcements (doc 101 §15). */
export const ANNOUNCEMENTS_ID = '__announcements';

/**
 * The thread the window should open on, stashed for a window not mounted yet
 * (it consumes it on mount) and carried by the event for one already open.
 */
let pendingThread: string | null = null;

/** A new message the window opens on, written in advance: the person edits and sends it. */
export interface MessageCompose {
  subject: string;
  draft: string;
}

/** The detail the open event carries. */
export interface OpenMessagesDetail {
  threadId: string | null;
  compose?: MessageCompose;
}

/** The new message a just-mounted window should open on, same life as `pendingThread`. */
let pendingCompose: MessageCompose | null = null;

/** Open the Messages window, on a thread when the caller knows one. */
export function openMessagesWidget(threadId?: string): void {
  pendingThread = threadId ?? null;
  pendingCompose = null;
  const detail: OpenMessagesDetail = { threadId: threadId ?? null };
  window.dispatchEvent(new CustomEvent(OPEN_MESSAGES_EVENT, { detail }));
}

/**
 * Open the Messages window on a new message, its subject and text filled in
 * (the notes' « Become a partner », doc 101). Nothing is sent: the person
 * reads, edits and presses Send.
 */
export function openMessagesCompose(compose: MessageCompose): void {
  pendingThread = null;
  pendingCompose = compose;
  const detail: OpenMessagesDetail = { threadId: null, compose };
  window.dispatchEvent(new CustomEvent(OPEN_MESSAGES_EVENT, { detail }));
}

/** The prepared message, WITHOUT clearing it: for a `useState` initializer (see peekPendingThread). */
export function peekPendingCompose(): MessageCompose | null {
  return pendingCompose;
}

/** The prepared message a just-mounted window should open on, read once. */
export function takePendingCompose(): MessageCompose | null {
  const c = pendingCompose;
  pendingCompose = null;
  return c;
}

/** The thread a just-mounted window should open on, read once. */
export function takePendingThread(): string | null {
  const id = pendingThread;
  pendingThread = null;
  return id;
}

/**
 * The same, WITHOUT clearing it: for a `useState` initializer.
 *
 * 🪤 React runs an initializer twice in development (StrictMode) and keeps
 * one result. A clearing read there consumed the destination on the first
 * run and handed `null` to the run React kept: the card opened Messages on
 * nothing (field, 2026-10-12). The window peeks while it renders and clears
 * in an effect.
 */
export function peekPendingThread(): string | null {
  return pendingThread;
}
