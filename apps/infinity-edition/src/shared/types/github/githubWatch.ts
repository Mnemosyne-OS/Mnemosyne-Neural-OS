// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/github/githubWatch.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { FollowUpReason, ParticipationState } from './githubWatchModel';

export interface DetailVoice {
  author: string;
  bot: boolean;
  at: string | null;
  body: string;
  kind: 'comment' | 'review';
  /** A review's verdict as GitHub names it (APPROVED, CHANGES_REQUESTED, COMMENTED). */
  verdict?: string | null;
}

export interface DetailFile {
  filename: string;
  /** Null when GitHub did not count it, which is not zero. */
  additions: number | null;
  deletions: number | null;
  /** The added lines, first ones only. */
  added: string[];
  /** Among them, the lines that carry one of our identities: the entry itself. */
  ours: string[];
  truncated: boolean;
}

export interface ItemDetail {
  key: string;
  repo: string;
  number: number;
  kind: 'pr' | 'issue';
  title: string;
  url: string;
  author: string;
  state: 'open' | 'closed';
  /** PR only; null for an open PR and for an issue. */
  merged: boolean | null;
  createdAt: string | null;
  updatedAt: string | null;
  labels: string[];
  /** Markdown source as GitHub holds it, clipped. Shown as plain text. */
  body: string;
  voices: DetailVoice[];
  voicesTotal: number;
  /** PR only; null for an issue. */
  files: DetailFile[] | null;
}

export interface ParticipationPr {
  key: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  state: ParticipationState;
  /** Null when the diff could not be read. */
  listing: boolean | null;
  createdAt: string | null;
  updatedAt: string | null;
  comments: number | null;
  /** Null is an unknown: no viewer, or the comments could not be read. */
  waitingOn: 'you' | 'them' | null;
  followUp: FollowUpReason | null;
  /** When the target file was last read; null when never. */
  targetCheckedAt: string | null;
  /** A merged listing no longer in the target file. Null when not checked. */
  goneAfterMerge: boolean | null;
}

export interface InboundItem {
  id: string;
  kind: 'pr' | 'issue';
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  createdAt: string | null;
  updatedAt: string | null;
  /** The repository carries a `mnemo-plugin.json`: a published app. Null when unread. */
  app: boolean | null;
}

export interface RepoEvent {
  id: string;
  kind: 'star' | 'fork';
  repo: string;
  /** Null when the count rose but the name could not be read. */
  login: string | null;
  at: string;
}

export interface FollowItem {
  id: string;
  kind: 'repo' | 'release';
  /** The followed creator login or `owner/repo`. */
  followed: string;
  name: string;
  url: string;
  at: string | null;
  prerelease?: boolean;
}

export interface PassMeta { at: string | null; error: string | null; }

export interface PrCacheEntry {
  /** `PR_RULE` when this entry was read; absent on entries of the first build. */
  rule?: number;
  updatedAt: string | null;
  listing: boolean | null;
  added: string[];
  targetFiles: string[];
  targetCheckedAt: string | null;
  present: boolean | null;
  turnFor: string | null;
  waitingOn: 'you' | 'them' | null;
}

export interface GithubWatchState {
  version: 1;
  follows: { creators: string[]; projects: string[] };
  participation: PassMeta & { prs: ParticipationPr[] };
  prCache: Record<string, PrCacheEntry>;
  inbound: PassMeta & { items: InboundItem[]; seen: string[] | null };
  apps: Record<string, boolean>;
  repos: PassMeta & {
    counts: Record<string, { stars: number; forks: number }> | null;
    events: RepoEvent[];
  };
  follow: PassMeta & { seen: Record<string, string[]>; recent: FollowItem[] };
  /** Participation alert ids already delivered once (see `announceOnce`). */
  announced: string[];
  backoffUntil: number;
}

export interface RateReading { limit: number; remaining: number; resource: string; at: string; }

export interface GithubWatchSnapshot {
  enabled: boolean;
  tokenPresent: boolean;
  login: string | null;
  running: boolean;
  backoffUntil: number;
  rate: Record<string, RateReading>;
  follows: GithubWatchState['follows'];
  participation: GithubWatchState['participation'];
  inbound: PassMeta & { items: InboundItem[] };
  repos: PassMeta & {
    totals: { repos: number; stars: number; forks: number } | null;
    events: RepoEvent[];
  };
  follow: PassMeta & { recent: FollowItem[] };
}
