// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgentConnectPanel (doc 155 lot 3): connect writes on a click and the row
 * turns green, Claude Code gets lines to copy, an AppImage gets the npx line.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/clipboard', () => ({ copyToClipboard: vi.fn(async () => true) }));

import { AgentConnectPanel } from './AgentConnectPanel';
import { copyToClipboard } from '../../utils/clipboard';

const status = vi.fn();
const connect = vi.fn();

type Ide = { id: string; label: string; kind: 'json' | 'cli'; present: boolean; state: 'connected' | 'stale' | 'partial' | 'foreign' | 'none' | null; path: string | null };
const data = (over: Record<string, unknown> = {}, ides?: Ide[]) => ({
  success: true,
  data: {
    ides: ides ?? [
      { id: 'cursor', label: 'Cursor', kind: 'json', present: true, state: 'none', path: '/h/.cursor/mcp.json' },
      { id: 'claude-code', label: 'Claude Code', kind: 'cli', present: true, state: null, path: null },
    ],
    bundled: true, stable: true, packaged: true,
    claudeCommands: ['claude mcp add --scope user mnemosyne -- "a" "b"', 'claude mcp add --scope user mnemosyne-actions -- "a" "c"'],
    npxFallback: 'npx -y @mnemosyne_os/mcp',
    ...over,
  },
});

beforeEach(() => {
  (window as unknown as { mnemo: unknown }).mnemo = { agentConnect: { status, connect } };
});
afterEach(() => { status.mockReset(); connect.mockReset(); });

describe('AgentConnectPanel', () => {
  it('Connect writes through main, then the row says connected', async () => {
    status.mockResolvedValueOnce(data());
    status.mockResolvedValueOnce(data({}, [
      { id: 'cursor', label: 'Cursor', kind: 'json', present: true, state: 'connected', path: '/h/.cursor/mcp.json' },
    ]));
    connect.mockResolvedValue({ success: true, data: { path: '/h/.cursor/mcp.json', changed: true } });
    render(<AgentConnectPanel />);
    await userEvent.click(await screen.findByRole('button', { name: 'Connect' }));
    expect(connect).toHaveBeenCalledWith('cursor');
    await waitFor(() => expect(screen.getByTestId('agent-connect-cursor').textContent).toContain('Connected'));
  });

  it('Claude Code shows its two lines to copy, never a Connect button', async () => {
    status.mockResolvedValue(data());
    render(<AgentConnectPanel />);
    const row = await screen.findByTestId('agent-connect-claude-code');
    expect(row.textContent).toContain('mnemosyne-actions');
    expect(row.querySelectorAll('button')).toHaveLength(2);
    expect(row.textContent).not.toContain('Connect');
  });

  it('a refusal is translated on its row, and an AppImage shows the npx line with Connect disabled', async () => {
    status.mockResolvedValue(data({ stable: false }));
    render(<AgentConnectPanel />);
    expect(await screen.findByText('npx -y @mnemosyne_os/mcp')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
  });

  it('an unreadable config is said on the row', async () => {
    status.mockResolvedValue(data());
    connect.mockResolvedValue({ success: false, error: 'UNREADABLE_CONFIG' });
    render(<AgentConnectPanel />);
    await userEvent.click(await screen.findByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.getByTestId('agent-connect-cursor').textContent).toContain('not valid JSON'));
  });

  it('a pasted entry says it will be replaced, and an absent agent gets no button', async () => {
    status.mockResolvedValue(data({}, [
      { id: 'cursor', label: 'Cursor', kind: 'json', present: true, state: 'foreign', path: '/h/.cursor/mcp.json' },
      { id: 'antigravity', label: 'Antigravity', kind: 'json', present: false, state: 'none', path: '/h/.gemini/config/mcp_config.json' },
    ]));
    render(<AgentConnectPanel />);
    const cursor = await screen.findByTestId('agent-connect-cursor');
    expect(cursor.textContent).toContain('it will be replaced');
    expect(cursor.querySelector('button')).not.toBeNull();
    const ag = screen.getByTestId('agent-connect-antigravity');
    expect(ag.querySelector('button')).toBeNull();
    expect(ag.textContent).toContain('Not found on this machine');
  });

  it('a dev build says so and offers no Connect', async () => {
    status.mockResolvedValue(data({ packaged: false }));
    render(<AgentConnectPanel />);
    expect(await screen.findByText(/Development build/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
  });

  // AGT-4 (2026-11-14): the copy buttons were the glyph « ⧉ » alone, and the
  // next step stayed grey for Claude Code, which has no « Connected » state.
  it('Claude Code copies with a word, and the next step is no longer grey once a line is copied', async () => {
    status.mockResolvedValue(data());
    render(<AgentConnectPanel />);
    const row = await screen.findByTestId('agent-connect-claude-code');
    const buttons = row.querySelectorAll('button');
    expect(buttons[0]?.textContent).toBe('Copy');
    expect(screen.getByTestId('agent-connect-then').style.color).toBe('var(--text-muted)');
    await userEvent.click(buttons[0] as HTMLButtonElement);
    await waitFor(() => expect(buttons[0]?.textContent).toBe('✓ Copied'));
    expect(buttons[1]?.textContent).toBe('Copy');
    expect(screen.getByTestId('agent-connect-then').style.color).toBe('var(--text-primary)');
  });

  // A refused copy left the button on « Copy » and the screen unchanged: the
  // terminal then got whatever the clipboard held before.
  it('a copy the clipboard refuses is said under its line, and claims no « Copied »', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(copyToClipboard).mockResolvedValueOnce(false);
    status.mockResolvedValue(data());
    render(<AgentConnectPanel />);
    const row = await screen.findByTestId('agent-connect-claude-code');
    const buttons = row.querySelectorAll('button');
    await userEvent.click(buttons[0] as HTMLButtonElement);
    const refused = await screen.findByTestId('agent-connect-copy-refused');
    expect(refused.textContent).toBe('The clipboard refused the copy. Select the line and copy it by hand.');
    expect(buttons[0]?.textContent).toBe('Copy');
    expect(screen.getByTestId('agent-connect-then').style.color).toBe('var(--text-muted)');
    // The next copy that works takes the sentence away.
    await userEvent.click(buttons[0] as HTMLButtonElement);
    await waitFor(() => expect(buttons[0]?.textContent).toBe('✓ Copied'));
    expect(screen.queryByTestId('agent-connect-copy-refused')).toBeNull();
    warn.mockRestore();
  });

  it('a status call that fails is said, never shown as "no agent"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    status.mockResolvedValue({ success: false, error: 'boom' });
    render(<AgentConnectPanel />);
    await waitFor(() => expect(screen.getByTestId('agent-connect').textContent).toContain('Could not read the agents'));
  });
});
