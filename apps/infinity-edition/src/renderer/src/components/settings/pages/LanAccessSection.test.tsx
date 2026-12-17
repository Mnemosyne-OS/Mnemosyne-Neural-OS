// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The half of LAN consent that lets someone change their mind (doc 94 §11.5).
 *
 * The states that matter are the two that look alike from the outside: nothing
 * approved, and could not find out.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LanAccessSection from './LanAccessSection';

const grants = vi.fn();
const revoke = vi.fn();

beforeEach(() => {
  grants.mockReset().mockResolvedValue({ success: true, data: {} });
  revoke.mockReset().mockResolvedValue({ success: true, data: {} });
  (window as unknown as { mnemo: unknown }).mnemo = { lan: { grants, revoke } };
});

describe('LanAccessSection', () => {
  it('lists every approved device, under the app that holds it', async () => {
    grants.mockResolvedValue({
      success: true,
      data: { 'mnemo-home': ['192.168.1.8:8123', '192.168.1.9'], other: ['10.0.0.5:80'] },
    });
    render(<LanAccessSection />);

    await waitFor(() => expect(screen.getByText('mnemo-home')).toBeInTheDocument());
    expect(screen.getByText('192.168.1.8:8123')).toBeInTheDocument();
    expect(screen.getByText('192.168.1.9')).toBeInTheDocument();
    // Another app's door is visible too: this page answers "what did I open",
    // not "what did this one app open".
    expect(screen.getByText('10.0.0.5:80')).toBeInTheDocument();
  });

  it('revokes exactly the device whose button was pressed', async () => {
    grants.mockResolvedValue({
      success: true, data: { 'mnemo-home': ['192.168.1.8:8123', '192.168.1.9'] },
    });
    revoke.mockResolvedValue({ success: true, data: { 'mnemo-home': ['192.168.1.9'] } });
    render(<LanAccessSection />);
    await waitFor(() => expect(screen.getByText('192.168.1.8:8123')).toBeInTheDocument());

    await userEvent.click(screen.getByLabelText(/192\.168\.1\.8:8123/));

    expect(revoke).toHaveBeenCalledWith({ cartridgeId: 'mnemo-home', hostKey: '192.168.1.8:8123' });
    // The list redraws from what main returned, not from a local guess about
    // what the click probably did.
    await waitFor(() => expect(screen.queryByText('192.168.1.8:8123')).not.toBeInTheDocument());
    expect(screen.getByText('192.168.1.9')).toBeInTheDocument();
  });

  it('says the list is empty only when it really looked', async () => {
    render(<LanAccessSection />);
    // By testid, not by copy: t() resolves real English here, so matching the
    // sentence would tie the test to wording and, worse, an assertion on a key
    // that never renders would pass no matter what the component did.
    await waitFor(() => expect(screen.getByTestId('lan-access-empty')).toBeInTheDocument());
  });

  it('does NOT claim the list is empty when it could not read it', async () => {
    grants.mockResolvedValue({ success: false, error: 'IPC_DEAD' });
    render(<LanAccessSection />);

    await waitFor(() => expect(screen.getByText(/IPC_DEAD/)).toBeInTheDocument());
    // Telling someone no device is approved when we simply could not look
    // would report their network as closed while it is open.
    expect(screen.queryByTestId('lan-access-empty')).not.toBeInTheDocument();
  });

  it('surfaces a failed revoke instead of pretending the door shut', async () => {
    grants.mockResolvedValue({ success: true, data: { 'mnemo-home': ['192.168.1.8:8123'] } });
    revoke.mockResolvedValue({ success: false, error: 'WRITE_FAILED' });
    render(<LanAccessSection />);
    await waitFor(() => expect(screen.getByText('192.168.1.8:8123')).toBeInTheDocument());

    await userEvent.click(screen.getByLabelText(/192\.168\.1\.8:8123/));

    await waitFor(() => expect(screen.getByText(/WRITE_FAILED/)).toBeInTheDocument());
    expect(screen.getByText('192.168.1.8:8123')).toBeInTheDocument();
  });

  it('hides an app whose last device was revoked, rather than an empty heading', async () => {
    grants.mockResolvedValue({ success: true, data: { 'mnemo-home': [], other: ['10.0.0.5'] } });
    render(<LanAccessSection />);
    await waitFor(() => expect(screen.getByText('10.0.0.5')).toBeInTheDocument());
    expect(screen.queryByText('mnemo-home')).not.toBeInTheDocument();
  });
});
