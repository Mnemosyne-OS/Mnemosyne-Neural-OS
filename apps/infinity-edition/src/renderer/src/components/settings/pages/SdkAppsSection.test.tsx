// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SdkAppsSection.test.tsx — the surface that takes an agent's access back.
 *
 * What is pinned here is not the layout, it is the three sentences. Revoking
 * an app has three outcomes and folding any two of them loses the one that
 * matters: an app whose connections were closed but whose consent survived is
 * coming back, and printing a success there would be the interface lying about
 * who can reach the memory.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SdkAppsSection from './SdkAppsSection';
import { mockMnemo } from '../../../../../test/setup';

const ROW = {
  id: 'mnemosyne-mcp', name: 'Mnemosyne MCP', version: '1.9.0',
  scopes: ['vault:read:DEV', 'vault:write:DEV'], connections: 3, firstParty: true,
};

const list = () => mockMnemo.sdkApps.list as ReturnType<typeof vi.fn>;
const revoke = () => mockMnemo.sdkApps.revoke as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  list().mockResolvedValue({ success: true, data: [ROW] });
  revoke().mockResolvedValue({
    success: true, data: { revoked: true, connections: 3, closed: 3, consentWithdrawn: true },
  });
});

describe('SdkAppsSection', () => {
  it('names the app, its version and how many connections it holds', async () => {
    render(<SdkAppsSection />);
    expect(await screen.findByText(/Mnemosyne MCP/)).toBeTruthy();
    expect(screen.getByText('mnemosyne-mcp')).toBeTruthy();
    expect(screen.getByText(/3/)).toBeTruthy();
    expect(screen.getByText(/vault:read:DEV/)).toBeTruthy();
  });

  it('says an app with NO open connection still holds a working token', async () => {
    // 🎭 Zero connections is the access hardest to notice — a manifest
    // rehydrated at boot with a live 24h token — so it gets a sentence rather
    // than a "0" that reads as "nothing to see".
    list().mockResolvedValue({ success: true, data: [{ ...ROW, connections: 0 }] });
    render(<SdkAppsSection />);
    await screen.findByText(/Mnemosyne MCP/);
    expect(screen.getByTestId('sdk-app-mnemosyne-mcp').textContent).toMatch(/token|jeton/i);
  });

  it('revokes through the door and says it is OUT when consent went with it', async () => {
    render(<SdkAppsSection />);
    fireEvent.click(await screen.findByRole('button', { name: /mnemosyne-mcp/ }));

    await waitFor(() => expect(revoke()).toHaveBeenCalledWith('mnemosyne-mcp'));
    expect(await screen.findByTestId('sdk-apps-outcome-gone')).toBeTruthy();
    // The list is re-read afterwards rather than patched in place: what is on
    // screen comes from main, not from what we hoped main did.
    expect(list()).toHaveBeenCalledTimes(2);
  });

  it('says the app is COMING BACK when the consent could not be withdrawn', async () => {
    // 🚨 The one that must never be folded into a success. The connections are
    // closed, the registry entry is gone, and the app registers again on its
    // next connect — a human told "revoked" here would be told the opposite of
    // what is true.
    revoke().mockResolvedValue({
      success: true, data: { revoked: true, connections: 3, closed: 3, consentWithdrawn: false },
    });
    render(<SdkAppsSection />);
    fireEvent.click(await screen.findByRole('button', { name: /mnemosyne-mcp/ }));

    expect(await screen.findByTestId('sdk-apps-outcome-returning')).toBeTruthy();
    expect(screen.queryByTestId('sdk-apps-outcome-gone')).toBeNull();
  });

  it('says nothing was taken back when the app was not registered', async () => {
    revoke().mockResolvedValue({
      success: true, data: { revoked: false, connections: 0, closed: 0, consentWithdrawn: false },
    });
    render(<SdkAppsSection />);
    fireEvent.click(await screen.findByRole('button', { name: /mnemosyne-mcp/ }));

    expect(await screen.findByTestId('sdk-apps-outcome-nothing')).toBeTruthy();
  });

  it('an unreadable list is NOT an empty one', async () => {
    // Telling someone no app is connected when we simply could not look says
    // their door is shut while it is open.
    list().mockResolvedValue({ success: false, error: 'EPERM' });
    render(<SdkAppsSection />);

    expect(await screen.findByTestId('sdk-apps-error')).toBeTruthy();
    expect(screen.queryByTestId('sdk-apps-empty')).toBeNull();
  });

  it('shows the empty state only when main actually answered with nothing', async () => {
    list().mockResolvedValue({ success: true, data: [] });
    render(<SdkAppsSection />);
    expect(await screen.findByTestId('sdk-apps-empty')).toBeTruthy();
    expect(screen.queryByTestId('sdk-apps-error')).toBeNull();
  });

  it('surfaces a refused revocation as an error, not as an outcome', async () => {
    revoke().mockResolvedValue({ success: false, error: 'MISSING_APP_ID' });
    render(<SdkAppsSection />);
    fireEvent.click(await screen.findByRole('button', { name: /mnemosyne-mcp/ }));

    expect(await screen.findByTestId('sdk-apps-error')).toBeTruthy();
    expect(screen.queryByTestId('sdk-apps-outcome-gone')).toBeNull();
    expect(screen.queryByTestId('sdk-apps-outcome-returning')).toBeNull();
  });
});
