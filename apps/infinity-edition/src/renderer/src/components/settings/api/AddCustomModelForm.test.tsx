// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AddCustomModelForm.test.tsx — the form that stayed frozen on "…".
 *
 * `submit()` awaited `onAdd` with no try/catch. `onAdd` is the parent's IPC
 * wrapper, so a rejection — a dead bridge, a preload that predates the channel,
 * anything main-side throwing before its own handler — skipped `setBusy(false)`
 * entirely. `busy` stayed true, `canSubmit` stayed false, the submit button
 * stayed disabled showing "…", and the rejection went unhandled. The form was
 * dead for the rest of the page's life and had said nothing at all.
 */
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AddCustomModelForm } from './AddCustomModelForm';

/**
 * Every wait below carries an explicit budget. `waitFor` and `findBy*` default to
 * ONE second, which is a wall-clock number in a suite whose own config raised the
 * test budget to 15s precisely because "a green suite turned red on a busy
 * machine". Run alone these files pass in milliseconds; run inside the full suite,
 * against ~690 files and the main-process ones, the default expired and reported a
 * product bug that was not there.
 */
const WAIT = { timeout: 8000 };

beforeEach(() => { localStorage.setItem('mnemo_lang', 'en'); });

/** Opens the folded form and puts a usable HuggingFace link in it. */
function openWithSource(onAdd: (spec: unknown) => Promise<unknown>) {
  render(<AddCustomModelForm onAdd={onAdd as never} />);
  fireEvent.click(screen.getByText(/Add a model/i));
  fireEvent.change(
    screen.getByPlaceholderText(/huggingface\.co/),
    { target: { value: 'https://huggingface.co/owner/repo/blob/main/m.Q4_K_M.gguf' } },
  );
  return screen.getByText('Add') as HTMLButtonElement;
}

describe('AddCustomModelForm — a submit that throws', () => {
  it('says what happened instead of freezing on the busy label', async () => {
    const onAdd = vi.fn().mockRejectedValue(new Error('IPC channel closed'));
    const submit = openWithSource(onAdd);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText(/IPC channel closed/)).toBeInTheDocument(), WAIT);
  });

  it('gives the button back, so the form is not dead for the rest of the page', async () => {
    const onAdd = vi.fn().mockRejectedValue(new Error('IPC channel closed'));
    const submit = openWithSource(onAdd);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText(/IPC channel closed/)).toBeInTheDocument(), WAIT);
    // The label is back from "…" and the control is usable again.
    const again = screen.getByText('Add') as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(2), WAIT);
  });

  it('localizes a code it knows, rather than printing ERR_ at the user', async () => {
    const onAdd = vi.fn().mockResolvedValue({ success: false, errorCode: 'ERR_HF_GATED' });
    const submit = openWithSource(onAdd);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText(/accept its licence/i)).toBeInTheDocument(), WAIT);
  });

  it('never prints a bare untranslated key when there is neither wording nor words', async () => {
    // A refusal with no code and no message: the old fallback was the hardcoded
    // English literal 'Error' (CLAUDE rule 2).
    const onAdd = vi.fn().mockResolvedValue({ success: false });
    const submit = openWithSource(onAdd);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText(/no error message/i)).toBeInTheDocument(), WAIT);
    expect(screen.queryByText(/api\.col02/)).toBeNull();
  });

  it('closes on a real success', async () => {
    const onAdd = vi.fn().mockResolvedValue({ success: true });
    const submit = openWithSource(onAdd);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText(/Add a model/i)).toBeInTheDocument(), WAIT);
  });
});

describe('AddCustomModelForm — a Hugging Face « Use this model » link', () => {
  it('opens the form on the Hugging Face field, filled, and never adds by itself', async () => {
    const onAdd = vi.fn().mockResolvedValue({ success: true });
    render(<AddCustomModelForm onAdd={onAdd} prefill={{ source: 'owner/repo/m.Q4_K_M.gguf', nonce: 1 }} />);
    const field = await screen.findByPlaceholderText(/huggingface\.co/, undefined, WAIT) as HTMLInputElement;
    expect(field.value).toBe('owner/repo/m.Q4_K_M.gguf');
    expect((screen.getByText('Add') as HTMLButtonElement).disabled).toBe(false);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('a second link fills the field again, over what was typed meanwhile', async () => {
    const onAdd = vi.fn().mockResolvedValue({ success: true });
    const { rerender } = render(<AddCustomModelForm onAdd={onAdd} prefill={{ source: 'a/one', nonce: 1 }} />);
    const field = await screen.findByPlaceholderText(/huggingface\.co/, undefined, WAIT) as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'typed by hand' } });
    rerender(<AddCustomModelForm onAdd={onAdd} prefill={{ source: 'b/two/m.gguf', nonce: 2 }} />);
    await waitFor(() => expect(field.value).toBe('b/two/m.gguf'), WAIT);
  });

  it('a link sent while the local-file tab was open brings the Hugging Face field back', async () => {
    const onAdd = vi.fn().mockResolvedValue({ success: true });
    const { rerender } = render(<AddCustomModelForm onAdd={onAdd} prefill={null} />);
    fireEvent.click(screen.getByText(/Add a model/i));
    fireEvent.click(screen.getByText('Local file'));
    expect(screen.queryByPlaceholderText(/huggingface\.co/)).toBeNull();
    rerender(<AddCustomModelForm onAdd={onAdd} prefill={{ source: 'owner/repo', nonce: 1 }} />);
    const field = await screen.findByPlaceholderText(/huggingface\.co/, undefined, WAIT) as HTMLInputElement;
    expect(field.value).toBe('owner/repo');
  });
});
