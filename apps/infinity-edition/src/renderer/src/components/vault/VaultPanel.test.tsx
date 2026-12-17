// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultPanel.test.tsx — one panel, both hosts, and the actions that used to exist
 * on only one of them.
 *
 * The defect this pins is not a crash, it is a shape: the Pad and Settings each
 * carried their own vault panel with ~60% of the features, and never the same
 * 60%. Deleting a vault was impossible from the Pad; setting its attention was
 * impossible from Settings; unlocking a sandbox asked for confirmation inline on
 * one side and through a native window.confirm() on the other. Every one of those
 * gaps passed every test that existed, because nothing asserted that the two
 * surfaces offered the same thing.
 *
 * So these tests render the SHARED panel and check the actions are on it, then
 * assert both hosts mount that component rather than reimplementing it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import VaultPanel from './VaultPanel';
import type { PanelVaultManifest } from './vaultPanelTypes';

const humanVault = (over: Partial<PanelVaultManifest> = {}): PanelVaultManifest => ({
  id: 'uuid-notes',
  displayName: 'Notes',
  type: 'CUSTOM',
  color: '#8e8e93',
  absolutePath: 'C:/vaults/notes',
  permissions: { protection: 'NORMAL' },
  docWatchTargets: [],
  ...over,
});

const appVault = (over: Partial<PanelVaultManifest> = {}): PanelVaultManifest => humanVault({
  id: 'uuid-app',
  displayName: 'app-crm',
  appSandbox: { appId: 'crm' },
  ...over,
});

const onRefresh = vi.fn();
const onDeleted = vi.fn();
const onWeightChange = vi.fn();

function renderPanel(vault: PanelVaultManifest, dense = false) {
  return render(
    <VaultPanel
      vault={vault}
      weight={100}
      onRefresh={onRefresh}
      onDeleted={onDeleted}
      onWeightChange={onWeightChange}
      dense={dense}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  // Sections remember their folded state — start every test from the same page.
  localStorage.clear();
});
afterEach(cleanup);

describe('the panel carries every per-vault action, whichever host mounts it', () => {
  it('offers protection levels — the Pad never could', () => {
    renderPanel(humanVault());
    expect(screen.getByText('MAXIMUM')).toBeTruthy();
    expect(screen.getByText('NORMAL')).toBeTruthy();
  });

  it('does NOT offer OPEN — nothing in main reads it', () => {
    // Every gate tests `=== 'MAXIMUM'`, so OPEN and NORMAL were the same vault
    // under two labels: a choice that changed nothing.
    renderPanel(humanVault());
    expect(screen.queryByText('OPEN')).toBeNull();
  });

  it('shows a legacy OPEN manifest as NORMAL instead of dropping the selection', () => {
    renderPanel(humanVault({ permissions: { protection: 'OPEN' } }));
    const normal = screen.getByText('NORMAL').closest('button');
    expect(normal?.style.borderColor, 'the stored level lost its highlight').not.toBe('');
  });

  it('offers deletion, behind the vault NAME typed in full', () => {
    renderPanel(humanVault());
    fireEvent.click(screen.getByTestId('vault-header-delete'));

    const confirm = screen.getAllByText('Delete vault').find(el => el.tagName === 'BUTTON' && el.textContent === 'Delete vault');
    expect(confirm, 'no confirmation dialog').toBeTruthy();

    const input = document.querySelector('input[placeholder="Notes"]') as HTMLInputElement;
    expect(input, 'the type-to-confirm field is missing').toBeTruthy();

    // A wrong word must not arm it.
    fireEvent.change(input, { target: { value: 'nope' } });
    const buttons = [...document.querySelectorAll('button')].filter(b => b.textContent === 'Delete vault');
    const armed = buttons[buttons.length - 1] as HTMLButtonElement;
    expect(armed.disabled, 'the delete armed on a wrong name').toBe(true);

    // The name does — case-insensitively: the name is the intent, not the casing.
    fireEvent.change(input, { target: { value: 'notes' } });
    expect(armed.disabled, 'typing the exact name did not arm the delete').toBe(false);
  });

  it('offers the attention control — Settings never had it', () => {
    renderPanel(humanVault());
    expect(screen.getByText('RAG attention')).toBeTruthy();
    fireEvent.click(screen.getByText('Mute'));
    expect(onWeightChange).toHaveBeenCalledWith('uuid-notes', 0);
  });

  it('the debounced color save is cancelled on unmount — no write after the panel is gone', () => {
    // The native picker streams onChange while dragging, so the write to the
    // manifest is debounced 350ms. If the panel unmounts (the user navigates
    // away, or the slide-over closes) before that timer fires, the pending
    // write must never land: nothing left to call onRefresh() usefully, and a
    // clearTimeout-less version keeps ticking with a closure over a vault the
    // screen no longer shows.
    vi.useFakeTimers();
    try {
      const { unmount } = renderPanel(humanVault());
      const colorInput = document.querySelector('input[type="color"]') as HTMLInputElement;
      expect(colorInput, 'the color picker is missing').toBeTruthy();
      fireEvent.change(colorInput, { target: { value: '#123456' } });
      unmount();
      vi.advanceTimersByTime(1000);
      expect(window.mnemo.vault.updateManifest).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets the vault say what it is for — neither host could edit this', () => {
    renderPanel(humanVault({ description: 'Everything I read about memory' }));
    const field = document.querySelector('input[value="Everything I read about memory"]') as HTMLInputElement;
    expect(field, 'the description is not editable').toBeTruthy();

    fireEvent.change(field, { target: { value: 'Research notes' } });
    fireEvent.blur(field);
    expect(window.mnemo.vault.updateManifest).toHaveBeenCalledWith(
      'C:/vaults/notes', { description: 'Research notes' },
    );
  });

  it('does not write the description back when it did not change', () => {
    // The field commits on blur; blurring after merely tabbing through must not
    // rewrite the manifest and bounce a refresh through every listener.
    renderPanel(humanVault({ description: 'unchanged' }));
    const field = document.querySelector('input[value="unchanged"]') as HTMLInputElement;
    fireEvent.blur(field);
    expect(window.mnemo.vault.updateManifest).not.toHaveBeenCalled();
  });

  it('explains what a source IS, where the action to add one lives', () => {
    // The vocabulary was never defined anywhere in the UI: "chronicle", "spine",
    // "RAG attention" all assumed you already knew.
    renderPanel(humanVault());
    expect(screen.getByText(/stays empty until a folder feeds it/i)).toBeTruthy();
  });

  it('offers the sources section, open by default — it is what a vault is FOR', () => {
    renderPanel(humanVault());
    // Not behind a click: an empty vault stays empty until a folder is attached,
    // and that action used to sit inside a tab called "Detail".
    expect(screen.getByText(/add a folder to watch/i)).toBeTruthy();
  });

  it('a vault with no source shows the empty state ALONE — no rescan row above it', () => {
    // The sources header (folder glyph + the vault's own path + Rescan) reads as
    // a configured source; rendering it above "No source configured" made every
    // freshly created vault contradict itself on screen.
    renderPanel(humanVault());
    expect(screen.getByText(/no source configured/i)).toBeTruthy();
    expect(screen.queryByText(/Rescan/)).toBeNull();
  });

  it('a vault with a source shows the row and the rescan, never the empty state', () => {
    renderPanel(humanVault({ docWatchTargets: [{ path: 'C:/docs', enabled: true }] }));
    expect(screen.getByText('C:/docs')).toBeTruthy();
    expect(screen.getByText(/Rescan/)).toBeTruthy();
    expect(screen.queryByText(/no source configured/i)).toBeNull();
  });
});

describe('the vault page names its type in the app\'s language, as « New vault » does (finding 6)', () => {
  it('a known type reads its label, never the raw manifest value', () => {
    renderPanel(humanVault({ type: 'RESEARCH' }));
    expect(screen.getByTestId('vault-type-chip').textContent).toBe('Research');
  });

  it('a type the app does not know reads as the family its tile sits in, never the raw word', () => {
    // Real manifests carry « library » and a lowercase « social »: the list
    // files both under Custom (vaultGroupKey), so the page says the same.
    renderPanel(humanVault({ type: 'library' }), true);
    expect(screen.getByTestId('vault-type-chip').textContent).toBe('Custom');
  });
});

describe('deleting is in sight, in both hosts (2026-11-14)', () => {
  // Field report: the delete button took far too long to find. It sat at the
  // end of the last section, folded by default, under a 9 px « GOVERNANCE ».
  it('the identity row carries the delete button, which opens the typed-name dialog', () => {
    renderPanel(humanVault());
    fireEvent.click(screen.getByTestId('vault-header-delete'));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(document.querySelector('input[placeholder="Notes"]'), 'the type-to-confirm field is missing').toBeTruthy();
  });

  it('🚨 in the Pad, it opens the dialog while « Protection and deletion » is still folded', () => {
    // The zone lives in a section that unmounts when folded: a dialog owned by
    // the zone alone could never open from the identity row.
    renderPanel(humanVault(), true);
    expect(screen.queryByText('MAXIMUM'), 'the section is open in the Pad: the case is not tested').toBeNull();
    fireEvent.click(screen.getByTestId('vault-header-delete'));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('the zone\'s own button opens the SAME dialog, never a second one', () => {
    renderPanel(humanVault());
    const zoneButton = [...document.querySelectorAll('button')]
      .find(b => b.textContent === 'Delete vault' && b.dataset.testid !== 'vault-header-delete');
    if (!zoneButton) throw new Error('the danger zone has no delete button');
    fireEvent.click(zoneButton);
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
  });

  it('🚨 names the sub-vaults that go with the vault, and the folder erased (audit VLT-05)', () => {
    // vault:delete erases every vault under the parent's folder; the dialog
    // named the parent alone, and « the folder » without saying which one.
    render(
      <VaultPanel
        vault={humanVault()} weight={100} onRefresh={onRefresh} onDeleted={onDeleted} onWeightChange={onWeightChange}
        descendants={[{ id: 'c1', name: 'Inbox' }, { id: 'c2', name: 'Archive' }]}
      />,
    );
    fireEvent.click(screen.getByTestId('vault-header-delete'));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Delete “Notes” and its 2 sub-vaults?');
    expect(screen.getByTestId('delete-descendants').textContent).toBe('Deleted with it: Inbox, Archive');

    expect(screen.queryByTestId('delete-docs-path')).toBeNull();
    fireEvent.click(screen.getByText(/delete the document files/i));
    expect(screen.getByTestId('delete-docs-path').textContent).toContain('C:/vaults/notes');
  });

  it('one sub-vault has its own sentence, not « its 1 sub-vaults »', () => {
    render(
      <VaultPanel
        vault={humanVault()} weight={100} onRefresh={onRefresh} onDeleted={onDeleted} onWeightChange={onWeightChange}
        descendants={[{ id: 'c1', name: 'Inbox' }]}
      />,
    );
    fireEvent.click(screen.getByTestId('vault-header-delete'));
    expect(screen.getByRole('alertdialog').textContent).toContain('Delete “Notes” and its sub-vault?');
  });

  it('in Settings, protection and deletion are a card open without a click', () => {
    renderPanel(humanVault());
    expect(screen.getByRole('region', { name: 'Protection and deletion' })).toBeTruthy();
    expect(screen.getByText('MAXIMUM')).toBeTruthy();
  });

  it('the way back is named in Settings, and an arrow in the Pad', () => {
    const onBack = vi.fn();
    const props = { vault: humanVault(), weight: 100, onRefresh, onDeleted, onWeightChange, onBack };
    const { unmount } = render(<VaultPanel {...props} />);
    fireEvent.click(screen.getByTestId('vault-back'));
    expect(screen.getByTestId('vault-back').textContent).toContain('All vaults');
    expect(onBack).toHaveBeenCalledTimes(1);
    unmount();

    render(<VaultPanel {...props} dense />);
    expect(screen.queryByTestId('vault-back')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});

describe('an app sandbox keeps its own vocabulary', () => {
  it('says it is walled and offers the human unlock', () => {
    renderPanel(appVault());
    expect(screen.getByText(/walled/i)).toBeTruthy();
    expect(screen.getByText('Unlock permanence')).toBeTruthy();
  });

  it('asks twice before unlocking — inline, never a native dialog', () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    renderPanel(appVault());
    fireEvent.click(screen.getByText('Unlock permanence'));
    expect(screen.getByText('Confirm?')).toBeTruthy();
    expect(confirmSpy, 'a native confirm() came back — the two hosts diverge again').not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('can be emptied like any provisional vault, count named first', () => {
    // A sandbox IS provisional, so it gets the same one-gesture empty as a human
    // scratch vault — and the same promise that the count is stated up front.
    render(
      <VaultPanel
        vault={appVault()}
        weight={100}
        spineStats={[{ spine_type: 'NOTE', total: 3, vectorized: 3 }]}
        onRefresh={onRefresh}
        onDeleted={onDeleted}
        onWeightChange={onWeightChange}
      />,
    );
    fireEvent.click(screen.getByText('Empty this vault'));
    expect(screen.getByText(/^3 /), 'the confirm did not name the count').toBeTruthy();
  });

  it('does not offer watched folders — an app writes its own vault', () => {
    renderPanel(appVault());
    expect(screen.queryByText(/add a folder to watch/i)).toBeNull();
  });
});

describe('a demo vault (doc 149 §21) — fiction, walled for good', () => {
  const demoVault = () => humanVault({ demo: { createdAt: '2026-11-25T10:00:00.000Z', createdBy: 'mnemosyne-os-actions' } });

  it('says it is a demo vault, and offers no way to make it permanent', () => {
    renderPanel(demoVault());
    expect(screen.getByText('Demo vault (disposable)')).toBeTruthy();
    expect(screen.queryByText('Make permanent')).toBeNull();
    expect(screen.queryByText('Unlock permanence')).toBeNull();
  });
});

describe('a provisional vault — the human-created half of the same life cycle', () => {
  const provisional = (over: Partial<PanelVaultManifest> = {}) =>
    humanVault({ provisional: { createdAt: '2026-08-13T10:00:00.000Z' }, ...over });

  it('says it is walled, like a sandbox does', () => {
    renderPanel(provisional());
    expect(screen.getByText(/walled/i)).toBeTruthy();
  });

  it('promotes through its OWN channel, not the sandbox unlock', async () => {
    renderPanel(provisional());
    fireEvent.click(screen.getByText('Make permanent'));
    fireEvent.click(screen.getByText('Confirm?'));
    await vi.waitFor(() => {
      expect(window.mnemo.vault.promoteProvisional).toHaveBeenCalledWith('C:/vaults/notes');
    });
    // The two acts carry different proofs ("I tested this app" vs "this scratch
    // work is worth keeping") and must stay separately auditable.
    expect(window.mnemo.vault.unlockSandbox).not.toHaveBeenCalled();
  });

  it('empties in one gesture, naming the count first', async () => {
    render(
      <VaultPanel
        vault={provisional()}
        weight={100}
        spineStats={[{ spine_type: 'NOTE', total: 7, vectorized: 7 }]}
        onRefresh={onRefresh}
        onDeleted={onDeleted}
        onWeightChange={onWeightChange}
      />,
    );
    fireEvent.click(screen.getByText('Empty this vault'));
    expect(screen.getByText(/^7 /), 'the confirm did not name what dies').toBeTruthy();
    fireEvent.click(screen.getByText(/^7 /));
    await vi.waitFor(() => {
      expect(window.mnemo.vault.purgeMemory).toHaveBeenCalledWith('uuid-notes');
    });
  });

  it('warns that watched folders refill it, instead of letting the user find out', () => {
    renderPanel(provisional({
      docWatchTargets: [{ path: 'C:/docs', enabled: true }],
    }));
    expect(screen.getByText(/read again at the next census/i)).toBeTruthy();
  });

  it('a PERMANENT vault has no empty button — that is what provisional buys you', () => {
    renderPanel(humanVault());
    expect(screen.queryByText('Empty this vault')).toBeNull();
    expect(screen.queryByText('Make permanent')).toBeNull();
  });

  it('a promoted vault stops offering both', () => {
    renderPanel(humanVault({ provisional: { createdAt: '2026-08-13', promotedAt: '2026-08-14' } }));
    expect(screen.queryByText('Empty this vault')).toBeNull();
    expect(screen.queryByText('Make permanent')).toBeNull();
  });
});

describe('destruction routes by origin, with one confirmation', () => {
  it('an app sandbox is destroyed through the hardened ownership path', async () => {
    renderPanel(appVault());
    fireEvent.click(screen.getByTestId('vault-header-delete'));
    // The name typed is the name SHOWN (« Crm », from its app id), not the
    // folder name `app-crm` the person never sees (audit VLT-15).
    const input = document.querySelector('input[placeholder="Crm"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Crm' } });
    const buttons = [...document.querySelectorAll('button')].filter(b => b.textContent === 'Delete vault');
    // The LAST one is the confirmation inside the opened dialog. Named failure
    // rather than `!`: if the dialog never rendered, clicking `undefined` throws
    // somewhere unrelated and the test reads as a purge-routing bug.
    const confirm = buttons[buttons.length - 1];
    if (!confirm) throw new Error('the delete confirmation button never rendered');
    fireEvent.click(confirm);
    await vi.waitFor(() => {
      expect(window.mnemo.vault.purgeAppSandbox).toHaveBeenCalledWith('crm');
    });
    // vault:delete would take the folder apart without checking the app owns it.
    expect(window.mnemo.vault.delete).not.toHaveBeenCalled();
  });

  it('🚨 an app sandbox confirmation says how many pictures go to the trash (2026-10-17)', async () => {
    vi.mocked(window.mnemo.vault.appSandboxInfo).mockResolvedValueOnce({ success: true, exists: true, chronicles: 3, images: 67 });
    renderPanel(appVault());
    fireEvent.click(screen.getByTestId('vault-header-delete'));
    await waitFor(() => expect(screen.getByText(/to the trash: 67/)).toBeTruthy());
    expect(window.mnemo.vault.appSandboxInfo).toHaveBeenCalledWith('crm');
  });

  it('🚨 a purge the trash refused says nothing was deleted, not just "failed"', async () => {
    vi.mocked(window.mnemo.vault.purgeAppSandbox).mockResolvedValueOnce({ success: false, error: 'IMAGES_TRASH_FAILED' });
    renderPanel(appVault());
    fireEvent.click(screen.getByTestId('vault-header-delete'));
    // The name typed is the name SHOWN (« Crm », from its app id), not the
    // folder name `app-crm` the person never sees (audit VLT-15).
    const input = document.querySelector('input[placeholder="Crm"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Crm' } });
    const buttons = [...document.querySelectorAll('button')].filter(b => b.textContent === 'Delete vault');
    const confirm = buttons[buttons.length - 1];
    if (!confirm) throw new Error('the delete confirmation button never rendered');
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.getByText(/nothing was deleted/)).toBeTruthy());
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('an app sandbox is not offered the "delete the documents too" option', () => {
    // Its app wrote every chronicle directly — there are no documents behind them.
    renderPanel(appVault());
    fireEvent.click(screen.getByTestId('vault-header-delete'));
    expect(screen.queryByText(/delete the document files/i)).toBeNull();
  });
});

describe('drift — neither host may grow its own panel again', () => {
  const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');

  it('both hosts mount the shared panel', () => {
    expect(read('../widgets/VaultWidget.tsx')).toContain("from '../vault/VaultPanel'");
    expect(read('../settings/pages/vault/VaultDetail.tsx')).toContain("from '../../../vault/VaultPanel'");
  });

  it('the destructive IPCs are called from exactly one component each', () => {
    // Grep-shaped on purpose: what must not come back is a SECOND implementation
    // of these gestures somewhere else in the renderer.
    const danger = read('./VaultDangerZone.tsx');
    const status = read('./VaultStatusCard.tsx');
    // Destroying a vault lives in the danger zone, whichever origin it has.
    expect(danger).toContain('window.mnemo.vault.delete(');
    expect(danger).toContain('window.mnemo.vault.purgeAppSandbox(');
    // The provisional life cycle lives in the status card.
    expect(status).toContain('window.mnemo.vault.unlockSandbox(');
    expect(status).toContain('window.mnemo.vault.promoteProvisional(');
    expect(status).toContain('window.mnemo.vault.purgeMemory(');
  });

  it('no native confirm/alert anywhere in the vault panel', () => {
    // Settings used window.confirm() + alert() for the sandbox unlock while the Pad
    // confirmed inline. Same gesture, two vocabularies, one of them unthemed.
    for (const f of ['./VaultPanel.tsx', './VaultDangerZone.tsx', './VaultStatusCard.tsx', './VaultSourcesSection.tsx']) {
      // Comments stripped first — these files EXPLAIN the native dialogs they
      // replaced, and a drift test that fires on its own rationale is noise.
      const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
      expect(src, `${f} calls a native dialog`).not.toMatch(/\bwindow\.confirm\(|\balert\(/);
    }
  });
});

describe('[LEXICAL-ONLY] the words-only switch (doc 84 §17)', () => {
  const updateManifest = () => window.mnemo.vault.updateManifest as unknown as ReturnType<typeof vi.fn>;
  // Named: a human vault also carries the dream switch (doc 193 §6).
  const lexSwitch = () => screen.getByRole('switch', { name: 'Words only, no vectors' });

  it('a human vault carries the switch, OFF by default, and no chip', () => {
    renderPanel(humanVault());
    const sw = lexSwitch();
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByTestId('vault-lexical-only-chip')).toBeNull();
  });

  it('an app sandbox does not carry it — its app writes the vault, and decides', () => {
    renderPanel(appVault());
    expect(screen.queryByRole('switch', { name: 'Words only, no vectors' })).toBeNull();
  });

  it('flipping it writes ONLY the flag through the manifest channel, then asks the host to re-read', async () => {
    updateManifest().mockResolvedValueOnce({ success: true });
    renderPanel(humanVault());
    fireEvent.click(lexSwitch());
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(updateManifest()).toHaveBeenCalledWith('C:/vaults/notes', { lexicalOnly: true });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a vault already words-only shows the chip, and the switch flips it back OFF', async () => {
    updateManifest().mockResolvedValueOnce({ success: true });
    renderPanel(humanVault({ lexicalOnly: true }));
    expect(screen.getByTestId('vault-lexical-only-chip').textContent).toBe('words only');
    expect(lexSwitch().getAttribute('aria-checked')).toBe('true');
    fireEvent.click(lexSwitch());
    await waitFor(() => expect(updateManifest()).toHaveBeenCalledWith('C:/vaults/notes', { lexicalOnly: false }));
  });

  it('🎭 a refused write is SAID under the switch and the host is NOT told to re-read', async () => {
    updateManifest().mockResolvedValueOnce({ success: false, error: 'No manifest found' });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPanel(humanVault());
    fireEvent.click(lexSwitch());
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(onRefresh).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it('a bridge that never answers frees the switch after its deadline, and SAYS it (rule 9)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      updateManifest().mockReturnValueOnce(new Promise(() => {}));
      renderPanel(humanVault());
      fireEvent.click(lexSwitch());
      await vi.advanceTimersByTimeAsync(15_000);
      await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
      expect(onRefresh).not.toHaveBeenCalled();
      // Free again: a second press reaches the channel.
      updateManifest().mockResolvedValueOnce({ success: true });
      fireEvent.click(lexSwitch());
      await waitFor(() => expect(updateManifest()).toHaveBeenCalledTimes(2));
    } finally {
      err.mockRestore();
      vi.useRealTimers();
    }
  });
});

// Doc 135 §6.6: a Memory Pack is filled by its app. Offering a watched folder or
// the words-only switch would let personal files into public knowledge.
describe('a Memory Pack', () => {
  const packVault = () => humanVault({
    id: 'uuid-pack',
    displayName: 'kp-mnemo-law-co',
    knowledgePack: { appId: 'mnemo-law', pack: 'co' },
  });

  it('🚨 offers no folder to watch, says why, and is named after its app and pack', () => {
    renderPanel(packVault());
    expect(screen.queryByText(/add a folder to watch/i)).toBeNull();
    expect(screen.getByText(/this vault is a memory pack/i)).toBeTruthy();
    expect(screen.queryByText('kp-mnemo-law-co')).toBeNull();
    expect(screen.getAllByText(/Mnemo Law · CO/).length).toBeGreaterThan(0);
  });
});

describe('[DREAM-OPT-OUT] the dream switch (doc 193 §6)', () => {
  const updateManifest = () => window.mnemo.vault.updateManifest as unknown as ReturnType<typeof vi.fn>;
  const dreamSwitch = () => screen.queryByRole('switch', { name: 'Feeds the dream' });

  it('a human vault feeds the dream by default: the switch is ON', () => {
    renderPanel(humanVault());
    expect(dreamSwitch()!.getAttribute('aria-checked')).toBe('true');
  });

  it('switching it off writes ONLY dreamExcluded: true, then asks the host to re-read', async () => {
    updateManifest().mockResolvedValueOnce({ success: true });
    renderPanel(humanVault());
    fireEvent.click(dreamSwitch()!);
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(updateManifest()).toHaveBeenCalledWith('C:/vaults/notes', { dreamExcluded: true });
  });

  it('a vault already out of the dream shows OFF and switches back in', async () => {
    updateManifest().mockResolvedValueOnce({ success: true });
    renderPanel(humanVault({ dreamExcluded: true }));
    expect(dreamSwitch()!.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(dreamSwitch()!);
    await waitFor(() => expect(updateManifest()).toHaveBeenCalledWith('C:/vaults/notes', { dreamExcluded: false }));
  });

  it('an UNLOCKED app sandbox carries it (the Founders Console case), a walled one does not', () => {
    const { unmount } = renderPanel(appVault({ appSandbox: { appId: 'founders', permanenceUnlockedAt: '2026-07-17T00:00:00Z' } }));
    expect(dreamSwitch()).not.toBeNull();
    unmount();
    renderPanel(appVault());
    expect(dreamSwitch()).toBeNull();
  });

  it('a MAXIMUM or map-hidden vault does not carry it: it is already out of the dream', () => {
    const { unmount } = renderPanel(humanVault({ permissions: { protection: 'MAXIMUM' } }));
    expect(dreamSwitch()).toBeNull();
    unmount();
    renderPanel(humanVault({ permissions: { protection: 'NORMAL', visibleInNeuralMap: false } }));
    expect(dreamSwitch()).toBeNull();
  });

  it('🎭 a refused write is SAID and the host is NOT told to re-read', async () => {
    updateManifest().mockResolvedValueOnce({ success: false, error: 'No manifest found' });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPanel(humanVault());
    fireEvent.click(dreamSwitch()!);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('The setting could not be saved, see the logs.'));
    expect(onRefresh).not.toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('a Memory Pack — the index switch', () => {
  // Its app writes it and declares its indexing at birth (M178).
  it('offers no « words only » switch', () => {
    renderPanel(humanVault({
      id: 'uuid-pack', displayName: 'kp-mnemo-law-co',
      knowledgePack: { appId: 'mnemo-law', pack: 'co' },
    }));
    expect(screen.queryByText(/words only, no vectors/i)).toBeNull();
  });

  it('a personal vault still offers it — the assertion above is not vacuous', () => {
    renderPanel(humanVault());
    expect(screen.getByText(/words only, no vectors/i)).toBeTruthy();
  });
});
