// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsPagesMount.test.tsx — each page reworked into cards (2026-10-23)
 * mounts, and its tabs, when it has some, show one panel at a time.
 *
 * The sections of these pages have their own tests and most never mount the
 * page: a name the page uses but never imports passes the whole suite and
 * throws on the first open (the VoiceSettings lesson). One file, one `it` per
 * page, so the next rework adds a line instead of a file.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import CommandsSettings from './CommandsSettings';
import GuardSettings from './GuardSettings';
import DreamSettings from './DreamSettings';
import RetrievalSettings from './RetrievalSettings';
import GovernanceSettings from './GovernanceSettings';
import P2PSettings from './P2PSettings';
import AgentsSettings from './AgentsSettings';
import MailSettings from './MailSettings';
import ShortcutsSettings from './ShortcutsSettings';
import SoulSettings from './SoulSettings';
import BackupSettings from './BackupSettings';
import VideoSettings from './VideoSettings';
import SpineStudio from './SpineStudio';

// No vi.restoreAllMocks(): it strips the shared window.mnemo mocks of their answers for the next test.
afterEach(() => { cleanup(); localStorage.clear(); });

async function mount(node: React.ReactElement) {
  await act(async () => { render(node); });
  await act(async () => {});
}

describe('Settings pages in cards', () => {
  it('Commands: two tabs, the routines on the second', async () => {
    await mount(<CommandsSettings />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(screen.getByRole('region', { name: 'Already understood' })).toBeInTheDocument();

    fireEvent.click(tabs[1]!);
    expect(document.getElementById('commands-panel-routines')).not.toHaveAttribute('hidden');
    expect(document.getElementById('commands-panel-phrases')).toHaveAttribute('hidden');
    expect(screen.getByTestId('routines-section')).toBeInTheDocument();
  });

  it('Sentinel: four tabs, the watching avatar on the second, the incidents on the last', async () => {
    await mount(<GuardSettings />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(screen.getByRole('region', { name: 'How it works' })).toBeInTheDocument();

    fireEvent.click(tabs[1]!);
    expect(document.getElementById('guard-panel-face')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('guard-avatar-card')).toBeInTheDocument();

    fireEvent.click(tabs[3]!);
    expect(document.getElementById('guard-panel-incidents')).not.toHaveAttribute('hidden');
    expect(document.getElementById('guard-panel-watch')).toHaveAttribute('hidden');
    expect(screen.getByTestId('guard-incidents')).toBeInTheDocument();
  });

  it('Dream: the categories and the interpretation, each in its card', async () => {
    await mount(<DreamSettings />);
    expect(await screen.findByRole('region', { name: 'Dreamed categories' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Interpretation (LLM)' })).toBeInTheDocument();
  });

  it('Retrieval: the journal, and the comparator mounted only once its tab is opened', async () => {
    await mount(<RetrievalSettings />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(screen.getByRole('region', { name: 'Latest searches' })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Query to test…')).toBeNull();

    await act(async () => { fireEvent.click(tabs[1]!); });
    expect(document.getElementById('retrieval-panel-compare')).not.toHaveAttribute('hidden');
    expect(screen.getByRole('region', { name: 'Tuning comparator' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Query to test…')).toBeInTheDocument();

    // Back to the journal: the comparator stays mounted (a typed query survives).
    await act(async () => { fireEvent.click(tabs[0]!); });
    expect(screen.getByPlaceholderText('Query to test…')).toBeInTheDocument();
  });

  it('Governance: the duplicate rules first, the access lists on the second tab, the diagnostic port on the third', async () => {
    await mount(<GovernanceSettings />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(screen.getByRole('region', { name: 'Detection rules' })).toBeInTheDocument();

    fireEvent.click(tabs[1]!);
    expect(document.getElementById('governance-panel-access')).not.toHaveAttribute('hidden');
    expect(screen.getByRole('region', { name: 'Local devices and servers' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Agent door apps' })).toBeInTheDocument();

    fireEvent.click(tabs[2]!);
    expect(document.getElementById('governance-panel-diagnostic')).not.toHaveAttribute('hidden');
    expect(screen.getByRole('region', { name: 'Diagnostic port' })).toBeInTheDocument();
  });

  it('P2P: on the settings page, each step is a card of its own', async () => {
    await mount(<P2PSettings />);
    expect(await screen.findByRole('region', { name: 'Connection' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '1. Send the invite' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '3. Connect' })).toBeInTheDocument();
  });

  it('Agents: three tabs, the machines on the third', async () => {
    await mount(<AgentsSettings />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(screen.getByTestId('agents-connect')).toBeInTheDocument();

    fireEvent.click(tabs[2]!);
    expect(document.getElementById('agents-panel-machines')).not.toHaveAttribute('hidden');
    expect(document.getElementById('agents-panel-connect')).toHaveAttribute('hidden');
  });

  it('Mail: the account and the servers, each in its card', async () => {
    await mount(<MailSettings />);
    expect(await screen.findByRole('region', { name: 'Account' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Servers' })).toBeInTheDocument();
    expect(screen.getByTestId('mail-save')).toBeInTheDocument();
  });

  it('Shortcuts: the two groups, each in its card', async () => {
    await mount(<ShortcutsSettings />);
    expect(screen.getByRole('region', { name: 'Actions' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Widgets & apps' })).toBeInTheDocument();
  });

  it('Soul: what a personality changes, the import and the lens, each in its card', async () => {
    await mount(<SoulSettings />);
    expect(await screen.findByRole('region', { name: 'What a personality changes' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Switching how it thinks' })).toBeInTheDocument();
  });

  it('Backup: the backup first, the encryption and the passphrase on the second tab', async () => {
    await mount(<BackupSettings />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(document.getElementById('backup-panel-backup')).not.toHaveAttribute('hidden');

    fireEvent.click(tabs[1]!);
    expect(document.getElementById('backup-panel-security')).not.toHaveAttribute('hidden');
    expect(document.getElementById('backup-panel-backup')).toHaveAttribute('hidden');
  });

  it('Video: the editing and the 3D objects, each in its card', async () => {
    await mount(<VideoSettings />);
    expect(screen.getAllByRole('region').length).toBeGreaterThanOrEqual(2);
  });

  it('Topics studio: every tab names a panel that exists', async () => {
    await mount(<SpineStudio />);
    for (const tab of screen.getAllByRole('tab', { hidden: true })) {
      const id = tab.getAttribute('aria-controls');
      expect(id && document.getElementById(id)).toBeTruthy();
    }
  });
});
