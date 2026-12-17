// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevSpaceTab — field, 07/10: the tools first, and the agent setup folds away
 * once it is done, remembered on this machine, the live line kept.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { DevSpaceTab } from './DevSpaceTab';

vi.mock('../launchApp', () => ({ launchAppById: vi.fn().mockResolvedValue({ success: true }) }));

const t = (key: string) => key;
const mount = () => render(<DevSpaceTab t={t} compact={false} onOpenDashboard={() => {}} onOpenCreatorFlow={() => {}} />);

beforeEach(() => {
  localStorage.clear();
  (window.mnemo.sdkApps.list as unknown as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue({ success: true, data: [] });
});
afterEach(() => { cleanup(); });

describe('the Dev section, tools first and the setup folded away', () => {
  it('the tools come before the agent setup', () => {
    mount();
    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles.indexOf('hub.devSpace.toolsTitle')).toBeLessThan(titles.indexOf('hub.devSpace.connectTitle'));
  });

  it('folding hides the blocks and the briefing, keeps the live line, and is remembered', () => {
    mount();
    expect(screen.getByText('hub.devSpace.connectLead')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /hub.devSpace.connectFold/ }));
    expect(screen.queryByText('hub.devSpace.connectLead')).not.toBeInTheDocument();
    expect(screen.queryByText('hub.devSpace.prompt.title', { exact: false })).not.toBeInTheDocument();
    expect(screen.getByText('hub.devSpace.connectFolded')).toBeInTheDocument();
    // the live connection line stays: the person still sees the agent is plugged in
    expect(screen.getByRole('button', { name: 'hub.devSpace.live.refresh' })).toBeInTheDocument();
    cleanup();
    mount();
    expect(screen.queryByText('hub.devSpace.connectLead')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /hub.devSpace.connectUnfold/ }));
    expect(screen.getByText('hub.devSpace.connectLead')).toBeInTheDocument();
  });
});
