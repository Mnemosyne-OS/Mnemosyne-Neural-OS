// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HarnessSettings.test.tsx — Settings › Harness shows what the last turn sent
 * and lets the person set the manual and the commands block (doc 207 lot 3).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import HarnessSettings from './HarnessSettings';
import { blockView, orderedSurfaces, shareOf } from './harnessModel';
import { readChatManualMode, readCommandsMode, readPathsOff } from '../../../../lib/harnessPrefs';
import { readOrbManualMode } from '../../../shell/voice/orbPrefs';

const RECEIPT: HarnessTurnReceipt = {
  at: '2026-11-07T01:24:12.000Z',
  surface: 'chat',
  blocks: [
    { role: 'system', label: 'persona', chars: 617, tokens: 225 },
    { role: 'system', label: 'COMMANDS', chars: 2092, tokens: 776 },
    { role: 'system', label: 'MEMORY PROVENANCE', chars: 1760, tokens: 640 },
    { role: 'system', label: 'SOMETHING NEW', chars: 40, tokens: 15 },
    { role: 'user', label: 'message', chars: 2566, tokens: 935 },
  ],
  totalChars: 7075,
  totalTokens: 2591,
};

const lastTurn = () => window.mnemo.harness.lastTurn as unknown as ReturnType<typeof vi.fn>;

afterEach(() => {
  cleanup();
  localStorage.clear();
  lastTurn().mockResolvedValue({ success: true, data: {} });
});

async function mount() {
  await act(async () => { render(<HarnessSettings />); });
  await act(async () => {});
}

describe('Settings › Harness, the last turn', () => {
  it('says that nothing was sent before the first turn, never a size', async () => {
    await mount();
    expect(screen.getByTestId('harness-empty')).toBeInTheDocument();
    expect(screen.queryAllByTestId('harness-block')).toHaveLength(0);
  });

  it('shows one row per block, the governance ones locked, an unknown marker as it is', async () => {
    lastTurn().mockResolvedValue({ success: true, data: { chat: RECEIPT } });
    await mount();
    const rows = screen.getAllByTestId('harness-block');
    expect(rows).toHaveLength(5);
    expect(rows[1]).toHaveTextContent('Commands');
    expect(rows[2]!.querySelector('[aria-label="Always sent"]')).not.toBeNull();
    expect(rows[1]!.querySelector('[aria-label="Always sent"]')).toBeNull();
    expect(rows[3]).toHaveTextContent('SOMETHING NEW');
    expect(screen.getByTestId('harness-receipt-chat')).toHaveTextContent(/2.591 tokens/);
  });

  it('says the read failed, with its reason', async () => {
    lastTurn().mockResolvedValue({ success: false, error: 'BOOM' });
    await mount();
    expect(screen.getByTestId('harness-error')).toHaveTextContent('BOOM');
  });
});

// Doc 207 §12.3: the report a person opens, the same an agent gets.
describe('Settings › Harness, the report', () => {
  const report = () => window.mnemo.harness.report as unknown as ReturnType<typeof vi.fn>;
  afterEach(() => report().mockResolvedValue({ success: true, data: { file: '/home/test/.mnemosyne/harness-reports/harness-x.html', opened: true } }));

  it('« Export the report » writes it and shows where it is', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('harness-export')); });
    await act(async () => {});
    expect(report()).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('harness-report-done')).toHaveTextContent('Report opened, saved at /home/test/.mnemosyne/harness-reports/harness-x.html');
  });

  it('written but not opened, or not written: said as such', async () => {
    report().mockResolvedValueOnce({ success: true, data: { file: '/r/h.html', opened: false } });
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('harness-export')); });
    await act(async () => {});
    expect(screen.getByTestId('harness-report-done')).toHaveTextContent('Report saved (not opened) at /r/h.html');
    report().mockResolvedValueOnce({ success: false, error: 'EACCES' });
    await act(async () => { fireEvent.click(screen.getByTestId('harness-export')); });
    await act(async () => {});
    expect(screen.getByTestId('harness-report-error')).toHaveTextContent('EACCES');
  });
});

describe('Settings › Harness, the controls', () => {
  it('the manual is set apart for the chat and the orb, and the orb choice is the orb page one', async () => {
    await mount();
    fireEvent.click(screen.getAllByRole('tab')[1]!);
    fireEvent.click(screen.getByTestId('harness-manual-chat').querySelectorAll('[role="radio"]')[2]!);
    expect(readChatManualMode()).toBe('off');
    expect(readOrbManualMode()).toBe('always');
    const orbNever = screen.getByTestId('harness-manual-orb').querySelectorAll('[role="radio"]')[2]!;
    fireEvent.click(orbNever);
    expect(readOrbManualMode()).toBe('off');
  });

  it('the commands block of each surface is set on its own', async () => {
    await mount();
    fireEvent.click(screen.getAllByRole('tab')[1]!);
    fireEvent.click(screen.getByTestId('harness-commands-orb').querySelectorAll('[role="radio"]')[3]!);
    expect(readCommandsMode('orb')).toBe('off');
    expect(readCommandsMode('chat')).toBe('auto');
  });
});

describe('Settings › Harness, the paths (lot 4)', () => {
  const userPaths = () => window.mnemo.harness.userPaths as unknown as ReturnType<typeof vi.fn>;
  afterEach(() => userPaths().mockResolvedValue({ success: true, data: { dir: '/home/test/.mnemosyne/harness', trees: {}, refused: [] } }));

  it('lists the shipped path with its switch, and switching it off is kept', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getAllByRole('tab')[2]!); });
    await act(async () => {});
    const rows = screen.getAllByTestId('harness-path');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toHaveTextContent('shipped');
    fireEvent.click(rows[0]!.querySelector('input')!);
    expect(readPathsOff()).toEqual(['create-apps']);
    expect(screen.getByTestId('harness-paths-dir')).toHaveTextContent('/home/test/.mnemosyne/harness');
    expect(screen.getByTestId('harness-paths-no-refused')).toBeInTheDocument();
  });

  it('a refused file is shown with its reason, never hidden', async () => {
    userPaths().mockResolvedValue({ success: true, data: { dir: '/d', trees: {}, paths: [], refused: [{ file: 'fr/a.doors.json', reason: 'runs "showTab"' }] } });
    await mount();
    await act(async () => { fireEvent.click(screen.getAllByRole('tab')[2]!); });
    await act(async () => {});
    expect(screen.getByTestId('harness-path-refused')).toHaveTextContent('fr/a.doors.json · runs "showTab"');
  });

  // Doc 207 §11.4: free, analysed, approved in main's box.
  const ENTRY: HarnessUserPathEntry = {
    locale: 'fr', file: 'fr/soiree.doors.json', guide: 'my-evening', page: 'soiree', title: 'Ma soirée', hash: 'a'.repeat(64),
    state: 'pending',
    analysis: {
      names: { '@x/site': 'Vitrine Studio' },
      actions: [{ node: 'a', branch: 'yes', app: '@x/site', action: 'buyCredits', effect: 'spend' }],
      opens: ['@x/site'], settings: [], handsOver: [],
      triggers: { afterPages: ['vaults'], onOpenApps: [] },
      warnings: ['actions', 'spend'],
    },
  };
  const approvePath = () => window.mnemo.harness.approvePath as unknown as ReturnType<typeof vi.fn>;
  const revokePath = () => window.mnemo.harness.revokePath as unknown as ReturnType<typeof vi.fn>;
  const openPaths = async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getAllByRole('tab')[2]!); });
    await act(async () => {});
  };

  it('a path of yours shows what it does: its action, its effect, the spending warning', async () => {
    userPaths().mockResolvedValue({ success: true, data: { dir: '/d', trees: {}, paths: [ENTRY], refused: [] } });
    await openPaths();
    expect(screen.getByTestId('harness-path-state')).toHaveTextContent('Waiting for you');
    // Named as the installed cartridge declares it (main's analysis), never by its id.
    expect(screen.getByTestId('harness-path-action')).toHaveTextContent('Vitrine Studio › buyCredits · spends credits');
    expect(screen.getByTestId('harness-path-warning')).toHaveTextContent('One of its actions spends credits.');
  });

  it('« Allow… » asks main for this path, and a no is said', async () => {
    userPaths().mockResolvedValue({ success: true, data: { dir: '/d', trees: {}, paths: [ENTRY], refused: [] } });
    approvePath().mockResolvedValue({ success: true, data: { approved: false } });
    await openPaths();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Allow…' })); });
    await act(async () => {});
    expect(approvePath()).toHaveBeenCalledWith({ locale: 'fr', guide: 'my-evening' });
    expect(screen.getByText('Not allowed: it stays pending.')).toBeInTheDocument();
  });

  it('a path that runs nothing is live: no « Allow… »', async () => {
    userPaths().mockResolvedValue({ success: true, data: { dir: '/d', trees: {}, paths: [{ ...ENTRY, state: 'live' }], refused: [] } });
    await openPaths();
    expect(screen.getByTestId('harness-path-state')).toHaveTextContent('Live');
    expect(screen.queryByRole('button', { name: 'Allow…' })).toBeNull();
  });

  it('the same id in two languages is two paths: one answer, under one of them', async () => {
    const en = { ...ENTRY, locale: 'en', file: 'en/evening.doors.json', title: 'My evening' };
    userPaths().mockResolvedValue({ success: true, data: { dir: '/d', trees: {}, paths: [ENTRY, en], refused: [] } });
    approvePath().mockResolvedValue({ success: true, data: { approved: false } });
    await openPaths();
    expect(screen.getAllByTestId('harness-your-path')).toHaveLength(2);
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Allow…' })[1]!); });
    await act(async () => {});
    expect(approvePath()).toHaveBeenCalledWith({ locale: 'en', guide: 'my-evening' });
    expect(screen.getAllByText('Not allowed: it stays pending.')).toHaveLength(1);
  });

  // Verifier pass 07/11: a failed read showed « Reading the folder… » here forever.
  it('a failed read says so in « Your paths » too, never a loading line forever', async () => {
    userPaths().mockResolvedValue({ success: false, error: 'EACCES' });
    await openPaths();
    expect(screen.getByTestId('harness-your-paths-error')).toHaveTextContent('EACCES');
  });

  it('an allowed path can be withdrawn', async () => {
    userPaths().mockResolvedValue({ success: true, data: { dir: '/d', trees: {}, paths: [{ ...ENTRY, state: 'approved' }], refused: [] } });
    await openPaths();
    expect(screen.queryByRole('button', { name: 'Allow…' })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Withdraw the approval' })); });
    expect(revokePath()).toHaveBeenCalledWith({ locale: 'fr', guide: 'my-evening' });
  });
});

describe('harnessModel', () => {
  it('names the known blocks and locks the governance ones', () => {
    expect(blockView('MEMORY PROVENANCE')).toEqual({ key: 'provenance', locked: true, settable: false });
    expect(blockView('COMMANDS')).toEqual({ key: 'commands', locked: false, settable: true });
    expect(blockView('Mnemosyne OS manual').settable).toBe(true);
    expect(blockView('NEW BLOCK')).toEqual({ key: null, locked: false, settable: false });
  });

  it('orders the chat, then the orb, then the rest', () => {
    const r = RECEIPT;
    expect(orderedSurfaces({ routine: r, orb: r, chat: r, agent: r })).toEqual(['chat', 'orb', 'agent', 'routine']);
  });

  it('a share is 0 for an empty turn, never NaN', () => {
    expect(shareOf(10, 0)).toBe(0);
    expect(shareOf(50, 200)).toBe(25);
  });
});
