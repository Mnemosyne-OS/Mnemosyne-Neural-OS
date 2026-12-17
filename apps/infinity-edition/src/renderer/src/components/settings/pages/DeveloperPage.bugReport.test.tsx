// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DeveloperPage.bugReport.test.tsx — the CABLE, mounted for real.
 *
 * The pieces have their own tests. What this one exercises is the path a
 * developer takes: the real page inside the real provider, one press, and the
 * real modal opening against this window. Every piece being correct while
 * nothing is connected is the failure this repo keeps paying for (doc 96 §11).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import DeveloperPage from './DeveloperPage';
import BugReportProvider from '../../feedback/BugReportProvider';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  window.mnemo.feedback.diagnostics = vi.fn().mockResolvedValue({
    success: true, data: { context: { app: '1.0.0-test' }, wallet: '0x' + '1'.repeat(40) },
  });
});

describe('the bug-report row', () => {
  it('opens the real modal against this window', async () => {
    render(<BugReportProvider><DeveloperPage /></BugReportProvider>);
    await act(async () => { fireEvent.click(screen.getByTestId('dev-open-bug-report')); });

    // Awaited: the modal is behind a lazy boundary and arrives with its chunk.
    expect(await screen.findByTestId('bug-report-overlay')).toBeTruthy();
    expect(window.mnemo.feedback.diagnostics).toHaveBeenCalledWith(
      expect.objectContaining({ surface: 'developer' }),
    );
  });

  it('offers no button that cannot work when nothing is mounted to answer', () => {
    // 🪤 A dead control is worse than an absent one, so the row says why
    // instead of drawing a live-looking button.
    render(<DeveloperPage />);
    const button = screen.getByTestId('dev-open-bug-report') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/Bug report unavailable in this window/)).toBeTruthy();

    fireEvent.click(button);
    expect(screen.queryByTestId('bug-report-overlay')).toBeNull();
  });
});
