// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * builtinStore — the OS's own windows as the store's « Built-in » category.
 *
 * Pure, kept out of BuiltinWidgetsGrid.tsx: a .tsx that exports functions AND
 * a component is the pair React Fast Refresh refuses.
 *
 * @module mnemohub/builtinStore
 */
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';

/** The rail entry of the built-in windows. Not a store category: no cartridge is filed there. */
export const BUILTIN_CATEGORY = 'Builtin';

/** The store itself is not offered from inside the store. */
const HIDDEN = new Set(['mnemohub']);

/** The built-in windows the category lists, in the dock's order. */
export const BUILTIN_STORE_ITEMS = ALL_BUILTIN_ITEMS.filter(item => !HIDDEN.has(item.id));

/**
 * The windows a coding agent can fill through the Mnemosyne MCP server, and
 * the tools it does it with: the agent writes, the person checks and decides
 * in the window. A test holds every name to a tool the server registers, so
 * a door that disappears takes its badge with it.
 */
export const IDE_DOORS: Readonly<Record<string, readonly string[]>> = {
  todo: ['mnemosyne_todo_add', 'mnemosyne_todo_update', 'mnemosyne_todo_categories', 'mnemosyne_todo_list'],
  agenda: ['mnemosyne_agenda_add', 'mnemosyne_agenda_update', 'mnemosyne_agenda_remove', 'mnemosyne_agenda_list'],
  review: ['mnemosyne_review_open', 'mnemosyne_review_get', 'mnemosyne_review_wait'],
  chantier: ['mnemosyne_agent_list', 'mnemosyne_agent_files', 'mnemosyne_agent_collisions', 'mnemosyne_cockpit_update'],
  vault: ['mnemosyne_memory_ingest', 'mnemosyne_memory_query', 'mnemosyne_memory_ask', 'mnemosyne_memory_forget'],
  // The film's voice-off and its review, joined to the project by its folder.
  'film-projects': ['mnemosyne_voice_scene', 'mnemosyne_voice_scene_status', 'mnemosyne_review_open'],
  // `os_run` actions of the OS actions server (packages/os-actions catalog).
  'video-dub': ['dub.start', 'dub.get', 'dub.edit'],
  series: ['series.push', 'series.get'],
  'code-graph': ['repo.analyze', 'code.impact'],
  'encode-queue': ['encode.list', 'encode.add', 'encode.cancel'],
  phonebox: ['phonebox.get', 'phonebox.set'],
};

/**
 * The OS windows that shipped in the last published release (2.4.5, built at
 * cbd752070). A window not in it wears « Next version » in the Hub: it
 * exists on this build, not yet in the hands of the people who installed the
 * app. Bump this list with each release (PROCEDURE-BUILD.md).
 */
export const RELEASED_BUILTINS: ReadonlySet<string> = new Set([
  'agenda', 'avatar-studio', 'captures', 'chantier', 'chat', 'chat-import', 'code-graph',
  'dev-diagnostics', 'dev-logs', 'dream-state', 'encode-queue', 'energy', 'epiphany-viewer',
  'explorer', 'film-projects', 'gallery', 'governance', 'image-studio', 'mail', 'mnemohub',
  'my-day', 'neural', 'notes', 'orb-notebook', 'p2p', 'phonebox', 'recorder', 'review', 'scam-check',
  'series', 'todo', 'vault', 'video-dub', 'videonote', 'wallet', 'webcapture',
]);

/** True when this window is not yet in a published release (see RELEASED_BUILTINS). */
export function isUnreleasedBuiltin(id: string): boolean {
  return !RELEASED_BUILTINS.has(id);
}

/** True when a coding agent can drive this window (see IDE_DOORS). */
export function isIdeDriven(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(IDE_DOORS, id);
}

/** Built-in windows whose name or line matches `query` (empty = all), the IDE-driven ones alone with `ideOnly`. */
export function matchBuiltin(t: (key: string) => string, query: string, ideOnly = false) {
  const q = query.trim().toLowerCase();
  const pool = ideOnly ? BUILTIN_STORE_ITEMS.filter(item => isIdeDriven(item.id)) : BUILTIN_STORE_ITEMS;
  if (!q) return pool;
  return pool.filter(item =>
    t(`hub.builtin.items.${item.id}.name`).toLowerCase().includes(q)
    || t(`hub.builtin.items.${item.id}.desc`).toLowerCase().includes(q));
}

