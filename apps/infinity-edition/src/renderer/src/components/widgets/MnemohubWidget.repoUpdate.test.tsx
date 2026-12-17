// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.repoUpdate.test.tsx — a cartridge installed from a repository
 * tells its owner a new version exists, and updates after a review.
 *
 * Field report 2026-09-25: MnemoHermes 0.9.1 installed by URL, 0.9.2 out,
 * nothing said so. The pieces (main's check, applyRepoCheck, the dialog) are
 * tested on their own; this pins the SEAM — the store stamping a local card
 * from main's answer and routing its update press to the review.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';

const ID = '@mnemosyne-plugins/mnemo-hermes';
/** The card's update pill (the target version is in its badge and title). */
const UPDATE = /^↑\s*update$/i;

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  // One catalog app: with an EMPTY catalog the store shows the creator hero
  // instead of the grid, and no card at all is on screen.
  mockMnemo.catalog.get.mockResolvedValue({
    success: true,
    data: {
      apps: [{ id: '@mnemo/demo', name: 'demo', displayName: 'Demo App', developer: 'yaka', version: '1.0.0', icon: '◆', description: 'A demo.', category: 'Productivity', type: 'widget', gitUrl: 'https://github.com/yaka/demo' }],
      version: '1', verified: true, source: 'network',
    },
  });
  mockMnemo.plugins.getInstalled.mockResolvedValue({
    success: true,
    plugins: [{ id: ID, version: '0.9.1', manifest: { version: '0.9.1', displayName: 'MnemoHermes' } }],
  });
});
afterEach(() => {
  cleanup();
  // Restore the shared defaults — a mockResolvedValue set here would leak.
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  mockMnemo.plugins.checkUpdates.mockResolvedValue({ success: true, data: { checkedAt: '2026-09-25T00:00:00.000Z', results: [] } });
  mockMnemo.plugins.stageUpdate.mockResolvedValue({ success: false, error: 'NO_SOURCE' });
});

async function renderHub() {
  const canvasRef = createRef<HTMLDivElement>();
  await act(async () => {
    render(
      <MnemohubWidget
        id={'mnemohub' as never}
        initialX={0} initialY={0} zIndex={1}
        canvasRef={canvasRef} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()}
        onResizeEnd={vi.fn()} onGuide={vi.fn()}
      />,
    );
  });
}

const updateRow = (status: 'update' | 'unknown') => ({
  success: true,
  data: {
    checkedAt: '2026-09-25T00:00:00.000Z',
    results: [{
      id: ID, installedVersion: '0.9.1', gitUrl: 'https://github.com/Mnemosyne-OS/MnemoHermes',
      status, ...(status === 'update' ? { latestVersion: '0.9.2', ref: 'HEAD' } : { reason: 'NETWORK' }),
    }],
  },
});

describe('MnemoHub — updates of a cartridge installed from a repository', () => {
  it('asks main on open and offers the published version on the local card', async () => {
    mockMnemo.plugins.checkUpdates.mockResolvedValue(updateRow('update'));
    await renderHub();
    expect(mockMnemo.plugins.checkUpdates).toHaveBeenCalledWith({ force: false });
    await screen.findByText(/v0\.9\.1 → v0\.9\.2/);
    expect(screen.getAllByRole('button', { name: UPDATE }).length).toBeGreaterThan(0);
  });

  it('the offer survives the 4 s resync that rebuilds local cards from disk', async () => {
    mockMnemo.plugins.checkUpdates.mockResolvedValue(updateRow('update'));
    await renderHub();
    await screen.findByText(/v0\.9\.1 → v0\.9\.2/);
    const syncsBefore = mockMnemo.plugins.getInstalled.mock.calls.length;
    await act(async () => { await new Promise(r => setTimeout(r, 4300)); });
    expect(mockMnemo.plugins.getInstalled.mock.calls.length).toBeGreaterThan(syncsBefore);
    expect(screen.getByText(/v0\.9\.1 → v0\.9\.2/)).toBeInTheDocument();
  }, 15_000);

  it('an unknown check offers nothing', async () => {
    mockMnemo.plugins.checkUpdates.mockResolvedValue(updateRow('unknown'));
    await renderHub();
    await waitFor(() => expect(mockMnemo.plugins.checkUpdates).toHaveBeenCalled());
    await screen.findAllByText('MnemoHermes');
    expect(screen.queryByText(/v0\.9\.2/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: UPDATE })).not.toBeInTheDocument();
  });

  it('the update press opens the review, shows the new permission, and only the Install press swaps', async () => {
    mockMnemo.plugins.checkUpdates.mockResolvedValue(updateRow('update'));
    mockMnemo.plugins.stageUpdate.mockResolvedValue({
      success: true,
      data: {
        token: 'tok', pluginId: ID, fromVersion: '0.9.1', toVersion: '0.9.2', newer: true,
        addedPermissions: ['vault:write'], removedPermissions: [], changelog: '## 0.9.2\n- the thing', flags: [],
        gitUrl: 'https://github.com/Mnemosyne-OS/MnemoHermes',
      },
    });
    await renderHub();
    const [btn] = await screen.findAllByRole('button', { name: UPDATE });
    await act(async () => { fireEvent.click(btn as HTMLElement); });

    expect(mockMnemo.plugins.update).not.toHaveBeenCalled();
    expect(mockMnemo.plugins.stageUpdate).toHaveBeenCalledWith(ID);
    await screen.findByText('vault:write');
    expect(screen.getByText(/the thing/)).toBeInTheDocument();
    expect(mockMnemo.plugins.commitUpdate).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /install 0\.9\.2/i })); });
    expect(mockMnemo.plugins.commitUpdate).toHaveBeenCalledWith('tok');
    await screen.findByText(/is now 0\.9\.2/);
  });

  it('a staging that finishes AFTER the dialog closed is thrown away, never left on disk', async () => {
    mockMnemo.plugins.checkUpdates.mockResolvedValue(updateRow('update'));
    let finish: (v: unknown) => void = () => {};
    mockMnemo.plugins.stageUpdate.mockReturnValue(new Promise(r => { finish = r; }));
    await renderHub();
    const [btn] = await screen.findAllByRole('button', { name: UPDATE });
    await act(async () => { fireEvent.click(btn as HTMLElement); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^cancel$/i })); });
    await act(async () => {
      finish({
        success: true,
        data: {
          token: 'late', pluginId: ID, fromVersion: '0.9.1', toVersion: '0.9.2', newer: true,
          addedPermissions: [], removedPermissions: [], changelog: null, flags: [], gitUrl: 'https://github.com/x/y',
        },
      });
    });
    await waitFor(() => expect(mockMnemo.plugins.discardUpdate).toHaveBeenCalledWith('late'));
    expect(mockMnemo.plugins.commitUpdate).not.toHaveBeenCalled();
  });

  it('cancelling the review throws the staged copy away', async () => {
    mockMnemo.plugins.checkUpdates.mockResolvedValue(updateRow('update'));
    mockMnemo.plugins.stageUpdate.mockResolvedValue({
      success: true,
      data: {
        token: 'tok2', pluginId: ID, fromVersion: '0.9.1', toVersion: '0.9.2', newer: true,
        addedPermissions: [], removedPermissions: [], changelog: null, flags: [], gitUrl: 'https://github.com/x/y',
      },
    });
    await renderHub();
    const [btn] = await screen.findAllByRole('button', { name: UPDATE });
    await act(async () => { fireEvent.click(btn as HTMLElement); });
    await screen.findByRole('button', { name: /install 0\.9\.2/i });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^cancel$/i })); });
    expect(mockMnemo.plugins.discardUpdate).toHaveBeenCalledWith('tok2');
    expect(mockMnemo.plugins.commitUpdate).not.toHaveBeenCalled();
  });
});
