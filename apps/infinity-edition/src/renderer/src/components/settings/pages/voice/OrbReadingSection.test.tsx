// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « Ce que l'orbe lit » (doc 182 §11.8): the manual's mode and the vaults,
 * written where the spoken request reads them; three states for the list.
 * The vaults are the Vault Pad's tiles in pick mode: role="checkbox" each.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OrbReadingSection } from './OrbReadingSection';
import { readOrbManualMode, readOrbVaults, writeOrbVaults } from '../../../shell/voice/orbPrefs';

const t = (key: string, vars?: Record<string, string | number>) => `${key}${vars ? ` ${JSON.stringify(vars)}` : ''}`;
const scan = () => window.mnemo.vault.scanTree as unknown as ReturnType<typeof vi.fn>;
const node = (id: string, displayName: string, extra: Record<string, unknown> = {}, children: unknown[] = []) => ({
  manifest: { id, displayName, type: 'CUSTOM', absolutePath: `C:/v/${id}`, permissions: { protection: 'NORMAL' }, docWatchTargets: [], ...extra },
  children,
});
const tree = () => ({ success: true, nodes: [
  node('v-notes', 'Notes', {}, [node('v-cours', 'Cours')]),
  node('v-app', 'app-mnemosyne-plugins-muse', { appSandbox: { appId: '@mnemosyne-plugins/muse' } }),
  node('v-pack', 'MnemoLaw', { knowledgePack: { appId: '@mnemosyne-plugins/mnemo-law', pack: 'law' } }),
] });
const tile = (name: string) => screen.getByRole('checkbox', { name });

beforeEach(() => {
  localStorage.clear();
  scan().mockReset();
});

describe('OrbReadingSection', () => {
  it('shows the person\'s vaults as tiles, not app sandboxes nor Memory Packs, and saves the ticked ones', async () => {
    scan().mockResolvedValue(tree());
    render(<OrbReadingSection t={t} />);
    expect(screen.getByTestId('orb-reading-loading')).toBeTruthy();
    await waitFor(() => expect(tile('Notes')).toBeTruthy());
    expect(screen.queryByRole('checkbox', { name: 'MnemoLaw' })).toBeNull();
    expect(screen.queryByText(/muse/i)).toBeNull();
    expect(screen.getByText('orbReading.vaultsAll')).toBeTruthy();

    fireEvent.click(tile('Notes'));
    expect(readOrbVaults()).toEqual(['v-notes']);
    expect(tile('Notes').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('orbReading.vaultsSome {"count":1}')).toBeTruthy();

    // The reset button returns to « every vault ».
    fireEvent.click(screen.getByTestId('orb-reading-reset'));
    expect(readOrbVaults()).toEqual([]);
    expect(screen.getByText('orbReading.vaultsAll')).toBeTruthy();
  });

  it('ticks with the keyboard', async () => {
    scan().mockResolvedValue(tree());
    render(<OrbReadingSection t={t} />);
    await waitFor(() => expect(tile('Notes')).toBeTruthy());
    fireEvent.keyDown(tile('Notes'), { key: ' ' });
    expect(readOrbVaults()).toEqual(['v-notes']);
  });

  it('unfolds the parent of a ticked sub-vault, so a choice is never hidden', async () => {
    writeOrbVaults(['v-cours']);
    scan().mockResolvedValue(tree());
    render(<OrbReadingSection t={t} />);
    await waitFor(() => expect(tile('Cours').getAttribute('aria-checked')).toBe('true'));
  });

  it('keeps a sub-vault folded when nothing under it is ticked, and finds it by search', async () => {
    scan().mockResolvedValue(tree());
    render(<OrbReadingSection t={t} />);
    await waitFor(() => expect(tile('Notes')).toBeTruthy());
    expect(screen.queryByRole('checkbox', { name: 'Cours' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'cours' } });
    fireEvent.click(tile('Cours'));
    expect(readOrbVaults()).toEqual(['v-cours']);
  });

  it('says the list could not be read', async () => {
    scan().mockResolvedValue({ success: false, nodes: [], error: 'NO_ROOT' });
    render(<OrbReadingSection t={t} />);
    expect(await screen.findByTestId('orb-reading-error')).toBeTruthy();
    expect(screen.getByText('orbReading.loadFailed {"error":"NO_ROOT"}')).toBeTruthy();
  });

  it('switches the manual to « only when asked »', async () => {
    scan().mockResolvedValue({ success: true, nodes: [] });
    render(<OrbReadingSection t={t} />);
    fireEvent.click(screen.getByText('orbReading.manualAsked'));
    expect(readOrbManualMode()).toBe('asked');
  });
});
