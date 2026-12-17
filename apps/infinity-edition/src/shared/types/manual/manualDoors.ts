// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/manual/manualDoors.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** What a path may learn from the person's answers (doc 183 §4). A closed list. */
export const LEARN_KINDS = ['door.refused', 'option.preferred', 'question.skipped'] as const;

export type LearnKind = typeof LEARN_KINDS[number];

/** A settings page to open, from GUIDE_SETTINGS_PAGES. */
export interface DoorSettings {
  page: string;
  tab?: string;
}

/** A value a gesture may pass to an app's action. */
export type DoorArg = string | number | boolean;

/**
 * Where an answer leads. At most ONE of `go`, `open`, `guide`, `settings`; none of them
 * ends the path, and then `say` is required (the orb never ends in silence).
 */
export interface DoorGesture {
  /** Another node of the same path. */
  go?: string;
  /** An app, by its installed id (`@mnemosyne-plugins/…`). */
  open?: string;
  /** One of that app's declared agent actions, run once it is open. */
  action?: string;
  args?: Record<string, DoorArg>;
  /** Another path, which takes over from its start (doc 183 §6). */
  guide?: string;
  /** A settings page to open (GUIDE_SETTINGS_PAGES): « je t'ouvre la page qui connecte ton agent ». */
  settings?: DoorSettings;
  /** Said before the gesture runs (the orb speaks, then opens), or as the last words of the path. */
  say?: string;
}

/** One choice of a question with several answers. */
export interface DoorOption {
  /** Stable across locales: what is learned (preferred, refused) is keyed on it. */
  id: string;
  /** How the question names it (« un site »), when the question lists its options. */
  label: string;
  /** Words that pick it. A sentence picks it when every word it carries is one of these or a filler. */
  match: string[];
  then: DoorGesture;
}

/** One question. Either `options`, or `yes` (with an optional `no`). */
export interface DoorNode {
  /** Said before the question. */
  say?: string;
  /** The question. `{options}` is replaced by the option labels, in the order the person prefers. */
  ask: string;
  options?: DoorOption[];
  yes?: DoorGesture;
  no?: DoorGesture;
  /** Taken when the person says « passe » / « je sais déjà »; without it the question cannot be skipped. */
  skip?: DoorGesture;
}

/** A path, in one locale. */
export interface DoorsTree {
  /** The path's id, the same in every locale (`create-apps`). */
  guide: string;
  /** The manual page it sits beside, in this locale. */
  page: string;
  /** Its name, as the card of what it learned shows it: the page's title. */
  title: string;
  locale: string;
  /** The word that joins the last two options (« ou », « or », « o »). */
  or: string;
  /** The node a path starts on when another path hands over to it. */
  start: string;
  /**
   * The offer after a manual answer (doc 182 §4): when the answer read one of
   * `after` (page ids of this locale), the orb asks `node`'s question.
   */
  offer?: { after: string[]; node: string };
  /** The offer when the orb opens an app (doc 183 §7, decision 2). */
  onOpen?: Array<{ app: string; node: string }>;
  /**
   * Said once per session when the choice leaves out an app the person refused
   * (doc 183 §5): `{app}` is its name. Absent = the orb leaves it out in silence.
   */
  refusedNote?: string;
  /** What the path may learn. A kind absent here is never written. */
  learns: LearnKind[];
  /** How each app it names is said in this language (an app that is not installed has no other name here). */
  names: Record<string, string>;
  nodes: Record<string, DoorNode>;
}
