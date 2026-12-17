// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatOpsLog — the journal line, where a human can actually read it.
 *
 * 🪤 Written after the first field trial, which could not be diagnosed at all.
 * Every `console.info` in this feature lived in the RENDERER, so it reached the
 * app journal exactly never: no file, no Dev Logs entry, nothing but a DevTools
 * window nobody had open. Doc 31 names this failure; it was re-paid here.
 *
 * `window.mnemo.logs.note` is the bridge Dev Logs reads, and it is also written
 * to the file `logs.getFilePath()` names.
 *
 * 🎭 A missing bridge is SAID (rule 7). A telemetry helper that quietly does
 * nothing is worse than no helper: the next trial would again come back with
 * "nothing in the logs" for two different reasons that look identical.
 *
 * @module widgets/chat/chatOpsLog
 */

/** Said once per session, not once per turn: a broken bridge is one fact. */
let warned = false;

export function opsLog(line: string): void {
  const text = `[CHAT-OPS] ${line}`;
  // Kept as well as the journal: DevTools is where this is read while working.
  console.info(text);
  const note = window.mnemo?.logs?.note;
  if (typeof note !== 'function') {
    if (!warned) {
      warned = true;
      console.warn('[CHAT-OPS] window.mnemo.logs.note is missing — these lines are NOT reaching the app journal');
    }
    return;
  }
  try {
    note(text);
  } catch (err) {
    if (!warned) {
      warned = true;
      console.warn('[CHAT-OPS] journal unreachable:', err);
    }
  }
}

/** Test seam: the once-per-session latch is module state. */
export function resetOpsLogWarning(): void {
  warned = false;
}
