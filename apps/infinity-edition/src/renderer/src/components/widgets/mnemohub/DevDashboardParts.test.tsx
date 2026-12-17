// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevDashboardParts — the metrics row says « — » for a count it could not read.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { DevMetricsRow, DevAppsList } from './DevDashboardParts';
import type { Submission } from './submissionShared';
import en from '../../../i18n/locales/en.json';

const metrics = { apps: 2, live: 1, inReview: 0, changes: 0, drafts: 1 };

function tileValue(label: string): string | null {
  return screen.getByText(label).previousElementSibling?.textContent ?? null;
}

describe('DevMetricsRow', () => {
  it('🎭 an unreadable count is « — », never 0; a read count shows its number', async () => {
    const m = window.mnemo as unknown as { plugins: Record<string, unknown>; wallet: Record<string, unknown> };
    m.plugins.getLinkedDev = vi.fn(async () => { throw new Error('IPC down'); });
    m.wallet.licenseSupply = vi.fn(async () => ({ success: true, data: { total: 11 } }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<DevMetricsRow metrics={metrics as never} />);
    await waitFor(() => expect(tileValue(en.wallet.identity.counterLabel)).toBe('11'));
    expect(tileValue(en.hub.dev.metricLinked)).toBe('—');
    expect(tileValue(en.hub.dev.metricApps)).toBe('2');
  });
});

// Field 2026-10-22 (SplitShift): the card showed « update : Draft » and nothing to click.
describe('DevAppsList with a draft', () => {
  const sub = (over: Partial<Submission>): Submission => ({
    path: 'link', name: 'SplitShift', appId: '@splitshift/app', category: 'Tools', icon: 'S', description: 'd',
    repoUrl: '', id: 'x', status: 'listed', createdAt: '2026-10-01T00:00:00Z', ...over,
  });
  const live = sub({ id: 'live', serverId: 's1' });
  const draft = sub({ id: 'd1', status: 'draft', createdAt: '2026-10-22T00:00:00Z' });

  it('🚨 the update draft of a live app is resumed or discarded alone', () => {
    localStorage.setItem('mnemo_lang', 'en');
    const onResumeDraft = vi.fn();
    const onRemoveGroup = vi.fn();
    render(<DevAppsList groups={[[draft, live]]} resubmittingId={null} onSendUpdate={vi.fn()} onResubmit={vi.fn()} onResumeDraft={onResumeDraft} onRemoveGroup={onRemoveGroup} />);
    fireEvent.click(screen.getByText(new RegExp(en.hub.submit.resumeDraft)));
    expect(onResumeDraft).toHaveBeenCalledWith([draft, live]);
    fireEvent.click(screen.getByText(en.hub.submit.discardDraft));
    expect(onRemoveGroup).toHaveBeenCalledWith([draft]);
  });
});

// 2026-10-23: a failed send had no button either.
describe('DevAppsList with a failed send', () => {
  const sub = (over: Partial<Submission>): Submission => ({
    path: 'link', name: 'SplitShift', appId: '@splitshift/app', category: 'Tools', icon: 'S', description: 'd',
    repoUrl: '', id: 'x', status: 'listed', createdAt: '2026-10-01T00:00:00Z', ...over,
  });
  const live = sub({ id: 'live', serverId: 's1' });
  const failed = sub({ id: 'f1', status: 'failed', error: 'queue_full', createdAt: '2026-10-23T00:00:00Z' });

  it('says why, retries as it was, and is removed alone', () => {
    localStorage.setItem('mnemo_lang', 'en');
    const onRetry = vi.fn();
    const onRemoveGroup = vi.fn();
    render(<DevAppsList groups={[[failed, live]]} resubmittingId={null} onSendUpdate={vi.fn()} onResubmit={vi.fn()} onResumeDraft={vi.fn()} onRetry={onRetry} onRemoveGroup={onRemoveGroup} />);
    expect(screen.getByText(new RegExp(en.hub.submit.errQueueFull))).toBeTruthy();
    fireEvent.click(screen.getByText(new RegExp(en.hub.submit.retrySend)));
    expect(onRetry).toHaveBeenCalledWith(failed);
    fireEvent.click(screen.getByText(en.hub.submit.discardFailed));
    expect(onRemoveGroup).toHaveBeenCalledWith([failed]);
  });

  it('🚨 while it goes again, its button cannot send it twice', () => {
    localStorage.setItem('mnemo_lang', 'en');
    const onRetry = vi.fn();
    render(<DevAppsList groups={[[failed, live]]} resubmittingId="f1" onSendUpdate={vi.fn()} onResubmit={vi.fn()} onRetry={onRetry} onRemoveGroup={vi.fn()} />);
    const busy = screen.getByText(en.hub.submit.resubmitting).closest('button') as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
  });
});
