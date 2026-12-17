// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatimport/exportHandoff — a conversation export dropped on the BOARD goes
 * to the Conversations window, already read. Doc 118 §16.
 *
 * The plane takes every dropped file as a web capture (doc 87). A provider zip
 * landing there became a file in a vault, which is never what the person
 * meant. So before the capture, the plane asks main whether the file is an
 * export it knows; if it is, the Conversations window opens on it, and main's
 * cache makes that window's own read instant.
 *
 * Two pieces live here, outside both components:
 *  - which files are worth asking about (a name test: cheap, nothing read);
 *  - the hand-off itself: a pending path the window takes once at mount, and
 *    an event for a window that is already open.
 *
 * @module widgets/chatimport/exportHandoff
 */

/** Raised on window: open (or raise) the Conversations window on `detail.path`. */
export const OPEN_CHAT_IMPORT_EVENT = 'mnemo:open-chat-import';

/**
 * Whether a dropped file may be a conversation export, by NAME only.
 *
 * Only these are sent to main to be read: a photo, a PDF or a note dropped on
 * the board goes straight to the capture, as before. Main still decides what
 * the content is.
 */
export function isExportCandidate(name: string): boolean {
  const n = name.toLowerCase();
  return n.endsWith('.zip') || n.endsWith('.json') || n === '_chat.txt' || /^whatsapp chat .*\.txt$/.test(n)
    // One Gemini in Workspace conversation, unzipped from a Takeout (doc 118 §17).
    || /^conversation_.*\.txt$/.test(n);
}

/**
 * Answers from main that mean "this is not an export", so the drop goes on to
 * the capture. Every other refusal (too large, timeout…) is about an export,
 * and the window opens to say it.
 *
 * ZIP_TOO_LARGE is here on purpose: a 2 GB zip dropped on the board is far
 * more often photos than a chat, and the capture says what it does with it.
 */
export const NOT_AN_EXPORT: ReadonlySet<string> = new Set(['UNKNOWN_FORMAT', 'EMPTY_ZIP', 'BAD_ZIP', 'ZIP_TOO_LARGE']);

/**
 * Where one dropped file goes: to Conversations when main reads it as an
 * export (or refuses it as one: too large, too slow), to the capture when
 * main says it is not an export at all.
 *
 * 🚨 A failure to ASK (the bridge threw, the wait ran out on our side) goes
 * to the capture: the person's file must land somewhere they will see, and
 * the capture is what the board did with it before this existed.
 */
export async function routeDroppedFile(
  path: string,
  inspect: (path: string) => Promise<{ success: boolean; error?: string }>,
): Promise<'export' | 'capture'> {
  try {
    const res = await inspect(path);
    if (res.success) return 'export';
    return res.error && NOT_AN_EXPORT.has(res.error) ? 'capture' : 'export';
  } catch (err) {
    console.warn('[chat-import] could not ask whether the drop is an export:', err);
    return 'capture';
  }
}

let pending: string | null = null;

/** Hand a path to the Conversations window, open or not. */
export function offerChatImportPath(path: string): void {
  pending = path;
  window.dispatchEvent(new CustomEvent(OPEN_CHAT_IMPORT_EVENT, { detail: { path } }));
}

/**
 * The path waiting for a window that was not open yet, taken ONCE: a window
 * closed and reopened later must not read an old drop again.
 */
export function takePendingChatImportPath(): string | null {
  const p = pending;
  pending = null;
  return p;
}
