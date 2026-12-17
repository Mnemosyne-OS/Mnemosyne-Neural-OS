// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalModelList.delete.test.tsx — a downloaded catalogue model can be deleted
 * from its row, in two clicks, and the row says what happened.
 *
 * The delete existed in main and the preload for months with no screen calling
 * it: the only way to get the gigabytes back was to find the .gguf by hand.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalModelList } from './LlmAccordion';
import { setLang } from '../../../i18n/useI18n';

const ID = 'mistral-7b-q4';

/**
 * The bytes Mistral 7B's file frees. The catalogue says 4.37 GB, decimal: one
 * base for the question and the answer gives « Delete 4.4 GB? » then « 4.4 GB
 * freed »; the 1024³ base the result was written in gave « 4.1 GB » (second pass, F6).
 */
const MISTRAL_BYTES = 4.37e9;

function renderList(onDeleteModel = vi.fn().mockResolvedValue({ success: true, data: { freedBytes: MISTRAL_BYTES } })) {
  render(
    <LocalModelList
      selected="qwen35-2b-q4" onChange={vi.fn()}
      downloadedIds={new Set([ID])} downloads={{}}
      onDeleteModel={onDeleteModel}
    />,
  );
  return onDeleteModel;
}

describe('LocalModelList — delete a downloaded model', () => {
  it('first click only arms; the second deletes and says the bytes freed, in the base it asked in', async () => {
    const del = renderList();
    fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
    expect(del).not.toHaveBeenCalled();
    expect(screen.getByTestId(`local-delete-confirm-${ID}`).textContent).toBe('Delete 4.4 GB?');
    fireEvent.click(screen.getByTestId(`local-delete-confirm-${ID}`));
    await waitFor(() => expect(del).toHaveBeenCalledWith(ID));
    const notice = await screen.findByRole('status'); expect(notice.textContent).toBe('Deleted · 4.4 GB freed');
  });

  it('a refusal is said with its reason, not as a success', async () => {
    renderList(vi.fn().mockResolvedValue({ success: false, error: 'ERR_MODEL_IN_USE' }));
    fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
    fireEvent.click(screen.getByTestId(`local-delete-confirm-${ID}`));
    expect(await screen.findByText(/answering right now/)).toBeInTheDocument();
    expect(screen.queryByText(/freed/)).toBeNull();
  });

  it('clicking the trash does not select the row', () => {
    const onChange = vi.fn();
    render(
      <LocalModelList
        selected="qwen35-2b-q4" onChange={onChange}
        downloadedIds={new Set([ID])} downloads={{}}
        onDeleteModel={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('no trash on a model that is not on disk', () => {
    renderList();
    expect(screen.queryByTestId('local-delete-qwen35-2b-q4')).toBeNull();
  });
});

/**
 * INT-14, 2026-11-14: the confirmation was a 9px chip that disarmed itself after
 * five seconds, before it could be read (Tony is short-sighted), the size was
 * written « GB » in every language, and deleting the model the chat answers
 * with was not said.
 */
describe('LocalModelList — a delete confirmation that can be read', () => {
  it('stays armed until answered: no timer takes it away', () => {
    vi.useFakeTimers();
    try {
      renderList();
      fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
      act(() => { vi.advanceTimersByTime(30_000); });
      expect(screen.getByTestId(`local-delete-confirm-${ID}`)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('« Cancel », Escape and a press elsewhere each disarm it', () => {
    renderList();
    fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
    fireEvent.click(screen.getByTestId(`local-delete-cancel-${ID}`));
    expect(screen.queryByTestId(`local-delete-confirm-${ID}`)).toBeNull();

    fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId(`local-delete-confirm-${ID}`)).toBeNull();

    fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId(`local-delete-confirm-${ID}`)).toBeNull();
  });

  it('the confirmation and its « Cancel » are 12px', () => {
    renderList();
    fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
    expect(screen.getByTestId(`local-delete-confirm-${ID}`)).toHaveStyle({ fontSize: '12px' });
    expect(screen.getByTestId(`local-delete-cancel-${ID}`)).toHaveStyle({ fontSize: '12px' });
  });

  it('a model the chat uses says so before it goes', () => {
    render(
      <LocalModelList
        selected={ID} onChange={vi.fn()}
        downloadedIds={new Set([ID])} downloads={{}}
        onDeleteModel={vi.fn()} inUseIds={new Set([ID])}
      />,
    );
    fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
    expect(screen.getByTestId(`local-delete-confirm-${ID}`).textContent).toBe('Model used by the chat. Delete 4.4 GB?');
  });

  it('the « Downloaded » position shows what sits on disk, and its weight', () => {
    renderList();
    fireEvent.click(screen.getByRole('radio', { name: 'Downloaded' }));
    expect(screen.getByTestId('local-on-disk-total').textContent).toBe('1 on disk · 4.4 GB');
    expect(screen.getByText('Mistral 7B (Q4)')).toBeInTheDocument();
    expect(screen.queryByText('Gemma 4 12B (Q4)')).toBeNull();
  });

  // Second pass, F7: an unread list said « 0 on disk · 0 GB », then « No model
  // in this group », while the download control said the presence was unknown.
  it('the « Downloaded » position says an unread disk is unknown, never a zero', () => {
    // A cloud model answers: no local row is pinned, so the position shows no row at all.
    render(<LocalModelList selected="gemini-2.5-pro" onChange={vi.fn()} downloadedIds={new Set()} downloads={{}} presence="unknown" />);
    fireEvent.click(screen.getByRole('radio', { name: 'Downloaded' }));
    expect(screen.getByTestId('local-on-disk-total').textContent).toBe('The models on this disk could not be read.');
    expect(screen.queryByText(/0 on disk/)).toBeNull();
    expect(screen.queryByText('No model in this group.')).toBeNull();
  });

  it('…and says the disk is being read while it is', () => {
    render(<LocalModelList selected="gemini-2.5-pro" onChange={vi.fn()} downloadedIds={new Set()} downloads={{}} presence="reading" />);
    fireEvent.click(screen.getByRole('radio', { name: 'Downloaded' }));
    expect(screen.getByTestId('local-on-disk-total').textContent).toBe('Reading the models on this disk…');
  });

  it('writes a size with the language unit and decimal mark (« 4,4 Go »)', () => {
    act(() => setLang('fr'));
    try {
      renderList();
      fireEvent.click(screen.getByTestId(`local-delete-${ID}`));
      expect(screen.getByTestId(`local-delete-confirm-${ID}`).textContent).toBe('Supprimer 4,4 Go ?');
    } finally {
      act(() => setLang('en'));
    }
  });
});
