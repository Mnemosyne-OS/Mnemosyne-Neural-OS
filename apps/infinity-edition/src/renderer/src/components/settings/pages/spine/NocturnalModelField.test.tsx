// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NocturnalModelField — the night sorter's naming model (doc 43 §8).
 *
 * What a person must be able to trust here: the models they downloaded are
 * listed, a list nobody read is never « no model », a download offered is
 * started once and its refusal is said, and a download only edits the draft.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NocturnalModelField } from './NocturnalModelField';

const getRegistry = vi.mocked(window.mnemo.model.getRegistry);
const getInstalled = vi.mocked(window.mnemo.model.getInstalled);
const download = vi.mocked(window.mnemo.model.download);
const onDownloadProgress = vi.mocked(window.mnemo.model.onDownloadProgress);

const GB = 1e9;
const REGISTRY = [
  { id: 'small-rec', label: 'Small Rec', task: 'chat', tags: ['recommended'], sizeBytes: 1.3 * GB, minRamGb: 4 },
  { id: 'other', label: 'Other Model', task: 'chat', tags: [], sizeBytes: 3 * GB, minRamGb: 6 },
];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  // Implementations outlive clearAllMocks: the shared default comes back.
  onDownloadProgress.mockImplementation(() => () => {});
});

function mount(value: string, installed: unknown[] = []) {
  getRegistry.mockResolvedValue(REGISTRY);
  getInstalled.mockResolvedValue(installed);
  const onChange = vi.fn();
  render(<NocturnalModelField value={value} onChange={onChange} />);
  return onChange;
}

describe('NocturnalModelField', () => {
  it('lists the downloaded models and selects the saved one', async () => {
    mount('other', [{ id: 'other' }]);
    const select = await screen.findByRole('combobox', { name: /naming model/i });
    expect(select).toHaveValue('other');
    expect(screen.getByRole('option', { name: 'Other Model' })).toBeInTheDocument();
    expect(screen.queryByTestId('nocturnal-model-offer')).toBeNull();
    expect(screen.getByText(/stays loaded in memory/i)).toBeInTheDocument();
  });

  it('a list it could not read says so, never « no model downloaded »', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    getRegistry.mockRejectedValue(new Error('boom'));
    getInstalled.mockResolvedValue([]);
    render(<NocturnalModelField value="" onChange={vi.fn()} />);
    expect(await screen.findByTestId('nocturnal-model-error')).toHaveTextContent(/could not read/i);
    expect(screen.queryByText(/no local model downloaded/i)).toBeNull();
    expect(screen.queryByTestId('nocturnal-model-offer')).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('nothing on disk: offers the light model, and a download only edits the draft', async () => {
    const onChange = mount('');
    download.mockResolvedValue({ success: true });
    const offer = await screen.findByTestId('nocturnal-model-offer');
    expect(offer).toHaveTextContent('Small Rec');

    getInstalled.mockResolvedValue([{ id: 'small-rec' }]);
    await userEvent.click(screen.getByRole('button', { name: /download/i }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith('small-rec'));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith('small-rec');
    expect(window.mnemo.nocturnal.setConfig).not.toHaveBeenCalled();
  });

  it('a refused download is said, and the model is not chosen', async () => {
    const onChange = mount('');
    download.mockResolvedValue({ success: false, error: 'DISK_FULL' });
    await screen.findByTestId('nocturnal-model-offer');

    await userEvent.click(screen.getByRole('button', { name: /download/i }));

    expect(await screen.findByTestId('nocturnal-model-dl-error')).toHaveTextContent('DISK_FULL');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /download/i })).toBeEnabled();
  });

  it('a download of the offer started elsewhere disables the button, and stops listening when gone', async () => {
    const off = vi.fn();
    let push: ((p: Parameters<Parameters<typeof window.mnemo.model.onDownloadProgress>[0]>[0]) => void) | null = null;
    onDownloadProgress.mockImplementation((cb) => { push = cb; return off; });
    mount('');
    await screen.findByTestId('nocturnal-model-offer');

    await waitFor(() => expect(push).not.toBeNull());
    act(() => push!({ modelId: 'small-rec', status: 'downloading', bytesReceived: 0, bytesTotal: 0, speedBps: 0 }));
    // No total: no percentage, the word says it moves.
    expect(await screen.findByRole('button', { name: /downloading/i })).toBeDisabled();
    act(() => push!({ modelId: 'small-rec', status: 'downloading', bytesReceived: 650, bytesTotal: 1300, speedBps: 0 }));
    expect(await screen.findByRole('button', { name: '50 %' })).toBeDisabled();

    cleanup();
    expect(off).toHaveBeenCalled();
  });

  it('keeps an Ollama tag readable and editable', async () => {
    const onChange = mount('llama3.2:latest');
    const select = await screen.findByRole('combobox', { name: /naming model/i });
    expect(select).toHaveValue('__ollama__');
    const tag = screen.getByRole('textbox', { name: /ollama/i });
    expect(tag).toHaveValue('llama3.2:latest');

    await userEvent.selectOptions(select, '');
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('a chosen model gone from the disk reads as such and is offered back', async () => {
    mount('other', [{ id: 'small-rec' }]);
    const select = await screen.findByRole('combobox', { name: /naming model/i });
    expect(select).toHaveValue('other');
    expect(screen.getByRole('option', { name: /other model \(no longer on disk\)/i })).toBeInTheDocument();
    expect(screen.getByTestId('nocturnal-model-offer')).toHaveTextContent('Other Model');
  });
});
