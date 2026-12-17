// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CartridgeSection.test.tsx — the seam, not the pieces.
 *
 * The format and the writer have their own suites in `main/carrier`, and they
 * were green before this panel existed. What nothing exercised is the WIRING:
 * that the plan reaches the screen, that a vault left behind is named there,
 * and above all that the plaintext warning is on screen BEFORE anyone can pick
 * a drive. A memory written in the clear to a stick, under a panel that never
 * said so, is the failure this file exists to catch.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import CartridgeSection from './CartridgeSection';
import { consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';

const plan = vi.mocked(window.mnemo.cartridge.plan);
const doExport = vi.mocked(window.mnemo.cartridge.export);
const inspect = vi.mocked(window.mnemo.cartridge.inspect);
const selectFolder = vi.mocked(window.mnemo.dialog.selectFolder);

const ONE_VAULT = {
  vaults: [{ slug: 'notes', displayName: 'Notes', bytes: 2048 }],
  skipped: [],
  configFiles: 2,
  totalBytes: 4096,
  encrypted: false,
  // Nothing measured as cleartext: with `encrypted: false` that is the
  // "encryption is not armed at all" shape, which is what most of these
  // fixtures mean. The MIXED shape is exercised on its own below.
  plaintextVaults: [] as string[],
};

afterEach(() => { cleanup(); vi.clearAllMocks(); consumeSettingsDeepLink(); });

describe('before anything is written to a drive', () => {
  it('says the memory travels in the clear when encryption is not armed', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getByText(/travels in the clear/i)).toBeInTheDocument());
    expect(screen.queryByText(/recovery phrase/i)).not.toBeInTheDocument();
  });

  it('points at the recovery phrase instead when the vaults ARE encrypted', async () => {
    plan.mockResolvedValue({ success: true, data: { ...ONE_VAULT, encrypted: true } } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getByText(/recovery phrase/i)).toBeInTheDocument());
    expect(screen.queryByText(/travels in the clear/i)).not.toBeInTheDocument();
  });

  it('a HALF-migrated install gets its own sentence, naming the vaults still in the clear', async () => {
    // Arming encryption writes the key before the sweep rewrites anything, and
    // the sweep can come back MIGRATION_INCOMPLETE with the key in place. The
    // panel used to print the green "your vaults are encrypted, so the
    // databases on the drive are too" over exactly this.
    plan.mockResolvedValue({
      success: true,
      data: {
        ...ONE_VAULT,
        vaults: [
          { slug: 'notes', displayName: 'Notes', bytes: 2048 },
          { slug: 'work', displayName: 'Work', bytes: 2048 },
        ],
        encrypted: false,
        plaintextVaults: ['Work'],
      },
    } as never);
    render(<CartridgeSection />);

    // The banner NAMES the vault: "2 of your vaults are in the clear" is not
    // something anyone can act on. `Work` also appears in the vault list below,
    // so the assertion is on the banner's own text.
    await waitFor(() => expect(screen.getByText(/still in the clear/i)).toBeInTheDocument());
    expect(screen.getByText(/still in the clear/i).textContent).toMatch(/Work$/);
    // Neither of the two absolute claims may appear over a mixed install.
    expect(screen.queryByText(/so the databases on the drive are too/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/travels in the clear/i)).not.toBeInTheDocument();
  });

  it('names every vault that stays behind, with its reason and the door to fix it', async () => {
    plan.mockResolvedValue({
      success: true,
      data: { ...ONE_VAULT, skipped: [{ displayName: 'Legacy', reason: 'NO_SLUG' }] },
    } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getByText(/Legacy/)).toBeInTheDocument());
    // 2026-11-14, cartridge-prose-pointers-no-links: what it takes, in plain words,
    // and a button to where it is done instead of « Vaults › Maintenance › … ».
    expect(screen.getByText(/must be renamed first/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Rename these vaults/ }));
    expect(consumeSettingsDeepLink()).toEqual({ page: 'vaults', tab: 'maintenance' });
  });

  it('puts a door to vault encryption under the plaintext warning', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    render(<CartridgeSection />);

    fireEvent.click(await screen.findByRole('button', { name: /Enable encryption/ }));
    expect(consumeSettingsDeepLink()).toEqual({ page: 'backup', tab: 'security' });
  });

  it('says what does NOT travel, on the same screen as the button', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getByText(/Stay here/i)).toBeInTheDocument());
  });
});

describe('the plan itself', () => {
  it('reports that it could not be read rather than showing an empty drive', async () => {
    plan.mockResolvedValue({ success: false, error: 'boom' } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getByText(/Could not read what would travel/i)).toBeInTheDocument());
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('offers no export at all when no vault can travel', async () => {
    plan.mockResolvedValue({ success: true, data: { ...ONE_VAULT, vaults: [], totalBytes: 0 } } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getByText(/No vault can travel yet/i)).toBeInTheDocument());
    const write = screen.getByRole('button', { name: /Choose a drive and write/i });
    expect(write).toBeDisabled();
  });
});

describe('writing', () => {
  it('sends the vaults the human left ticked, and nothing else', async () => {
    plan.mockResolvedValue({
      success: true,
      data: {
        ...ONE_VAULT,
        vaults: [
          { slug: 'notes', displayName: 'Notes', bytes: 2048 },
          { slug: 'code', displayName: 'Code', bytes: 4096 },
        ],
      },
    } as never);
    selectFolder.mockResolvedValue('E:\\' as never);
    doExport.mockResolvedValue({ success: true, data: { vaults: 1 } } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
    fireEvent.click(screen.getByRole('checkbox', { name: /Code/ })); // untick "Code"
    fireEvent.click(screen.getByRole('button', { name: /Choose a drive and write/i }));

    await waitFor(() => expect(doExport).toHaveBeenCalledWith('E:\\', ['notes']));
  });

  it('writes nothing and says nothing when the folder picker is cancelled', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    selectFolder.mockResolvedValue(null as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getByRole('checkbox')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Choose a drive and write/i }));

    await waitFor(() => expect(selectFolder).toHaveBeenCalled());
    expect(doExport).not.toHaveBeenCalled();
    expect(screen.queryByText(/could not be written/i)).not.toBeInTheDocument();
  });
});

describe('reading one back', () => {
  it('shows the refusal in its own words, and offers no import', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    selectFolder.mockResolvedValue('E:\\' as never);
    inspect.mockResolvedValue({
      success: true,
      data: {
        root: 'E:\\Mnemosyne', verdict: { ok: false, reason: 'FORMAT_NEWER', format: 2 },
        unclean: null, signature: null, signatureChecked: false,
        createdAt: null, appVersion: null, hostId: null, secrets: null, vaults: [],
      },
    } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getByRole('button', { name: /Choose a cartridge/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Choose a cartridge/i }));

    await waitFor(() => expect(screen.getByText(/NEWER version/i)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Import/i })).not.toBeInTheDocument();
  });

  it('warns that a vault of the same name is REPLACED before offering the button', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    selectFolder.mockResolvedValue('E:\\' as never);
    inspect.mockResolvedValue({
      success: true,
      data: {
        root: 'E:\\Mnemosyne', verdict: { ok: true, signer: null },
        unclean: null, signature: null, signatureChecked: false,
        createdAt: '2026-09-06T10:00:00.000Z', appVersion: '1.4.5', hostId: 'host-a', secrets: 'none',
        vaults: [{ slug: 'notes', displayName: 'Notes', bytes: 2048 }],
      },
    } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getByRole('button', { name: /Choose a cartridge/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Choose a cartridge/i }));

    await waitFor(() => expect(screen.getByText(/will be REPLACED/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /^Import$/i })).toBeInTheDocument();
  });

  it('says a signature was recorded, never that it was verified', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    selectFolder.mockResolvedValue('E:\\' as never);
    inspect.mockResolvedValue({
      success: true,
      data: {
        root: 'E:\\Mnemosyne', verdict: { ok: true, signer: null },
        unclean: null, signature: { wallet: '0x1234567890abcdef' }, signatureChecked: false,
        createdAt: null, appVersion: null, hostId: null, secrets: 'none',
        vaults: [{ slug: 'notes', displayName: 'Notes', bytes: 2048 }],
      },
    } as never);
    render(<CartridgeSection />);

    fireEvent.click(await screen.findByRole('button', { name: /Choose a cartridge/i }));

    await waitFor(() => expect(screen.getByText(/does not verify it/i)).toBeInTheDocument());
    expect(screen.queryByText(/Signature verified/i)).not.toBeInTheDocument();
  });

  it('surfaces a cartridge that was pulled out mid-write', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    selectFolder.mockResolvedValue('E:\\' as never);
    inspect.mockResolvedValue({
      success: true,
      data: {
        root: 'E:\\Mnemosyne', verdict: { ok: true, signer: null },
        unclean: { host: 'laptop-b', at: '2026-09-05T22:00:00.000Z' },
        signature: null, signatureChecked: false,
        createdAt: null, appVersion: null, hostId: null, secrets: 'none',
        vaults: [{ slug: 'notes', displayName: 'Notes', bytes: 2048 }],
      },
    } as never);
    render(<CartridgeSection />);

    fireEvent.click(await screen.findByRole('button', { name: /Choose a cartridge/i }));

    await waitFor(() => expect(screen.getByText(/laptop-b/)).toBeInTheDocument());
  });
});

describe('what the import turned away', () => {
  /**
   * The guard that refuses a sealed envelope off a cartridge landed in
   * c38b8c843, and its refusals stopped in the main process: `refusedConfig`
   * was returned by `importCartridge`, dropped by the IPC handler, and read by
   * nobody. So the guard worked and the screen still said "1 vault(s) staged"
   * and nothing else — which is the exact failure it was written to end: a
   * hostile drive and an ordinary one producing the same screen.
   */
  const doImport = vi.mocked(window.mnemo.cartridge.import);

  const arrange = (refusedConfig: unknown[]) => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    selectFolder.mockResolvedValue('E:\\' as never);
    inspect.mockResolvedValue({
      success: true,
      data: {
        root: 'E:\\Mnemosyne', verdict: { ok: true, signer: null },
        unclean: null, signature: null, signatureChecked: false,
        createdAt: null, appVersion: null, hostId: null, secrets: 'none',
        vaults: [{ slug: 'notes', displayName: 'Notes', bytes: 2048 }],
      },
    } as never);
    doImport.mockResolvedValue({
      success: true, data: { stagedVaults: 1, configFiles: 0, refusedConfig },
    } as never);
  };

  const runImport = async () => {
    render(<CartridgeSection />);
    fireEvent.click(await screen.findByRole('button', { name: /Choose a cartridge/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^Import$/i }));
    return await screen.findByTestId('cartridge-note');
  };

  it('says a sealed key file was turned away, and that your own keys are untouched', async () => {
    arrange([{ file: 'config/vault.key.enc', why: 'secret' }]);
    const note = await runImport();
    await waitFor(() => expect(note.textContent).toMatch(/sealed key file/i));
    expect(note.dataset.kind).toBe('warn');
    expect(note.textContent).toMatch(/keys on this machine stay intact/i);
    // The import DID work, and that half is still said.
    expect(note.textContent).toMatch(/1 vault/i);
  });

  it('a path escaping the settings folder gets its OWN sentence', async () => {
    arrange([{ file: 'config/escape.json', why: 'not-a-plain-name' }]);
    const note = await runImport();
    await waitFor(() => expect(note.textContent).toMatch(/outside the settings folder/i));
    expect(note.textContent).not.toMatch(/sealed key file/i);
  });

  it('the passphrase record left alone is its own, reassuring sentence', async () => {
    arrange([{ file: 'config/carrier-kdf.json', why: 'would-strand-secrets' }]);
    const note = await runImport();
    await waitFor(() => expect(note.textContent).toMatch(/passphrase record/i));
    expect(note.textContent).not.toMatch(/sealed key file/i);
  });

  it('says each reason ONCE, however many files carried it', async () => {
    arrange([
      { file: 'config/keys.enc', why: 'secret' },
      { file: 'config/vault.key.enc', why: 'secret' },
      { file: 'config/google.enc', why: 'secret' },
    ]);
    const note = await runImport();
    await waitFor(() => expect(note.textContent).toMatch(/sealed key file/i));
    expect(note.textContent!.match(/sealed key file/gi)).toHaveLength(1);
  });

  it('a clean import stays green and invents no refusal', async () => {
    arrange([]);
    const note = await runImport();
    await waitFor(() => expect(note.textContent).toMatch(/1 vault/i));
    expect(note.dataset.kind).toBe('ok');
    expect(note.textContent).not.toMatch(/sealed|outside the settings|passphrase record/i);
  });

  it('offers to restart now: the staged vaults wait for the next start (2026-11-14)', async () => {
    arrange([]);
    await runImport();
    fireEvent.click(await screen.findByRole('button', { name: /Restart now/ }));
    await waitFor(() => expect(window.mnemo.system.restart).toHaveBeenCalledTimes(1));
  });

  it('« Restart now » waits while a write to a drive is going: the exit would cut the copy half way', async () => {
    arrange([]);
    await runImport();
    expect(screen.getByRole('button', { name: /Restart now/ })).toBeEnabled();
    // Several GB to the same drive: here it never answers.
    doExport.mockReturnValueOnce(new Promise(() => {}) as never);
    fireEvent.click(screen.getByRole('button', { name: /Choose a drive and write/i }));

    await waitFor(() => expect(screen.getByRole('button', { name: /Restart now/ })).toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: /Restart now/ }));
    expect(window.mnemo.system.restart).not.toHaveBeenCalled();
  });
});

describe('the banner reads whether encryption is armed (2026-11-14, second pass)', () => {
  const encryption = vi.mocked(window.mnemo.vaultEncryption.status);
  const ARMED = {
    success: true,
    data: { armed: true, envelope: 'os-keystore', createdAt: null, osKeystoreAvailable: true, activationPending: false, portableEnvelopeAvailable: true, portableArmingPossible: true },
  };

  it('armed, every travelling vault still in the clear: a restart finishes it, and no « Enable encryption »', async () => {
    // One vault, still in the clear after a MIGRATION_INCOMPLETE: the files alone read « not encrypted ».
    encryption.mockResolvedValueOnce(ARMED as never);
    plan.mockResolvedValue({ success: true, data: { ...ONE_VAULT, plaintextVaults: ['Notes'] } } as never);
    render(<CartridgeSection />);

    expect((await screen.findByTestId('cartridge-encryption')).textContent).toMatch(/A restart of the app encrypts them: Notes$/);
    expect(screen.queryByText(/travels in the clear/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enable encryption/ })).not.toBeInTheDocument();
  });

  it('armed, no vault able to travel: says the vaults are encrypted, and offers no « Enable encryption »', async () => {
    encryption.mockResolvedValueOnce(ARMED as never);
    plan.mockResolvedValue({
      success: true,
      data: { ...ONE_VAULT, vaults: [], skipped: [{ displayName: 'Legacy', reason: 'NO_SLUG' }], totalBytes: 0 },
    } as never);
    render(<CartridgeSection />);

    expect((await screen.findByTestId('cartridge-encryption')).textContent).toMatch(/encrypted at rest/);
    expect(screen.queryByRole('button', { name: /Enable encryption/ })).not.toBeInTheDocument();
    // The renaming door stays: that is what keeps the vault home.
    expect(screen.getByRole('button', { name: /Rename these vaults/ })).toBeInTheDocument();
  });

  it('the plaintext warning names no path: the button under it is the way there', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    render(<CartridgeSection />);

    const banner = await screen.findByTestId('cartridge-encryption');
    expect(banner.textContent).toMatch(/travels in the clear/);
    expect(banner.textContent).not.toMatch(/›/);
    expect(screen.getByRole('button', { name: /Enable encryption/ })).toBeInTheDocument();
  });

  it('no vault able to travel names no path either: each one says why, the rename button does it', async () => {
    plan.mockResolvedValue({ success: true, data: { ...ONE_VAULT, vaults: [], totalBytes: 0 } } as never);
    render(<CartridgeSection />);

    expect((await screen.findByText(/No vault can travel yet/)).textContent).not.toMatch(/›/);
  });
});

describe('where it went, and what it weighs (2026-11-14, cartridge-feedback-far-and-no-restart)', () => {
  it('says where the cartridge was written, in the card that wrote it', async () => {
    plan.mockResolvedValue({ success: true, data: ONE_VAULT } as never);
    selectFolder.mockResolvedValue('E:\\' as never);
    doExport.mockResolvedValue({ success: true, data: { vaults: 1, manifestPath: 'E:\\Mnemosyne\\manifest.json' } } as never);
    render(<CartridgeSection />);

    fireEvent.click(await screen.findByRole('button', { name: /Choose a drive and write/i }));
    const note = await screen.findByTestId('cartridge-note');
    expect(note.textContent).toMatch(/Written to E:\\Mnemosyne: 1 vault/);
    // In the « Write to a drive » card, not under the import card.
    expect(screen.getByText('Write to a drive').parentElement!.contains(note)).toBe(true);
  });

  it('sizes what is ticked, not the whole install', async () => {
    plan.mockResolvedValue({
      success: true,
      data: {
        ...ONE_VAULT,
        vaults: [
          { slug: 'notes', displayName: 'Notes', bytes: 2048 },
          { slug: 'code', displayName: 'Code', bytes: 1_048_576 },
        ],
        // Both vaults plus 4 KB of settings files.
        totalBytes: 2048 + 1_048_576 + 4096,
      },
    } as never);
    render(<CartridgeSection />);

    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
    expect(screen.getByTestId('cartridge-size').textContent).toMatch(/1\.0 MB/);
    fireEvent.click(screen.getByRole('checkbox', { name: /Code/ }));
    // Notes (2 KB) and the settings (4 KB) still travel.
    expect(screen.getByTestId('cartridge-size').textContent).toMatch(/6\.0 KB/);
  });
});
