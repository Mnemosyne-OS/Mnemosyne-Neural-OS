// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { HubDialog } from './HubDialog';

afterEach(() => { cleanup(); });

const escape = () => fireEvent.keyDown(window, { key: 'Escape' });

describe('HubDialog', () => {
  it('Escape cancels', () => {
    const onCancel = vi.fn();
    render(<HubDialog label="d" onCancel={onCancel}><p>body</p></HubDialog>);
    escape();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('🚨 Escape waits while cancelling would lose work in flight', () => {
    const onCancel = vi.fn();
    render(<HubDialog label="d" onCancel={onCancel} canCancel={false}><p>body</p></HubDialog>);
    escape();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('🚨 a press on the scrim does nothing unless the dialog says so (doc 87 §7)', () => {
    const onCancel = vi.fn();
    render(<HubDialog label="d" onCancel={onCancel}><p>body</p></HubDialog>);
    fireEvent.click(screen.getByRole('dialog'));
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('with dismissOnBackdrop the scrim cancels, the panel does not', () => {
    const onCancel = vi.fn();
    render(<HubDialog label="d" onCancel={onCancel} dismissOnBackdrop><p>body</p></HubDialog>);
    fireEvent.click(screen.getByText('body'));
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
