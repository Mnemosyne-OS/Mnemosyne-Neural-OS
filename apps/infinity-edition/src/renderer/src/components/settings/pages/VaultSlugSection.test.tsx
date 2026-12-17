// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The vault-slug section: what it offers, and the two cases where it must offer
 * nothing at all.
 *
 * 🪤 `vi.clearAllMocks()` clears CALLS, never implementations, and `mockMnemo`
 * is shared across the file. Every test that depends on a plan sets it here,
 * so the order of the tests cannot decide the result.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import VaultSlugSection from './VaultSlugSection';

const slug = () => window.mnemo.vaultSlug as unknown as {
  plan: ReturnType<typeof vi.fn>;
  stage: ReturnType<typeof vi.fn>;
};

type Entry = Partial<VaultSlugPlan['entries'][number]>;

function entry(over: Entry = {}): VaultSlugPlan['entries'][number] {
  return {
    id: 'c:/vaults/notes',
    displayName: 'Notes',
    slug: 'notes',
    kept: false,
    legacyDbFileName: 'c_vaults_notes-vault.db',
    slugDbFileName: 'notes-vault.db',
    legacyTruncated: false,
    legacyExists: true,
    legacyBytes: 2 * 1024 * 1024,
    targetExists: false,
    noop: false,
    onSlug: false,
    ...over,
  };
}

function plan(over: Partial<VaultSlugPlan> = {}): VaultSlugPlan {
  return {
    vaultsDir: 'C:/userData/vaults',
    health: { total: 2, truncated: 0, collisions: 0, marginChars: 12 },
    collisions: [],
    entries: [],
    orphans: [],
    renameCount: 0,
    safe: true,
    blockers: [],
    ...over,
  };
}

function resolves(over: Partial<VaultSlugPlan> = {}, staged = false): void {
  slug().plan.mockResolvedValue({
    success: true,
    data: { plan: plan(over), report: 'dry run text', staged },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resolves();
  slug().stage.mockResolvedValue({ success: true, data: { staged: 0, restartRequired: false } });
});

describe('VaultSlugSection', () => {
  it('reports a plan it could not build instead of saying the vaults are fine', async () => {
    slug().plan.mockResolvedValue({ success: false, error: 'EPERM' });
    render(<VaultSlugSection />);

    expect(await screen.findByText(/EPERM/)).toBeTruthy();
    // 🎭 An unreadable plan must not render as "nothing to rename": that clears
    // vaults nobody looked at.
    expect(screen.queryByText(/Nothing to rename|Rien à renommer/i)).toBeNull();
  });

  it('offers NO button when two vaults already share a database', async () => {
    resolves({
      safe: false,
      health: { total: 6, truncated: 3, collisions: 1, marginChars: 0 },
      collisions: [{
        dbFileName: 'c_users_usuario_documents_mnemovault_app_mnemosyne_plugins_mnemo-vault.db',
        truncated: true,
        vaults: [
          { id: 'a', displayName: 'MnemoReader', absolutePath: 'c:/a' },
          { id: 'b', displayName: 'MnemoResto', absolutePath: 'c:/b' },
        ],
      }],
      entries: [entry()],
    });
    render(<VaultSlugSection />);

    // Named twice on purpose: the shared database, then why nothing can be renamed.
    expect((await screen.findAllByText(/MnemoReader/)).length).toBe(2);
    // Main refuses this plan (PLAN_NOT_SAFE). A button here could only fail,
    // and a disabled one reads as a dead control.
    expect(screen.queryByRole('button')).toBeNull();
    expect(slug().stage).not.toHaveBeenCalled();
  });

  it('names the vaults that share a database, not just how many', async () => {
    resolves({
      safe: false,
      collisions: [{
        dbFileName: 'shared-vault.db',
        truncated: true,
        vaults: [
          { id: 'a', displayName: 'MnemoReader', absolutePath: 'c:/a' },
          { id: 'b', displayName: 'MnemoResto', absolutePath: 'c:/b' },
        ],
      }],
      blockers: ['"MnemoReader" and "MnemoResto" already share shared-vault.db'],
    });
    render(<VaultSlugSection />);

    // A count alone does not tell anyone WHICH of their vaults is affected.
    // Asserted on the line itself: the blocker below names them too, so a bare
    // /MnemoReader/ matches twice and proves nothing about the collision block.
    expect(await screen.findByText(/MnemoReader · MnemoResto → shared-vault\.db/)).toBeTruthy();
  });

  // doc 169 §6.6: the refusal was main's English sentence with the folder slugs.
  it('says the refusal in the language of the app, names apps by their name, and keeps the other blockers', async () => {
    slug().plan.mockResolvedValue({
      success: true,
      data: {
        plan: plan({
          safe: false,
          collisions: [{
            dbFileName: 'shared-vault.db',
            truncated: true,
            vaults: [
              { id: 'w-mind', displayName: 'app-mnemosyne-plugins-mnemo-mind', absolutePath: 'c:/a' },
              { id: 'w-min', displayName: 'app-mnemosyne-plugins-mnemo-mineral', absolutePath: 'c:/b' },
            ],
          }],
          blockers: ['"app-mnemosyne-plugins-mnemo-mind" and … already share shared-vault.db — no rename can separate it.', 'Cannot read /v: EPERM'],
          otherBlockers: ['Cannot read /v: EPERM'],
        }),
        report: 'dry run text',
        staged: false,
        labels: { 'w-mind': 'MnemoMind', 'w-min': 'MnemoMineral' },
      },
    });
    render(<VaultSlugSection />);
    expect(await screen.findByText(/MnemoMind · MnemoMineral → shared-vault\.db/)).toBeTruthy();
    expect(screen.getByText(/MnemoMind · MnemoMineral: memory already mixed/)).toBeTruthy();
    expect(screen.getByText(/Cannot read \/v: EPERM/)).toBeTruthy();
    expect(screen.queryByText(/no rename can separate it/)).toBeNull();
    expect(screen.queryByText(/app-mnemosyne-plugins/)).toBeNull();
  });

  it('stages a safe plan and re-reads it afterwards', async () => {
    resolves({ entries: [entry()], renameCount: 1 });
    slug().stage.mockResolvedValue({ success: true, data: { staged: 1, restartRequired: true } });
    render(<VaultSlugSection />);

    const button = await screen.findByRole('button');
    await userEvent.click(button);

    await waitFor(() => expect(slug().stage).toHaveBeenCalledTimes(1));
    // The plan on screen is stale the moment it is staged: once on mount, once
    // after. Leaving the old one up would keep offering a button that is spent.
    await waitFor(() => expect(slug().plan).toHaveBeenCalledTimes(2));
  });

  it('says a staging failure instead of leaving the button looking dead', async () => {
    resolves({ entries: [entry()], renameCount: 1 });
    slug().stage.mockResolvedValue({ success: false, error: 'PLAN_NOT_SAFE' });
    render(<VaultSlugSection />);

    await userEvent.click(await screen.findByRole('button'));
    expect(await screen.findByText(/PLAN_NOT_SAFE/)).toBeTruthy();
  });

  it('prints no size for a database it could not measure', async () => {
    resolves({ entries: [entry({ legacyBytes: null })], renameCount: 1 });
    render(<VaultSlugSection />);

    await screen.findByText('Notes');
    // 🎭 A size nobody read is not an empty database. It prints nothing, never
    // "0.0 MB".
    expect(screen.queryByText(/MB/)).toBeNull();
  });

  it('prints the size when it was measured', async () => {
    resolves({ entries: [entry({ legacyBytes: 2 * 1024 * 1024 })], renameCount: 1 });
    render(<VaultSlugSection />);

    expect(await screen.findByText(/2\.0 MB/)).toBeTruthy();
  });

  it('offers no button when every vault already has a stable name', async () => {
    resolves({ entries: [entry({ noop: true })], renameCount: 0 });
    render(<VaultSlugSection />);

    expect(await screen.findByText(/Nothing to rename|Rien à renommer/i)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers no button once a rename is already staged', async () => {
    resolves({ entries: [entry()], renameCount: 1 }, true);
    render(<VaultSlugSection />);

    await screen.findByText(/next time the app starts|prochain démarrage/i);
    expect(screen.queryByRole('button')).toBeNull();
  });

  describe('what a shared database holds (doc 67 §6)', () => {
    const shared = {
      safe: false,
      collisions: [{
        dbFileName: 'shared-vault.db',
        truncated: true,
        vaults: [
          { id: 'w-mind', displayName: 'app-mnemosyne-plugins-mnemo-mind', absolutePath: 'c:/a' },
          { id: 'w-min', displayName: 'app-mnemosyne-plugins-mnemo-mineral', absolutePath: 'c:/b' },
        ],
      }],
      blockers: ['…'],
    };
    const withCensus = (census: VaultSlugCollisionCensus): void => {
      slug().plan.mockResolvedValue({
        success: true,
        data: {
          plan: plan(shared), report: 'dry run text', staged: false,
          labels: { 'w-mind': 'MnemoMind', 'w-min': 'MnemoMineral' },
          census: { 'shared-vault.db': census },
        },
      });
    };

    it('counts the entries by the vault each one names, and keeps an unknown name apart', async () => {
      withCensus({
        state: 'rows',
        byVault: [{ id: 'w-mind', n: 3 }, { id: 'w-min', n: 1 }],
        unattributed: [{ label: 'DEV', n: 2 }, { label: '', n: 1 }],
        otherRows: 4,
      });
      render(<VaultSlugSection />);

      expect(await screen.findByText('MnemoMind: 3')).toBeTruthy();
      expect(screen.getByText('MnemoMineral: 1')).toBeTruthy();
      expect(screen.getByText(/Naming no vault listed here \(DEV\): 2/)).toBeTruthy();
      expect(screen.getByText(/Naming no vault listed here \(no vault name\): 1/)).toBeTruthy();
      expect(screen.getByText(/not attributed: 4/)).toBeTruthy();
      expect(screen.getByText(/Nothing is moved/)).toBeTruthy();
      // Rows were written: the refusal still says the memory is mixed.
      expect(screen.getByText(/memory already mixed/)).toBeTruthy();
    });

    it('does not call an empty shared database mixed memory, and says the next boot splits it', async () => {
      withCensus({ state: 'empty' });
      render(<VaultSlugSection />);

      expect(await screen.findByText(/still empty/)).toBeTruthy();
      expect(screen.getByText(/Each vault gets its own database the next time the app starts/)).toBeTruthy();
      expect(screen.queryByText(/memory already mixed/)).toBeNull();
    });

    it('says a database written to then emptied, never rows of zero', async () => {
      withCensus({ state: 'emptied' });
      render(<VaultSlugSection />);

      expect(await screen.findByText(/Written to, then emptied/)).toBeTruthy();
      expect(screen.queryByText(/MnemoMind: 0/)).toBeNull();
    });

    it('says a database it could not read, never a count of zero', async () => {
      withCensus({ state: 'unreadable', error: 'ENCRYPTED, no key' });
      render(<VaultSlugSection />);

      expect(await screen.findByText(/Could not be read: ENCRYPTED, no key/)).toBeTruthy();
      expect(screen.queryByText(/: 0$/)).toBeNull();
    });
  });

  // doc 67 §6: after a separation the old shared file stays on disk, so a vault
  // on its own database has both a legacy file and a target file.
  it('does not call a vault already on its own database a move onto an existing file', async () => {
    resolves({
      safe: false,
      blockers: ['Cannot read /v: EPERM'],
      otherBlockers: ['Cannot read /v: EPERM'],
      entries: [entry({ kept: true, legacyExists: true, targetExists: true, onSlug: true })],
    });
    render(<VaultSlugSection />);

    await screen.findByText(/Cannot read \/v: EPERM/);
    expect(screen.queryByText(/would move onto|existe déjà/)).toBeNull();
  });

  it('leaves a vault whose database is not on disk out of the rename list', async () => {
    resolves({ entries: [entry({ legacyExists: false })], renameCount: 0 });
    render(<VaultSlugSection />);

    await screen.findByText(/Nothing to rename|Rien à renommer/i);
    expect(screen.queryByText('Notes')).toBeNull();
  });
});
