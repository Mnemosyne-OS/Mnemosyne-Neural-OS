// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevSpaceTab.probe — verification probe (doc 131 §8).
 *
 * The Dev section had no component test: the three states of the connection
 * line, the copy failure being SAID, the briefing naming a FILE, the tool
 * buttons sending the right window id, and « Ariadne is not installed » were
 * held by nothing. This probe mounts the leaf with an injected `t` and the
 * shared `window.mnemo` mock.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { DevSpaceTab } from './DevSpaceTab';
import { OPEN_DEV_WINDOW_EVENT, OPEN_DEV_DESKTOP_EVENT } from '../../../lib/hubDeepLink';
import { copyToClipboard } from '../../../utils/clipboard';
import { launchAppById } from '../launchApp';

vi.mock('../../../utils/clipboard', () => ({ copyToClipboard: vi.fn().mockResolvedValue(true) }));
vi.mock('../launchApp', () => ({ launchAppById: vi.fn().mockResolvedValue({ success: true }) }));

const t = (key: string, vars?: Record<string, string | number>) =>
  vars ? `${key} ${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(' ')}` : key;

const list = () => (window.mnemo.sdkApps.list as unknown as ReturnType<typeof vi.fn>);

function mount() {
  return render(<DevSpaceTab t={t} compact={false} onOpenDashboard={() => {}} onOpenCreatorFlow={() => {}} />);
}

beforeEach(() => {
  list().mockReset();
  (copyToClipboard as unknown as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue(true);
  (launchAppById as unknown as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue({ success: true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('the connection line (doc 131 §8 rule 2)', () => {
  it('🎭 a refused list is an ERROR with its reason, never « no agent yet »', async () => {
    list().mockResolvedValue({ success: false, error: 'BRIDGE_DOWN' });
    mount();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('hub.devSpace.live.error'));
    expect(screen.getByRole('alert').textContent).toContain('BRIDGE_DOWN');
    expect(screen.queryByText(/live\.unseen|live\.none/)).toBeNull();
  });

  it('a list without the MCP row says it was never seen here', async () => {
    list().mockResolvedValue({ success: true, data: [{ id: 'other-app', connections: 4 }] });
    mount();
    await screen.findByText('hub.devSpace.live.unseen');
  });

  it('the MCP row with 0 connections is « known, none open », with N it counts', async () => {
    list().mockResolvedValue({ success: true, data: [{ id: 'mnemosyne-mcp', connections: 0 }] });
    mount();
    await screen.findByText('hub.devSpace.live.none');
    cleanup();
    list().mockResolvedValue({ success: true, data: [{ id: 'mnemosyne-mcp', connections: 2 }] });
    mount();
    await screen.findByText('hub.devSpace.live.open n=2');
  });

  it('🎭 the MCP row without a readable count is an error, never 0', async () => {
    list().mockResolvedValue({ success: true, data: [{ id: 'mnemosyne-mcp' }] });
    mount();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('NO_COUNT'));
  });

  it('rule 9: a bridge that never answers ends the loading state at 15 s', async () => {
    vi.useFakeTimers();
    list().mockReturnValue(new Promise(() => {}));
    mount();
    expect(screen.getByText('hub.devSpace.live.loading')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100); });
    expect(screen.getByRole('alert').textContent).toContain('BRIDGE_TIMEOUT');
  });
});

describe('copying', () => {
  it('🚨 a copy that fails is SAID, and never shows « Copied »', async () => {
    list().mockResolvedValue({ success: true, data: [] });
    (copyToClipboard as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    mount();
    fireEvent.click(screen.getAllByText('hub.devSpace.copy')[0]!);
    await waitFor(() => expect(screen.getByText(/hub\.devSpace\.copyFailed /)).toBeInTheDocument());
    expect(screen.getByText(/copyFailed/).textContent).toContain('hub.devSpace.copyFailedReason');
    expect(screen.queryByText('hub.devSpace.copied')).toBeNull();
  });

  it('a copy that succeeds shows « Copied » and copies the snippet text', async () => {
    list().mockResolvedValue({ success: true, data: [] });
    mount();
    fireEvent.click(screen.getAllByText('hub.devSpace.copy')[0]!);
    await screen.findByText('hub.devSpace.copied');
    const text = (copyToClipboard as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0] as string;
    expect(JSON.parse(text).mcpServers.mnemosyne.command).toBe('npx');
  });
});

describe('the briefing', () => {
  it('for Codex it names the TOML file, never the shell command', async () => {
    list().mockResolvedValue({ success: true, data: [] });
    mount();
    fireEvent.click(screen.getByRole('button', { name: /Codex/ }));
    const pre = screen.getByText(/hub\.devSpace\.prompt\.body /);
    expect(pre.textContent).toContain('file=~/.codex/config.toml');
    expect(pre.textContent).not.toContain('codex mcp add');
    expect(pre.textContent).toContain('agent=Codex');
  });

  it('the « existing codebases » variant fills the app button names from the locale keys', async () => {
    list().mockResolvedValue({ success: true, data: [] });
    mount();
    fireEvent.click(screen.getByText('hub.devSpace.prompt.variantProjects'));
    const pre = screen.getByText(/hub\.devSpace\.prompt\.projects /);
    for (const v of ['newVault=vaultManager.newVault', 'lexical=vaultPanel.lexicalOnly', 'overlap=overlap.title', 'governance=nav.governance', 'attention=vaultWidget.ragAttention', 'intelligence=nav.api', 'embedding=api.col01.title', 'watched=watchedFolders.open']) {
      expect(pre.textContent).toContain(v);
    }
  });
});

describe('the tools', () => {
  it('Logs and Diagnostics send their id on the window event; Dev desktop sends its own', async () => {
    list().mockResolvedValue({ success: true, data: [] });
    const seen: string[] = [];
    const onWin = (e: Event) => seen.push(`win:${(e as CustomEvent<{ id: string }>).detail.id}`);
    const onDesk = () => seen.push('desktop');
    window.addEventListener(OPEN_DEV_WINDOW_EVENT, onWin);
    window.addEventListener(OPEN_DEV_DESKTOP_EVENT, onDesk);
    mount();
    fireEvent.click(screen.getByText('hub.devSpace.tool.logs'));
    fireEvent.click(screen.getByText('hub.devSpace.tool.diagnostics'));
    fireEvent.click(screen.getByText('hub.devSpace.tool.station'));
    fireEvent.click(screen.getByText('hub.devSpace.tool.desktop'));
    window.removeEventListener(OPEN_DEV_WINDOW_EVENT, onWin);
    window.removeEventListener(OPEN_DEV_DESKTOP_EVENT, onDesk);
    expect(seen).toEqual(['win:dev-logs', 'win:dev-diagnostics', 'win:dev-station', 'desktop']);
  });

  it('🎭 « Open Ariadne » when it is not installed says so, and a failed launch says why', async () => {
    list().mockResolvedValue({ success: true, data: [] });
    (launchAppById as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ success: false, error: 'NOT_INSTALLED' });
    mount();
    fireEvent.click(screen.getByText('hub.devSpace.tool.ariadne'));
    await screen.findByText('hub.devSpace.tool.ariadneMissing');
    (launchAppById as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ success: false, error: 'FAILED', detail: 'boom' });
    fireEvent.click(screen.getByText('hub.devSpace.tool.ariadne'));
    await waitFor(() => expect(screen.getByText(/launchFailed/).textContent).toContain('boom'));
  });
});
