// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultNoWorkspace.test.tsx — the Pad's fresh-install state must be a DOOR.
 *
 * The regression these pin: on an install with no workspace the widget rendered
 * one muted line ("No workspace configured.") and no control at all — the
 * header's "+" is gated on the workspace existing, so the surface the beta quest
 * sends a new tester to had nothing to click.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import VaultNoWorkspace from './VaultNoWorkspace';

const vault = () => window.mnemo.vault as unknown as {
  suggestedWorkspace: ReturnType<typeof vi.fn>;
  selectRootFolder: ReturnType<typeof vi.fn>;
  initialize: ReturnType<typeof vi.fn>;
};

const onReady = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vault().suggestedWorkspace.mockResolvedValue('/home/test/Mnemosyne OS');
  vault().initialize.mockResolvedValue({ success: true });
  vault().selectRootFolder.mockResolvedValue(null);
});

afterEach(cleanup);

describe('VaultNoWorkspace', () => {
  it('shows the folder it is about to create, before any click', async () => {
    render(<VaultNoWorkspace onReady={onReady} />);
    expect(await screen.findByText('/home/test/Mnemosyne OS')).toBeTruthy();
    expect(vault().initialize).not.toHaveBeenCalled();
  });

  it('creates the workspace at the suggested path — with NO usage profile', async () => {
    render(<VaultNoWorkspace onReady={onReady} />);
    fireEvent.click(await screen.findByText('Create the workspace'));

    // Zero profiles = zero template vaults: the widget picks a folder for you,
    // never which life domains you keep memory about.
    await waitFor(() => expect(vault().initialize).toHaveBeenCalledWith(
      expect.objectContaining({ rootPath: '/home/test/Mnemosyne OS', profiles: [] }),
    ));
    await waitFor(() => expect(onReady).toHaveBeenCalled());
  });

  it('initializes at the folder the human picked instead', async () => {
    vault().selectRootFolder.mockResolvedValue('D:/elsewhere');
    render(<VaultNoWorkspace onReady={onReady} />);
    fireEvent.click(await screen.findByText('Choose another folder…'));

    await waitFor(() => expect(vault().initialize).toHaveBeenCalledWith(
      expect.objectContaining({ rootPath: 'D:/elsewhere' }),
    ));
  });

  it('a cancelled folder dialog creates nothing', async () => {
    render(<VaultNoWorkspace onReady={onReady} />);
    fireEvent.click(await screen.findByText('Choose another folder…'));

    await waitFor(() => expect(vault().selectRootFolder).toHaveBeenCalled());
    expect(vault().initialize).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
  });

  it('surfaces a failed create and stays on the state (rule 7: never silent)', async () => {
    vault().initialize.mockResolvedValue({ success: false, error: 'EACCES: read-only volume' });
    render(<VaultNoWorkspace onReady={onReady} />);
    fireEvent.click(await screen.findByText('Create the workspace'));

    expect(await screen.findByText(/EACCES: read-only volume/)).toBeTruthy();
    expect(onReady).not.toHaveBeenCalled();
    // Still usable — the human can retry or pick another folder.
    expect(screen.getByText('Choose another folder…')).toBeTruthy();
  });

  it('keeps the picker when main cannot suggest a path', async () => {
    vault().suggestedWorkspace.mockRejectedValue(new Error('no home'));
    render(<VaultNoWorkspace onReady={onReady} />);

    expect(await screen.findByText('Choose another folder…')).toBeTruthy();
    expect(screen.queryByText('Create the workspace')).toBeNull();
  });
});
