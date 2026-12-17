// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.resumeDraft — the Hub reopens an update saved as a draft
 * (field 2026-10-22, SplitShift: « Update · Draft » and nothing to click),
 * and saving it again replaces the draft instead of adding a second one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';
import { SUBMISSIONS_KEY, getSubmissions, __resetSubmissionsStore } from './mnemohub/submissionsStore';
import type { Submission } from './mnemohub/submissionShared';
import en from '../../i18n/locales/en.json';

const base = {
  path: 'link' as const, name: 'SplitShift', appId: '@splitshift/app', category: 'Productivity', icon: '⏱',
  description: 'Time tracking', repoUrl: 'https://github.com/loyallights/SplitShift',
};
const live: Submission = { ...base, id: 'live', serverId: 's1', status: 'listed', createdAt: '2026-10-21T00:00:00Z' };
const draft: Submission = { ...base, id: 'd1', status: 'draft', description: 'Voice commands', createdAt: '2026-10-22T13:00:00Z' };

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify([draft, live]));
  __resetSubmissionsStore();
  mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [], version: '1', verified: true, source: 'network' } });
  mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 0, allowed: true } });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  mockMnemo.license.getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
});
afterEach(() => { cleanup(); });

describe('resuming a draft in the Hub', () => {
  it('🚨 the update draft reopens in the locked update form, and saving it leaves ONE draft', async () => {
    const canvasRef = createRef<HTMLDivElement>();
    await act(async () => {
      render(<MnemohubWidget id={'mnemohub' as never} initialX={0} initialY={0} zIndex={1} canvasRef={canvasRef} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />);
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.hub.tab.dev })); });
    await act(async () => { fireEvent.click(await screen.findByText(en.hub.devlink.details)); });
    await act(async () => { fireEvent.click(await screen.findByText(new RegExp(en.hub.submit.resumeDraft))); });

    expect(await screen.findByText(new RegExp(en.hub.submit.updateMode))).toBeTruthy();
    expect(screen.getByDisplayValue('Voice commands')).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByText(new RegExp(en.hub.submit.saveDraft))); });
    const drafts = getSubmissions().filter((s) => s.status === 'draft');
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.id).not.toBe('d1');
    expect(getSubmissions().some((s) => s.id === 'live')).toBe(true);
  });

  it('🚨 a failed update is retried from its detail, and the attempt takes its place', async () => {
    const failed: Submission = { ...base, id: 'f1', status: 'failed', error: 'queue_full', createdAt: '2026-10-23T09:00:00Z' };
    localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify([failed, live]));
    __resetSubmissionsStore();
    mockMnemo.submissions.submit.mockResolvedValue({ success: true, data: { id: 'cafecafecafecafe', status: 'pending' } });
    const canvasRef = createRef<HTMLDivElement>();
    await act(async () => {
      render(<MnemohubWidget id={'mnemohub' as never} initialX={0} initialY={0} zIndex={1} canvasRef={canvasRef} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />);
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.hub.tab.dev })); });
    await act(async () => { fireEvent.click(await screen.findByText(en.hub.devlink.details)); });
    await act(async () => { fireEvent.click(await screen.findByText(new RegExp(en.hub.submit.retrySend))); });

    expect(mockMnemo.submissions.submit).toHaveBeenCalledWith(expect.objectContaining({ appId: '@splitshift/app' }));
    expect(getSubmissions().map((s) => s.status)).toEqual(['in_review', 'listed']);
  });
});
