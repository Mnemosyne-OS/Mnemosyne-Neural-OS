// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DeveloperPage.hubAdvisory.test.tsx — the selector, and the line that says
 * which silence you are looking at.
 *
 * The card's own preview behaviour is pinned in SecurityAdvisoryCard.test.tsx.
 * What is exercised here is the row a developer actually presses: that the
 * choice is written where the card reads it, and that the read-out never turns
 * "nobody could be asked" into a count.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import DeveloperPage from './DeveloperPage';
import { getDevValue, DEV_FLAG_HUB_ADVISORY } from '../../../lib/devMode';

function answer(data: unknown): void {
  window.mnemo.hubSecurity.status = vi.fn().mockResolvedValue({ success: true, data });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  answer({ advisories: [], source: 'network', verified: true });
});

describe('the selector', () => {
  it('writes the choice where the card reads it, and shows which one is on', () => {
    render(<DeveloperPage />);
    fireEvent.click(screen.getByTestId('dev-hub-advisory-two'));
    expect(getDevValue(DEV_FLAG_HUB_ADVISORY)).toBe('2');
    expect(screen.getByTestId('dev-hub-advisory-two').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('dev-hub-advisory-one').getAttribute('aria-pressed')).toBe('false');
  });

  it('clears the choice rather than leaving a preview pinned forever', () => {
    render(<DeveloperPage />);
    fireEvent.click(screen.getByTestId('dev-hub-advisory-one'));
    expect(getDevValue(DEV_FLAG_HUB_ADVISORY)).toBe('1');
    fireEvent.click(screen.getByTestId('dev-hub-advisory-off'));
    expect(getDevValue(DEV_FLAG_HUB_ADVISORY)).toBe('');
  });
});

describe('the read-out — the only thing that tells the two silences apart', () => {
  it('asks nothing until it is asked', () => {
    render(<DeveloperPage />);
    expect(window.mnemo.hubSecurity.status).not.toHaveBeenCalled();
    expect(screen.getByTestId('dev-hub-advisory-readout').textContent).toContain('not asked yet');
  });

  it('reports a signed catalog with its real count', async () => {
    answer({ advisories: [], source: 'network', verified: true });
    render(<DeveloperPage />);
    await act(async () => { fireEvent.click(screen.getByTestId('dev-hub-advisory-ask')); });
    await waitFor(() => {
      const text = screen.getByTestId('dev-hub-advisory-readout').textContent ?? '';
      expect(text).toContain('network');
      expect(text).toContain('signed');
      expect(text).toContain('0');
    });
  });

  it('prints — for an UNVERIFIED catalog, never 0', async () => {
    // 🎭 Nobody could be asked, so there is no count to report. A "0" there
    // would be the app stating a measurement that was never taken, on the one
    // line whose whole job is to say which silence this is.
    answer({ advisories: [], source: 'empty', verified: false });
    render(<DeveloperPage />);
    await act(async () => { fireEvent.click(screen.getByTestId('dev-hub-advisory-ask')); });
    await waitFor(() => {
      const text = screen.getByTestId('dev-hub-advisory-readout').textContent ?? '';
      expect(text).toContain('unsigned');
      expect(text).toContain('—');
      expect(text).not.toContain('0');
    });
  });

  it('says it could not ask rather than showing a made-up state', async () => {
    window.mnemo.hubSecurity.status = vi.fn().mockRejectedValue(new Error('no bridge'));
    render(<DeveloperPage />);
    await act(async () => { fireEvent.click(screen.getByTestId('dev-hub-advisory-ask')); });
    await waitFor(() => {
      expect(screen.getByTestId('dev-hub-advisory-readout').textContent).toContain('could not ask');
    });
  });
});
