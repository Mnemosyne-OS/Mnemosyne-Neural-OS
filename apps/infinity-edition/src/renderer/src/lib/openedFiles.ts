// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * openedFiles — a file dropped on the board, handed to the app that opens its format (doc 251).
 *
 * A `.json` is recognised by its `"format"` field, never by its extension; an app says what it
 * opens in its manifest (`opensFormats`). The app TAKES the file when it is ready
 * (`file.takeOpened`), so a window that is still loading never misses it. It gets the text and the
 * name, never the path. A file offered and never taken is forgotten after two minutes.
 *
 * @module lib/openedFiles
 */

/** Only a small file: a shared project is a few tens of KB, two megabytes is far above. */
export const OPENED_FILE_MAX_BYTES = 2 * 1024 * 1024;
/** A file no app took is forgotten. */
export const OPENED_FILE_TTL_MS = 120_000;
/** What the cartridge hears from its window when a file waits for it; it then takes it with `file.takeOpened`. */
export const FILE_WAITING_MESSAGE = 'MNEMO_FILE_WAITING';
/** Raised when a file waits for an app: its open windows tell their cartridge to take it. */
export const OPENED_FILE_EVENT = 'mnemo:opened-file';

const FORMAT = /^[a-z0-9-]{1,40}\/[a-z0-9-]{1,40}$/;

export interface OpenedFile { name: string; text: string; format: string }

/** The `"format"` a JSON file declares, or null (not JSON, no format, a format of another shape). */
export function formatOfJson(text: string): string | null {
  try {
    // A byte-order mark (a file saved by Notepad) is not part of the JSON.
    const raw = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
    const f = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { format?: unknown }).format : undefined;
    return typeof f === 'string' && FORMAT.test(f) ? f : null;
  } catch (err) {
    // Not JSON: not a file an app opens; the board's capture takes it (doc 87).
    console.info('[openedFiles] dropped .json is not JSON, left to the capture:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** The formats a manifest says its app opens (at most 8, of the `name/name` shape). */
export function opensFormats(manifest: unknown): string[] {
  const raw = manifest && typeof manifest === 'object' ? (manifest as { opensFormats?: unknown }).opensFormats : undefined;
  if (!Array.isArray(raw)) return [];
  return raw.filter((f): f is string => typeof f === 'string' && FORMAT.test(f)).slice(0, 8);
}

/**
 * The one installed app that opens `format`; `ambiguous` when several do (the capture keeps the
 * file and says so), null when none does.
 */
export function appForFormat(format: string, installed: ReadonlyArray<{ id: string; manifest?: unknown }>): { id: string } | 'ambiguous' | null {
  const apps = installed.filter((p) => opensFormats(p.manifest).includes(format));
  if (apps.length > 1) return 'ambiguous';
  return apps[0] ? { id: apps[0].id } : null;
}

const waiting = new Map<string, Array<OpenedFile & { at: number }>>();

/** Puts a file in an app's queue and tells its open windows. */
export function offerFile(pluginId: string, file: OpenedFile, now: number = Date.now()): void {
  const list = (waiting.get(pluginId) ?? []).filter((f) => now - f.at < OPENED_FILE_TTL_MS);
  list.push({ ...file, at: now });
  waiting.set(pluginId, list.slice(-5));
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPENED_FILE_EVENT, { detail: { pluginId } }));
}

/** The files waiting for this app, emptied as they are handed over (fresh ones only). */
export function takeOpenedFiles(pluginId: string, now: number = Date.now()): OpenedFile[] {
  const list = waiting.get(pluginId) ?? [];
  waiting.delete(pluginId);
  return list.filter((f) => now - f.at < OPENED_FILE_TTL_MS).map(({ name, text, format }) => ({ name, text, format }));
}

/**
 * A file dropped alone on the board: handed to the app that opens its format and that app opened,
 * or null when it is not one (the capture of doc 87 then takes it). `ambiguous`: two apps say they
 * open it, so none is chosen in the person's place. Never throws.
 */
export async function openDroppedFile(
  file: { name: string; size: number; text: () => Promise<string> },
  deps: {
    installed: () => Promise<ReadonlyArray<{ id: string; manifest?: unknown }>>;
    launch: (appId: string) => Promise<{ success: boolean; error?: string }>;
  },
): Promise<{ opened: string } | { ambiguous: string } | { refused: string } | null> {
  if (!/\.json$/i.test(file.name) || file.size > OPENED_FILE_MAX_BYTES) return null;
  try {
    const text = await file.text();
    const format = formatOfJson(text);
    if (!format) return null;
    const app = appForFormat(format, await deps.installed());
    if (!app) return null;
    if (app === 'ambiguous') return { ambiguous: format };
    offerFile(app.id, { name: file.name, text, format });
    const res = await deps.launch(app.id);
    return res.success ? { opened: app.id } : { refused: res.error ?? 'OPEN_FAILED' };
  } catch (err) {
    console.warn('[openedFiles] dropped file not handed to an app, left to the capture:', err);
    return null;
  }
}

/** Test seam: forgets every file waiting, so one test never sees another's. */
export function __resetOpenedFiles(): void {
  waiting.clear();
}
