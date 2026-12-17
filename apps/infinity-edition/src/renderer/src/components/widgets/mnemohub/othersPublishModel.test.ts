// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { othersPublishRows, publishErrorKey, type OthersRecord } from './othersPublishModel';

const rec = (over: Partial<OthersRecord> & { payload?: Partial<OthersRecord['payload']> } = {}): OthersRecord => ({
  id: '0123456789abcdef',
  status: 'approved',
  receivedAt: '2026-10-20T10:00:00Z',
  installedLocally: true,
  ...over,
  payload: {
    appId: '@splitshift/app', name: 'SplitShift', category: 'Productivity', icon: '🕒', description: 'Time',
    repoUrl: 'https://github.com/loyallights/SplitShift', tier: 'free', wallet: '0xDEV', submittedAt: '2026-10-19',
    ...over.payload,
  },
} as OthersRecord);

describe('othersPublishRows', () => {
  it('keeps approved and published records that are not mine; an ABSENT mine stays', () => {
    const rows = othersPublishRows([
      rec({ id: 'a', mine: false }),
      rec({ id: 'b', mine: true }),
      rec({ id: 'c' }),
      rec({ id: 'd', mine: false, status: 'pending' }),
      rec({ id: 'e', mine: false, status: 'rejected' }),
    ], new Set());
    expect(rows.map((r) => r.record.id).sort()).toEqual(['a', 'c']);
  });

  it('approved → to_publish, published → listed / to_publish by the catalog, unknown catalog → published', () => {
    const listed = new Set(['@splitshift/app']);
    expect(othersPublishRows([rec({ status: 'approved' })], listed)[0]?.state).toBe('to_publish');
    expect(othersPublishRows([rec({ status: 'published' })], listed)[0]?.state).toBe('listed');
    expect(othersPublishRows([rec({ status: 'published' })], new Set())[0]?.state).toBe('to_publish');
    expect(othersPublishRows([rec({ status: 'published' })], null)[0]?.state).toBe('published');
  });

  it('the button only works when the cartridge is installed here', () => {
    expect(othersPublishRows([rec({ installedLocally: true })], null)[0]?.canPublish).toBe(true);
    expect(othersPublishRows([rec({ installedLocally: false })], null)[0]?.canPublish).toBe(false);
    expect(othersPublishRows([rec({ installedLocally: undefined })], null)[0]?.canPublish).toBe(false);
    expect(othersPublishRows([rec({ status: 'published' })], new Set(['@splitshift/app']))[0]?.canPublish).toBe(false);
  });

  it('permissions: repo first, then local, else null (never [])', () => {
    expect(othersPublishRows([rec({ repoPermissions: ['vault:write'], localPermissions: ['x'] })], null)[0]?.permissions)
      .toEqual({ list: ['vault:write'], source: 'repo' });
    expect(othersPublishRows([rec({ localPermissions: [] })], null)[0]?.permissions).toEqual({ list: [], source: 'local' });
    expect(othersPublishRows([rec({})], null)[0]?.permissions).toBeNull();
  });

  it('version: the repo wins, the gap is named, unread is null', () => {
    const [row] = othersPublishRows([rec({ repoVersion: '1.0.0', localVersion: '0.9.0' })], null);
    expect(row?.version).toBe('1.0.0');
    expect(row?.versionDiffers).toEqual({ repo: '1.0.0', local: '0.9.0' });
    expect(othersPublishRows([rec({ localVersion: '0.9.0' })], null)[0]?.versionDiffers).toBeNull();
    expect(othersPublishRows([rec({})], null)[0]?.version).toBeNull();
  });

  it('what waits on a publish comes first, newest first inside a state', () => {
    const rows = othersPublishRows([
      rec({ id: 'old', status: 'published', receivedAt: '2026-10-21' }),
      rec({ id: 'a1', receivedAt: '2026-10-01' }),
      rec({ id: 'a2', receivedAt: '2026-10-10' }),
    ], new Set(['@splitshift/app']));
    expect(rows.map((r) => r.record.id)).toEqual(['a2', 'a1', 'old']);
  });
});

describe('publishErrorKey', () => {
  it('maps the codes main returns, prefix included', () => {
    expect(publishErrorKey('WALLET_LOCKED')).toBe('hub.others.errWallet');
    expect(publishErrorKey('MANIFEST_NOT_FOUND')).toBe('hub.others.errManifest');
    expect(publishErrorKey('VERSION_UNCHANGED: v1 is already live')).toBe('hub.others.errVersion');
    expect(publishErrorKey('PUBLISH_TIMEOUT: no answer')).toBe('hub.others.errTimeout');
    expect(publishErrorKey('PUBLISH_DEADLINE')).toBe('hub.others.errTimeout');
    expect(publishErrorKey('NOT_APPROVED (pending)')).toBe('hub.others.errNotApproved');
    expect(publishErrorKey('PUBLISH_FAILED_500')).toBe('hub.others.errGeneric');
  });
});
