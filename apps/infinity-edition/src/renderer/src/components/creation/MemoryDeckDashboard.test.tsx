// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MemoryDeckDashboard.test.tsx — the memory deck's dashboard (doc 270 §13.9):
 * the summary level asks for a local model and says how many summaries it
 * will write, an extra shows only when its cartridge is installed, and the
 * settings are kept for the next deck.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeckSettings } from '../../../../shared/creation/creationDeckSettings';
import MemoryDeckDashboard from './MemoryDeckDashboard';
import { DEFAULT_DECK_SETTINGS, dashboardBlocks, readSavedSettings, saveSettings, SAVED_KEY } from './memoryDeckDashboardModel';

type Fn = ReturnType<typeof vi.fn>;
const models = () => (window.mnemo.model as unknown as { getInstalled: Fn }).getInstalled;
const plugins = () => (window.mnemo.plugins as unknown as { getInstalled: Fn }).getInstalled;
const year = { from: '2026-01-01', to: '2026-12-31' };

function Harness({ start = DEFAULT_DECK_SETTINGS, vaults = 2, seen }: { start?: DeckSettings; vaults?: number; seen?: (s: DeckSettings) => void }) {
  const [value, setValue] = useState(start);
  return <MemoryDeckDashboard value={value} onChange={(s) => { seen?.(s); setValue(s); }} disabled={false} vaults={vaults} period={year} />;
}

beforeEach(() => {
  models().mockResolvedValue([{ id: 'qwen35-4b-q4', label: 'Qwen3.5-4B', task: 'chat' }, { id: 'embed', label: 'E', task: 'embedding' }]);
  plugins().mockResolvedValue({ success: true, plugins: [] });
  localStorage.removeItem(SAVED_KEY);
});

describe('MemoryDeckDashboard', () => {
  it('asks the summary for a local chat model and counts the summaries', async () => {
    let last: DeckSettings | null = null;
    render(<Harness seen={(s) => { last = s; }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Written summary' }));
    const select = await screen.findByRole('combobox', { name: 'Local model' });
    expect(select.querySelectorAll('option')).toHaveLength(1);
    await waitFor(() => expect(last?.summaryModel).toBe('qwen35-4b-q4'));
    fireEvent.click(screen.getByRole('button', { name: 'By quarter' }));
    expect(screen.getByText('8 summaries to write, one after the other')).toBeTruthy();
    expect(dashboardBlocks(last!, 2, year, 'fr')).toBe(false);
  });

  it('says when no local model is installed', async () => {
    models().mockResolvedValue([]);
    render(<Harness start={{ ...DEFAULT_DECK_SETTINGS, level: 'summary' }} />);
    expect(await screen.findByText(/No local model installed/)).toBeTruthy();
    expect(dashboardBlocks({ ...DEFAULT_DECK_SETTINGS, level: 'summary' }, 2, year, 'fr')).toBe(true);
  });

  it('blocks past the most summaries', () => {
    const quarterly: DeckSettings = { ...DEFAULT_DECK_SETTINGS, level: 'summary', split: 'quarter', summaryModel: 'm' };
    expect(dashboardBlocks(quarterly, 4, year, 'fr')).toBe(false);
    expect(dashboardBlocks(quarterly, 5, year, 'fr')).toBe(true);
  });

  it('drops an extra kept from an earlier deck once its cartridge is gone', async () => {
    let last: DeckSettings | null = null;
    render(<Harness start={{ ...DEFAULT_DECK_SETTINGS, modules: ['mascots'], mascot: 'mochi' }} seen={(x) => { last = x; }} />);
    await waitFor(() => expect(last).toMatchObject({ modules: [], mascot: null }));
  });

  it('offers the Mascot Studio characters once the extra is on, Nemo first', async () => {
    plugins().mockResolvedValue({ success: true, plugins: [{ id: '@mnemosyne-plugins/mascot-studio' }] });
    let last: DeckSettings | null = null;
    render(<Harness seen={(x) => { last = x; }} />);
    fireEvent.click(await screen.findByText('Mascot Studio characters'));
    expect(last).toMatchObject({ modules: ['mascots'], mascot: 'mnemo' });
    const pick = await screen.findByRole('combobox', { name: 'Character' }, { timeout: 5000 });
    expect(pick.querySelectorAll('option').length).toBeGreaterThan(1);
    fireEvent.change(pick, { target: { value: 'mochi' } });
    expect(last).toMatchObject({ mascot: 'mochi' });
    fireEvent.click(screen.getByText('Mascot Studio characters'));
    expect(last).toMatchObject({ modules: [], mascot: null });
  });

  it('offers the Pixel FX effects once Pixel FX is installed, beside the characters', async () => {
    plugins().mockResolvedValue({ success: true, plugins: [{ id: '@mnemosyne-plugins/mnemo-pixel-fx' }] });
    let last: DeckSettings | null = null;
    render(<Harness seen={(x) => { last = x; }} />);
    fireEvent.click(await screen.findByText('Pixel FX effects when a slide appears'));
    expect(last).toMatchObject({ modules: ['pixelfx'], mascot: null });
    expect(screen.queryByText('Mascot Studio characters')).toBeNull();
    fireEvent.click(screen.getByText('Pixel FX effects when a slide appears'));
    expect(last).toMatchObject({ modules: [] });
  });

  it('shows an extra only when its cartridge is installed', async () => {
    const { unmount } = render(<Harness />);
    await waitFor(() => expect(plugins()).toHaveBeenCalled());
    expect(screen.queryByText('Mascot Studio characters')).toBeNull();
    unmount();
    plugins().mockResolvedValue({ success: true, plugins: [{ id: '@mnemosyne-plugins/mascot-studio' }] });
    render(<Harness />);
    expect(await screen.findByText('Mascot Studio characters')).toBeTruthy();
    expect(screen.queryByText('Pixel FX effects')).toBeNull();
  });
});

describe('saved settings', () => {
  it('keeps the settings, and reads an unknown value as its default', () => {
    saveSettings({ ...DEFAULT_DECK_SETTINGS, level: 'counts', motion: 'calm' });
    expect(readSavedSettings()).toMatchObject({ level: 'counts', motion: 'calm' });
    localStorage.setItem(SAVED_KEY, JSON.stringify({ level: 'wild', modules: ['mascots', 'x'] }));
    expect(readSavedSettings()).toMatchObject({ level: 'passages', modules: ['mascots'] });
  });
});
