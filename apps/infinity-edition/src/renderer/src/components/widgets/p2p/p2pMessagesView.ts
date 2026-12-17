// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The shapes P2PMessages and its parts share: an archive destination, what
 * an archive gesture came to, a conversation, and the select's new-vault
 * marker.
 */
import type { buildThreads } from './p2pChatModel';

/** A vault the archive may be written into: it declares a watched folder that accepts Markdown. */
export interface ArchiveDestination { workspaceId: string; name: string }

export type ArchiveNote =
  | { kind: 'ok'; n: number; vault: string; file: string }
  | { kind: 'cancelled' }
  | { kind: 'refused'; raw: string };

/** One conversation of the list. */
export type Thread = ReturnType<typeof buildThreads>[number];

/** The select's value for « create a vault for this contact ». Not a workspaceId: a path never starts with a dash. */
export const NEW_VAULT = '--new--';
