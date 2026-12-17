// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AcronymLensPanel.test.tsx — the glossary screen: read on open, five states
 * that never look alike, and the human's reject / restore.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AcronymLensPanel } from './AcronymLensPanel';

const acronyms = vi.mocked(window.mnemo.spineStudio.acronyms);
const setAcronymRejected = vi.mocked(window.mnemo.spineStudio.setAcronymRejected);

/** Echoes the key and its params, so the tests read what the panel asked for. */
const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);

const screenWith = (over: Partial<SpineAcronymScreen> = {}): SpineAcronymScreen => ({
  entries: [],
  rejected: [],
  progress: { vaults: 2, complete: 2 },
  ...over,
});

const DBS: SpineAcronymEntry = { acronym: 'DBS', expansion: 'Dream Bridge Score', variants: [], occurrences: 31, vaults: ['NOTES'] };
const IPC: SpineAcronymEntry = { acronym: 'IPC', expansion: 'Iterative Phase Clustering', variants: ['Inter Process Communication'], occurrences: 5, vaults: ['RECHERCHE'] };

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('AcronymLensPanel', () => {
  it('reads the glossary on mount and shows its entries, variants included', async () => {
    acronyms.mockResolvedValue({ success: true, data: screenWith({ entries: [DBS, IPC] }) });
    render(<AcronymLensPanel t={t} />);
    expect(screen.getByTestId('acronyms-loading')).toBeInTheDocument();
    expect(await screen.findByTestId('acronym-DBS')).toHaveTextContent('Dream Bridge Score');
    expect(screen.getByTestId('acronym-IPC')).toHaveTextContent('Inter Process Communication');
    expect(acronyms).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('acronyms-progress')).not.toBeInTheDocument();
  });

  it('says « nothing found » only for a glossary fully read and empty', async () => {
    acronyms.mockResolvedValue({ success: true, data: screenWith() });
    render(<AcronymLensPanel t={t} />);
    expect(await screen.findByTestId('acronyms-empty')).toBeInTheDocument();
  });

  it('a glossary still being read says how far it is, never « nothing found », and asks again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    acronyms
      .mockResolvedValueOnce({ success: true, data: screenWith({ progress: { vaults: 5, complete: 2 } }) })
      .mockResolvedValue({ success: true, data: screenWith({ entries: [DBS] }) });
    render(<AcronymLensPanel t={t} />);
    expect(await screen.findByTestId('acronyms-progress')).toHaveTextContent('"done":2');
    expect(screen.getByTestId('acronyms-progress')).toHaveTextContent('"total":5');
    expect(screen.queryByTestId('acronyms-empty')).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(3_100); });
    expect(await screen.findByTestId('acronym-DBS')).toBeInTheDocument();
    expect(acronyms).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('acronyms-progress')).not.toBeInTheDocument();
  });

  it('a refusal shows its reason and a retry, never an empty glossary', async () => {
    acronyms
      .mockResolvedValueOnce({ success: false, error: 'Taxonomy store unavailable (no vault root).' })
      .mockResolvedValue({ success: true, data: screenWith({ entries: [DBS] }) });
    render(<AcronymLensPanel t={t} />);
    expect(await screen.findByTestId('acronyms-error')).toHaveTextContent('no vault root');
    expect(screen.queryByTestId('acronyms-empty')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'spineStudio.retry' }));
    expect(await screen.findByTestId('acronym-DBS')).toBeInTheDocument();
  });

  it('rejects the exact definition shown, then reads the glossary again', async () => {
    acronyms
      .mockResolvedValueOnce({ success: true, data: screenWith({ entries: [DBS, IPC] }) })
      .mockResolvedValue({ success: true, data: screenWith({ entries: [DBS], rejected: [{ acronym: 'IPC', expansion: 'Iterative Phase Clustering' }] }) });
    setAcronymRejected.mockResolvedValue({ success: true });
    render(<AcronymLensPanel t={t} />);
    await userEvent.click(await screen.findByTestId('acronym-reject-IPC'));
    expect(setAcronymRejected).toHaveBeenCalledWith('IPC', 'Iterative Phase Clustering', true);
    await waitFor(() => expect(screen.queryByTestId('acronym-IPC')).not.toBeInTheDocument());
    expect(screen.getByTestId('acronyms-rejected-toggle')).toHaveTextContent('"count":1');
  });

  it('restores a rejected definition from the rejected list', async () => {
    acronyms.mockResolvedValue({ success: true, data: screenWith({ rejected: [{ acronym: 'IPC', expansion: 'Iterative Phase Clustering' }] }) });
    setAcronymRejected.mockResolvedValue({ success: true });
    render(<AcronymLensPanel t={t} />);
    await userEvent.click(await screen.findByTestId('acronyms-rejected-toggle'));
    await userEvent.click(screen.getByTestId('acronym-restore-IPC'));
    expect(setAcronymRejected).toHaveBeenCalledWith('IPC', 'Iterative Phase Clustering', false);
  });

  it('a refused rejection says why, and the definition stays', async () => {
    acronyms.mockResolvedValue({ success: true, data: screenWith({ entries: [IPC] }) });
    setAcronymRejected.mockResolvedValue({ success: false, error: 'INVALID_INPUT' });
    render(<AcronymLensPanel t={t} />);
    await userEvent.click(await screen.findByTestId('acronym-reject-IPC'));
    expect(await screen.findByTestId('acronyms-action-error')).toHaveTextContent('INVALID_INPUT');
    expect(screen.getByTestId('acronym-IPC')).toBeInTheDocument();
  });
});
