// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ServerGrantRow.test.tsx — the « Local server » line of an app's page
 * (doc 201): nothing for an app without a server, the answer and the button
 * that changes it otherwise, and an error said, never swallowed.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { ServerGrantRow } from './ServerGrantRow';
import en from '../../../i18n/locales/en.json';

type ServerKeys = 'serverAllowed' | 'serverNotAllowed' | 'serverAllow' | 'serverWithdraw' | 'serverError';
const detail = (en as unknown as { hub: { detail: Record<ServerKeys, string> } }).hub.detail;

afterEach(() => { cleanup(); vi.mocked(window.mnemo.plugins.serverGrant).mockReset(); });

function answer(data: { declared: boolean; granted: boolean } | null, error?: string) {
  vi.mocked(window.mnemo.plugins.serverGrant).mockResolvedValue(
    data ? { success: true, data } : { success: false, error },
  );
}

describe('ServerGrantRow', () => {
  it('shows nothing for an app that declares no server', async () => {
    answer({ declared: false, granted: false });
    const { container } = render(<ServerGrantRow pluginId="globe" />);
    await waitFor(() => expect(window.mnemo.plugins.serverGrant).toHaveBeenCalledWith('globe', 'get'));
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('an allowed server offers Withdraw, which withdraws', async () => {
    answer({ declared: true, granted: true });
    render(<ServerGrantRow pluginId="globe" />);
    expect(await screen.findByText(detail.serverAllowed)).toBeInTheDocument();
    answer({ declared: true, granted: false });
    fireEvent.click(screen.getByRole('button', { name: detail.serverWithdraw }));
    await waitFor(() => expect(window.mnemo.plugins.serverGrant).toHaveBeenLastCalledWith('globe', 'withdraw'));
    expect(await screen.findByText(detail.serverNotAllowed)).toBeInTheDocument();
  });

  it('a server not allowed offers Allow, which asks', async () => {
    answer({ declared: true, granted: false });
    render(<ServerGrantRow pluginId="globe" />);
    fireEvent.click(await screen.findByRole('button', { name: detail.serverAllow }));
    await waitFor(() => expect(window.mnemo.plugins.serverGrant).toHaveBeenLastCalledWith('globe', 'allow'));
  });

  it('a failed read is said, with its reason', async () => {
    answer(null, 'UNKNOWN_PLUGIN');
    render(<ServerGrantRow pluginId="globe" />);
    expect(await screen.findByText(detail.serverError.replace('{{reason}}', 'UNKNOWN_PLUGIN'))).toBeInTheDocument();
  });
});
