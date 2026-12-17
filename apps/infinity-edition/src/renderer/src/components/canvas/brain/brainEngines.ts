// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * brainEngines — which engine region of the brain backdrop a window belongs to.
 *
 * The answer is DECLARED, in the tables below, and never guessed from a
 * window's name or a cartridge's category: a window these tables do not know
 * lights nothing (doc 173 §8). `null` is a whole answer, not a gap: the
 * wallet, the settings and the developer windows belong to no engine.
 *
 * A window added to the catalogue must be filed here: the test walks
 * `INITIAL_WIDGETS` and fails on any id that is in neither table.
 *
 * @module components/canvas/brain/brainEngines
 */
import { ENGINE_SLUGS } from '@mnemosyne_os/avatar/brainCloud';

export type EngineSlug = (typeof ENGINE_SLUGS)[number];

/** Built-in windows, by exact id. */
export const WINDOW_ENGINES: Readonly<Record<string, EngineSlug | null>> = {
  vault: 'memory',
  neural: 'memory',
  notes: 'memory',
  todo: 'memory',
  agenda: 'memory',
  chat: 'memory',
  'chat-import': 'memory',
  'dream-state': 'memory',
  'epiphany-viewer': 'memory',
  governance: 'memory',
  p2p: 'memory',
  explorer: 'vision',
  gallery: 'vision',
  'image-studio': 'vision',
  recorder: 'voice',
  // The assistant's face, voice and language (doc 181): the voice region lights.
  'avatar-studio': 'voice',
  // Reviewing a video an agent made (doc 196): the agents region lights.
  review: 'agents',
  // The board of the films an agent makes in a terminal (doc 200), the
  // review's sibling: the agents region lights.
  'film-projects': 'agents',
  // The encoding queue (doc 196 §20): copies of the films agents made, the agents region lights.
  'encode-queue': 'agents',
  // VideoNote (doc 245): the person's notes become a film, the memory region lights.
  videonote: 'memory',
  'video-dub': 'voice',
  energy: null,
  'scam-check': null,
  phonebox: null,
  // Slide series an agent pushed (doc 211), the Films' sibling: the agents region lights.
  series: 'agents',
  // Screens annotated for coding agents (doc 220): the agents region lights.
  captures: 'agents',
  chantier: 'agents',
  skills: 'agents',
  mnemohub: null,
  wallet: null,
  settings: null,
  mail: null,
  'founder-messages': null,
  'dev-diagnostics': null,
  // A dev tool reading a queue on disk (doc 195): no engine of the brain.
  'night-translate': null,
  'dev-logs': null,
  'dev-station': null,
  'dev-stats': null,
  'dev-apps-published': null,
  'dev-apps-work': null,
  'dev-kanban': null,
  // A graphify graph read from disk (doc 208 §5.12): a developer window, no engine of the brain.
  'code-graph': null,
  // The orb's voice commands checked by the decision model (doc 207 §11): the voice region lights.
  'orb-notebook': 'voice',
};

/**
 * Windows that come in families (`chat-1729…`, `note-…`): the prefix decides.
 * Matched in order, after the exact ids. `dataw-` (a data window an agent or a
 * cartridge describes) is not here: what it shows is not known in advance.
 */
const PREFIX_ENGINES: ReadonlyArray<readonly [string, EngineSlug]> = [
  ['chat-', 'memory'],
  ['note-', 'memory'],
  ['noteview-', 'memory'],
  ['mediaview-', 'memory'],
  ['explorernote-', 'memory'],
  ['agendaday-', 'memory'],
  ['images-', 'vision'],
  ['imgedit-', 'vision'],
];

/**
 * The house's own cartridges, by the last segment of their manifest name
 * (`@mnemosyne-plugins/mnemo-hermes` → `mnemo-hermes`). Only the ones whose
 * engine is not a question; any other cartridge lights nothing.
 */
export const CARTRIDGE_ENGINES: Readonly<Record<string, EngineSlug>> = {
  'mnemo-hermes': 'agents',
  ariadne: 'agents',
  'lab-3d': 'vision',
  'objets-3d': 'vision',
  'artisan-studio': 'vision',
  'mnemo-reader': 'voice',
  'synaptic-audio': 'voice',
  melete: 'memory',
  explorer: 'memory',
  'mnemo-clio': 'memory',
  'mnemo-clima': 'memory',
  'mnemo-law': 'memory',
  'mnemo-mind': 'memory',
  'mnemo-marks': 'memory',
  'mnemo-science': 'memory',
  'mnemo-health': 'memory',
  'mnemo-cloud': 'memory',
};

const own = (table: object, key: string): boolean => Object.prototype.hasOwnProperty.call(table, key);

/**
 * The engine of a window seen on the board by its `data-widget-id` alone. A
 * cartridge window is `plugin-<manifest name>-<widget>`: the house cartridge
 * whose name appears in it as `/<name>-` decides.
 */
export function engineOfBoardId(id: string): EngineSlug | null {
  if (id.startsWith('plugin-')) {
    for (const slug of Object.keys(CARTRIDGE_ENGINES)) {
      if (id.includes(`/${slug}-`)) return CARTRIDGE_ENGINES[slug] ?? null;
    }
    return null;
  }
  return engineOfWindow(id);
}

/** The engine a window belongs to, or null when none is declared. */
export function engineOfWindow(id: string, pluginId?: string): EngineSlug | null {
  if (pluginId) {
    const slug = pluginId.slice(pluginId.lastIndexOf('/') + 1);
    // Own keys only: `constructor` is on every object, and is not an engine.
    return own(CARTRIDGE_ENGINES, slug) ? CARTRIDGE_ENGINES[slug] ?? null : null;
  }
  if (own(WINDOW_ENGINES, id)) return WINDOW_ENGINES[id] ?? null;
  for (const [prefix, engine] of PREFIX_ENGINES) if (id.startsWith(prefix)) return engine;
  return null;
}

/** The region index of an engine, in the brain's ENGINE_SLUGS order. */
export function regionOfEngine(engine: EngineSlug): number {
  return ENGINE_SLUGS.indexOf(engine);
}
