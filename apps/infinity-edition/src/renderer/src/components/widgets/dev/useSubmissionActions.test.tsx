// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSubmissionActions — the Dev desktop's « Your apps » window and the catalog
 * it needs to say « live » (doc 131 §5quater).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { useSubmissionActions, type SubmissionActions } from './useSubmissionActions';
import { getSubmissions, updateSubmissions, __resetSubmissionsStore } from '../mnemohub/submissionsStore';
import type { Submission } from '../mnemohub/submissionShared';

const sub = (over: Partial<Submission>): Submission => ({
  path: 'link', name: 'Atlas', appId: 'atlas', category: 'System', icon: 'A', description: 'd', repoUrl: 'https://x',
  id: 'l1', status: 'listed', createdAt: '2026-09-01T00:00:00Z', serverId: 's1', ...over,
});
const catalog = () => window.mnemo.catalog.get as unknown as ReturnType<typeof vi.fn>;

let api: SubmissionActions | null = null;
function Harness() {
  api = useSubmissionActions({ readCatalog: true });
  return <div>{api.overlays}</div>;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  __resetSubmissionsStore();
  catalog().mockReset();
  (window.mnemo as unknown as { submissions: unknown }).submissions = {
    myList: vi.fn(async () => ({ success: true, data: { submissions: [{ id: 's1', status: 'approved', note: undefined, payload: {} }] } })),
  };
});

describe('useSubmissionActions', () => {
  it('🎭 a refresh while the catalog is still loading keeps a live app « listed » (it was demoted to « approved »)', async () => {
    catalog().mockReturnValue(new Promise(() => {}));
    updateSubmissions(() => [sub({})]);
    render(<Harness />);
    await act(async () => { api?.refresh(); });
    await waitFor(() => expect(api?.refreshing).toBe(false));
    expect(getSubmissions()[0]?.status).toBe('listed');
  });

  // Field 2026-10-22 (SplitShift): an update saved as a draft could not be reopened.
  it('🚨 a resumed update draft opens the locked update form, and saving it leaves ONE draft', async () => {
    catalog().mockResolvedValue({ success: true, data: { source: 'remote', apps: [{ id: 'atlas' }] } });
    const draft = sub({ id: 'd1', status: 'draft', serverId: undefined, description: 'new copy', createdAt: '2026-10-22T00:00:00Z' });
    updateSubmissions(() => [draft, sub({})]);
    render(<Harness />);
    await act(async () => { api?.resumeDraft(getSubmissions()); });
    expect(screen.getByText(/Update of/)).toBeTruthy();
    expect((screen.getByDisplayValue('new copy') as HTMLTextAreaElement).value).toBe('new copy');
    await act(async () => { screen.getByText(/Save draft/).click(); });
    const drafts = getSubmissions().filter((s) => s.status === 'draft');
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.id).not.toBe('d1');
  });

  it('🚨 a failed send is retried as it was, and the attempt takes its place', async () => {
    catalog().mockResolvedValue({ success: true, data: { source: 'remote', apps: [{ id: 'atlas' }] } });
    const submit = vi.fn(async () => ({ success: true, data: { id: 's2', status: 'pending' } }));
    (window.mnemo as unknown as { submissions: Record<string, unknown> }).submissions.submit = submit;
    const failed = sub({ id: 'f1', status: 'failed', serverId: undefined, error: 'queue_full', createdAt: '2026-10-23T00:00:00Z' });
    updateSubmissions(() => [failed, sub({})]);
    render(<Harness />);
    await act(async () => { api?.retry(failed); });
    await waitFor(() => expect(api?.resubmittingId).toBeNull());
    expect(submit).toHaveBeenCalledTimes(1);
    expect(getSubmissions().map((s) => s.status)).toEqual(['in_review', 'listed']);
  });

  it('a failed update reopens in the locked update form, with the fields that failed', async () => {
    catalog().mockResolvedValue({ success: true, data: { source: 'remote', apps: [{ id: 'atlas' }] } });
    const failed = sub({ id: 'f1', status: 'failed', serverId: undefined, description: 'what failed', createdAt: '2026-10-23T00:00:00Z' });
    updateSubmissions(() => [failed, sub({})]);
    render(<Harness />);
    await act(async () => { api?.resumeDraft(getSubmissions()); });
    expect(screen.getByText(/Update of/)).toBeTruthy();
    expect(screen.getByDisplayValue('what failed')).toBeTruthy();
  });

  it('a resumed draft of a new app opens the editable form', async () => {
    catalog().mockResolvedValue({ success: true, data: { source: 'remote', apps: [] } });
    updateSubmissions(() => [sub({ id: 'd1', status: 'draft', serverId: undefined })]);
    render(<Harness />);
    await act(async () => { api?.resumeDraft(getSubmissions()); });
    expect(screen.queryByText(/Update of/)).toBeNull();
    expect(screen.getByDisplayValue('atlas')).toBeTruthy();
  });

  it('🎭 an unreadable catalog is SAID in the window', async () => {
    catalog().mockResolvedValue({ success: false, error: 'OFFLINE' });
    render(<Harness />);
    expect(await screen.findByText(/store catalog could not be read/)).toBeTruthy();
  });

  it('🎭 an « empty » catalog is no list read: said, and no « live » guessed', async () => {
    catalog().mockResolvedValue({ success: true, data: { source: 'empty', apps: [] } });
    updateSubmissions(() => [sub({ status: 'approved' })]);
    render(<Harness />);
    expect(await screen.findByText(/store catalog could not be read/)).toBeTruthy();
    await act(async () => { api?.refresh(); });
    await waitFor(() => expect(api?.refreshing).toBe(false));
    expect(getSubmissions()[0]?.status).toBe('approved');
  });
});
