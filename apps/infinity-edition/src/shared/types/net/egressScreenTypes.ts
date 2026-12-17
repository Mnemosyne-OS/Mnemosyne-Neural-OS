// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/net/egressScreenTypes.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { EgressBodyKind } from './egressJournal';
import type { ListeningRead } from './egressListening';
import type { EgressOverview } from './egressReport';

export type EgressReadMethod = 'journal' | 'expected' | 'unexpected';

/** One call of the SDK door on the journal (`egressReadLog`). */
export interface EgressReadTrace {
  at: string;
  /** The id the app registered at the SDK door. */
  appId: string;
  /** The name it declared, when the registry has one. */
  appName: string | null;
  method: EgressReadMethod;
  /** `read` when the journal was handed over, `PORT_OFF` when the person keeps the port closed. */
  answered: 'read' | 'PORT_OFF';
  /** The window asked for, when the call named one. */
  minutes: number | null;
  /** The host filter of the call, when it had one. */
  host: string | null;
}

/** The strict mode as stored (`egressStrictSetting`). */
export interface EgressStrictState {
  enabled: boolean;
  /** When the person last flipped it (ISO), null when never. */
  changedAt: string | null;
  /** True when the file exists and could not be read or parsed. */
  unreadable: boolean;
}

/** The internet cut as stored (`egressCutSetting`): the title-bar switch. */
export interface EgressCutState {
  enabled: boolean;
  /** When the person last flipped it (ISO), null when never. */
  changedAt: string | null;
  /** True when the file exists and could not be read or parsed. */
  unreadable: boolean;
}

/** The content-inspection mode as it is now (`egressInspect`). */
export interface InspectionState {
  active: boolean;
  /** When it ends (ISO), null while off. */
  until: string | null;
  /** Bodies kept, and their size. */
  kept: number;
  keptBytes: number;
  /** Bodies left out because they carry credentials. */
  withheld: number;
  /** Bodies left out because of their size, or because the folder is full. */
  tooLarge: number;
}

/** One body the inspection mode holds, as the screen reads it. */
export interface KeptBody {
  sha256: string;
  kind: EgressBodyKind;
  bytes: number;
  /** The body as text, or null when it is not text (an image, an audio clip). */
  text: string | null;
  /** True when the text was cut at the reading limit. */
  truncated: boolean;
}

/** The strict mode, the internet cut and the content-inspection mode, as they are now. */
export interface EgressModes {
  strict: EgressStrictState;
  cut: EgressCutState;
  inspection: InspectionState;
}

/** What `egress:read` hands the screen: one read of the window, and what stands beside it. */
export interface EgressScreenRead {
  overview: EgressOverview;
  /** The ports the main process listens on, or why they could not be listed. */
  listening: ListeningRead;
  /** Who read the journal through the port, or why that could not be read. */
  /** `total`: the calls the trace file holds; `reads` are the most recent of them. */
  agentReads: { known: true; reads: EgressReadTrace[]; skipped: number; total: number } | { known: false; error: string };
  /** Hashes of the bodies the inspection mode holds: a line whose `bodySha256` is here can be opened. */
  keptBodies: string[];
}
