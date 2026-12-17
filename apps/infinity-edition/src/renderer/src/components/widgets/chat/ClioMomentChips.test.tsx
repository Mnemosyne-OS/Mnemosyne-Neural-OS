// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ClioMomentChips — doc 137 lot E: an answer that read a moment MnemoClio poured offers to open it
 * there, decided from the sources shown; a press marks the intent, then launches; a failure is said.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import ClioMomentChips from './ClioMomentChips';
import { launchAppById } from '../launchApp';
import { markCardOpened } from '../../canvas/cockpit/cockpitBridge';

vi.mock('../launchApp', () => ({ launchAppById: vi.fn() }));
vi.mock('../../canvas/cockpit/cockpitBridge', () => ({ markCardOpened: vi.fn() }));

const launch = launchAppById as unknown as ReturnType<typeof vi.fn>;
const mark = markCardOpened as unknown as ReturnType<typeof vi.fn>;
beforeEach(() => { launch.mockReset().mockResolvedValue({ success: true }); mark.mockReset(); });

describe('the MnemoClio chips under an answer', () => {
  it('one chip per moment read, none for other sources', () => {
    render(<ClioMomentChips sources={[{ sourceRef: 'mnemo-clio:Q142:1780' }, { sourceRef: 'mnemo-clio:Q142:1780:1' }, {}, { sourceRef: 'mnemo-law:co:1' }]} />);
    expect(screen.getAllByRole('button').length).toBe(1);
  });

  it('nothing at all when no source came from MnemoClio', () => {
    const { container } = render(<ClioMomentChips sources={[{}, { sourceRef: 'x' }]} />);
    expect(container.innerHTML).toBe('');
  });

  it('🚨 the intent is marked BEFORE the launch, so a cartridge that starts now can read it', async () => {
    render(<ClioMomentChips sources={[{ sourceRef: 'mnemo-clio:Q142:1780' }]} />);
    await act(async () => { fireEvent.click(screen.getByRole('button')); });
    expect(mark).toHaveBeenCalledWith('@mnemosyne-plugins/mnemo-clio', 'goto:Q142:1780');
    expect(launch).toHaveBeenCalledWith('@mnemosyne-plugins/mnemo-clio');
    expect(mark.mock.invocationCallOrder[0]!).toBeLessThan(launch.mock.invocationCallOrder[0]!);
  });

  it('a launch that fails is said, never a press with no effect', async () => {
    launch.mockResolvedValue({ success: false, error: 'NOT_INSTALLED' });
    render(<ClioMomentChips sources={[{ sourceRef: 'mnemo-clio:Q142:1780' }]} />);
    await act(async () => { fireEvent.click(screen.getByRole('button')); });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
  it('a launch that never answers ends in a sentence after 15 s (rule 9)', async () => {
    vi.useFakeTimers();
    try {
      launch.mockReturnValue(new Promise(() => {}));
      render(<ClioMomentChips sources={[{ sourceRef: 'mnemo-clio:Q142:1780' }]} />);
      await act(async () => { fireEvent.click(screen.getByRole('button')); });
      expect(screen.queryByRole('alert')).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(15_001); });
      expect(screen.getByRole('alert').textContent).toContain('LAUNCH_TIMEOUT');
    } finally { vi.useRealTimers(); }
  });
});
