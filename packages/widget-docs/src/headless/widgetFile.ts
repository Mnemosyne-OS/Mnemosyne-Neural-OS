// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetFile — reading and writing the To-do and Agenda files when there is
 * NO WINDOW to ask, and no app either.
 *
 * ## Why this is allowed, when the whole design says main must not write
 *
 * The app's `ipc/todoBridgeHandlers` is emphatic: the backlog file has exactly
 * one writer, the renderer's store, because a second writer would be
 * overwritten by the store's next save — a tick on any task — in silence.
 *
 * Read that rule again and it is not "nobody but the store may write". It is
 * "there must never be two writers at once". With no window there is no store,
 * no in-memory copy, and nothing that will save over this. So the rule here is
 * narrow and absolute:
 *
 *   🚨 EVERY caller checks for a window FIRST and uses the bridge when there is
 *   one. This module is the branch taken only when there is nobody to ask —
 *   the app's main process with its window closed, or the headless MCP daemon
 *   with no app running at all.
 *
 * ## Where the file lives is the CALLER's business
 *
 * Every function takes the widget-file ROOT. The app resolves it from
 * `profile.json` + the vault root config (its `widgetFileRoot()`); the daemon
 * mirrors that resolution in its own process. Taking the resolved string keeps
 * this package free of the core-engine and of every app path.
 *
 * ## Why nothing here is async, and why that matters
 *
 * Every function below is SYNCHRONOUS. Read, compute, write happen inside one
 * tick, so two agent calls arriving together cannot interleave a read-then-write
 * pair and lose one of them — Node gives us the serialization for free. It is a
 * property, not an accident: making any of this `async` re-opens a lost-update
 * race that no test would show, because both calls would report success.
 *
 * ## The guards it does NOT get to skip
 *
 * The store refuses to write over a file it cannot read as its own kind, so a
 * mis-resolved path can never eat a document. That refusal is the reason the
 * *renderer* is safe, and it is copied here exactly: unreadable JSON and a
 * readable-but-wrong shape are two DIFFERENT errors, and neither one writes.
 *
 * @module headless/widgetFile
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const TODO_FILE = 'todo_widget.json';
export const AGENDA_FILE = 'agenda_widget.json';

/** Why a headless read or write could not happen. Each one is a different
 *  next step for the human, so they never collapse into one word. */
export type HeadlessError =
  /** No workspace configured — there is no file to have, and none to invent. */
  | 'NO_VAULT'
  /** The bytes are there but are not JSON. */
  | 'PARSE'
  /** Readable JSON that is not this widget's file. Left untouched, on purpose. */
  | 'SHAPE'
  /** The disk refused. */
  | 'WRITE_FAILED';

export type HeadlessRead<T> =
  | { ok: true; path: string; data: T }
  | { ok: false; error: HeadlessError };

/** The name the SDK answer gives an error the store would have given. */
export function headlessErrorCode(error: HeadlessError): string {
  return error === 'NO_VAULT' ? 'NO_VAULT' : error === 'WRITE_FAILED' ? 'WRITE_FAILED' : `FILE_${error}`;
}

/**
 * Reads one widget file under `root`, or says why not.
 *
 * A `null` root is the caller saying "no workspace configured" — it comes back
 * as `NO_VAULT`, never as a path invented from anywhere else.
 *
 * A file that does not exist yet is NOT an error: it comes back as the empty
 * value, exactly as the store treats a first run. Filing a task into a backlog
 * nobody has opened is a perfectly good first act.
 */
export function readWidgetFile<T>(
  root: string | null,
  fileName: string,
  normalize: (raw: unknown) => T | null,
  empty: () => T,
): HeadlessRead<T> {
  if (!root) return { ok: false, error: 'NO_VAULT' };
  const path = `${root.replace(/\\/g, '/')}/${fileName}`;
  if (!existsSync(path)) return { ok: true, path, data: empty() };

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf-8'));
  } catch (err) {
    console.error(`[HEADLESS-WIDGET] ${fileName} is not valid JSON:`, err);
    return { ok: false, error: 'PARSE' };
  }
  const data = normalize(raw);
  if (!data) {
    // The store's rule, copied exactly: readable JSON that is not this file's
    // kind is LEFT ALONE. Writing over it is how a mis-resolved path eats a
    // document, and it would happen with no window open to notice.
    console.error(`[HEADLESS-WIDGET] ${fileName} does not look like the right file — left untouched`);
    return { ok: false, error: 'SHAPE' };
  }
  return { ok: true, path, data };
}

/**
 * Writes one widget file.
 *
 * Through a temporary file and a rename, so a process killed mid-write leaves
 * the previous backlog rather than half of the new one. The renderer's path
 * goes through `dialog:writeFile`; this one cannot, and a truncated
 * `todo_widget.json` is unreadable at the next boot — which is the store's
 * `SHAPE` error, i.e. the app telling someone their tasks are gone.
 */
export function writeWidgetFile(path: string, value: unknown): boolean {
  const tmp = `${path}.tmp-${process.pid}`;
  try {
    const dir = dirname(path);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8');
    renameSync(tmp, path);
    return true;
  } catch (err) {
    console.error(`[HEADLESS-WIDGET] write refused for ${path}:`, err);
    // 🚨 The temp file does NOT stay behind. The rename is the half that fails
    // on Windows (a virus scanner or an editor holding the destination), and it
    // fails with the full backlog already on disk beside the real file — inside
    // the VAULT ROOT, which DocWatch is watching. A `todo_widget.json.tmp-9184`
    // is then ingested as a document of its own, once per failed write, and
    // nothing ever removes it.
    try { if (existsSync(tmp)) rmSync(tmp, { force: true }); }
    catch (cleanupErr) { console.error(`[HEADLESS-WIDGET] could not remove ${tmp}:`, cleanupErr); }
    return false;
  }
}
