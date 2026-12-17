// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * "Save and re-index", mounted for real: the container, its rail, the real
 * AI & Models page and the real Vaults page on the shared bridge mock
 * (report from outside, 2026-10-14).
 *
 * Each end had its own test and the cable between them was broken: the
 * container cleared every link without a `vaultPath` once it switched page,
 * so the `rebuildAll` the Vaults page waits for was gone before it mounted.
 * The button saved and then nothing visible happened.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import SettingsContent from './SettingsContent';
import { setLang } from '../../i18n/useI18n';
import { consumeSettingsDeepLink } from '../../lib/settingsDeepLink';

const model = () => window.mnemo.model as unknown as Record<'getConfig' | 'saveConfig', ReturnType<typeof vi.fn>>;
const vault = () => window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;

const NOTES = {
  manifest: {
    id: 'uuid-notes', displayName: 'Notes', type: 'CUSTOM', color: '#8e8e93',
    absolutePath: 'C:/vaults/notes', permissions: { protection: 'NORMAL' }, docWatchTargets: [],
  },
  children: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  consumeSettingsDeepLink();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  model().getConfig.mockResolvedValue({
    dualEmbedding: { strategy: 'single', primary: { provider: 'local-transformers', model: 'all-minilm-l6-v2', dimensions: 384 } },
  });
  model().saveConfig.mockResolvedValue({ success: true });
  vault().hasWorkspace!.mockResolvedValue(true);
  vault().scanTree!.mockResolvedValue({ success: true, nodes: [NOTES] });
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('the embedding-change warning, end to end', () => {
  it('saves, switches to Vaults, and stops on the rebuild confirmation', async () => {
    await act(async () => { render(<SettingsContent onClose={() => {}} onReset={() => {}} />); });
    await act(async () => { fireEvent.click(screen.getByLabelText('AI & Models')); });
    const selected = async (label: string) =>
      (await screen.findByText(label)).closest('[data-selected]')?.getAttribute('data-selected');
    await waitFor(async () => expect(await selected('all-MiniLM-L6-v2')).toBe('true'));

    fireEvent.click(screen.getByText('paraphrase-multilingual-MiniLM-L12-v2'));
    fireEvent.click(screen.getByText('Save'));
    await act(async () => { fireEvent.click(await screen.findByText('Save and re-index')); });

    expect(await screen.findByText('Purge & rebuild')).toBeTruthy();
    expect(model().saveConfig).toHaveBeenCalledTimes(1);
    // The confirmation asks; nothing has been rebuilt.
    expect(vault().rescan).not.toHaveBeenCalled();
  });
});
