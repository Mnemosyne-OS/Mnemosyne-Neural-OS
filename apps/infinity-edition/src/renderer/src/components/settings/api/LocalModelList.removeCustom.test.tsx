// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalModelList.removeCustom.test.tsx — the remove control of a model the
 * person added (INT-15, 2026-11-14).
 *
 * Its ✕ acted on the first click and said nothing, while main also deletes the
 * file it downloaded: 8 GB from a Hugging Face link, gone to tidy a list. It now
 * asks like a catalogue model, and the list says what happened, without
 * claiming a deletion main does not make (a .gguf of the person's own stays).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalModelList, type CustomModelEntry } from './LlmAccordion';

const ID = 'custom-abc';

function renderCustom(
  entry: Partial<CustomModelEntry> = {},
  opts: { onDisk?: boolean; inUse?: boolean | 'unknown'; onRemoveCustom?: (id: string) => Promise<{ success: boolean; error?: string }> } = {},
) {
  const onRemoveCustom = vi.fn(opts.onRemoveCustom ?? (async () => ({ success: true })));
  render(
    <LocalModelList
      selected="qwen35-2b-q4" onChange={vi.fn()} downloads={{}}
      downloadedIds={new Set(opts.onDisk ? [ID] : [])}
      customModels={[{ value: ID, label: 'My Model', icon: '✦', description: 'owner/repo', ...entry }]}
      onRemoveCustom={onRemoveCustom}
      inUseIds={opts.inUse === 'unknown' ? undefined : new Set(opts.inUse ? [ID] : [])}
    />,
  );
  return onRemoveCustom;
}

const arm = () => fireEvent.click(screen.getByTestId(`local-remove-${ID}`));
const confirmChip = () => screen.getByTestId(`local-delete-confirm-${ID}`);

describe('LocalModelList — removing a model the person added', () => {
  it('the first click only arms, and says what the second one deletes', () => {
    const remove = renderCustom({ sizeBytes: 8.2e9 }, { onDisk: true });
    arm();
    expect(remove).not.toHaveBeenCalled();
    expect(confirmChip().textContent).toBe('Delete 8.2 GB?');
  });

  it('a downloaded file: the second click removes it, and the file is said to have left the disk, with its weight', async () => {
    // The weight rides along (INT-15, second pass): « Removed · file deleted (≈ X GB) ».
    const remove = renderCustom({ sizeBytes: 8.2e9 }, { onDisk: true });
    arm();
    fireEvent.click(confirmChip());
    await waitFor(() => expect(remove).toHaveBeenCalledWith(ID));
    expect((await screen.findByRole('status')).textContent).toBe('Removed from the list. File deleted from disk (≈ 8.2 GB).');
  });

  it('a downloaded file whose weight main did not give: the deletion is said without a number', async () => {
    renderCustom({}, { onDisk: true });
    arm();
    fireEvent.click(confirmChip());
    expect((await screen.findByRole('status')).textContent).toBe('Removed from the list. File deleted from disk.');
  });

  it('while the model main runs is unknown, only the removal is claimed', async () => {
    // Second pass: an unknown is not « not in use ». Main may not get a loaded file off the disk.
    renderCustom({ sizeBytes: 8.2e9 }, { onDisk: true, inUse: 'unknown' });
    arm();
    fireEvent.click(confirmChip());
    expect((await screen.findByRole('status')).textContent).toBe('Removed from the list.');
  });

  it('a .gguf of the person\'s own: asked as a removal from the list, and said to stay in place', async () => {
    renderCustom({ userFile: true, sizeBytes: 3e9 }, { onDisk: true });
    arm();
    expect(confirmChip().textContent).toBe('Remove from the list?');
    fireEvent.click(confirmChip());
    expect((await screen.findByRole('status')).textContent).toBe('Removed from the list. The file stays in place.');
  });

  it('the model the chat has loaded: said first, and only the removal is claimed after', async () => {
    renderCustom({ sizeBytes: 8.2e9 }, { onDisk: true, inUse: true });
    arm();
    expect(confirmChip().textContent).toBe('Model used by the chat. Delete 8.2 GB?');
    fireEvent.click(confirmChip());
    expect((await screen.findByRole('status')).textContent).toBe('Removed from the list.');
  });

  it('a refusal is said, never drawn as a success', async () => {
    renderCustom({}, { onRemoveCustom: async () => ({ success: false, error: 'ERR_CUSTOM_REMOVE' }) });
    arm();
    fireEvent.click(confirmChip());
    expect((await screen.findByRole('status')).textContent).toBe('The model could not be removed.');
  });

  // Main-side pass (doc 169 §11.7): main says what it did; the row says it.
  it('🚨 the answer of main is said: the file deleted with the bytes freed, and the model unloaded first', async () => {
    renderCustom({ sizeBytes: 8.2e9 }, {
      onDisk: true, inUse: true,
      onRemoveCustom: async () => ({ success: true, data: { unloaded: true, file: 'deleted', freedBytes: 7.9e9 } }),
    });
    arm();
    fireEvent.click(confirmChip());
    expect((await screen.findByRole('status')).textContent)
      .toBe('Removed from the list. File deleted from disk (≈ 7.9 GB). The chat had it loaded: it was closed first.');
  });

  it('🚨 a file Windows keeps locked: main kept the entry, and the row says why', async () => {
    renderCustom({ sizeBytes: 8.2e9 }, { onDisk: true, onRemoveCustom: async () => ({ success: false, error: 'ERR_MODEL_FILE_LOCKED' }) });
    arm();
    fireEvent.click(confirmChip());
    const line = await screen.findByRole('status');
    expect(line.textContent).toBe('The file is still in use. Close what uses it and try again.');
  });
});
