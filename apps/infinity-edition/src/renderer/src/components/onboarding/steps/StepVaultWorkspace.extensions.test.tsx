// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVaultWorkspace.extensions.test.tsx — a linked folder's formats, as the
 * screen offers them and as they reach the watch target.
 *
 * The scan (`dialog:scanFolderExtensions`) answers only what DocWatch reads;
 * that filter is pinned in displayHandlers.test.ts against the core's list.
 * Here, the three states a detected format can take on this screen, and what
 * vault:setDocWatch receives, which is the promise the screen makes:
 *
 *   • a note DocWatch reads is checked before anyone touches it;
 *   • a format DocWatch reads but that is not a note (code) is offered, unchecked;
 *   • a legacy binary format (`doc`, `rtf`) is never checked, even if a scan
 *     named one — the onboarding pre-checked four of them with no processor
 *     behind them (2026-10-18).
 *
 * And the three states of the scan itself (loading / error / data, rule 11):
 * while it runs the row says the folder is being read and the workspace cannot
 * be created (creating used to drop the folder being scanned); when it fails,
 * whether main refused the folder or the call itself threw, the row says the
 * folder is unreadable (it used to say nothing, console only).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import StepVaultWorkspace from './StepVaultWorkspace';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const mnemo = () => window.mnemo as unknown as {
  vault: {
    selectRootFolder: ReturnType<typeof vi.fn>;
    setDocWatch: ReturnType<typeof vi.fn>;
    initialize: ReturnType<typeof vi.fn>;
  };
  dialog: { scanFolderExtensions: ReturnType<typeof vi.fn> };
};

const SCANNING = 'onboarding.workspace.folderScanning';
const UNREADABLE = 'onboarding.workspace.folderUnreadable';

/** What main answers for a folder it read. */
const read = (data: Record<string, number>) => ({ success: true, data });

/** A scan that only settles when the test says so. */
function deferredScan() {
  let settle!: (v: unknown) => void;
  let fail!: (e: unknown) => void;
  mnemo().dialog.scanFolderExtensions.mockReturnValue(new Promise((res, rej) => { settle = res; fail = rej; }));
  return { settle: (v: unknown) => settle(v), fail: (e: unknown) => fail(e) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mnemo().vault.selectRootFolder.mockResolvedValue('C:\\notes');
  mnemo().vault.setDocWatch.mockResolvedValue({ success: true });
  // Main answers the vault it made: the main vault is a real one (no watch on the root).
  (window.mnemo.vault.create as ReturnType<typeof vi.fn>).mockImplementation(async (o: { displayName: string; parentDir: string }) => ({
    success: true, manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}` },
  }));
});
afterEach(() => { cleanup(); });

function renderStep() {
  render(
    <StepVaultWorkspace
      profile={{}} aiName="Mnemo" identity={[]}
      workspaceFolders={[]} workspaceRepos={[]} onNext={vi.fn()}
    />,
  );
}

/** Clicks "link a folder" and waits for C:/notes's row, scan still running or not. */
async function pickFolder() {
  fireEvent.click(screen.getByText('onboarding.workspace.addNotesBtn'));
  await screen.findByText('C:/notes');
}

/** Renders the step, links C:/notes, and waits until its scan has settled. */
async function linkFolder() {
  renderStep();
  await pickFolder();
  await waitFor(() => expect(screen.queryByText(SCANNING)).toBeNull());
}

/** The row of the linked folder. */
const row = (): HTMLElement => screen.getByRole('group', { name: 'C:/notes' });

const pill = (ext: string): HTMLElement => {
  const btn = screen.getByText(`.${ext}`).closest('button');
  if (!btn) throw new Error(`no pill for .${ext}`);
  return btn;
};

/** The create button, once the suggested workspace has filled rootPath. */
const awaken = async (): Promise<HTMLButtonElement> =>
  (await screen.findByText('onboarding.continue')).closest('button') as HTMLButtonElement;

/** Creates the workspace and returns the extensions sent for C:/notes. */
async function sentExtensions(): Promise<string[]> {
  fireEvent.click(await awaken());
  await waitFor(() => expect(mnemo().vault.setDocWatch).toHaveBeenCalled());
  const call = mnemo().vault.setDocWatch.mock.calls.find(([, target]) => target.path === 'C:/notes');
  if (!call) throw new Error('C:/notes never reached setDocWatch');
  return call[1].extensions;
}

describe('the formats of a linked folder', () => {
  it('checks the notes the scan found and offers code unchecked', async () => {
    mnemo().dialog.scanFolderExtensions.mockResolvedValue(read({ ts: 9, md: 5, pptx: 2 }));
    await linkFolder();
    expect(pill('md').getAttribute('aria-pressed')).toBe('true');
    expect(pill('pptx').getAttribute('aria-pressed')).toBe('true');
    expect(pill('ts').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText(UNREADABLE)).toBeNull();
    expect(await sentExtensions()).toEqual(['md', 'pptx']);
  });

  it('never checks a legacy binary format, even if a scan named one', async () => {
    mnemo().dialog.scanFolderExtensions.mockResolvedValue(read({ doc: 30, rtf: 4, md: 1 }));
    await linkFolder();
    expect(pill('doc').getAttribute('aria-pressed')).toBe('false');
    expect(pill('rtf').getAttribute('aria-pressed')).toBe('false');
    expect(await sentExtensions()).toEqual(['md']);
  });

  it('a checked pill can be unchecked, and the target follows', async () => {
    mnemo().dialog.scanFolderExtensions.mockResolvedValue(read({ md: 5, pptx: 2 }));
    await linkFolder();
    fireEvent.click(pill('pptx'));
    expect(pill('pptx').getAttribute('aria-pressed')).toBe('false');
    expect(await sentExtensions()).toEqual(['md']);
  });
});

describe('while the scan runs', () => {
  it('the row says the folder is being read, and the workspace waits for it', async () => {
    const scan = deferredScan();
    renderStep();
    await pickFolder();
    expect(within(row()).getByText(SCANNING)).toBeTruthy();
    const btn = await awaken();
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(mnemo().vault.setDocWatch).not.toHaveBeenCalled();

    scan.settle(read({ md: 3 }));
    await waitFor(() => expect(screen.queryByText(SCANNING)).toBeNull());
    expect(pill('md').getAttribute('aria-pressed')).toBe('true');
    expect((await awaken()).disabled).toBe(false);
    expect(await sentExtensions()).toEqual(['md']);
  });

  it('🚨 a row removed mid-scan stays removed, and the workspace can be created', async () => {
    const scan = deferredScan();
    renderStep();
    await pickFolder();
    const trash = within(row()).getAllByRole('button').find(b => !b.textContent);
    if (!trash) throw new Error('no remove button on the row');
    fireEvent.click(trash);
    expect(screen.queryByText('C:/notes')).toBeNull();
    expect((await awaken()).disabled).toBe(false);

    scan.settle(read({ md: 3 }));
    // Let the settle land, then check it did not bring the row back.
    await waitFor(() => expect(mnemo().dialog.scanFolderExtensions).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByText('C:/notes')).toBeNull();
    expect(screen.queryByText('.md')).toBeNull();
  });
});

describe('when the scan fails', () => {
  it('a folder main could not list is said unreadable on its row, and still watches md', async () => {
    mnemo().dialog.scanFolderExtensions.mockResolvedValue({ success: false, error: 'FOLDER_UNREADABLE' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await linkFolder();
    expect(within(row()).getByText(UNREADABLE)).toBeTruthy();
    expect(screen.queryByText('onboarding.workspace.extFilters')).toBeNull();
    expect(await sentExtensions()).toEqual(['md']);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a scan that throws is said unreadable too, never left blank', async () => {
    const scan = deferredScan();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderStep();
    await pickFolder();
    scan.fail(new Error('IPC down'));
    expect(await within(row()).findByText(UNREADABLE)).toBeTruthy();
    expect(screen.queryByText(SCANNING)).toBeNull();
    expect(screen.queryByText('onboarding.workspace.extFilters')).toBeNull();
    expect(await sentExtensions()).toEqual(['md']);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('an empty folder that was read is not called unreadable', async () => {
    mnemo().dialog.scanFolderExtensions.mockResolvedValue(read({}));
    await linkFolder();
    expect(screen.queryByText(UNREADABLE)).toBeNull();
    expect(await sentExtensions()).toEqual(['md']);
  });
});
