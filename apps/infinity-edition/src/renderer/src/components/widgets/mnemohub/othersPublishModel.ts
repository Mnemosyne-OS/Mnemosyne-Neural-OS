// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * othersPublishModel — the pure half of the founder's « To publish » tab
 * (doc 62 §15): which gate records belong there, what state each one is in,
 * and which words an error code gets.
 *
 * « My apps » reads `submissions:myList`, which the gate answers with the
 * CALLER's records only (`?mine=1`), so an approved submission signed by
 * another developer's wallet never reaches it. This list reads the reviewer
 * queue (`submissions:reviewList`) instead and keeps what is someone else's.
 *
 * @module mnemohub/othersPublishModel
 */

/** A reviewer record as `submissions:reviewList` returns it. Derived from the
 *  bridge: the record interface in global.d.ts sits outside `declare global`. */
export type OthersRecord = NonNullable<Awaited<ReturnType<Window['mnemo']['submissions']['reviewList']>>['data']>['submissions'][number];

export type OthersState = 'to_publish' | 'published' | 'listed';

export interface OthersRow {
  record: OthersRecord;
  state: OthersState;
  /** The version installs will get: the repo's at HEAD, else the local copy's. Null = not read. */
  version: string | null;
  /** Declared permissions and where they were read. Null = not read (never `[]`). */
  permissions: { list: string[]; source: 'repo' | 'local' } | null;
  /** Repo and local copy disagree: the repo version is the one that ships. */
  versionDiffers: { repo: string; local: string } | null;
  /** The button can work: `catalog:publish` reads the LOCAL manifest. */
  canPublish: boolean;
}

/**
 * Keep the records that are someone else's and approved or published. A record
 * whose `mine` is ABSENT (no signer to compare with) stays: hiding it would
 * make a third-party submission vanish because this install could not read its
 * own wallet. `catalogIds === null` = the catalog was not read, so a published
 * record has no « listed » verdict either way.
 */
export function othersPublishRows(records: readonly OthersRecord[], catalogIds: ReadonlySet<string> | null): OthersRow[] {
  const rows = records
    .filter((r) => r.mine !== true && (r.status === 'approved' || r.status === 'published'))
    .map((record): OthersRow => {
      const state: OthersState = record.status === 'approved'
        ? 'to_publish'
        : catalogIds === null ? 'published' : catalogIds.has(record.payload.appId) ? 'listed' : 'to_publish';
      const permissions = record.repoPermissions
        ? { list: record.repoPermissions, source: 'repo' as const }
        : record.localPermissions ? { list: record.localPermissions, source: 'local' as const } : null;
      const versionDiffers = record.repoVersion && record.localVersion && record.repoVersion !== record.localVersion
        ? { repo: record.repoVersion, local: record.localVersion }
        : null;
      return {
        record,
        state,
        version: record.repoVersion ?? record.localVersion ?? null,
        permissions,
        versionDiffers,
        canPublish: state === 'to_publish' && record.installedLocally === true,
      };
    });
  const rank: Record<OthersState, number> = { to_publish: 0, published: 1, listed: 2 };
  return rows.sort((a, b) => rank[a.state] - rank[b.state] || b.record.receivedAt.localeCompare(a.record.receivedAt));
}

/** The locale key for a publish error code (the raw code is shown beside it). */
export function publishErrorKey(code: string): string {
  if (code.startsWith('WALLET_LOCKED')) return 'hub.others.errWallet';
  if (code.startsWith('MANIFEST_NOT_FOUND')) return 'hub.others.errManifest';
  if (code.startsWith('VERSION_UNCHANGED')) return 'hub.others.errVersion';
  if (code.startsWith('PUBLISH_TIMEOUT') || code === 'PUBLISH_DEADLINE') return 'hub.others.errTimeout';
  if (code.startsWith('NOT_APPROVED')) return 'hub.others.errNotApproved';
  return 'hub.others.errGeneric';
}
