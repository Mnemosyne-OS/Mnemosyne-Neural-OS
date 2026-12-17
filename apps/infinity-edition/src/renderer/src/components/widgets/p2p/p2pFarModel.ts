// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * p2pFarModel — what the P2P window says from across the board (doc 107).
 *
 * The header of P2PWidget refused a far view while the bridge had no single
 * measured line worth painting at 40 %. It has several now, and each is a
 * COUNT the bridge measured or a STATE it is in — never a promise:
 *
 *   link     ONLINE: contacts proven right now over contacts trusted.
 *            OFFLINE: the word, not « 0 / 5 » — a node that is off has proven
 *            nobody by construction, and a zero there reads as a failure.
 *            Not read yet: unknown, a dash.
 *   unread   inbound messages nobody opened; invites waiting for a yes;
 *            outbound messages no peer ACKed yet.
 *   shared   replicated vaults, and how many are NOT all in step (some member
 *            behind or unknown) — from the same sync line the tab paints.
 *
 * 🎭 Absent ≠ zero throughout: a status that was not read gives `null`, and
 * the view renders « — ». A big confident « 0 » is the number nobody zooms in
 * to verify.
 */

export type FarLink =
  | { kind: 'unknown' }
  | { kind: 'offline'; trusted: number }
  | { kind: 'online'; proven: number; trusted: number };

export interface P2PFarFigures {
  link: FarLink;
  unread: number | null;
  invites: number | null;
  pending: number | null;
  /** null = the list was not read (absent), not « no shared vault ». */
  shared: { replicas: number; notInStep: number } | null;
}

export function p2pFarFigures(status: P2PStatus | null, vaults: P2PSharedVault[] | null): P2PFarFigures {
  const link: FarLink = !status
    ? { kind: 'unknown' }
    : status.status === 'ONLINE'
      ? { kind: 'online', proven: status.authenticatedPeers.length, trusted: status.trustedPeers }
      : { kind: 'offline', trusted: status.trustedPeers };
  return {
    link,
    unread: status ? status.unreadInbox : null,
    invites: status ? status.sharedInvites : null,
    pending: status ? status.pendingOutbox : null,
    shared: vaults
      ? { replicas: vaults.length, notInStep: vaults.filter((v) => v.line.headline.total > 0 && v.line.headline.upToDate < v.line.headline.total).length }
      : null,
  };
}

/** A count for the big type: the number, or a dash when nobody measured it. */
export function farCount(n: number | null): string {
  return n === null ? '—' : String(n);
}
