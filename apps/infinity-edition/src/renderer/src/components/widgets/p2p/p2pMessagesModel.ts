// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * p2pMessagesModel — what a courier record means on screen (doc 107 lot 3), read by the chat view (lot 8).
 *
 * No React, no window: what a record MEANS on screen, as locale keys and
 * small strings, so it can be pinned by a table test and so the component
 * stays a view. Kept out of the .tsx on purpose (a module exporting both a
 * component and functions is the pair React Fast Refresh refuses).
 *
 * @module widgets/p2p/p2pMessagesModel
 */

/** The state of an OUTBOUND record, as one sentence key. */
export type DeliveryState = 'delivered' | 'waiting' | 'waitingUnreachable' | 'held' | 'refusedNoInbox' | 'refused' | 'failed';

/**
 * What the screen says about a message that has (or has not) left.
 *
 *   delivered            the peer ACKed
 *   waiting              written, no attempt yet (node offline, or never proven)
 *   waitingUnreachable   tried, no tunnel — leaves at the next proven tunnel
 *   held                 the never-leaves list changed after it was written: it stays here
 *   refusedNoInbox       their install predates the inbox: it will never land there
 *   refused              their install refused it (reason beside it)
 *   failed               the attempt broke on the wire (reason beside it)
 *
 * 🎭 `waiting` and `waitingUnreachable` are both "not yet" — kept apart because
 * one has been TRIED and the other has not, and a person deciding whether to
 * phone the contact wants that fact.
 */
export function deliveryState(m: { deliveredAt: string | null; attempts: number; lastError: string | null }): DeliveryState {
  if (m.deliveredAt !== null) return 'delivered';
  if (m.attempts === 0 || m.lastError === null) return 'waiting';
  if (m.lastError === 'NOT_CONNECTED' || m.lastError === 'NO_ADDRESS' || m.lastError.startsWith('DIAL_FAILED')) return 'waitingUnreachable';
  if (m.lastError.startsWith('MESSAGE_HELD')) return 'held';
  if (m.lastError === 'REFUSED: NO_INBOX') return 'refusedNoInbox';
  if (m.lastError.startsWith('REFUSED')) return 'refused';
  return 'failed';
}

export function deliveryKey(state: DeliveryState): string {
  return `p2p.mail.delivery.${state}`;
}

/** True when the raw error is worth showing beside the sentence (pro mode). */
export function deliveryShowsRaw(state: DeliveryState): boolean {
  return state === 'refused' || state === 'failed' || state === 'held';
}

/**
 * How a `sendMessage` refusal reads. The bridge refuses BY NAME before
 * anything is written; the screen words the two it can and shows the rest raw.
 */
export function sendRefusalKey(error: string): { key: string; raw: string | null } {
  if (error.startsWith('MESSAGE_HELD')) return { key: 'p2p.mail.sendHeld', raw: error.slice('MESSAGE_HELD:'.length).trim() || null };
  if (error === 'PEER_NOT_TRUSTED') return { key: 'p2p.mail.sendNotTrusted', raw: null };
  if (error === 'NODE_OFFLINE') return { key: 'p2p.mail.sendOffline', raw: null };
  return { key: 'p2p.mail.sendFailed', raw: error };
}

/**
 * 🎭 The registry's three answers, three sentences. `unreachable` and
 * `unavailable` are UNKNOWNS: the name is not shown, and the sentence says
 * why it is not, never "no pseudonym".
 */
export function aliasLineKey(v: { alias: string | null; source: 'registry' | 'unreachable' | 'unavailable' } | null): string {
  if (v === null) return 'p2p.mail.aliasChecking';
  if (v.source !== 'registry') return 'p2p.mail.aliasUnverified';
  return v.alias ? 'p2p.mail.aliasVerified' : 'p2p.mail.aliasNone';
}

/** The i18n key of each sentence of an archived thread (main fills the `{{…}}` itself). */
export const ARCHIVE_LABEL_I18N = {
  title: 'p2p.archiveDoc.title',
  summary: 'p2p.archiveDoc.summary',
  untrusted: 'p2p.archiveDoc.untrusted',
  me: 'p2p.archiveDoc.me',
  received: 'p2p.archiveDoc.received',
  senderClock: 'p2p.archiveDoc.senderClock',
  wallet: 'p2p.archiveDoc.wallet',
  written: 'p2p.archiveDoc.written',
  delivered: 'p2p.archiveDoc.delivered',
  neverDelivered: 'p2p.archiveDoc.neverDelivered',
} as const;
