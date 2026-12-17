// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Where a linked dev cartridge stands in the store: the catalog and the newest
 * submission record decide, and an unread catalog is never « not published ».
 */
import { describe, it, expect } from 'vitest';
import { devPublishState, approvedServerId, fromGateRecords, publishGap, DEV_PUBLISH_RANK } from './devPublishState';
import type { Submission } from './submissionShared';

const ID = '@mnemosyne-plugins/mnemo-law';
const sub = (status: Submission['status'], createdAt: string): Submission => ({
  id: createdAt, status, createdAt, appId: ID, path: 'link', name: 'Law', category: 'Memory', icon: '⚖️', description: '', repoUrl: '',
});
const cat = (v?: string) => new Map(v ? [[ID, v]] : []);

describe('devPublishState', () => {
  it('reads an approved record outside the catalog as « to publish »', () => {
    expect(devPublishState(ID, '0.10.2', cat(), [sub('approved', '2026-10-08T10:00:00Z')])).toBe('to_publish');
  });

  it('follows the NEWEST record, whatever the array order', () => {
    const subs = [sub('in_review', '2026-10-08T09:00:00Z'), sub('approved', '2026-10-08T10:00:00Z')];
    expect(devPublishState(ID, '0.10.2', cat(), subs)).toBe('to_publish');
    expect(devPublishState(ID, '0.10.2', cat(), [...subs].reverse())).toBe('to_publish');
  });

  it('says live, or live with an update when the local copy is newer', () => {
    expect(devPublishState(ID, '0.10.2', cat('0.10.2'), [])).toBe('live');
    expect(devPublishState(ID, '0.10.3', cat('0.10.2'), [])).toBe('live_update');
    expect(devPublishState(ID, '0.10.3', cat('0.10.2'), [sub('approved', '2026-10-08T10:00:00Z')])).toBe('live_update');
  });

  it('never calls an unread catalog « not submitted »', () => {
    expect(devPublishState(ID, '0.10.2', null, [])).toBe('unknown');
    expect(devPublishState(ID, '0.10.2', cat(), [])).toBe('not_submitted');
  });

  it('keeps the validator states and a refusal', () => {
    expect(devPublishState(ID, '1', cat(), [sub('in_review', 'a')])).toBe('in_review');
    expect(devPublishState(ID, '1', cat(), [sub('changes_requested', 'a')])).toBe('changes');
    expect(devPublishState(ID, '1', cat(), [sub('rejected', 'a')])).toBe('rejected');
  });

  it('sorts what asks for an action before what is done', () => {
    expect(DEV_PUBLISH_RANK.to_publish).toBeLessThan(DEV_PUBLISH_RANK.in_review);
    expect(DEV_PUBLISH_RANK.in_review).toBeLessThan(DEV_PUBLISH_RANK.not_submitted);
    expect(DEV_PUBLISH_RANK.not_submitted).toBeLessThan(DEV_PUBLISH_RANK.live);
  });
  it('publishes the newest approved record, never one without a gate id', () => {
    const old = { ...sub('approved', '2026-10-01T00:00:00Z'), serverId: 'aaaaaaaaaaaaaaaa' };
    const neu = { ...sub('approved', '2026-10-08T00:00:00Z'), serverId: 'bbbbbbbbbbbbbbbb' };
    const draft = sub('approved', '2026-10-09T00:00:00Z');
    expect(approvedServerId(ID, [old, neu, draft])).toBe('bbbbbbbbbbbbbbbb');
    expect(approvedServerId(ID, [sub('in_review', 'a')])).toBeUndefined();
  });
  it('reads the gate list: pending is in review, and a stale local record is absent', () => {
    const gate = fromGateRecords([{ id: 'cccccccccccccccc', status: 'pending', payload: { appId: ID, submittedAt: '2026-10-08T00:00:00Z' } }]);
    expect(gate[0]?.status).toBe('in_review');
    expect(gate[0]?.serverId).toBe('cccccccccccccccc');
    expect(devPublishState(ID, '0.2.1', cat(), fromGateRecords([]))).toBe('not_submitted');
  });
});

describe('approvedServerId on a record the catalog lost', () => {
  it('takes a « published » record, so it can go live again', () => {
    const lost = { ...sub('published', '2026-10-08T00:00:00Z'), serverId: 'dddddddddddddddd' };
    expect(devPublishState(ID, '0.2.1', cat(), [lost])).toBe('to_publish');
    expect(approvedServerId(ID, [lost])).toBe('dddddddddddddddd');
  });
});

describe('a Hub tile served from GitHub', () => {
  it('reads « in the Hub via GitHub », not « not submitted »', () => {
    const tiles = new Set([ID]);
    expect(devPublishState(ID, '1.0.0', cat(), [], tiles)).toBe('github');
    expect(devPublishState(ID, '1.0.0', cat(), [])).toBe('not_submitted');
  });

  it('the signed catalog and a review in progress still win', () => {
    const tiles = new Set([ID]);
    expect(devPublishState(ID, '1.0.0', cat('1.0.0'), [], tiles)).toBe('live');
    expect(devPublishState(ID, '1.0.0', cat(), [sub('in_review', 'a')], tiles)).toBe('in_review');
  });
});

describe('publishGap (the step still missing, named)', () => {
  it('names the push when the code is ahead of its public repo (Translator, 16/11)', () => {
    expect(publishGap('2.0.0', '1.3.3', '1.3.3')).toEqual({ kind: 'push_repo', local: '2.0.0', repo: '1.3.3' });
  });

  it('names the catalog re-sign when the repo moved and the store did not', () => {
    expect(publishGap('0.13.0', '0.13.0', '0.12.0')).toEqual({ kind: 'sign_catalog', repo: '0.13.0', live: '0.12.0' });
  });

  it('says the code is behind when the store carries a higher number, repo read or not', () => {
    expect(publishGap('0.2.0', '0.2.2', '0.2.2')).toEqual({ kind: 'code_behind', local: '0.2.0', live: '0.2.2' });
    expect(publishGap('0.2.0', undefined, '0.2.2')).toEqual({ kind: 'code_behind', local: '0.2.0', live: '0.2.2' });
  });

  it('never guesses a step when the repo could not be read', () => {
    expect(publishGap('2.0.0', null, '1.3.3')).toEqual({ kind: 'repo_unread', local: '2.0.0', live: '1.3.3' });
    expect(publishGap('1.3.3', null, '1.3.3')).toBeNull();
  });

  it('says nothing when all three agree, or before the repo is read', () => {
    expect(publishGap('1.0.0', '1.0.0', '1.0.0')).toBeNull();
    expect(publishGap('2.0.0', undefined, '1.3.3')).toBeNull();
    expect(publishGap(undefined, '1.0.0', '1.0.0')).toBeNull();
  });
});
