// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GovernanceSettings.test.tsx — the Save that used to erase what nobody read.
 *
 * Both textareas start EMPTY and `save()` sends whatever they hold. So when the
 * initial `governance:getConfig` failed — a transient IPC hiccup is enough —
 * the page showed an error card above two blank fields and a live Save button,
 * and one press wrote two empty lists over the user's ignore rules and
 * structural extensions. An unreadable config taken for an absent one, and the
 * next write erasing it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, within, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GovernanceSettings from './GovernanceSettings';
import { SettingsLeaveGuardContext, createLeaveGuardRegistry } from '../settingsLeaveGuard';
import en from '../../../i18n/locales/en.json';

const getConfig = vi.mocked(window.mnemo.governance.getConfig);
const setConfig = vi.mocked(window.mnemo.governance.setConfig);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.removeItem('mnemo:governance_settings_tab');
});

const loaded = {
  success: true as const,
  data: {
    config: { ignoredBasenames: ['index.html'], structuralExtensions: ['md'] },
    defaults: { ignoredBasenames: [], structuralExtensions: [] },
  },
};

describe('GovernanceSettings', () => {
  it('refuses to save over a config it could not read', async () => {
    getConfig.mockResolvedValue({ success: false, error: 'READ_FAILED' } as never);
    render(<GovernanceSettings />);

    await waitFor(() => expect(screen.getByText(/READ_FAILED/)).toBeInTheDocument());
    const save = screen.getByTestId('governance-save');
    expect(save).toBeDisabled();

    // Belt as well as braces: even a click that got through must write nothing.
    await userEvent.click(save);
    expect(setConfig).not.toHaveBeenCalled();
  });

  it('🚨 a refusal with no reason still speaks the UI language', async () => {
    // The fallback used to be the English literal 'Failed to load governance
    // config'. It is the only sentence a person gets when the page will not save,
    // and in a French or Chinese window an English one reads as a crash dump —
    // something broke — rather than as the app telling them what happened.
    getConfig.mockResolvedValue({ success: false } as never);
    render(<GovernanceSettings />);

    await waitFor(() => expect(
      screen.getByText(/Could not read the duplicate-detection settings/),
    ).toBeInTheDocument());
    expect(screen.queryByText(/Failed to load governance config/)).toBeNull();
  });

  it('refuses just the same when the call rejects outright', async () => {
    getConfig.mockRejectedValue(new Error('bridge gone'));
    render(<GovernanceSettings />);

    await waitFor(() => expect(screen.getByText(/bridge gone/)).toBeInTheDocument());
    expect(screen.getByTestId('governance-save')).toBeDisabled();
    expect(setConfig).not.toHaveBeenCalled();
  });

  it('saves normally once the config was actually read', async () => {
    getConfig.mockResolvedValue(loaded as never);
    setConfig.mockResolvedValue({
      success: true,
      data: { config: { ignoredBasenames: ['index.html'], structuralExtensions: ['md'] } },
    } as never);
    render(<GovernanceSettings />);

    await waitFor(() => expect(screen.getByDisplayValue('index.html')).toBeInTheDocument());
    const save = screen.getByTestId('governance-save');
    expect(save).not.toBeDisabled();

    await userEvent.click(save);
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({
      ignoredBasenames: ['index.html'],
      structuralExtensions: ['md'],
    }));
  });
});

/**
 * GOV-1 (2026-11-14): the Duplicates tab showed the detection rules and no
 * duplicate, with no way to the window where they are ruled on.
 */
describe('GovernanceSettings — the door to the duplicates (GOV-1)', () => {
  it('« Open duplicate management » asks the board for the Memory health window', async () => {
    getConfig.mockResolvedValue(loaded as never);
    const heard = vi.fn();
    window.addEventListener('mnemo:open-governance', heard);
    try {
      render(<GovernanceSettings />);
      await userEvent.click(await screen.findByRole('button', { name: en.governanceSettings.openDuplicates }));
      expect(heard).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('mnemo:open-governance', heard);
    }
  });
});

/**
 * GOV-2 (2026-11-14): « Reset to defaults » sat in the page header, so it showed
 * on the Access tab too while it fills two fields of the Duplicates tab only;
 * and rules typed then left by another page of the rail were lost in silence.
 */
describe('GovernanceSettings — the reset on its card, the leave guard (GOV-2)', () => {
  it('« Reset to defaults » is on the rules card: the Access tab does not show it', async () => {
    localStorage.setItem('mnemo:governance_settings_tab', 'access');
    getConfig.mockResolvedValue(loaded as never);
    render(<GovernanceSettings />);
    await screen.findAllByRole('tab');
    expect(screen.queryByRole('button', { name: en.governanceSettings.reset })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: en.governanceSettings.tab.duplicates }));
    const rules = screen.getByRole('region', { name: en.governanceSettings.card.rules });
    expect(within(rules).getByRole('button', { name: en.governanceSettings.reset })).toBeTruthy();
  });

  it('the diagnostic port has its own tab, and Access no longer carries it (doc 284, 2026-12-05)', async () => {
    localStorage.setItem('mnemo:governance_settings_tab', 'access');
    getConfig.mockResolvedValue(loaded as never);
    render(<GovernanceSettings />);
    await screen.findAllByRole('tab');
    expect(screen.queryByRole('region', { name: en.egressPort.title })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: en.governanceSettings.tab.diagnostic }));
    expect(screen.getByRole('region', { name: en.egressPort.title })).toBeTruthy();
    expect(localStorage.getItem('mnemo:governance_settings_tab')).toBe('diagnostic');
  });

  it('typed rules make the page dirty for the leave guard, and the guard\'s save writes them', async () => {
    getConfig.mockResolvedValue(loaded as never);
    setConfig.mockResolvedValue({
      success: true,
      data: { config: { ignoredBasenames: ['index.html', 'notes.md'], structuralExtensions: ['md'] } },
    } as never);
    const { registry, current } = createLeaveGuardRegistry();
    render(
      <SettingsLeaveGuardContext.Provider value={registry}>
        <GovernanceSettings />
      </SettingsLeaveGuardContext.Provider>,
    );
    const ignored = await screen.findByDisplayValue('index.html');
    expect(current()?.dirty).toBe(false);

    fireEvent.change(ignored, { target: { value: 'index.html\nnotes.md' } });
    expect(current()?.dirty).toBe(true);

    let saved = false;
    await act(async () => { saved = await current()!.save(); });
    expect(saved).toBe(true);
    expect(setConfig).toHaveBeenCalledWith({ ignoredBasenames: ['index.html', 'notes.md'], structuralExtensions: ['md'] });
    expect(current()?.dirty).toBe(false);
  });

  // The guard lets the person leave only on `true`: a save main refused must
  // keep them on the page, with the error shown and the typed rules still there.
  it('a save main refuses, or that throws, is never reported to the leave guard as done', async () => {
    getConfig.mockResolvedValue(loaded as never);
    setConfig
      .mockResolvedValueOnce({ success: false, error: 'WRITE_REFUSED' } as never)
      .mockRejectedValueOnce(new Error('bridge gone'));
    const { registry, current } = createLeaveGuardRegistry();
    render(
      <SettingsLeaveGuardContext.Provider value={registry}>
        <GovernanceSettings />
      </SettingsLeaveGuardContext.Provider>,
    );
    const ignored = await screen.findByDisplayValue('index.html');
    fireEvent.change(ignored, { target: { value: 'index.html\nnotes.md' } });

    let saved = true;
    await act(async () => { saved = await current()!.save(); });
    expect(saved).toBe(false);
    expect(screen.getByText('WRITE_REFUSED')).toBeInTheDocument();
    expect(current()?.dirty).toBe(true);
    expect(screen.getByDisplayValue(/notes\.md/)).toBeInTheDocument();

    saved = true;
    await act(async () => { saved = await current()!.save(); });
    expect(saved).toBe(false);
    expect(screen.getByText(/bridge gone/)).toBeInTheDocument();
    expect(current()?.dirty).toBe(true);
  });
});
