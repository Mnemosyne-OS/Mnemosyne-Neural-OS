// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { createRef } from 'react';
import DevDiagnosticsSkinPopover from './DevDiagnosticsSkinPopover';

beforeEach(() => localStorage.clear());

describe('DevDiagnosticsSkinPopover', () => {
  it('renders nothing when closed', () => {
    const triggerRef = createRef<HTMLElement>();
    render(
      <DevDiagnosticsSkinPopover
        open={false} onClose={() => {}} triggerRef={triggerRef}
        skin="bars" onChangeSkin={() => {}}
      />,
    );
    expect(screen.queryByTestId('diagnostics-skin-popover')).toBeNull();
  });

  it('marks the currently selected skin', () => {
    const triggerRef = createRef<HTMLElement>();
    render(
      <DevDiagnosticsSkinPopover
        open={true} onClose={() => {}} triggerRef={triggerRef}
        skin="gauge" onChangeSkin={() => {}}
      />,
    );
    const gaugeOption = screen.getByTestId('diagnostics-skin-option-gauge');
    const barsOption = screen.getByTestId('diagnostics-skin-option-bars');
    expect(gaugeOption.style.fontWeight).toBe('600');
    expect(barsOption.style.fontWeight).toBe('400');
  });

  it('calls onChangeSkin with the picked option', () => {
    const onChangeSkin = vi.fn();
    const triggerRef = createRef<HTMLElement>();
    render(
      <DevDiagnosticsSkinPopover
        open={true} onClose={() => {}} triggerRef={triggerRef}
        skin="bars" onChangeSkin={onChangeSkin}
      />,
    );
    fireEvent.click(screen.getByTestId('diagnostics-skin-option-gauge'));
    expect(onChangeSkin).toHaveBeenCalledWith('gauge');
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    const triggerRef = createRef<HTMLElement>();
    render(
      <DevDiagnosticsSkinPopover
        open={true} onClose={onClose} triggerRef={triggerRef}
        skin="bars" onChangeSkin={() => {}}
      />,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
