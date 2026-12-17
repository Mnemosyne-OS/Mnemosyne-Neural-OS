// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GesturePracticeCard — two tiles, each opening the gesture studio on its
 * tab; nothing while the camera is blocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import GesturePracticeCard from './GesturePracticeCard';
import { setLang } from '../../../../i18n/useI18n';

beforeEach(() => { cleanup(); setLang('en'); });

describe('GesturePracticeCard', () => {
  it('each tile opens the studio on its own tab', () => {
    const onOpen = vi.fn();
    render(<GesturePracticeCard enabled calibration={null} onResetCalibration={() => {}} onOpen={onOpen} />);
    for (const id of ['tutorial', 'learn'] as const) {
      fireEvent.click(screen.getByTestId(`gesture-practice-${id}`));
      expect(onOpen).toHaveBeenLastCalledWith(id);
    }
  });

  it('blocked camera: the tiles are disabled and open nothing', () => {
    const onOpen = vi.fn();
    render(<GesturePracticeCard enabled={false} calibration={null} onResetCalibration={() => {}} onOpen={onOpen} />);
    for (const id of ['tutorial', 'learn']) {
      const tile = screen.getByTestId(`gesture-practice-${id}`) as HTMLButtonElement;
      expect(tile.disabled).toBe(true);
      fireEvent.click(tile);
    }
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('says whose pinch is in use before anyone opens the calibration', () => {
    const { rerender } = render(<GesturePracticeCard enabled calibration={null} onResetCalibration={() => {}} onOpen={() => {}} />);
    expect(screen.getByTestId('gesture-practice-tutorial').textContent).toContain('In use now: the default setting.');
    rerender(<GesturePracticeCard enabled calibration={{ pinchClose: 0.1, pinchOpen: 0.5, space: 'palm' }} onResetCalibration={() => {}} onOpen={() => {}} />);
    expect(screen.getByTestId('gesture-practice-tutorial').textContent).toContain('In use now: the measured pinch.');
  });

  it('offers the default pinch back only when a measured one is in use', () => {
    const reset = vi.fn();
    const { rerender } = render(<GesturePracticeCard enabled calibration={null} onResetCalibration={reset} onOpen={() => {}} />);
    expect(screen.queryByTestId('gesture-practice-reset-pinch')).toBeNull();
    rerender(<GesturePracticeCard enabled calibration={{ pinchClose: 0.1, pinchOpen: 0.5, space: 'palm' }} onResetCalibration={reset} onOpen={() => {}} />);
    fireEvent.click(screen.getByTestId('gesture-practice-reset-pinch'));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
