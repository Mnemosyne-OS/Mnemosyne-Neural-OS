// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OpenWithKeep.test.tsx — « Mémoriser » on the window of a handed-over file:
 * absent for any other file, « already in memory » when a watched folder reads
 * it, and one copy into the picked vault otherwise. Nothing is copied without
 * the press.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import OpenWithKeep from './OpenWithKeep';

const NOTE = 'C:\\Desk\\a.md';
const PLACE = 'C:\\place\\a.md';
const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

type Fn = ReturnType<typeof vi.fn>;
const ow = () => window.mnemo.openWith as unknown as { status: Fn; memorize: Fn };
const cap = () => window.mnemo.capture as unknown as { destinations: Fn };

const vaults = [
  { workspaceId: 'notes', name: 'Notes', extensions: ['.md'], manifestRead: true, sandbox: false, protection: 'NORMAL' },
  { workspaceId: 'journal', name: 'Journal', extensions: ['.md'], manifestRead: true, sandbox: false, protection: 'MAXIMUM' },
  { workspaceId: 'app', name: 'App sandbox', extensions: ['.md'], manifestRead: true, sandbox: true, protection: 'NORMAL' },
  { workspaceId: 'pdfs', name: 'Papers', extensions: ['.pdf'], manifestRead: true, sandbox: false, protection: 'NORMAL' },
  { workspaceId: 'blind', name: 'Unread', extensions: ['.md'], manifestRead: false, sandbox: false, protection: null },
];

beforeEach(() => {
  ow().status.mockReset().mockResolvedValue({ success: true, data: { opened: true, inMemory: false, vaultName: null } });
  ow().memorize.mockReset().mockResolvedValue({ success: true, data: { copiedTo: 'X' } });
  cap().destinations = vi.fn().mockResolvedValue({ success: true, data: { vaults } });
});

describe('OpenWithKeep', () => {
  it('shows nothing for a file the OS did not hand over', async () => {
    ow().status.mockResolvedValue({ success: true, data: { opened: false, inMemory: false, vaultName: null } });
    const { container } = render(<OpenWithKeep path={PLACE} t={t} />);
    await waitFor(() => expect(ow().status).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('says where a file already in memory is, and offers no copy', async () => {
    ow().status.mockResolvedValue({ success: true, data: { opened: true, inMemory: true, vaultName: 'Notes' } });
    render(<OpenWithKeep path={NOTE} t={t} />);
    expect(await screen.findByTestId('openwith-in-memory')).toHaveTextContent('Notes');
    expect(screen.queryByTestId('openwith-memorize')).toBeNull();
  });

  it('copies nothing until the vault is picked and the copy pressed', async () => {
    render(<OpenWithKeep path={NOTE} t={t} />);
    fireEvent.click(await screen.findByTestId('openwith-memorize'));
    const select = await screen.findByTestId('openwith-vault') as HTMLSelectElement;
    // Nothing preselected, so the copy button stays off.
    expect(select.value).toBe('');
    expect(screen.getByTestId('openwith-go')).toBeDisabled();
    expect(ow().memorize).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: 'notes' } });
    fireEvent.click(screen.getByTestId('openwith-go'));
    expect(await screen.findByTestId('openwith-kept')).toHaveTextContent('Notes');
    expect(ow().memorize).toHaveBeenCalledWith({ path: NOTE, workspaceId: 'notes' });
  });

  it('offers only vaults that take this extension, read manifests, no sandbox; MAXIMUM marked', async () => {
    render(<OpenWithKeep path={NOTE} t={t} />);
    fireEvent.click(await screen.findByTestId('openwith-memorize'));
    const select = await screen.findByTestId('openwith-vault');
    const labels = Array.from(select.querySelectorAll('option')).map(o => o.value);
    expect(labels).toEqual(['', 'notes', 'journal']);
    expect(select.textContent).toContain('explorer.handedOver.protected');
  });

  it('a PDF is offered to the vaults that take PDFs', async () => {
    render(<OpenWithKeep path="/home/u/Paper.PDF" t={t} />);
    fireEvent.click(await screen.findByTestId('openwith-memorize'));
    const select = await screen.findByTestId('openwith-vault');
    expect(Array.from(select.querySelectorAll('option')).map(o => o.value)).toEqual(['', 'pdfs']);
  });

  it('a refused copy says why', async () => {
    ow().memorize.mockResolvedValue({ success: false, error: 'VAULT_REFUSES_TYPE' });
    render(<OpenWithKeep path={NOTE} t={t} />);
    fireEvent.click(await screen.findByTestId('openwith-memorize'));
    fireEvent.change(await screen.findByTestId('openwith-vault'), { target: { value: 'notes' } });
    fireEvent.click(screen.getByTestId('openwith-go'));
    expect(await screen.findByTestId('openwith-error')).toHaveTextContent('VAULT_REFUSES_TYPE');
  });
});
