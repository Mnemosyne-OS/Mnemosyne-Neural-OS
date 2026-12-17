// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.embedder.test.tsx — Settings › Vector Memory shows the embedder
 * main RUNS, and guards a change of it (report from outside, 2026-10-14).
 *
 * The page read its choice from its own localStorage, which only the page
 * writes. After an onboarding install it was blank: an English shell showed
 * nomic-embed selected while e5-base ran, and the "this needs a re-index"
 * guard had nothing to compare with, so a switch to MiniLM went through with
 * no warning and left a vault search could only reach by exact words.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import ApiSettings from './ApiSettings';
import { consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const getConfigMock = () => window.mnemo.model.getConfig as ReturnType<typeof vi.fn>;
const saveConfigMock = () => window.mnemo.model.saveConfig as ReturnType<typeof vi.fn>;

/** What main holds after an onboarding that picked MiniLM. */
const RUNNING_MINILM = {
  dualEmbedding: { strategy: 'single', primary: { provider: 'local-transformers', model: 'all-minilm-l6-v2', dimensions: 384 } },
};

/** The row of a model in the embedding list, by its label. */
const row = (label: string) => screen.getByText(label).closest('[data-selected]') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear(); // an onboarding install never wrote mnemo:ai-config
  consumeSettingsDeepLink();
});
afterEach(() => cleanup());

describe('the embedder the page shows', () => {
  it('is the one main runs, not the page default', async () => {
    getConfigMock().mockResolvedValueOnce(RUNNING_MINILM);
    render(<ApiSettings />);
    await waitFor(() => expect(row('all-MiniLM-L6-v2').dataset.selected).toBe('true'));
  });

  it('never overwrites a choice the person made before main answered', async () => {
    let answer: (cfg: unknown) => void = () => {};
    getConfigMock().mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    render(<ApiSettings />);
    // The page default for an English shell lists the 768D models first.
    fireEvent.click(row('bge-base-en-v1.5'));
    answer(RUNNING_MINILM);
    // A macrotask: every microtask of the answer's `.then` has run by then.
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(row('bge-base-en-v1.5').dataset.selected).toBe('true');
  });
});

describe('an embedder this page cannot show (verification pass of 2026-10-14)', () => {
  const RUNNING_UNLISTED = {
    dualEmbedding: { strategy: 'single', primary: { provider: 'ollama-embed', model: 'nomic-embed-text', dimensions: 768 } },
  };

  it('🚨 a plain save leaves it running: the payload carries no embedding at all', async () => {
    getConfigMock().mockResolvedValueOnce(RUNNING_UNLISTED);
    saveConfigMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    fireEvent.click(screen.getByText('api.save'));
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    const cfg = saveConfigMock().mock.calls[0]![0] as Record<string, unknown>;
    for (const key of ['dualEmbedding', 'embedModel', 'embeddingMode', 'dimFilter']) {
      expect(key in cfg, key).toBe(false);
    }
  });

  it('picking a model here is a change, and asks first', async () => {
    getConfigMock().mockResolvedValueOnce(RUNNING_UNLISTED);
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    fireEvent.click(row('bge-base-en-v1.5'));
    fireEvent.click(screen.getByText('api.save'));
    expect(await screen.findByText('api.embedWarn.title')).toBeTruthy();
    expect(saveConfigMock()).not.toHaveBeenCalled();
  });
});

describe('changing it', () => {
  async function switchFromMiniLm(): Promise<void> {
    getConfigMock().mockResolvedValueOnce(RUNNING_MINILM);
    render(<ApiSettings />);
    await waitFor(() => expect(row('all-MiniLM-L6-v2').dataset.selected).toBe('true'));
    fireEvent.click(row('paraphrase-multilingual-MiniLM-L12-v2'));
    fireEvent.click(screen.getByText('api.save'));
  }

  it('🚨 warns even when the model was chosen outside this page, and saves nothing yet', async () => {
    await switchFromMiniLm();
    expect(await screen.findByText('api.embedWarn.title')).toBeTruthy();
    expect(saveConfigMock()).not.toHaveBeenCalled();
  });

  it('"save and re-index" saves, then opens the Vaults rebuild confirmation', async () => {
    saveConfigMock().mockResolvedValueOnce({ success: true });
    await switchFromMiniLm();
    fireEvent.click(await screen.findByText('api.embedWarn.confirmReindex'));
    await waitFor(() => expect(peekSettingsDeepLink()).toEqual({ page: 'vaults', rebuildAll: true }));
    const cfg = saveConfigMock().mock.calls[0]![0] as { dualEmbedding: { primary: { model: string } } };
    expect(cfg.dualEmbedding.primary.model).toBe('paraphrase-minilm-l12');
  });

  it('opens nothing when the save is refused', async () => {
    saveConfigMock().mockResolvedValueOnce({ success: false, error: 'KEYSTORE_REFUSED' });
    await switchFromMiniLm();
    fireEvent.click(await screen.findByText('api.embedWarn.confirmReindex'));
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(peekSettingsDeepLink()).toBeNull();
  });
});
