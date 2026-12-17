// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * UnloadConfirmModal.test.tsx — "drop this engine?", and the box that stops
 * it asking.
 *
 * The rule this pins: the checkbox writes the preference only when the human
 * CONFIRMS. Ticking it and then cancelling means "not this one, and stop
 * asking" — a reading nobody intends — so `onConfirm` must carry the box's
 * live value, and `onCancel` must carry no value at all (the caller decides
 * whether to persist anything, and it must never persist on a cancel path).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import UnloadConfirmModal from './UnloadConfirmModal';

afterEach(() => { cleanup(); });

const t = (key: string) => key;

describe('UnloadConfirmModal', () => {
  it('names what is about to be dropped', () => {
    render(<UnloadConfirmModal what="Mistral 7B (llm)" onCancel={vi.fn()} onConfirm={vi.fn()} t={t} />);
    expect(screen.getByText('Mistral 7B (llm)')).toBeInTheDocument();
  });

  it('confirming with the box unticked reports skip:false', () => {
    const onConfirm = vi.fn();
    render(<UnloadConfirmModal what="x" onCancel={vi.fn()} onConfirm={onConfirm} t={t} />);
    fireEvent.click(screen.getByText('runtimeConfirm.confirm'));
    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it('confirming with the box ticked reports skip:true', () => {
    const onConfirm = vi.fn();
    render(<UnloadConfirmModal what="x" onCancel={vi.fn()} onConfirm={onConfirm} t={t} />);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByText('runtimeConfirm.confirm'));
    expect(onConfirm).toHaveBeenCalledWith(true);
  });

  it('Cancel never calls onConfirm, even with the box ticked', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<UnloadConfirmModal what="x" onCancel={onCancel} onConfirm={onConfirm} t={t} />);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByText('runtimeConfirm.cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('clicking the backdrop cancels', () => {
    const onCancel = vi.fn();
    render(<UnloadConfirmModal what="x" onCancel={onCancel} onConfirm={vi.fn()} t={t} />);
    // The modal is portalled to document.body, outside the render container.
    // The backdrop is the dialog box's parent (the fixed, full-screen div
    // carrying onClick={onCancel}).
    const dialogBox = screen.getByText('runtimeConfirm.title').parentElement as HTMLElement;
    const backdrop = dialogBox.parentElement as HTMLElement;
    fireEvent.click(backdrop);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('clicking inside the dialog body does not cancel', () => {
    const onCancel = vi.fn();
    render(<UnloadConfirmModal what="x" onCancel={onCancel} onConfirm={vi.fn()} t={t} />);
    fireEvent.click(screen.getByText('runtimeConfirm.title'));
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('Escape cancels', () => {
    const onCancel = vi.fn();
    render(<UnloadConfirmModal what="x" onCancel={onCancel} onConfirm={vi.fn()} t={t} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('removes its Escape listener on unmount', () => {
    const onCancel = vi.fn();
    const { unmount } = render(<UnloadConfirmModal what="x" onCancel={onCancel} onConfirm={vi.fn()} t={t} />);
    unmount();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();
  });
});
