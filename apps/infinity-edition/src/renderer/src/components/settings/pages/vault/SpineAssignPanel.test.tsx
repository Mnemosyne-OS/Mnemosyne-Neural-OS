// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineAssignPanel.test.tsx — the panel whose stated promise is that
 * "anything that moved can be put back".
 *
 * An unanswered history left `runs` at `[]`, which renders as NO undo buttons —
 * indistinguishable from "there is nothing to undo", on the one screen where
 * that difference is the whole point. The catalogue had the same shape: a
 * refusal fell through to an empty taxonomy with nothing said.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { SpineAssignPanel } from './SpineAssignPanel';
import { setLang } from '../../../../i18n/useI18n';
import { mockMnemo } from '../../../../../../test/setup';

const VAULT = { id: 'v1', absolutePath: 'C:/vaults/v1' };

beforeEach(() => {
  vi.clearAllMocks();
  setLang('en');
  mockMnemo.vault.spineCatalog.mockResolvedValue({ success: true, spines: [] });
  mockMnemo.vault.spineAssignRuns.mockResolvedValue({ success: true, runs: [] });
});
afterEach(() => { cleanup(); setLang('en'); });

/** Mount and open the disclosure — everything below it is collapsed by default. */
async function open() {
  await act(async () => { render(<SpineAssignPanel vault={VAULT} />); });
  await act(async () => {
    fireEvent.click(screen.getByText(/Assign spines/i).closest('button')!);
  });
}

describe('SpineAssignPanel — no undo buttons because we could not ASK', () => {
  it('says the history is unknown when the run list is refused', async () => {
    mockMnemo.vault.spineAssignRuns.mockResolvedValue({ success: false, error: 'DB_LOCKED' });
    await open();
    await waitFor(() => {
      expect(screen.getByText(/undo history could not be read/i)).toBeInTheDocument();
    }, { timeout: 8000 });
  });

  it('says nothing about the history when it WAS read and is genuinely empty', async () => {
    await open();
    await waitFor(() => {
      expect(screen.queryByText(/undo history could not be read/i)).not.toBeInTheDocument();
    }, { timeout: 8000 });
  });

  it('names a refused catalogue instead of rendering an empty taxonomy', async () => {
    mockMnemo.vault.spineCatalog.mockResolvedValue({ success: false, error: 'NO_DB' });
    await open();
    await waitFor(() => {
      expect(screen.getByText(/catalogue could not be read/i)).toBeInTheDocument();
    }, { timeout: 8000 });
    expect(screen.getByText(/NO_DB/)).toBeInTheDocument();
  });

  it('a rejected load is caught and reported, not swallowed', async () => {
    mockMnemo.vault.spineCatalog.mockRejectedValue(new Error('channel gone'));
    await open();
    await waitFor(() => {
      expect(screen.getByText(/channel gone/)).toBeInTheDocument();
      expect(screen.getByText(/undo history could not be read/i)).toBeInTheDocument();
    }, { timeout: 8000 });
  });
});

describe('SpineAssignPanel — a refusal always says something', () => {
  it('never paints an empty red bar when the handler gave no reason', async () => {
    mockMnemo.vault.spineAssign.mockResolvedValue({ success: false, error: '' });
    await open();
    await act(async () => {
      fireEvent.click(screen.getByText('Preview').closest('button')!);
    });
    await waitFor(() => {
      expect(screen.getByText(/no reason given/i)).toBeInTheDocument();
    }, { timeout: 8000 });
  });

  it('keeps the preview numbers when the apply is REFUSED', async () => {
    mockMnemo.vault.spineAssign
      .mockResolvedValueOnce({ success: true, moved: 4, examined: 40, uncertain: 1, byTarget: {} })
      .mockResolvedValueOnce({ success: false, error: 'BUSY' });
    await open();
    const actionBtn = () => screen.getAllByRole('button')
      .find(b => /^(Preview|Move )/.test(b.textContent ?? ''))!;
    await act(async () => { fireEvent.click(actionBtn()); });   // dry run
    await waitFor(() => {
      expect(screen.getByText(/would change spine/i)).toBeInTheDocument();
    }, { timeout: 8000 });
    await act(async () => { fireEvent.click(actionBtn()); });   // refused apply
    await waitFor(() => {
      expect(screen.getByText(/BUSY/)).toBeInTheDocument();
    }, { timeout: 8000 });
    // The numbers the human was still deciding on are still on screen.
    expect(screen.getByText(/would change spine/i)).toBeInTheDocument();
  });
});
