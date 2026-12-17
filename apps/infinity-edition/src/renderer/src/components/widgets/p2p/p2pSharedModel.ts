// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * p2pSharedModel — the pure half of the « Coffres partagés » tab (doc 107 lot 7).
 *
 * A `.ts` beside the component (Fast Refresh). What lives here is every
 * sentence choice the screen makes from main's sync line (§7), so a test can
 * pin them without a DOM:
 *
 *   - three member states, never two; an unknown carries its age;
 *   - the headline is a COUNT, « 5 sur 5 à jour » or the true shape — never a
 *     percentage over a total nobody counted;
 *   - « il te manque N » only when at least one member was compared;
 *   - « chez N membres sur M » from measured holders, and NOTHING when no
 *     member has a manifest (🎭 absent ≠ zero).
 *
 * Every key under `p2p.shared.*` is spelled out here, never built by string
 * concatenation in the component; the model test resolves each against en.json.
 */

import { humanBytes } from '../../../lib/humanBytes';

export type AgoKey = 'justNow' | 'minutes' | 'hours' | 'days';

/**
 * How old a measurement is, in the unit a person reads. Never a bare number of ms.
 * Not `lib/formatElapsed`: that one writes compact units (« 5 min »), this tab
 * writes whole sentences with a « just now » below a minute, per locale.
 */
export function ago(ms: number): { key: AgoKey; n: number } {
  if (ms < 60_000) return { key: 'justNow', n: 0 };
  if (ms < 3_600_000) return { key: 'minutes', n: Math.floor(ms / 60_000) };
  if (ms < 86_400_000) return { key: 'hours', n: Math.floor(ms / 3_600_000) };
  return { key: 'days', n: Math.floor(ms / 86_400_000) };
}

export function agoKey(key: AgoKey): string {
  switch (key) {
    case 'justNow': return 'p2p.shared.ago.justNow';
    case 'minutes': return 'p2p.shared.ago.minutes';
    case 'hours': return 'p2p.shared.ago.hours';
    default: return 'p2p.shared.ago.days';
  }
}

export function memberStateKey(state: P2PMemberSyncState): string {
  switch (state) {
    case 'upToDate': return 'p2p.shared.state.upToDate';
    case 'behind': return 'p2p.shared.state.behind';
    default: return 'p2p.shared.state.unknown';
  }
}

/**
 * The detail under a member's state. « en retard » says WHICH side: files
 * they lack (chez eux), files I lack (chez toi), forks. Unknown says since
 * when (or « jamais »). Up to date says nothing more than its age.
 */
export type MemberDetail =
  | { key: 'p2p.shared.detail.behind'; them: number; me: number; forks: number }
  | { key: 'p2p.shared.detail.never' }
  | { key: 'p2p.shared.detail.stale' }
  | null;

export function memberDetail(m: P2PMemberSync): MemberDetail {
  if (m.state === 'behind') return { key: 'p2p.shared.detail.behind', them: m.missingAtThem ?? 0, me: m.missingAtMe ?? 0, forks: m.forks ?? 0 };
  if (m.state === 'unknown') return m.ageMs === null ? { key: 'p2p.shared.detail.never' } : { key: 'p2p.shared.detail.stale' };
  return null;
}

export type Headline =
  | { key: 'p2p.shared.headline.noMembers' }
  | { key: 'p2p.shared.headline.allUpToDate'; n: number }
  | { key: 'p2p.shared.headline.shape'; upToDate: number; behind: number; unknown: number; total: number };

/** The one line over a vault. A COUNT, and « mesuré il y a » beside it when anything was measured. */
export function headline(line: P2PSyncLine): Headline {
  const h = line.headline;
  if (h.total === 0) return { key: 'p2p.shared.headline.noMembers' };
  if (h.upToDate === h.total) return { key: 'p2p.shared.headline.allUpToDate', n: h.total };
  return { key: 'p2p.shared.headline.shape', upToDate: h.upToDate, behind: h.behind, unknown: h.unknown, total: h.total };
}

export type MineLine =
  | { key: 'p2p.shared.mine.uncompared'; files: number }
  | { key: 'p2p.shared.mine.complete'; files: number; members: number }
  | { key: 'p2p.shared.mine.missing'; n: number; members: number };

/** My replica against what compared members declared. 🎭 Nobody compared = no verdict, said as such. */
export function mineLine(mine: P2PSyncLine['mine']): MineLine {
  if (mine.missing === null) return { key: 'p2p.shared.mine.uncompared', files: mine.files };
  if (mine.missing === 0) return { key: 'p2p.shared.mine.complete', files: mine.files, members: mine.comparedMembers };
  return { key: 'p2p.shared.mine.missing', n: mine.missing, members: mine.comparedMembers };
}

/** « chez N membres sur M » — null when no member has a manifest: nothing measured, nothing said. */
export function holdersLine(f: Pick<P2PSharedFile, 'holders' | 'compared'>): { key: 'p2p.shared.holders'; n: number; m: number } | null {
  if (f.compared === 0) return null;
  return { key: 'p2p.shared.holders', n: f.holders.length, m: f.compared };
}

/** Who sent an invite: the creator's label as the invite carries it (each side's trust list), else the wallet, short. */
export function inviteFrom(i: Pick<P2PSharedInvite, 'createdBy' | 'members'>): string {
  const label = i.members.find((m) => m.wallet === i.createdBy)?.label?.trim();
  return label || `${i.createdBy.slice(0, 6)}…${i.createdBy.slice(-4)}`;
}

/** The refusal sentence for a bridge error, by name; unknown codes keep the raw code beside a generic line. */
export function sharedRefusalKey(error: string): string {
  const code = error.split(':')[0]?.trim() ?? '';
  switch (code) {
    case 'NO_WALLET': return 'p2p.shared.refusal.noWallet';
    case 'NOT_CREATOR': return 'p2p.shared.refusal.notCreator';
    case 'PEER_NOT_TRUSTED': return 'p2p.shared.refusal.peerNotTrusted';
    case 'VAULT_ALREADY_REPLICATED': return 'p2p.shared.refusal.alreadyReplicated';
    case 'UNKNOWN_INVITE': return 'p2p.shared.refusal.unknownInvite';
    case 'UNKNOWN_VAULT': return 'p2p.shared.refusal.unknownVault';
    case 'EMPTY_NAME': return 'p2p.shared.refusal.emptyName';
    case 'NODE_OFFLINE': return 'p2p.shared.refusal.offline';
    case 'VAULT_NOT_SHAREABLE': return 'p2p.shared.refusal.notShareable';
    case 'APP_VAULT_NOT_REPLICABLE': return 'p2p.shared.refusal.appNotDeclared';
    // P2P-05: answering a wipe another member sent.
    case 'PROPOSAL_STALE': return 'p2p.shared.refusal.proposalStale';
    case 'NO_BACKUP': return 'p2p.shared.refusal.noBackup';
    case 'NOT_PENDING': return 'p2p.shared.refusal.notPending';
    case 'NOT_ACCEPTED': return 'p2p.shared.refusal.notAccepted';
    case 'UNKNOWN_PROPOSAL': return 'p2p.shared.refusal.unknownProposal';
    default: return 'p2p.shared.refusal.unknown';
  }
}

/** The select's value for « create a new vault for this replica ». Not a workspaceId: a path never starts with a dash. */
export const NEW_REPLICA_VAULT = '--new--';

/** Files shown before the list folds — thirty rows is a wall; the count says the rest. */
export const FILES_SHOWN_MAX = 30;

/**
 * Why a file is held, as a sentence. main journals CODES (`HELD: <secret kinds>,
 * blocked word`, `TOO_LARGE: 1911241 bytes`, `NOT_UTF8`…); 🚨 the screen used to
 * print them raw, in English, in every language. A code this does not know
 * keeps its raw text beside a generic line, never an invented reason.
 */
export type HeldReason =
  | { key: 'p2p.shared.heldReason.guard'; secrets: string; words: number }
  | { key: 'p2p.shared.heldReason.tooLarge'; size: string }
  | { key: 'p2p.shared.heldReason.notUtf8' }
  | { key: 'p2p.shared.heldReason.unreadable' }
  | { key: 'p2p.shared.heldReason.replicaFull' }
  | { key: 'p2p.shared.heldReason.unknown'; raw: string };

export function heldReason(reason: string): HeldReason {
  const code = reason.split(':')[0]?.trim() ?? '';
  const rest = reason.slice(code.length + 1).trim();
  switch (code) {
    case 'HELD': {
      const parts = rest.split(',').map((p) => p.trim()).filter(Boolean);
      const words = parts.filter((p) => p === 'blocked word').length;
      return { key: 'p2p.shared.heldReason.guard', secrets: parts.filter((p) => p !== 'blocked word').join(', '), words };
    }
    case 'TOO_LARGE': {
      const n = Number.parseInt(rest, 10);
      return { key: 'p2p.shared.heldReason.tooLarge', size: Number.isFinite(n) ? humanBytes(n) : '—' };
    }
    case 'NOT_UTF8': return { key: 'p2p.shared.heldReason.notUtf8' };
    case 'UNREADABLE': return { key: 'p2p.shared.heldReason.unreadable' };
    case 'REPLICA_FULL': return { key: 'p2p.shared.heldReason.replicaFull' };
    default: return { key: 'p2p.shared.heldReason.unknown', raw: reason };
  }
}

/** The extension a « not watched » line names: `.txt` from `notes/a.txt`, the whole name when it has none. */
export function extensionOf(relPath: string): string {
  const base = relPath.slice(relPath.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot) : base;
}
