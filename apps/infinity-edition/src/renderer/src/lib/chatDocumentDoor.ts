// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatDocumentDoor.ts — a text handed to the chat as a document attachment,
 * with a draft in the composer (doc 214 D9). Nothing is SENT: the person reads
 * the draft, edits it, and presses Send.
 *
 * Routed like the gallery's images (`mnemo:attach-images`): the unrouted
 * broadcast belongs to the canvas router (useCanvasOpenEvents), which picks the
 * top visible chat or opens one, then re-dispatches with that chat's id. Every
 * ChatWidget only takes the event carrying its own id, so N open chats never
 * attach the same document N times.
 *
 * @module lib/chatDocumentDoor
 */

export const ATTACH_DOCUMENT_EVENT = 'mnemo:attach-document';

/** The largest text one attachment carries; the rest is cut and said (`truncated`). */
export const CHAT_DOCUMENT_MAX_CHARS = 120_000;
/** The longest draft put in the composer. */
export const CHAT_DRAFT_MAX_CHARS = 2_000;

export interface ChatDocument {
  name: string;
  text: string;
  truncated: boolean;
}

export interface AttachDocumentDetail {
  document: ChatDocument;
  draft?: string;
  /** Set by the canvas router; absent = not routed yet. */
  targetId?: string;
  /**
   * Set by the canvas router when it takes the unrouted broadcast. A cartridge
   * open in its OWN window has no board, so nobody takes it: the door must say
   * so instead of « sent » (verifier pass 214, finding 1).
   */
  heard?: boolean;
}

/**
 * Validates and bounds what a caller hands over. Returns null when there is
 * nothing to attach (no name, empty text).
 */
export function chatDocumentFrom(name: unknown, text: unknown, draft?: unknown): AttachDocumentDetail | null {
  const n = typeof name === 'string' ? name.trim().slice(0, 160) : '';
  const body = typeof text === 'string' ? text : '';
  if (!n || !body.trim()) return null;
  const cut = body.length > CHAT_DOCUMENT_MAX_CHARS;
  const d = typeof draft === 'string' ? draft.trim().slice(0, CHAT_DRAFT_MAX_CHARS) : '';
  return {
    document: { name: n, text: cut ? body.slice(0, CHAT_DOCUMENT_MAX_CHARS) : body, truncated: cut },
    ...(d ? { draft: d } : {}),
  };
}

/** Hands the document to the canvas router (unrouted broadcast). Returns whether a board took it. */
export function attachDocumentToChat(detail: AttachDocumentDetail): boolean {
  const unrouted: AttachDocumentDetail = { document: detail.document, ...(detail.draft ? { draft: detail.draft } : {}), heard: false };
  window.dispatchEvent(new CustomEvent<AttachDocumentDetail>(ATTACH_DOCUMENT_EVENT, { detail: unrouted }));
  return unrouted.heard === true;
}
