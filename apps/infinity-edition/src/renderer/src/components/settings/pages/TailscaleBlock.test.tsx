// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TailscaleBlock } from './TailscaleBlock';
import { tailscaleErrorKey, tailscaleOnCard } from './synapticP2PModel';

const p2p = () => window.mnemo.p2p as unknown as Record<string, ReturnType<typeof vi.fn>>;

function status(over: Partial<P2PTailscaleStatus>): { success: true; data: P2PTailscaleStatus } {
  return { success: true, data: { state: 'not-installed', ipv4: null, hostName: null, oneClickInstall: true, error: null, ...over } };
}

const card = (addresses: string[]): P2PCard => ({ peerId: '12D3KooWxxxxxxxxxxxxxxxxxxxx', walletAddress: null, addresses });

describe('TailscaleBlock', () => {
  beforeEach(() => {
    p2p().tailscaleStatus!.mockReset();
    p2p().tailscaleInstall!.mockReset();
    p2p().tailscaleConnect!.mockReset();
  });

  it('not installed: the install button downloads, and what happened is said', async () => {
    p2p().tailscaleStatus!.mockResolvedValue(status({}));
    p2p().tailscaleInstall!.mockResolvedValue({ success: true, data: { mode: 'installer-launched', file: 'x.exe' } });
    render(<TailscaleBlock card={null} online={false} pro={false} />);
    fireEvent.click(await screen.findByRole('button', { name: /p2p\.tailscale\.install|Install Tailscale/ }));
    await waitFor(() => expect(p2p().tailscaleInstall).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/p2p\.tailscale\.installerLaunched|Installer started/)).toBeTruthy();
  });

  it('a refused signature is a sentence, never a silent nothing', async () => {
    p2p().tailscaleStatus!.mockResolvedValue(status({}));
    p2p().tailscaleInstall!.mockResolvedValue({ success: false, error: 'SIGNER_NOT_TAILSCALE: O=Evil' });
    render(<TailscaleBlock card={null} online={false} pro={false} />);
    fireEvent.click(await screen.findByRole('button', { name: /p2p\.tailscale\.install|Install Tailscale/ }));
    expect(await screen.findByText(/p2p\.tailscale\.signatureRefused|Installer refused/)).toBeTruthy();
  });

  it('signed out: offers the sign-in, not the install', async () => {
    p2p().tailscaleStatus!.mockResolvedValue(status({ state: 'needs-login' }));
    render(<TailscaleBlock card={null} online={false} pro={false} />);
    expect(await screen.findByRole('button', { name: /p2p\.tailscale\.connect|Sign in to Tailscale/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /p2p\.tailscale\.install|Install Tailscale/ })).toBeNull();
  });

  it('running and online but the card lacks the 100.x address: says to restart the node', async () => {
    p2p().tailscaleStatus!.mockResolvedValue(status({ state: 'running', ipv4: '100.101.102.103' }));
    render(<TailscaleBlock card={card(['/ip4/192.168.1.2/tcp/7437/ws'])} online pro={false} />);
    expect(await screen.findByText(/p2p\.tailscale\.notOnCard|not in the invite yet/)).toBeTruthy();
  });

  it('running with the address on the card: says to resend the invite', async () => {
    p2p().tailscaleStatus!.mockResolvedValue(status({ state: 'running', ipv4: '100.101.102.103' }));
    render(<TailscaleBlock card={card(['/ip4/100.101.102.103/tcp/7437/ws'])} online pro={false} />);
    expect(await screen.findByText(/p2p\.tailscale\.resendInvite|Send it again/)).toBeTruthy();
    // The address itself, interpolated — a `{ip}` left raw on screen is the bug this pins.
    expect(screen.getByText(/100\.101\.102\.103/)).toBeTruthy();
    expect(screen.queryByText(/p2p\.tailscale\.notOnCard|not in the invite yet/)).toBeNull();
  });

  it('service down: says to open the app and offers NO sign-in (it cannot start a service)', async () => {
    p2p().tailscaleStatus!.mockResolvedValue(status({ state: 'daemon-down' }));
    render(<TailscaleBlock card={null} online={false} pro={false} />);
    expect(await screen.findByText(/p2p\.tailscale\.state\.daemon-down|installed but stopped/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /p2p\.tailscale\.connect|Sign in to Tailscale/ })).toBeNull();
  });

  it('sharing: the steps are folded, then name this machine and open the Tailscale console', async () => {
    p2p().tailscaleStatus!.mockResolvedValue(status({ state: 'running', ipv4: '100.101.102.103', hostName: 'pc-salon' }));
    const open = window.mnemo.openExternal as unknown as ReturnType<typeof vi.fn>;
    open.mockClear();
    open.mockResolvedValue({ success: true });
    render(<TailscaleBlock card={null} online={false} pro={false} />);
    const toggle = await screen.findByRole('button', { name: /p2p\.tailscale\.shareToggleOpen|See how to share/ });
    expect(screen.queryByTestId('tailscale-share-steps')).toBeNull();
    fireEvent.click(toggle);
    const steps = await screen.findByTestId('tailscale-share-steps');
    expect(steps.textContent).toMatch(/pc-salon/);
    fireEvent.click(screen.getByRole('button', { name: /p2p\.tailscale\.shareOpenConsole|Open the Tailscale console/ }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://login.tailscale.com/admin/machines'));
    expect(screen.queryByText(/p2p\.tailscale\.consoleFailed|Could not open the console/)).toBeNull();
  });

  it('sharing: a console that would not open is said, with the address to type', async () => {
    p2p().tailscaleStatus!.mockResolvedValue(status({ state: 'running', ipv4: '100.101.102.103' }));
    const open = window.mnemo.openExternal as unknown as ReturnType<typeof vi.fn>;
    open.mockResolvedValue({ success: false, error: 'URL_REFUSED' });
    render(<TailscaleBlock card={null} online={false} pro={false} />);
    fireEvent.click(await screen.findByRole('button', { name: /p2p\.tailscale\.shareToggleOpen|See how to share/ }));
    fireEvent.click(screen.getByRole('button', { name: /p2p\.tailscale\.shareOpenConsole|Open the Tailscale console/ }));
    expect(await screen.findByText(/p2p\.tailscale\.consoleFailed|Could not open the console/)).toBeTruthy();
    open.mockResolvedValue(undefined);
  });

  it('sharing is not offered before Tailscale runs here', async () => {
    p2p().tailscaleStatus!.mockResolvedValue(status({ state: 'needs-login' }));
    render(<TailscaleBlock card={null} online={false} pro={false} />);
    await screen.findByRole('button', { name: /p2p\.tailscale\.connect|Sign in to Tailscale/ });
    expect(screen.queryByRole('button', { name: /p2p\.tailscale\.shareToggleOpen|See how to share/ })).toBeNull();
  });
});

describe('tailscaleErrorKey', () => {
  it.each([
    ['SIGNER_NOT_TAILSCALE: O=x', 'p2p.tailscale.signatureRefused'],
    ['SIGNATURE_HashMismatch', 'p2p.tailscale.signatureRefused'],
    ['DOWNLOAD_FAILED: HTTP 503', 'p2p.tailscale.downloadFailed'],
    ['LAUNCH_FAILED: denied', 'p2p.tailscale.launchFailed'],
    ['CONNECT_NO_ANSWER: —', 'p2p.tailscale.connectNoAnswer'],
    ['CONNECT_FAILED: failed to connect to local tailscaled; is Tailscale running?', 'p2p.tailscale.state.daemon-down'],
    ['NOT_INSTALLED', 'p2p.tailscale.state.not-installed'],
    ['something else', 'p2p.tailscale.failed'],
  ])('%s → %s', (code, key) => {
    expect(tailscaleErrorKey(code)).toBe(key);
  });
});

describe('tailscaleOnCard', () => {
  it('sees only 100.64.0.0/10', () => {
    expect(tailscaleOnCard(['/ip4/100.64.0.1/tcp/1/ws'])).toBe(true);
    expect(tailscaleOnCard(['/ip4/100.128.0.1/tcp/1/ws', '/ip4/192.168.1.2/tcp/1/ws'])).toBe(false);
  });
});
