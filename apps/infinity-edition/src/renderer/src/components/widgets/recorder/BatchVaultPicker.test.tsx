// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BatchVaultPicker.test — choosing where a batch is filed IS the consent, and
 * a new vault is created through the shared recipe (doc 112 §13).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';

const createWatchedVault = vi.fn(async (_o: unknown) => ({ absolutePath: '/vaults/new' }));
vi.mock('../../../lib/createWatchedVault', () => ({
  createWatchedVault: (o: unknown) => createWatchedVault(o),
}));

import BatchVaultPicker from './BatchVaultPicker';

const batch = (over: Partial<RecorderBatch> = {}): RecorderBatch => ({ id: 'B', createdAt: '2026-10-21T09:00:00.000Z', name: 'Interviews', ...over });
const vault = (workspaceId: string, over: Record<string, unknown> = {}) => ({
  workspaceId, name: `V-${workspaceId}`, extensions: ['.md', '.pdf'], sandbox: false, manifestRead: true, ...over,
});

beforeEach(() => {
  cleanup();
  createWatchedVault.mockClear();
  vi.mocked(window.mnemo.capture.destinations).mockResolvedValue({ success: true, data: { vaults: [
    vault('w1'), vault('pdfOnly', { extensions: ['.pdf'] }), vault('sand', { sandbox: true }), vault('unread', { manifestRead: false }),
  ] } });
  vi.mocked(window.mnemo.recorder.batchUpdate).mockReset();
  vi.mocked(window.mnemo.recorder.batchUpdate).mockResolvedValue({
    success: true, data: { batch: batch(), filed: 3, fileFailed: [] },
  });
  vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue(null);
});

const open = (over: Partial<Parameters<typeof BatchVaultPicker>[0]> = {}) => {
  const onDone = vi.fn();
  render(<BatchVaultPicker batch={batch()} displayName="Interviews" files={3} onDone={onDone} onClose={() => undefined} {...over} />);
  return { onDone };
};

describe('BatchVaultPicker', () => {
  it('offers only vaults that read Markdown, never a sandbox or a vault it could not read', async () => {
    open();
    await screen.findByTestId('vault-option-w1');
    expect(screen.queryByTestId('vault-option-pdfOnly')).toBeNull();
    expect(screen.queryByTestId('vault-option-sand')).toBeNull();
    expect(screen.queryByTestId('vault-option-unread')).toBeNull();
  });

  it('gives the batch its vault WITH the words of the document, and says how many were filed', async () => {
    const { onDone } = open();
    fireEvent.click(await screen.findByTestId('vault-option-w1'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const req = vi.mocked(window.mnemo.recorder.batchUpdate).mock.calls[0]![0];
    expect(req).toMatchObject({ id: 'B', vault: { workspaceId: 'w1', name: 'V-w1' } });
    expect(Object.keys(req.labels!).sort()).toEqual(['me', 'other', 'owner', 'solo', 'them']);
    expect(onDone.mock.calls[0]![0]).toContain('3');
  });

  it('says that copies already in ANOTHER vault stay there', async () => {
    const { onDone } = open({ batch: batch({ vault: { workspaceId: 'old', name: 'Old' } }) });
    fireEvent.click(await screen.findByTestId('vault-option-w1'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    // Two sentences: how many were filed, and that the old ones stay.
    expect(onDone.mock.calls[0]![0].split('.').filter(Boolean).length).toBeGreaterThanOrEqual(2);
  });

  it('🎭 an unread list is an ERROR, never « you have no vault »', async () => {
    vi.mocked(window.mnemo.capture.destinations).mockResolvedValue({ success: false, error: 'BOOM' });
    open();
    await screen.findByTestId('vault-picker-error');
    expect(screen.getByTestId('vault-picker-error').textContent).toContain('BOOM');
  });

  it('a refused update stays on screen with main\'s code', async () => {
    vi.mocked(window.mnemo.recorder.batchUpdate).mockResolvedValue({ success: false, error: 'BATCHES_UNREADABLE' });
    const { onDone } = open();
    fireEvent.click(await screen.findByTestId('vault-option-w1'));
    await screen.findByTestId('vault-picker-error');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('creates a vault on a picked folder through the shared recipe, then files into it', async () => {
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue('/disk/Transcripts');
    // The new vault appears in the list on the second read.
    vi.mocked(window.mnemo.capture.destinations)
      .mockResolvedValueOnce({ success: true, data: { vaults: [vault('w1')] } })
      .mockResolvedValue({ success: true, data: { vaults: [vault('w1'), vault('fresh', { name: 'My batch' })] } });
    const { onDone } = open();
    await screen.findByTestId('vault-option-w1');
    await act(async () => { fireEvent.click(screen.getByTestId('new-vault')); });
    fireEvent.change(await screen.findByTestId('new-vault-name'), { target: { value: 'My batch' } });
    await act(async () => { fireEvent.click(screen.getByTestId('new-vault-create')); });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(createWatchedVault).toHaveBeenCalledWith(expect.objectContaining({
      name: 'My batch',
      target: expect.objectContaining({ path: '/disk/Transcripts', extensions: ['.md', '.txt'] }),
    }));
    expect(vi.mocked(window.mnemo.recorder.batchUpdate).mock.calls[0]![0]).toMatchObject({ vault: { workspaceId: 'fresh' } });
  });

  it('a cancelled folder picker says nothing and creates nothing', async () => {
    open();
    await screen.findByTestId('vault-option-w1');
    await act(async () => { fireEvent.click(screen.getByTestId('new-vault')); });
    expect(screen.queryByTestId('new-vault-name')).toBeNull();
    expect(createWatchedVault).not.toHaveBeenCalled();
  });

  it('stops filing a batch that has a vault', async () => {
    const { onDone } = open({ batch: batch({ vault: { workspaceId: 'w1', name: 'V-w1' } }) });
    fireEvent.click(await screen.findByTestId('vault-stop'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(vi.mocked(window.mnemo.recorder.batchUpdate).mock.calls[0]![0]).toEqual({ id: 'B', vault: null });
  });
});
