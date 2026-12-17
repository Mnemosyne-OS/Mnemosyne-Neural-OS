// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * submissionsStore — one list for the Hub and the Dev desktop's dashboard.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  SUBMISSIONS_KEY, SUBMISSIONS_UNREADABLE_KEY, getSubmissions, subscribeSubmissions, updateSubmissions, groupSubmissions,
  sendSubmission, refreshSubmissions, saveDraft, retrySubmission, __resetSubmissionsStore,
} from './submissionsStore';
import type { Submission } from './submissionShared';

const input = { path: 'link' as const, name: 'Atlas', appId: 'atlas', category: 'System', icon: 'A', description: 'd', repoUrl: 'https://x' };
const sub = (over: Partial<Submission>): Submission => ({ ...input, id: 'l1', status: 'in_review', createdAt: '2026-09-01T00:00:00Z', ...over });

type SubmissionsApi = typeof window.mnemo.submissions;
function mockGate(over: Partial<SubmissionsApi>) {
  (window.mnemo as unknown as { submissions: Partial<SubmissionsApi> }).submissions = over;
}

beforeEach(() => {
  localStorage.clear();
  __resetSubmissionsStore();
});

describe('submissionsStore', () => {
  it('🚨 a write reaches every surface and survives a reload', () => {
    const seen = vi.fn();
    const off = subscribeSubmissions(seen);
    updateSubmissions(() => [sub({})]);
    expect(seen).toHaveBeenCalledTimes(1);
    __resetSubmissionsStore();
    expect(getSubmissions().map((s) => s.id)).toEqual(['l1']);
    off();
  });

  it('🚨 a write from ANOTHER window (storage event) replaces this one', () => {
    getSubmissions();
    const seen = vi.fn();
    subscribeSubmissions(seen);
    localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify([sub({ id: 'other' })]));
    window.dispatchEvent(new StorageEvent('storage', { key: SUBMISSIONS_KEY }));
    expect(seen).toHaveBeenCalled();
    expect(getSubmissions().map((s) => s.id)).toEqual(['other']);
  });

  it('an unreadable stored list reads as empty, never throws', () => {
    localStorage.setItem(SUBMISSIONS_KEY, '{nope');
    expect(getSubmissions()).toEqual([]);
  });

  it('🚨 an unreadable list is set aside before a write replaces it', () => {
    localStorage.setItem(SUBMISSIONS_KEY, '{nope');
    getSubmissions();
    updateSubmissions(() => [sub({ id: 'fresh' })]);
    expect(localStorage.getItem(SUBMISSIONS_UNREADABLE_KEY)).toBe('{nope');
  });

  it('groups by app, newest record first by date', () => {
    const g = groupSubmissions([
      sub({ id: 'old', createdAt: '2026-01-01T00:00:00Z' }),
      sub({ id: 'new', createdAt: '2026-05-01T00:00:00Z' }),
      sub({ id: 'x', appId: 'other' }),
    ]);
    expect(g.map((grp) => grp.map((s) => s.id))).toEqual([['new', 'old'], ['x']]);
  });

  it('a refused send leaves the card FAILED with the gate code', async () => {
    mockGate({ submit: vi.fn(async () => ({ success: false, error: 'WALLET_LOCKED' })) as unknown as SubmissionsApi['submit'] });
    const r = await sendSubmission(input);
    expect(r).toEqual({ ok: false, error: 'WALLET_LOCKED' });
    expect(getSubmissions()[0]).toMatchObject({ status: 'failed', error: 'WALLET_LOCKED' });
  });

  // Field 2026-10-22 (SplitShift): an update saved as a draft could not be
  // reopened. Resuming it must replace it, never leave a second copy.
  describe('a resumed draft', () => {
    const live = sub({ id: 'live', serverId: 's1', status: 'listed', createdAt: '2026-09-01T00:00:00Z' });
    const draft = sub({ id: 'd1', status: 'draft', createdAt: '2026-10-22T00:00:00Z' });
    const ids = () => getSubmissions().map((s) => s.id);

    it('saved again replaces the draft it came from, in one write', () => {
      updateSubmissions(() => [draft, live]);
      const seen = vi.fn();
      subscribeSubmissions(seen);
      const id = saveDraft({ ...input, description: 'v2' }, 'd1');
      expect(seen).toHaveBeenCalledTimes(1);
      expect(ids()).toEqual([id, 'live']);
      expect(getSubmissions()[0]).toMatchObject({ status: 'draft', description: 'v2' });
    });

    it('sent and accepted, the draft goes and the update is in review', async () => {
      updateSubmissions(() => [draft, live]);
      mockGate({ submit: vi.fn(async () => ({ success: true, data: { id: 's2' } })) as unknown as SubmissionsApi['submit'] });
      expect(await sendSubmission(input, { replacesId: 'd1' })).toEqual({ ok: true });
      expect(getSubmissions().map((s) => s.status)).toEqual(['in_review', 'listed']);
    });

    it('🚨 sent and refused, ONE failed card takes the draft\'s place, with its fields and the reason', async () => {
      updateSubmissions(() => [draft, live]);
      mockGate({ submit: vi.fn(async () => ({ success: false, error: 'queue_full' })) as unknown as SubmissionsApi['submit'] });
      await sendSubmission({ ...input, description: 'v2' }, { replacesId: 'd1' });
      expect(getSubmissions().map((s) => s.status)).toEqual(['failed', 'listed']);
      expect(getSubmissions()[0]).toMatchObject({ description: 'v2', error: 'queue_full' });
    });

    it('🚨 a stale id removes nothing that is not a local record of this app', () => {
      const gateRecord = sub({ id: 'g1', serverId: 's9', status: 'failed' });
      const otherApp = sub({ id: 'o1', appId: 'other', status: 'draft' });
      updateSubmissions(() => [gateRecord, otherApp, live]);
      saveDraft(input, 'g1');
      saveDraft(input, 'o1');
      saveDraft(input, 'live');
      expect(ids()).toEqual(expect.arrayContaining(['g1', 'o1', 'live']));
      expect(getSubmissions()).toHaveLength(6);
    });
  });

  // 2026-10-23: a failed send had the same dead end as a draft.
  describe('a failed send', () => {
    const live = sub({ id: 'live', serverId: 's1', status: 'listed', createdAt: '2026-09-01T00:00:00Z' });
    const failed = sub({ id: 'f1', status: 'failed', error: 'queue_full', description: 'v2', createdAt: '2026-10-22T00:00:00Z' });

    it('retried and accepted, it becomes the update in review, with the same fields', async () => {
      updateSubmissions(() => [failed, live]);
      const submit = vi.fn(async () => ({ success: true, data: { id: 's2' } }));
      mockGate({ submit: submit as unknown as SubmissionsApi['submit'] });
      expect(await retrySubmission(failed)).toEqual({ ok: true });
      expect(getSubmissions().map((s) => s.status)).toEqual(['in_review', 'listed']);
      expect(submit).toHaveBeenCalledWith(expect.objectContaining({ appId: 'atlas', description: 'v2' }));
    });

    it('🚨 retried and refused again, there is still ONE failed card, with the new reason', async () => {
      updateSubmissions(() => [failed, live]);
      mockGate({ submit: vi.fn(async () => ({ success: false, error: 'wallet_quota' })) as unknown as SubmissionsApi['submit'] });
      await retrySubmission(failed);
      expect(getSubmissions().map((s) => s.status)).toEqual(['failed', 'listed']);
      expect(getSubmissions()[0]).toMatchObject({ error: 'wallet_quota' });
    });

    it('edited and saved as a draft, the draft takes its place', () => {
      updateSubmissions(() => [failed, live]);
      saveDraft(input, 'f1');
      expect(getSubmissions().map((s) => s.status)).toEqual(['draft', 'listed']);
    });
  });

  it('🚨 « listed » wins for a settled record only, never for an update in review', async () => {
    updateSubmissions(() => [sub({ id: 'live', serverId: 's1' }), sub({ id: 'upd', serverId: 's2' })]);
    mockGate({ myList: vi.fn(async () => ({ success: true, data: { submissions: [
      { id: 's1', status: 'approved', note: undefined, payload: {} },
      { id: 's2', status: 'pending', note: undefined, payload: {} },
    ] } })) as unknown as SubmissionsApi['myList'] });
    expect(await refreshSubmissions(new Set(['atlas']))).toEqual({ ok: true });
    const byId = Object.fromEntries(getSubmissions().map((s) => [s.id, s.status]));
    expect(byId).toEqual({ live: 'listed', upd: 'in_review' });
  });

  it('🎭 an unread catalog (null) is no verdict: a card shown « listed » stays listed, the others follow the gate', async () => {
    updateSubmissions(() => [
      sub({ id: 'live', serverId: 's1', status: 'listed' }),
      sub({ id: 'other', serverId: 's3', appId: 'other', status: 'in_review' }),
    ]);
    mockGate({ myList: vi.fn(async () => ({ success: true, data: { submissions: [
      { id: 's1', status: 'approved', note: undefined, payload: {} },
      { id: 's3', status: 'approved', note: undefined, payload: {} },
    ] } })) as unknown as SubmissionsApi['myList'] });
    expect(await refreshSubmissions(null)).toEqual({ ok: true });
    const byId = Object.fromEntries(getSubmissions().map((s) => [s.id, s.status]));
    expect(byId).toEqual({ live: 'listed', other: 'approved' });
  });
});

