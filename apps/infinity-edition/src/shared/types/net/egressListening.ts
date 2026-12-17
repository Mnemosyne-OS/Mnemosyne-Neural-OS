// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/net/egressListening.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export interface ListeningPort {
  proto: 'tcp' | 'udp';
  /** The address it is bound to, as Node reports it. */
  address: string;
  port: number;
  /** True when it is bound to anything but this machine. */
  beyondMachine: boolean;
  /** A stable id of what listens (`sdk-door`, `phone-capture`), null when the code names none. */
  name: string | null;
}

/** The list, or why it could not be read: never an empty list in place of « unknown ». */
export type ListeningRead = { known: true; ports: ListeningPort[] } | { known: false; error: string };
