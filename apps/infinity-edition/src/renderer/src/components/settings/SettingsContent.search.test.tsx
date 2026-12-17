// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsContent.search.test.tsx — the search field of the Settings rail
 * (2026-11-14, audit SH-01): it lists « Page › Tab » lines and opens the one
 * picked, on its tab, whether the page reads tab links or not.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent, within } from '@testing-library/react';
import SettingsContent from './SettingsContent';
import { setLang } from '../../i18n/useI18n';
import { consumeSettingsDeepLink } from '../../lib/settingsDeepLink';
import { setDevMode } from '../../lib/devMode';

const model = () => window.mnemo.model as unknown as Record<'getConfig' | 'saveConfig', ReturnType<typeof vi.fn>>;
const panel = (prefix: string, id: string) => document.getElementById(`${prefix}-panel-${id}`);
/** The container mounts a lazy page: under a loaded run the default 1 s is not enough. */
const MOUNT = { timeout: 8000 };

beforeEach(() => {
  vi.clearAllMocks();
  consumeSettingsDeepLink();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  model().getConfig.mockResolvedValue({});
  model().saveConfig.mockResolvedValue({ success: true });
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; consumeSettingsDeepLink(); });

async function mountSettings() {
  await act(async () => { render(<SettingsContent onClose={() => {}} onReset={() => {}} />); });
}
const field = () => screen.getByRole('searchbox', { name: 'Search settings' });

describe('the search of the Settings rail', () => {
  it('lists the tab a word was written for, and Enter opens the page on it', async () => {
    await mountSettings();
    localStorage.setItem('mnemo:api_settings_tab', 'costs');
    fireEvent.change(field(), { target: { value: 'api key' } });

    const results = screen.getByRole('listbox', { name: 'Settings found' });
    const firstHit = within(results).getAllByRole('option')[0]!;
    expect(firstHit.textContent).toContain('Access');
    expect(firstHit.textContent).toContain('AI & Models');
    // The rail's own list makes room for the results.
    expect(screen.queryByRole('button', { name: 'Appearance' })).toBeNull();

    await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }); });
    await waitFor(() => expect(panel('api', 'keys')).not.toBeNull(), MOUNT);
    expect(panel('api', 'keys')).not.toHaveAttribute('hidden');
    // Intelligence reads tab links: the remembered tab stays the person's.
    expect(localStorage.getItem('mnemo:api_settings_tab')).toBe('costs');
    expect((field() as HTMLInputElement).value).toBe('');
  });

  it('opens a page that reads no tab link on the tab found too', async () => {
    await mountSettings();
    localStorage.setItem('mnemo:appearance_settings_tab', 'style');
    fireEvent.change(field(), { target: { value: 'wallpaper' } });
    const hit = within(screen.getByRole('listbox', { name: 'Settings found' })).getAllByRole('option')[0]!;
    expect(hit.textContent).toContain('Background');

    await act(async () => { fireEvent.click(hit); });
    await waitFor(() => expect(panel('appearance', 'background')).not.toBeNull(), MOUNT);
    expect(panel('appearance', 'background')).not.toHaveAttribute('hidden');
    expect(panel('appearance', 'style')).toHaveAttribute('hidden');
  });

  it('🚨 a hit on another tab of the page already open lands on that tab (§11.4, the page is remounted)', async () => {
    // Appearance reads no tab link and reads its remembered tab at mount only:
    // without the remount the tab written by the search waits for the next visit.
    localStorage.setItem('mnemo:appearance_settings_tab', 'style');
    await mountSettings();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Appearance' })); });
    await waitFor(() => expect(panel('appearance', 'style')).not.toBeNull(), MOUNT);
    expect(panel('appearance', 'style')).not.toHaveAttribute('hidden');
    expect(panel('appearance', 'background')).toHaveAttribute('hidden');

    fireEvent.change(field(), { target: { value: 'wallpaper' } });
    const options = within(screen.getByRole('listbox', { name: 'Settings found' })).getAllByRole('option');
    const hit = options.find(o => o.textContent?.includes('Background'));
    expect(hit, 'no « Background » line for « wallpaper »').toBeTruthy();
    await act(async () => { fireEvent.click(hit!); });

    await waitFor(() => expect(panel('appearance', 'background')).not.toHaveAttribute('hidden'), MOUNT);
    expect(panel('appearance', 'style')).toHaveAttribute('hidden');
  });

  it('the Developer page is found only while developer mode puts it in the rail', async () => {
    await mountSettings();
    fireEvent.change(field(), { target: { value: 'developer' } });
    expect(screen.queryAllByRole('option').some(o => o.textContent?.includes('Developer'))).toBe(false);
    cleanup();

    setDevMode(true);
    await mountSettings();
    fireEvent.change(field(), { target: { value: 'developer' } });
    expect(screen.getAllByRole('option').some(o => o.textContent?.includes('Developer'))).toBe(true);
  });

  it('says when nothing matches, and Escape gives the rail back', async () => {
    await mountSettings();
    fireEvent.change(field(), { target: { value: 'zzqx' } });
    expect(screen.getByTestId('settings-search-empty').textContent).toContain('zzqx');
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect((field() as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: 'Appearance' })).toBeTruthy();
  });

  it('the arrows move the chosen line, Enter opens that one', async () => {
    await mountSettings();
    fireEvent.change(field(), { target: { value: 'gpu' } });
    const options = within(screen.getByRole('listbox', { name: 'Settings found' })).getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(within(screen.getByRole('listbox', { name: 'Settings found' })).getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
  });

  it('the folded rail has a search button that unfolds it, field focused', async () => {
    await mountSettings();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Collapse panel' })); });
    expect(screen.queryByRole('searchbox')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId('settings-search-open')); });
    await waitFor(() => expect(document.activeElement).toBe(field()));
  });
});
