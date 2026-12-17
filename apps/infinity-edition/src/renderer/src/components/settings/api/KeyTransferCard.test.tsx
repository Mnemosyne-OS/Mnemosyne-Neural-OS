// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * KeyTransferCard — what the card says about the keys, and what it sends
 * (doc 155 §4). The rules pinned: a locked store is never shown as "no key",
 * one click exports to this machine and one click imports it back, the
 * other-computer export waits for a passphrase long enough, and the import
 * line counts what was written and what was kept.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyTransferCard } from './KeyTransferCard';

const transferStatus = vi.fn();
const transferExport = vi.fn();
const transferImport = vi.fn();
const transferDelete = vi.fn();

type Data = { store: 'readable' | 'none' | 'unreadable'; providers: string[]; hf: boolean; secure: boolean; file: { path: string; createdAt: string | null; seal?: 'machine' | 'passphrase' | null } | null; minPassphrase: number };
const status = (over: Partial<Data> = {}) => ({
  success: true,
  data: { store: 'readable', providers: ['anthropic'], hf: false, secure: true, file: null, minPassphrase: 12, ...over } as Data,
});

beforeEach(() => {
  (window as unknown as { mnemo: unknown }).mnemo = { keys: { transferStatus, transferExport, transferImport, transferDelete } };
});
afterEach(() => {
  transferStatus.mockReset(); transferExport.mockReset(); transferImport.mockReset(); transferDelete.mockReset();
});

describe('KeyTransferCard', () => {
  it('a locked store reads as locked, never as "no key", and cannot be exported', async () => {
    transferStatus.mockResolvedValue(status({ store: 'unreadable', providers: [] }));
    render(<KeyTransferCard />);
    const line = await screen.findByTestId('key-transfer-store');
    await waitFor(() => expect(line.textContent).toMatch(/locked/i));
    expect(line.textContent).not.toMatch(/No key/i);
    expect(screen.getByRole('button', { name: /^Export$/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /another computer/ }));
    await userEvent.type(screen.getByLabelText(/Passphrase/), 'a very long passphrase');
    expect(screen.getByRole('button', { name: /^Export$/ })).toBeDisabled();
  });

  it('one click exports to this machine: nothing to type, nothing shown to type into', async () => {
    transferStatus.mockResolvedValue(status({ providers: ['anthropic', 'openai'] }));
    transferExport.mockResolvedValue({ success: true, data: { path: '/x', seal: 'machine', providers: ['anthropic', 'openai'], hf: false } });
    render(<KeyTransferCard />);
    await screen.findByTestId('key-transfer-store');
    expect(screen.queryByLabelText(/Passphrase/)).toBeNull();
    const exportBtn = screen.getByRole('button', { name: /^Export$/ });
    await waitFor(() => expect(exportBtn).toBeEnabled());
    await userEvent.click(exportBtn);
    expect(transferExport).toHaveBeenCalledWith('');
    await waitFor(() => expect(screen.getByTestId('key-transfer-result').textContent).toMatch(/2 key\(s\) exported/));
  });

  it('one click imports the automatic copy, which has no Delete button (it would come back)', async () => {
    transferStatus.mockResolvedValue(status({ store: 'unreadable', providers: [], file: { path: '/x', createdAt: '2026-10-14T10:00:00Z', seal: 'machine' } }));
    transferImport.mockResolvedValue({ success: true, data: { written: ['anthropic'], kept: [], hf: 'absent', fileDeleted: false } });
    render(<KeyTransferCard />);
    await waitFor(() => expect(screen.getByTestId('key-transfer-file').textContent).toMatch(/Automatic copy of .*tied to this computer/));
    expect(screen.queryByLabelText(/Passphrase/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Delete the export/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    expect(transferImport).toHaveBeenCalledWith('');
    await waitFor(() => expect(screen.getByTestId('key-transfer-result').textContent).toBe('1 imported, 0 kept'));
  });

  it('a passphrase export keeps its Delete button, and its import says the file is gone', async () => {
    transferStatus.mockResolvedValue(status({ store: 'unreadable', providers: [], file: { path: '/x', createdAt: '2026-10-14T10:00:00Z', seal: 'passphrase' } }));
    transferImport.mockResolvedValue({ success: true, data: { written: ['anthropic'], kept: [], hf: 'absent', fileDeleted: true } });
    render(<KeyTransferCard />);
    await screen.findByTestId('key-transfer-file');
    expect(screen.getByRole('button', { name: /Delete the export/ })).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/Passphrase/), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    await waitFor(() => expect(screen.getByTestId('key-transfer-result').textContent).toMatch(/1 imported, 0 kept · Export deleted/));
  });

  it('an export from another computer is named, not shown as a wrong passphrase', async () => {
    transferStatus.mockResolvedValue(status({ file: { path: '/x', createdAt: '2026-10-14T10:00:00Z', seal: 'machine' } }));
    transferImport.mockResolvedValue({ success: false, error: 'OTHER_MACHINE' });
    render(<KeyTransferCard />);
    await screen.findByTestId('key-transfer-file');
    await userEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    await waitFor(() => expect(screen.getByTestId('key-transfer-result').textContent).toMatch(/made on another computer/));
  });

  it('names the saved keys by provider, and says when there is none', async () => {
    transferStatus.mockResolvedValueOnce(status({ providers: ['anthropic', 'elevenlabs'], hf: true }));
    const { unmount } = render(<KeyTransferCard />);
    await waitFor(() => expect(screen.getByTestId('key-transfer-store').textContent).toMatch(/ElevenLabs.*Hugging Face/));
    unmount();
    transferStatus.mockResolvedValueOnce(status({ store: 'none', providers: [] }));
    render(<KeyTransferCard />);
    await waitFor(() => expect(screen.getByTestId('key-transfer-store').textContent).toMatch(/No key saved/));
  });

  it('the other-computer export waits for the minimum length, then sends the passphrase and reports the count', async () => {
    transferStatus.mockResolvedValue(status({ providers: ['anthropic', 'openai'] }));
    transferExport.mockResolvedValue({ success: true, data: { path: '/x', seal: 'passphrase', providers: ['anthropic', 'openai'], hf: true } });
    render(<KeyTransferCard />);
    await screen.findByTestId('key-transfer-store');
    await userEvent.click(screen.getByRole('button', { name: /another computer/ }));
    const input = screen.getByLabelText(/Passphrase/);
    await userEvent.type(input, 'short');
    const exportBtn = screen.getByRole('button', { name: /^Export$/ });
    expect(exportBtn).toBeDisabled();
    await userEvent.type(input, ' but now long');
    await waitFor(() => expect(exportBtn).toBeEnabled());
    await userEvent.click(exportBtn);
    expect(transferExport).toHaveBeenCalledWith('short but now long');
    await waitFor(() => expect(screen.getByTestId('key-transfer-result').textContent).toMatch(/3 key\(s\) exported/));
    // Done: the field folds away, the next export is one click again.
    expect(screen.queryByLabelText(/Passphrase/)).toBeNull();
  });

  it('import is offered only when an export waits, and says what it wrote and what it kept', async () => {
    transferStatus.mockResolvedValue(status({ store: 'unreadable', providers: [], file: { path: '/x', createdAt: '2026-10-14T10:00:00Z', seal: 'passphrase' } }));
    transferImport.mockResolvedValue({ success: true, data: { written: ['anthropic', 'openai'], kept: ['gemini'], hf: 'imported', fileDeleted: false } });
    render(<KeyTransferCard />);
    await screen.findByTestId('key-transfer-file');
    await userEvent.type(screen.getByLabelText(/Passphrase/), 'x');
    await userEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    await waitFor(() => expect(screen.getByTestId('key-transfer-result').textContent).toMatch(/3 imported, 1 kept/));
  });

  it('a refusal is translated by its code, and an unreadable status says so instead of showing nothing', async () => {
    transferStatus.mockResolvedValue(status({ file: { path: '/x', createdAt: null } }));
    transferImport.mockResolvedValue({ success: false, error: 'WRONG_PASSPHRASE' });
    render(<KeyTransferCard />);
    await waitFor(() => expect(screen.getByTestId('key-transfer-file').textContent).toMatch(/unreadable/i));
    await userEvent.type(screen.getByLabelText(/Passphrase/), 'nope');
    await userEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    await waitFor(() => expect(screen.getByTestId('key-transfer-result').textContent).toMatch(/Wrong passphrase/));
  });

  it('a status call that fails is said, never shown as an empty store', async () => {
    transferStatus.mockResolvedValue({ success: false, error: 'boom' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<KeyTransferCard />);
    await waitFor(() => expect(screen.getByTestId('key-transfer-store').textContent).toMatch(/unreadable/i));
    expect(screen.getByTestId('key-transfer-store').textContent).not.toMatch(/No key/i);
  });
});
