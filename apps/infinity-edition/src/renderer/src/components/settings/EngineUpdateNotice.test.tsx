// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EngineUpdateNotice.test.tsx — nothing to offer renders nothing, the two
 * levels say different things, and the button re-runs the install once.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EngineUpdateNotice, type EngineUpdate } from './EngineUpdateNotice';

const stale = (level: EngineUpdate['level']): EngineUpdate => ({ level, state: 'stale', installed: 'a==1', declared: 'a==2' });

describe('EngineUpdateNotice', () => {
  it('renders nothing when there is nothing to offer', () => {
    const { container } = render(<EngineUpdateNotice update={null} onUpdate={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('says a proposed update and a required one differently', () => {
    const { unmount } = render(<EngineUpdateNotice update={stale('proposed')} onUpdate={() => {}} />);
    expect(screen.getByRole('status').getAttribute('data-level')).toBe('proposed');
    expect(screen.getByText('Update available')).toBeTruthy();
    unmount();
    render(<EngineUpdateNotice update={stale('required')} onUpdate={() => {}} />);
    expect(screen.getByText('Update required')).toBeTruthy();
    expect(screen.queryByText('Update available')).toBeNull();
  });

  it('re-runs the install on a press, and not while one is running', () => {
    const onUpdate = vi.fn();
    const { rerender } = render(<EngineUpdateNotice update={stale('proposed')} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    rerender(<EngineUpdateNotice update={stale('proposed')} onUpdate={onUpdate} busy />);
    fireEvent.click(screen.getByRole('button'));
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });
});
