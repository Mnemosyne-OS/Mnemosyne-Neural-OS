// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MyAppDetail — a draft has its own buttons (field 2026-10-22, SplitShift: an
 * update saved as a draft showed « update : Draft » and nothing to click).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MyAppDetail } from './MyAppDetail';
import type { Submission } from './submissionShared';
import en from '../../../i18n/locales/en.json';

const sub = (over: Partial<Submission>): Submission => ({
  path: 'link', name: 'SplitShift', appId: '@splitshift/app', category: 'Tools', icon: '⏱', description: 'd',
  repoUrl: 'https://x', id: 'x', status: 'listed', createdAt: '2026-10-01T00:00:00Z', ...over,
});
const live = sub({ id: 'live', serverId: 's1' });
const draft = sub({ id: 'd1', status: 'draft', createdAt: '2026-10-22T00:00:00Z' });

const resume = () => screen.queryByText(new RegExp(en.hub.submit.resumeDraft));
const discard = () => screen.queryByText(en.hub.submit.discardDraft);
const removeAll = () => screen.queryByText(en.hub.myApps.remove.title);
const retry = () => screen.queryByText(new RegExp(en.hub.submit.retrySend));
const edit = () => screen.queryByText(new RegExp(en.hub.submit.editAndResend));
const discardFailed = () => screen.queryByText(en.hub.submit.discardFailed);

function mount(group: Submission[]) {
  const props = { onClose: vi.fn(), onSendUpdate: vi.fn(), onResubmit: vi.fn(), onResumeDraft: vi.fn(), onRetry: vi.fn(), onRemove: vi.fn() };
  render(<MyAppDetail group={group} {...props} />);
  return props;
}

beforeEach(() => { localStorage.setItem('mnemo_lang', 'en'); });

describe('MyAppDetail with a draft', () => {
  it('an update draft of a live app can be resumed', () => {
    const p = mount([draft, live]);
    fireEvent.click(resume()!);
    expect(p.onResumeDraft).toHaveBeenCalledWith([draft, live]);
    expect(p.onClose).toHaveBeenCalled();
  });

  it('🚨 discarding next to a live app removes the draft ONLY, never the gate record', () => {
    const p = mount([draft, live]);
    expect(removeAll()).toBeNull();
    fireEvent.click(discard()!);
    expect(p.onRemove).toHaveBeenCalledWith([draft]);
  });

  it('🚨 behind a newer failed send, the local records keep their buttons and go together', () => {
    const failed = sub({ id: 'f1', status: 'failed', createdAt: '2026-10-23T00:00:00Z' });
    const p = mount([failed, draft, live]);
    expect(retry()).not.toBeNull();
    expect(edit()).not.toBeNull();
    fireEvent.click(discard()!);
    expect(p.onRemove).toHaveBeenCalledWith([failed, draft]);
  });

  it('a new app saved as a draft can be resumed, and keeps its own Remove', () => {
    mount([draft]);
    expect(resume()).not.toBeNull();
    expect(discard()).toBeNull();
    expect(removeAll()).not.toBeNull();
  });

  it('a live app with no draft offers neither', () => {
    mount([live]);
    expect(resume()).toBeNull();
    expect(discard()).toBeNull();
    expect(retry()).toBeNull();
  });
});

// 2026-10-23: a failed send had no button either.
describe('MyAppDetail with a failed send', () => {
  const failed = sub({ id: 'f1', status: 'failed', error: 'queue_full', createdAt: '2026-10-23T00:00:00Z' });

  it('says why in words, and can be retried as it was', () => {
    const p = mount([failed, live]);
    expect(screen.getByText(new RegExp(en.hub.submit.errQueueFull))).toBeTruthy();
    fireEvent.click(retry()!);
    expect(p.onRetry).toHaveBeenCalledWith(failed);
  });

  it('can be reopened in the form, and removed alone next to the live app', () => {
    const p = mount([failed, live]);
    fireEvent.click(edit()!);
    expect(p.onResumeDraft).toHaveBeenCalledWith([failed, live]);
    cleanup();
    const q = mount([failed, live]);
    fireEvent.click(discardFailed()!);
    expect(q.onRemove).toHaveBeenCalledWith([failed]);
  });

  it('🚨 a new app whose only send failed is not a dead end either', () => {
    mount([failed]);
    expect(retry()).not.toBeNull();
    expect(edit()).not.toBeNull();
    expect(discardFailed()).not.toBeNull();
  });
});
