// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepEmbeddingLocal.test.tsx — the line under the model list that says where
 * the downloads go, and the Hugging Face mark that replaced the text link.
 *
 * The folder path is cached at module level once it is known, so the failure
 * case runs first: a failed ask clears the cache and the next mount asks again.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepEmbeddingLocal from './StepEmbeddingLocal';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const storage = () => window.mnemo.storage as unknown as {
  modelsDir: ReturnType<typeof vi.fn>;
  openModelsDir: ReturnType<typeof vi.fn>;
};

function mount() {
  return render(
    <StepEmbeddingLocal
      visible lang="en" scale={1} dimFilter={384} onDimChange={vi.fn()}
      visibleModels={[{ id: 'm1', label: 'all-MiniLM-L6-v2', tags: [], size: '23 MB', hfRepo: 'Xenova/all-MiniLM-L6-v2' }]}
      selectedModel="" onSelectModel={vi.fn()} downloads={{}} onDownload={vi.fn()} onCancelDownload={vi.fn()}
    />,
  );
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => cleanup());

describe('StepEmbeddingLocal — where the models go', () => {
  it('shows no folder line when the path cannot be read, then asks again on the next mount', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    storage().modelsDir.mockResolvedValueOnce({ success: false, error: 'BOOM' });
    mount();
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(screen.queryByText('onboarding.embedding.modelsFolder')).toBeNull();
    cleanup();

    mount();
    expect(await screen.findByText('/home/test/.mnemosyne/models')).toBeTruthy();
    expect(storage().modelsDir).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('prints the folder and opens it on click', async () => {
    mount();
    expect(await screen.findByText('/home/test/.mnemosyne/models')).toBeTruthy();
    fireEvent.click(screen.getByText('onboarding.embedding.modelsFolderOpen'));
    expect(storage().openModelsDir).toHaveBeenCalledTimes(1);
  });

  it('reuses the known path instead of asking main again', async () => {
    mount();
    expect(await screen.findByText('/home/test/.mnemosyne/models')).toBeTruthy();
    expect(storage().modelsDir).not.toHaveBeenCalled();
  });
});

describe('StepEmbeddingLocal — the Hugging Face mark', () => {
  it('is a named link that opens the model page', async () => {
    mount();
    // A link named with its repository since each model carries its own mark (d301ef793).
    fireEvent.click(screen.getByRole('link', { name: 'onboarding.embedding.sourceLink · Xenova/all-MiniLM-L6-v2' }));
    expect(window.mnemo.openExternal).toHaveBeenCalledWith('https://huggingface.co/Xenova/all-MiniLM-L6-v2');
    await screen.findByText('/home/test/.mnemosyne/models');
  });
});
