// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import AgentsSettings from './AgentsSettings';
import { openSettingsAt, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';
import { writeSettingsTab } from '../settingsLayout';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';

type Status = Awaited<ReturnType<Window['mnemo']['herdr']['managedInstallStatus']>>;

type State = NonNullable<Status['data']>;

const base: State = {
  running: false, stage: null, pct: null, startedAt: null, finishedAt: null, error: null, cancelled: false,
  installed: null, exe: null, asset: { name: 'herdr-windows-x86_64.zip', bytes: 9_846_312 }, pin: { tag: 'v0.9.3', version: '0.9.3' },
};

function statusSeq(...states: Array<Partial<State> | 'fail'>) {
  const fn = window.mnemo.herdr.managedInstallStatus as unknown as ReturnType<typeof vi.fn>;
  fn.mockReset();
  for (const s of states) {
    fn.mockResolvedValueOnce((s === 'fail' ? { success: false, error: 'X' } : { success: true, data: { ...base, ...s } }) as Status);
  }
  // Every later read repeats the last state.
  const last = states[states.length - 1]!;
  fn.mockResolvedValue((last === 'fail' ? { success: false, error: 'X' } : { success: true, data: { ...base, ...last } }) as Status);
  return fn;
}

beforeEach(() => {
  vi.useRealTimers();
});

describe('AgentsSettings › herdr', () => {
  it('offers one button when herdr is absent, with the size of the download', async () => {
    statusSeq({});
    render(<AgentsSettings />);
    expect(await screen.findByTestId('herdr-install-button')).toBeTruthy();
    expect(screen.getByTestId('herdr-install').textContent).toMatch(/10/);
  });

  it('says what herdr fetches from the internet when it starts, before the install (doc 133 §7.5)', async () => {
    statusSeq({});
    render(<AgentsSettings />);
    expect((await screen.findByTestId('herdr-network')).textContent).toContain('herdr');
  });

  it('says installed, with the version and the path', async () => {
    statusSeq({ installed: { tag: 'v0.9.3', version: '0.9.3', installedAt: '2026-10-01T09:00:00Z', versionLine: 'herdr 0.9.3' }, exe: 'C:\\x\\herdr.exe' });
    render(<AgentsSettings />);
    const box = await screen.findByTestId('herdr-installed');
    expect(box.textContent).toContain('0.9.3');
    expect(box.textContent).toContain('C:\\x\\herdr.exe');
  });

  it('says it could not read the state, and reads again on retry', async () => {
    const fn = statusSeq('fail', {});
    render(<AgentsSettings />);
    const failed = await screen.findByTestId('herdr-read-failed');
    // The page has other sections with their own buttons (remote agents, doc 167): click herdr's.
    fireEvent.click(failed.querySelector('button') as HTMLButtonElement);
    expect(await screen.findByTestId('herdr-install-button')).toBeTruthy();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('says when herdr has no build for this machine, and offers no button', async () => {
    statusSeq({ asset: null });
    render(<AgentsSettings />);
    expect(await screen.findByTestId('herdr-unsupported')).toBeTruthy();
    expect(screen.queryByTestId('herdr-install-button')).toBeNull();
  });

  it('starts the install and shows the step, a bar only once bytes are counted, and a stop button', async () => {
    statusSeq({});
    (window.mnemo.herdr.managedInstall as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      success: true, data: { ...base, running: true, stage: 'verify', pct: null, startedAt: new Date().toISOString() },
    });
    render(<AgentsSettings />);
    fireEvent.click(await screen.findByTestId('herdr-install-button'));
    const progress = await screen.findByTestId('herdr-progress');
    expect(progress.textContent).toMatch(/2/);
    expect(screen.queryByTestId('herdr-bar')).toBeNull();
    expect(screen.getByTestId('herdr-cancel')).toBeTruthy();
  });

  it('draws the bar when the download is counted', async () => {
    statusSeq({ running: true, stage: 'download', pct: 40, startedAt: new Date().toISOString() });
    render(<AgentsSettings />);
    expect(await screen.findByTestId('herdr-bar')).toBeTruthy();
  });

  it('names a known failure in words and shows the raw code beside it', async () => {
    statusSeq({ error: 'CHECKSUM_MISMATCH' });
    render(<AgentsSettings />);
    const err = await screen.findByTestId('herdr-error');
    expect(err.textContent).toContain('CHECKSUM_MISMATCH');
    // The sentence for THIS code, in the language the tests run in.
    const sentences = [en.agents.failChecksum, fr.agents.failChecksum];
    expect(sentences.some((x) => err.textContent!.includes(x))).toBe(true);
  });

  it('shows an unknown failure code as it came', async () => {
    statusSeq({ error: 'SOMETHING_NEW' });
    render(<AgentsSettings />);
    expect((await screen.findByTestId('herdr-error')).textContent).toContain('SOMETHING_NEW');
  });

  it('says a stopped install was stopped, not failed', async () => {
    statusSeq({ cancelled: true });
    render(<AgentsSettings />);
    expect(await screen.findByTestId('herdr-cancelled')).toBeTruthy();
    expect(screen.queryByTestId('herdr-error')).toBeNull();
  });

  it('polls while running and stops polling once the job is over', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fn = statusSeq(
      { running: true, stage: 'download', pct: 10, startedAt: new Date().toISOString() },
      { installed: { tag: 'v0.9.3', version: '0.9.3', installedAt: '2026-10-01T09:00:00Z', versionLine: 'herdr 0.9.3' }, exe: 'x' },
    );
    render(<AgentsSettings />);
    await screen.findByTestId('herdr-progress');
    await act(async () => { await vi.advanceTimersByTimeAsync(1_100); });
    await waitFor(() => expect(screen.getByTestId('herdr-installed')).toBeTruthy());
    const calls = fn.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(fn.mock.calls.length).toBe(calls);
    vi.useRealTimers();
  });
});

describe('AgentsSettings › herdr watch', () => {
  const installed = { installed: { tag: 'v0.9.3', version: '0.9.3', installedAt: '2026-10-01T09:00:00Z', versionLine: 'herdr 0.9.3' }, exe: '/opt/herdr/herdr' };
  const watch = (data: Record<string, unknown>) =>
    (window.mnemo.herdr.watchStatus as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true, data: { phase: 'no-herdr', endpoint: null, agents: 0, cards: 0, lastError: null, since: null, ...data },
    });

  it('says herdr runs and how many agents are on the board', async () => {
    statusSeq(installed);
    watch({ phase: 'watching', cards: 3, agents: 3 });
    render(<AgentsSettings />);
    const row = await screen.findByTestId('herdr-watch-watching');
    expect(row.textContent).toContain('3');
  });

  it('says herdr is closed, and offers to open it', async () => {
    statusSeq(installed);
    watch({ phase: 'server-down' });
    render(<AgentsSettings />);
    expect(await screen.findByTestId('herdr-watch-server-down')).toBeTruthy();
    expect(screen.getByTestId('herdr-open')).toBeTruthy();
  });

  it('says WHY herdr is down: closed, unreadable, or running but refusing (three causes, three sentences)', async () => {
    statusSeq(installed);
    watch({ phase: 'server-down', lastError: null });
    const { unmount } = render(<AgentsSettings />);
    const closed = (await screen.findByTestId('herdr-watch-server-down')).textContent!;
    unmount();

    watch({ phase: 'server-down', lastError: 'STATUS_FAILED:EACCES' });
    const second = render(<AgentsSettings />);
    const unreadable = (await screen.findByTestId('herdr-watch-server-down')).textContent!;
    second.unmount();

    watch({ phase: 'server-down', lastError: 'CONNECT_FAILED' });
    render(<AgentsSettings />);
    const refused = (await screen.findByTestId('herdr-watch-server-down')).textContent!;

    expect(unreadable).toContain('STATUS_FAILED:EACCES');
    expect(refused).toContain('CONNECT_FAILED');
    expect(new Set([closed, unreadable.replace('STATUS_FAILED:EACCES', ''), refused.replace('CONNECT_FAILED', '')]).size).toBe(3);
  });

  it('shows why a terminal could not be opened', async () => {
    statusSeq(installed);
    watch({ phase: 'server-down' });
    (window.mnemo.herdr.openTerminal as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: false, error: 'OPEN_FAILED:ENOENT' });
    render(<AgentsSettings />);
    fireEvent.click(await screen.findByTestId('herdr-open'));
    expect((await screen.findByTestId('herdr-open-error')).textContent).toContain('OPEN_FAILED:ENOENT');
  });

  it('draws no watch line it could not read', async () => {
    statusSeq(installed);
    // A failed read is not trusted even if it carries data along.
    (window.mnemo.herdr.watchStatus as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: false, error: 'X', data: { phase: 'watching', endpoint: null, agents: 9, cards: 9, lastError: null, since: null },
    });
    render(<AgentsSettings />);
    await screen.findByTestId('herdr-watch');
    expect(screen.queryByTestId(/herdr-watch-/)).toBeNull();
  });
});

describe('AgentsSettings › launch an agent', () => {
  const installed = { installed: { tag: 'v0.9.3', version: '0.9.3', installedAt: '2026-10-01T09:00:00Z', versionLine: 'herdr 0.9.3' }, exe: '/opt/herdr/herdr' };
  const watch = (phase: string) =>
    (window.mnemo.herdr.watchStatus as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      success: true, data: { phase, endpoint: null, agents: 0, cards: 0, lastError: null, since: null },
    });

  it('appears only while herdr runs', async () => {
    statusSeq(installed);
    watch('server-down');
    render(<AgentsSettings />);
    await screen.findByTestId('herdr-watch-server-down');
    expect(screen.queryByTestId('herdr-launch')).toBeNull();
  });

  it('starts nothing without a folder, then starts the chosen agent in the chosen folder', async () => {
    statusSeq(installed);
    watch('watching');
    (window.mnemo.dialog.selectFolder as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce('/srv/app');
    (window.mnemo.herdr.launch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: true, data: { name: 'codex-1', paneId: 'w5:p1' } });
    render(<AgentsSettings />);
    const go = await screen.findByTestId('herdr-launch-go');
    expect((go as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId('herdr-launch-kind'), { target: { value: 'codex' } });
    await act(async () => { fireEvent.click(screen.getByTestId('herdr-launch-pick')); });
    await act(async () => { fireEvent.click(screen.getByTestId('herdr-launch-go')); });
    expect(window.mnemo.herdr.launch).toHaveBeenCalledWith({ kind: 'codex', cwd: '/srv/app' });
    expect((await screen.findByTestId('herdr-launch-ok')).textContent).toContain('codex-1');
  });

  it('says why a start failed, with the raw code', async () => {
    statusSeq(installed);
    watch('watching');
    (window.mnemo.dialog.selectFolder as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce('/gone');
    (window.mnemo.herdr.launch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: false, error: 'NOT_A_FOLDER' });
    render(<AgentsSettings />);
    const pick = await screen.findByTestId('herdr-launch-pick');
    await act(async () => { fireEvent.click(pick); });
    await act(async () => { fireEvent.click(screen.getByTestId('herdr-launch-go')); });
    const err = await screen.findByTestId('herdr-launch-error');
    expect(err.textContent).toContain('NOT_A_FOLDER');
    expect([en.agents.launchNotAFolder, fr.agents.launchNotAFolder].some((s) => err.textContent!.includes(s))).toBe(true);
  });
});

describe('AgentsSettings › a link to a tab (doc 182 §11.7)', () => {
  const selected = () => screen.getAllByRole('tab').find(t => t.getAttribute('aria-selected') === 'true')?.id ?? '';

  it("opens the tab a link names, and leaves the person's remembered tab alone", async () => {
    statusSeq({});
    writeSettingsTab('mnemo:agents_settings_tab', 'herdr');
    openSettingsAt({ page: 'agents', tab: 'connect' });
    render(<AgentsSettings />);
    expect(selected()).toContain('connect');
    expect(peekSettingsDeepLink()).toBeNull();
    expect(localStorage.getItem('mnemo:agents_settings_tab')).toContain('herdr');
  });

  it('follows a link that fires while the page is open', async () => {
    statusSeq({});
    writeSettingsTab('mnemo:agents_settings_tab', 'machines');
    render(<AgentsSettings />);
    expect(selected()).toContain('machines');
    act(() => { openSettingsAt({ page: 'agents', tab: 'connect' }); });
    expect(selected()).toContain('connect');
  });
});
