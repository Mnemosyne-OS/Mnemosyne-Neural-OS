// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/net/egressReport.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { EgressEntry } from './egressJournal';

export interface EgressHostSummary {
  host: string;
  count: number;
  firstAt: string;
  lastAt: string;
  methods: string[];
  sentBytes: number;
  receivedBytes: number;
  /** Up to three callers, the most frequent first: a hint for a developer. */
  callers: string[];
  /** Up to three paths, the most frequent first. */
  paths: string[];
  /** The channels that reached it (`fetch`, `socket`, `chromium`…). */
  via: string[];
  /** Who asked, when the lines say (`mail`, `feed`, `cartridge:<id>`). */
  origins: string[];
}

export interface EgressUnexpected {
  ok: true;
  since: string;
  until: string;
  /** Lines read in the window. */
  total: number;
  /** Hosts no declared reason explains: the findings. */
  undeclared: EgressHostSummary[];
  /** Declared, but for the founders' machines only: on anyone else's, a finding too. */
  founderOnly: EgressHostSummary[];
  /**
   * Addresses the app says the PERSON chose (their mail server, a feed, their
   * own model server), with where each came from. Not findings: a list for the
   * person to check against what they configured.
   */
  personChosen: EgressHostSummary[];
  /** Requests the strict mode refused: nothing left the machine. */
  blocked: EgressHostSummary[];
  /** How many lines each declared reason covered. */
  byReason: Record<string, number>;
  truncated: boolean;
}

export interface EgressOverview extends EgressUnexpected {
  /** The most recent lines of the window, oldest first. */
  entries: EgressEntry[];
  /** Lines of the file that did not parse. */
  skipped: number;
}
