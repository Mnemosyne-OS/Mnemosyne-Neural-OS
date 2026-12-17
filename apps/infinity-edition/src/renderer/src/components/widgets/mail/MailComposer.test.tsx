// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MailComposer: « Rédiger avec le modèle » refused for want of Mnemosyne
 * credit shows the credit packs under the failure line, read off the RAW
 * `errorCode`; any other refusal shows the line alone.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import MailComposer from './MailComposer';
import type { Draft } from './mailboxModel';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key);
const DRAFT: Draft = { kind: 'new', to: '', subject: '', body: '' };
const infer = () => window.mnemo.model.infer as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => { vi.clearAllMocks(); });
afterEach(cleanup);

describe('MailComposer — a draft refused for want of credit', () => {
  it('shows the packs under the failure line for no_account, and not for another refusal', async () => {
    infer().mockResolvedValueOnce({ success: false, error: 'No Mnemosyne account.', errorCode: 'no_account' });
    const { unmount } = render(<MailComposer draft={DRAFT} onClose={() => {}} t={t} lang="en" />);
    fireEvent.click(screen.getByTestId('mail-draft-model'));
    expect((await screen.findByTestId('mail-compose-error')).textContent).toContain('no_account');
    expect(screen.getByTestId('mail-compose-credit-packs')).toBeTruthy();
    unmount();

    infer().mockResolvedValueOnce({ success: false, error: 'Key refused.', errorCode: 'CLOUD_AUTH_FAILED' });
    render(<MailComposer draft={DRAFT} onClose={() => {}} t={t} lang="en" />);
    fireEvent.click(screen.getByTestId('mail-draft-model'));
    expect((await screen.findByTestId('mail-compose-error')).textContent).toContain('CLOUD_AUTH_FAILED');
    expect(screen.queryByTestId('mail-compose-credit-packs')).toBeNull();
  });

  it('a spent balance (CLOUD_CREDITS_EXHAUSTED) shows the packs too', async () => {
    infer().mockResolvedValueOnce({ success: false, error: 'Credits spent.', errorCode: 'CLOUD_CREDITS_EXHAUSTED' });
    render(<MailComposer draft={DRAFT} onClose={() => {}} t={t} lang="en" />);
    fireEvent.click(screen.getByTestId('mail-draft-model'));
    await screen.findByTestId('mail-compose-error');
    expect(screen.getByTestId('mail-compose-credit-packs')).toBeTruthy();
  });
});
