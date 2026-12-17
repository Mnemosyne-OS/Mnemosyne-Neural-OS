// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OthersPublishTab.test.tsx — the founder's « To publish » tab (doc 62 §15).
 * Its three states, SplitShift as the real case, the button on the REAL publish
 * door (`submissions.publish`), the refresh that walks the status to « listed »,
 * and the install door when the cartridge is not on this machine.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { OthersPublishTab } from './OthersPublishTab';
import { mockMnemo } from '../../../../../test/setup';

const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);

const splitShift = (over: Record<string, unknown> = {}) => ({
  id: '0123456789abcdef',
  status: 'approved',
  receivedAt: '2026-10-20T10:00:00Z',
  developerAlias: 'loyallights',
  installedLocally: true,
  mine: false,
  repoVersion: '1.0.0',
  repoPermissions: ['dialog:open', 'vault:write'],
  payload: {
    appId: '@splitshift/app', name: 'SplitShift', category: 'Productivity', icon: '🕒', description: 'Time tracking',
    repoUrl: 'https://github.com/loyallights/SplitShift', tier: 'free', wallet: '0xDEV', submittedAt: '2026-10-19',
  },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [], version: '0', verified: true, source: 'gate' } });
});
afterEach(() => { cleanup(); });

describe('OthersPublishTab', () => {
  it('lists SplitShift with its author, version, repository and permissions', async () => {
    mockMnemo.submissions.reviewList.mockResolvedValue({ success: true, data: { submissions: [splitShift()] } });
    render(<OthersPublishTab t={t} onInstallFromRepo={vi.fn()} />);
    expect(screen.getByText('hub.others.loading')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('SplitShift')).toBeInTheDocument());
    expect(screen.getByText(/^loyallights ·/)).toBeInTheDocument();
    expect(screen.getByText('0xDEV')).toBeInTheDocument();
    expect(screen.getByText('v1.0.0')).toBeInTheDocument();
    expect(screen.getByText('https://github.com/loyallights/SplitShift')).toBeInTheDocument();
    expect(screen.getByText('dialog:open')).toBeInTheDocument();
    expect(screen.getByText('vault:write')).toBeInTheDocument();
    expect(screen.getByText('hub.others.stateToPublish')).toBeInTheDocument();
  });

  it('leaves out the founder’s own submissions (they live in « My apps »)', async () => {
    mockMnemo.submissions.reviewList.mockResolvedValue({ success: true, data: { submissions: [splitShift({ mine: true })] } });
    render(<OthersPublishTab t={t} onInstallFromRepo={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('hub.others.empty')).toBeInTheDocument());
  });

  it('shows the error state with the raw code, and retries', async () => {
    mockMnemo.submissions.reviewList.mockResolvedValueOnce({ success: false, error: 'WALLET_LOCKED' });
    render(<OthersPublishTab t={t} onInstallFromRepo={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('WALLET_LOCKED')).toBeInTheDocument());
    mockMnemo.submissions.reviewList.mockResolvedValueOnce({ success: true, data: { submissions: [splitShift()] } });
    fireEvent.click(screen.getByText('hub.others.retry'));
    await waitFor(() => expect(screen.getByText('SplitShift')).toBeInTheDocument());
  });

  it('publishes only on the click, through submissions.publish, then reads both lists again', async () => {
    mockMnemo.submissions.reviewList.mockResolvedValue({ success: true, data: { submissions: [splitShift()] } });
    render(<OthersPublishTab t={t} onInstallFromRepo={vi.fn()} />);
    await waitFor(() => expect(screen.getByText(/hub.others.publish$/)).toBeInTheDocument());
    expect(mockMnemo.submissions.publish).not.toHaveBeenCalled();

    mockMnemo.submissions.publish.mockResolvedValueOnce({ success: true, data: { version: 'v2' } });
    mockMnemo.submissions.reviewList.mockResolvedValue({ success: true, data: { submissions: [splitShift({ status: 'published' })] } });
    mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [{ id: '@splitshift/app' }], version: '1', verified: true, source: 'gate' } });
    await act(async () => { fireEvent.click(screen.getByText(/hub.others.publish$/)); });

    expect(mockMnemo.submissions.publish).toHaveBeenCalledWith('0123456789abcdef');
    await waitFor(() => expect(screen.getByText('hub.others.stateListed')).toBeInTheDocument());
    expect(screen.getByText(/hub.others.done/)).toBeInTheDocument();
    expect(mockMnemo.catalog.get).toHaveBeenLastCalledWith({ fresh: true });
  });

  it('a refused publish says why, with the raw code', async () => {
    mockMnemo.submissions.reviewList.mockResolvedValue({ success: true, data: { submissions: [splitShift()] } });
    mockMnemo.submissions.publish.mockResolvedValueOnce({ success: false, error: 'VERSION_UNCHANGED: v1.0.0 is already live' });
    render(<OthersPublishTab t={t} onInstallFromRepo={vi.fn()} />);
    await waitFor(() => expect(screen.getByText(/hub.others.publish$/)).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByText(/hub.others.publish$/)); });
    expect(screen.getByText(/hub.others.errVersion/)).toBeInTheDocument();
    expect(screen.getByText('VERSION_UNCHANGED: v1.0.0 is already live')).toBeInTheDocument();
  });

  it('not installed here: no publish button, the install door opens on the repository', async () => {
    const onInstall = vi.fn();
    mockMnemo.submissions.reviewList.mockResolvedValue({ success: true, data: { submissions: [splitShift({ installedLocally: false })] } });
    render(<OthersPublishTab t={t} onInstallFromRepo={onInstall} />);
    await waitFor(() => expect(screen.getByText('hub.others.notInstalled')).toBeInTheDocument());
    expect(screen.queryByText(/hub.others.publish$/)).toBeNull();
    fireEvent.click(screen.getByText('hub.others.install'));
    expect(onInstall).toHaveBeenCalledWith('https://github.com/loyallights/SplitShift');
  });
});
