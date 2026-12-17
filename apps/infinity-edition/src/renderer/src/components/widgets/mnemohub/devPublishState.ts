// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devPublishState — where a linked dev cartridge stands in the store, so the
 * « My dev cartridges » list can colour and sort its cards.
 *
 * Two facts feed it: the signed catalog (what users can install today) and the
 * creator's submission records (what the validator is looking at). Neither is
 * guessed: an unread catalog yields `unknown`, never « not published ».
 *
 * Pure, no React (Fast Refresh: a .tsx exporting values and a component
 * reloads the whole Hub on every save).
 *
 * @module widgets/mnemohub/devPublishState
 */
import { isNewerVersion } from './appCatalog';
import type { Submission } from './submissionShared';

export type DevPublishState =
  | 'to_publish'     // approved by the validator, not in the catalog yet
  | 'changes'        // the validator asked for changes
  | 'in_review'      // waiting for the validator
  | 'live_update'    // in the catalog, the local copy is newer
  | 'not_submitted'  // never submitted, not in the catalog
  | 'rejected'       // last word was a refusal, not in the catalog
  | 'github'         // a Hub tile installed from its GitHub repo (offCatalog.ts), outside the signed catalog
  | 'live'           // in the catalog, same or newer version than the local copy
  | 'unknown';       // the catalog could not be read and no record says more

/** Sort order: what asks for an action first, what is done last. */
export const DEV_PUBLISH_RANK: Record<DevPublishState, number> = {
  to_publish: 0, changes: 1, in_review: 2, live_update: 3,
  not_submitted: 4, rejected: 5, github: 6, live: 7, unknown: 8,
};

/** Colour token per state (CSS variables only, rule 12). */
export const DEV_PUBLISH_COLOR: Record<DevPublishState, string> = {
  to_publish: 'var(--hub-sky)',
  changes: 'var(--hub-orange)',
  in_review: 'var(--hub-amber)',
  live_update: 'var(--hub-accent)',
  not_submitted: 'var(--text-muted)',
  rejected: 'var(--hub-red)',
  github: 'var(--hub-orchid)',
  live: 'var(--hub-green)',
  unknown: 'var(--border-subtle)',
};

/**
 * @param catalog appId → live version, or `null` when the catalog was not read.
 * @param submissions every local submission record (any app).
 */
export function devPublishState(
  appId: string | undefined,
  localVersion: string | undefined,
  catalog: ReadonlyMap<string, string> | null,
  submissions: readonly Submission[],
  /** Ids the Hub shows as GitHub tiles (offCatalog.ts). */
  githubTiles: ReadonlySet<string> = new Set(),
): DevPublishState {
  if (!appId) return 'unknown';
  const newest = submissions
    .filter((s) => s.appId === appId)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0];
  const status = newest?.status;
  if (status === 'approved') return catalog?.has(appId) ? liveState(appId, localVersion, catalog) : 'to_publish';
  if ((status === 'listed' || status === 'published') && catalog && !catalog.has(appId)) return 'to_publish';
  if (status === 'changes_requested') return 'changes';
  if (status === 'in_review' || status === 'submitted') return 'in_review';
  if (catalog === null) return 'unknown';
  if (catalog.has(appId)) return liveState(appId, localVersion, catalog);
  if (githubTiles.has(appId)) return 'github';
  if (status === 'rejected') return 'rejected';
  return 'not_submitted';
}

/** One record as the gate's `submissions:myList` returns it. */
export interface GateSubmissionRecord {
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'published' | 'changes_requested';
  payload: { appId: string; submittedAt: string };
}

/**
 * The gate's own records, in the shape `devPublishState` reads. The local store
 * keeps records the gate no longer has (expired, never acknowledged), and those
 * read « in review » forever; the gate list is the truth when it was read.
 */
export function fromGateRecords(records: readonly GateSubmissionRecord[]): Submission[] {
  return records.map((r) => ({
    id: `gate-${r.id}`, serverId: r.id, appId: r.payload.appId, createdAt: r.payload.submittedAt,
    status: r.status === 'pending' ? 'in_review' : r.status,
    path: 'link', name: '', category: '', icon: '', description: '', repoUrl: '',
  }));
}

/** The gate id of the newest record that can go live: approved, or marked
 *  published while the catalog lost it (`devPublishState` reads both as
 *  `to_publish`). */
export function approvedServerId(appId: string | undefined, submissions: readonly Submission[]): string | undefined {
  if (!appId) return undefined;
  return submissions
    .filter((s) => s.appId === appId && (s.status === 'approved' || s.status === 'published' || s.status === 'listed') && !!s.serverId)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0]?.serverId;
}

/**
 * The step still missing between a creator's code and what users install, for
 * an app already in the store. Three versions are compared: the local copy
 * (what the creator built), the public repo at HEAD (what installs download)
 * and the catalog (what decides whether users see « Update »).
 *
 * Field, 16/11: Translator 2.0.0 and MnemoLaw 0.13.0 sat in the code for days
 * while their repos and the store stayed on 1.3.3 and 0.12.0. The row only said
 * « update to publish », and the one button it offered answered « nothing to
 * update » because the repo had not been pushed. Naming the missing step is the
 * whole point of this function.
 */
export type PublishGap =
  /** The public repo still serves an older version: push it first. */
  | { kind: 'push_repo'; local: string; repo: string }
  /** The repo moved, the catalog did not: re-sign it (catalog:syncVersions). */
  | { kind: 'sign_catalog'; repo: string; live: string }
  /** The store is ahead of this copy: a bump lives elsewhere (a staging clone). */
  | { kind: 'code_behind'; local: string; live: string }
  /** Local and store differ and the repo could not be read: never guess which step. */
  | { kind: 'repo_unread'; local: string; live: string };

/**
 * @param repo the version the public repo serves; `undefined` = not read yet,
 *   `null` = the read failed.
 * @returns `null` when nothing is missing or when there is not enough to tell.
 */
export function publishGap(
  local: string | undefined,
  repo: string | null | undefined,
  live: string | undefined,
): PublishGap | null {
  if (!local || !live) return null;
  // Store ahead of the code needs no repo read: the two numbers say it.
  if (repo === undefined) return isNewerVersion(live, local) ? { kind: 'code_behind', local, live } : null;
  if (repo === null) return local === live ? null : { kind: 'repo_unread', local, live };
  if (isNewerVersion(local, repo)) return { kind: 'push_repo', local, repo };
  if (isNewerVersion(repo, live)) return { kind: 'sign_catalog', repo, live };
  if (isNewerVersion(live, local)) return { kind: 'code_behind', local, live };
  return null;
}

function liveState(appId: string, localVersion: string | undefined, catalog: ReadonlyMap<string, string>): DevPublishState {
  const live = catalog.get(appId);
  return live && localVersion && isNewerVersion(localVersion, live) ? 'live_update' : 'live';
}
