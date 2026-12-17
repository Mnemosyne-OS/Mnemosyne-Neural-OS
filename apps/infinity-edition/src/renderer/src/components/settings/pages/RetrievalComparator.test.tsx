// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RetrievalComparator.test.tsx — 2026-11-14 audit, RET-2.
 *
 * A search refused without a reason was said « A failed » in English whatever
 * the language, and the tuning labels were written outside t(). The labels keep
 * their visible terms (the wiki cites them); the failure is a sentence now.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RetrievalComparator from './RetrievalComparator';

const query = vi.mocked(window.mnemo.retrieval.query);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('RetrievalComparator — a failed search is said in words (RET-2)', () => {
  it('names the side that failed in a sentence of the locales', async () => {
    query.mockResolvedValue({ success: false } as never);
    render(<RetrievalComparator />);
    await userEvent.type(screen.getByPlaceholderText('Query to test…'), 'jardin');
    await userEvent.click(screen.getByRole('button', { name: /Compare/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Search A failed.');
  });

  it('keeps the reason main gave when it gave one', async () => {
    query.mockResolvedValueOnce({ success: true, data: { sources: [], count: 0, embedMs: 1, queryMs: 1 } } as never)
      .mockResolvedValueOnce({ success: false, error: 'NO_VAULT' } as never);
    render(<RetrievalComparator />);
    await userEvent.type(screen.getByPlaceholderText('Query to test…'), 'jardin');
    await userEvent.click(screen.getByRole('button', { name: /Compare/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('NO_VAULT');
  });

  it('labels each tuning through the locales', () => {
    render(<RetrievalComparator />);
    expect(screen.getAllByText('top-k')).toHaveLength(2);
    expect(screen.getAllByText('rerank λ')).toHaveLength(2);
  });
});
