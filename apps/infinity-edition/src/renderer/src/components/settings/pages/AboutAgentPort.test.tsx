// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AboutAgentPort.test — the three states, and the one that must never be
 * mistaken for another.
 *
 * A status that could not be read is UNKNOWN. Rendering it as "not serving"
 * would accuse the app of a fault on no evidence; rendering it as "serving"
 * would vouch for something nobody measured. Both are worse than a dash.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
import AboutAgentPort from './AboutAgentPort';

/** Comfortably past a poll. The exact cadence is not what is under test, and
 *  importing it would make the module export a value beside its component. */
const SEVERAL_POLLS = 20_000;

const agentPort = () => vi.mocked(window.mnemo.system.agentPort);

const status = (over: Partial<AgentPortStatus> = {}): AgentPortStatus => ({
  serving: true, port: 7799, since: 1, reason: null, clients: 0, apps: 0, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('who answers the agents', () => {
  it('says this app is serving, with the port and the counts', async () => {
    agentPort().mockResolvedValue({ success: true, status: status({ clients: 3, apps: 2 }) });
    render(<AboutAgentPort />);
    await screen.findByTestId('about-agent-port');
    expect(screen.getByTestId('about-agent-port').textContent).toContain('7799');
    await waitFor(() => expect(screen.getByTestId('about-agent-port').textContent).toContain('3'));
    expect(screen.getByTestId('about-agent-port').textContent).toContain('2');
  });

  it('does not print a count when nobody is connected — it says so', async () => {
    agentPort().mockResolvedValue({ success: true, status: status({ clients: 0, apps: 0 }) });
    render(<AboutAgentPort />);
    const card = await screen.findByTestId('about-agent-port');
    // 🎭 "0 connected, 0 registered" is a true sentence that reads like a
    // fault. The empty state has its own words.
    expect(card.textContent).not.toContain('0');
  });

  it('says plainly when another process holds the port, and what it means', async () => {
    agentPort().mockResolvedValue({
      success: true,
      status: status({ serving: false, since: null, reason: 'port 7799 held by another process', clients: 0, apps: 0 }),
    });
    render(<AboutAgentPort />);
    const card = await screen.findByTestId('about-agent-port');
    expect(card.textContent).toContain('7799');
    // The hint names the thing to look for; without it the line is a riddle.
    expect(card.textContent?.toLowerCase()).toContain('daemon');
    // 🚨 And it must not claim anything about clients it cannot see.
    expect(card.textContent).not.toContain('registered');
  });

  it('a status nobody could read is a dash, never "serving"', async () => {
    agentPort().mockResolvedValue({ success: false, error: 'IPC down' });
    render(<AboutAgentPort />);
    const card = await screen.findByTestId('about-agent-port');
    expect(card.textContent).toContain('—');
    expect(card.textContent).not.toContain('7799');
  });

  it('a call that throws is the same unknown, not a crash', async () => {
    agentPort().mockRejectedValue(new Error('bridge gone'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<AboutAgentPort />);
    const card = await screen.findByTestId('about-agent-port');
    expect(card.textContent).toContain('—');
    warn.mockRestore();
  });

  it('stops polling when the page is left', async () => {
    vi.useFakeTimers();
    agentPort().mockResolvedValue({ success: true, status: status() });
    const view = render(<AboutAgentPort />);
    await act(async () => { await vi.advanceTimersByTimeAsync(SEVERAL_POLLS); });
    const while_open = agentPort().mock.calls.length;
    expect(while_open).toBeGreaterThan(1);

    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(SEVERAL_POLLS); });
    // Rule 10/13: an interval a settings page leaves behind polls main for the
    // rest of the session.
    expect(agentPort().mock.calls.length).toBe(while_open);
  });
});
