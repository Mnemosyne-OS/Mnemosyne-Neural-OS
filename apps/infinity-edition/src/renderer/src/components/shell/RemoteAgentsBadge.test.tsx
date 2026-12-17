// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The remote agents badge (doc 167 §15): nothing for a door never set up,
 * a grey pill that reopens it once it has served (its write vault exists); lit with the agent's name while open; unfolds to cut one agent or close the
 * whole door; follows what main pushes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import RemoteAgentsBadge from './RemoteAgentsBadge';
import en from '../../i18n/locales/en.json';

type RemoteAgentsStatusView = NonNullable<Awaited<ReturnType<Window['mnemo']['remoteAgents']['status']>>['data']>;

const base: RemoteAgentsStatusView = {
  door: 'off', error: null, tunnel: { phase: 'off', reach: null, url: null, enableUrl: null, error: null }, mcpUrl: null,
  writeVault: 'GROKBOT', writeVaultExists: true, readVaults: ['GROKBOT'], groups: ['read', 'write'], agents: {},
  openAtStart: false, openedAtStart: false, reach: 'public', consentMode: 'global', clients: [], lastCall: null, journal: [], pendingConsents: 0,
};
const api = () => window.mnemo.remoteAgents as unknown as Record<string, ReturnType<typeof vi.fn>>;
let push: ((s: RemoteAgentsStatusView) => void) | null = null;

beforeEach(() => {
  push = null;
  api().status!.mockResolvedValue({ success: true, data: base });
  api().onChanged!.mockImplementation((cb: (s: RemoteAgentsStatusView) => void) => { push = cb; return () => { push = null; }; });
  api().revokeClient!.mockResolvedValue({ success: true });
  api().disable!.mockResolvedValue({ success: true });
  api().enable!.mockResolvedValue({ success: true });
});

const grokOn: RemoteAgentsStatusView = {
  ...base, door: 'on', clients: [{ clientId: 'g1', clientName: 'Grok Bot' }],
  agents: { g1: { groups: ['read', 'osSee', 'osPropose', 'osDrive'], readVaults: [] } },
  journal: [{ tool: 'os_run', outcome: 'answered', at: new Date().toISOString(), clientId: 'g1' }],
};

describe('RemoteAgentsBadge', () => {
  it('shows nothing while a door never set up is closed', async () => {
    api().status!.mockResolvedValue({ success: true, data: { ...base, writeVaultExists: false } });
    const { container } = render(<RemoteAgentsBadge />);
    await waitFor(() => expect(api().status).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('lights up with the agent name when the door opens, and unfolds to its level and last call', async () => {
    render(<RemoteAgentsBadge />);
    await waitFor(() => expect(push).not.toBeNull());
    act(() => push!(grokOn));
    const badge = await screen.findByTestId('remote-agents-badge');
    expect(badge.textContent).toContain('Grok Bot');
    fireEvent.click(badge);
    const row = await screen.findByTestId('remote-agents-badge-row-g1');
    expect(row.textContent).toContain(en.remoteAgents.badge.levelDrive);
    expect(row.textContent).toContain('os_run');
  });

  it('cuts one agent, or closes the whole door', async () => {
    api().status!.mockResolvedValue({ success: true, data: grokOn });
    render(<RemoteAgentsBadge />);
    fireEvent.click(await screen.findByTestId('remote-agents-badge'));
    fireEvent.click(await screen.findByText(en.remoteAgents.badge.cut));
    await waitFor(() => expect(api().revokeClient).toHaveBeenCalledWith('g1'));
    fireEvent.click(screen.getByTestId('remote-agents-badge-close'));
    await waitFor(() => expect(api().disable).toHaveBeenCalled());
  });

  it('a cut that fails says so', async () => {
    api().status!.mockResolvedValue({ success: true, data: grokOn });
    api().revokeClient!.mockResolvedValue({ success: false, error: 'DOOR_CLOSED' });
    render(<RemoteAgentsBadge />);
    fireEvent.click(await screen.findByTestId('remote-agents-badge'));
    fireEvent.click(await screen.findByText(en.remoteAgents.badge.cut));
    expect((await screen.findByTestId('remote-agents-badge-error')).textContent).toContain('DOOR_CLOSED');
  });

  it('stays inside the window when the pill sits near its left edge', async () => {
    api().status!.mockResolvedValue({ success: true, data: grokOn });
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      { left: 120, right: 200, top: 4, bottom: 28, width: 80, height: 24, x: 120, y: 4, toJSON: () => ({}) } as DOMRect,
    );
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320);
    try {
      render(<RemoteAgentsBadge />);
      fireEvent.click(await screen.findByTestId('remote-agents-badge'));
      const panel = await screen.findByTestId('remote-agents-badge-panel');
      // Right-aligned on the pill it would start at 200 - 320 = -120: it is slid back to the margin.
      await waitFor(() => expect(panel.style.left).toBe('8px'));
      expect(panel.style.right).toBe('');
    } finally {
      rect.mockRestore();
      width.mockRestore();
    }
  });

  it('several agents are counted, and the badge greys out when the door closes', async () => {
    api().status!.mockResolvedValue({ success: true, data: { ...grokOn, clients: [...grokOn.clients, { clientId: 'c2', clientName: 'ChatGPT' }] } });
    const { container } = render(<RemoteAgentsBadge />);
    expect((await screen.findByTestId('remote-agents-badge')).textContent).toContain('2');
    await waitFor(() => expect(push).not.toBeNull());
    act(() => push!(base));
    await waitFor(() => expect(screen.getByTestId('remote-agents-badge').textContent).toBe(en.remoteAgents.badge.closed));
    expect(container.textContent).not.toContain('2');
  });

  it('a closed door that has served stays in sight, greyed, and reopens in one click', async () => {
    render(<RemoteAgentsBadge />);
    const badge = await screen.findByTestId('remote-agents-badge');
    expect(badge.getAttribute('data-door')).toBe('off');
    expect(badge.getAttribute('title')).toBe(en.remoteAgents.badge.closedHint);
    fireEvent.click(badge);
    expect((await screen.findByTestId('remote-agents-badge-panel')).textContent).toContain(en.remoteAgents.badge.closedTitle);
    expect(screen.queryByTestId('remote-agents-badge-close')).toBeNull();
    fireEvent.click(screen.getByTestId('remote-agents-badge-open'));
    await waitFor(() => expect(api().enable).toHaveBeenCalled());
  });

  it('a reopening that fails says so', async () => {
    api().enable!.mockResolvedValue({ success: false, error: 'TUNNEL_NOT_RUNNING' });
    render(<RemoteAgentsBadge />);
    fireEvent.click(await screen.findByTestId('remote-agents-badge'));
    fireEvent.click(await screen.findByTestId('remote-agents-badge-open'));
    expect((await screen.findByTestId('remote-agents-badge-error')).textContent).toContain('TUNNEL_NOT_RUNNING');
  });

  it('compact: a robot and the count, the names only in the tooltip', async () => {
    api().status!.mockResolvedValue({ success: true, data: { ...grokOn, clients: [...grokOn.clients, { clientId: 'c2', clientName: 'ChatGPT' }] } });
    render(<RemoteAgentsBadge compact />);
    const badge = await screen.findByTestId('remote-agents-badge');
    expect(screen.getByTestId('remote-agents-badge-icon')).toBeInTheDocument();
    expect(badge.textContent).toBe('2');
    expect(badge.getAttribute('title')).toContain(en.remoteAgents.badge.title);
    expect(badge.getAttribute('aria-label')).toBeTruthy();
  });
});
