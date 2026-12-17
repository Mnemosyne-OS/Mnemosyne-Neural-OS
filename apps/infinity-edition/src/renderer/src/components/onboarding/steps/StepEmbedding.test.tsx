// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepEmbedding.test.tsx — what the cloud rail actually persists, and what
 * happens when a local download fails.
 *
 * The 'cloud' mode used to send `embedModel: selectedModel` unconditionally —
 * `selectedModel` only ever holds a LOCAL catalogue id (StepEmbeddingLocal is
 * the only thing that ever calls `onSelectModel`), so choosing Cloud silently
 * configured `dualEmbedding.primary` as a `local-transformers` source pointing
 * at a model nobody downloaded, and the API key pasted into StepEmbeddingCloud
 * was never read at all. What is pinned here is the payload that reaches
 * `model.saveConfig`, not the pixels.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepEmbedding from './StepEmbedding';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

function mount(enterprise = false) {
  const onNext = vi.fn();
  const r = render(<StepEmbedding onNext={onNext} enterprise={enterprise} />);
  return { onNext, ...r };
}

const cloudModeBtn = () => screen.getByText('api.col01.mode_cloud_label');
const hybridModeBtn = () => screen.getByText('api.col01.mode_hybrid_label');
const continueBtn = () => screen.getByText('onboarding.continue');
const saveConfigMock = () => window.mnemo.model.saveConfig as ReturnType<typeof vi.fn>;

beforeEach(() => {
  // The download queue is a module store: each test starts with none in line.
  resetModelQueue();
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe('StepEmbedding — the cloud rail actually reaches the bridge', () => {
  it('sends the picked cloud provider as the embed model, not a leftover local pick', async () => {
    const { onNext } = mount();
    fireEvent.click(cloudModeBtn());
    fireEvent.click(screen.getByText('OpenAI'));
    fireEvent.click(continueBtn());
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(onNext.mock.calls[0]![0].embedModel).toBe('openai-embed');
  });

  it('persists the pasted API key under the id saveConfig expects', async () => {
    mount();
    fireEvent.click(cloudModeBtn());
    fireEvent.click(screen.getByText('OpenAI'));
    const input = document.querySelector('input[type="password"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'sk-abc123' } });
    fireEvent.click(continueBtn());
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    const cfg = saveConfigMock().mock.calls[0]![0] as Record<string, unknown>;
    expect(cfg.apiKeys).toEqual({ 'openai-embed': 'sk-abc123' });
    expect(cfg.embedModel).toBe('openai-embed');
  });

  it('keys the Vertex credential under vertex-shared, the field the LLM route also reads', async () => {
    mount();
    fireEvent.click(cloudModeBtn());
    fireEvent.click(screen.getByText('Vertex AI'));
    (window.mnemo.dialog.selectFile as ReturnType<typeof vi.fn>).mockResolvedValueOnce('/keys/sa.json');
    fireEvent.click(screen.getByText('llm.vertexBrowse'));
    await waitFor(() => expect(screen.getByText('/keys/sa.json')).toBeTruthy());
    fireEvent.click(continueBtn());
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    const cfg = saveConfigMock().mock.calls[0]![0] as Record<string, unknown>;
    expect(cfg.apiKeys).toEqual({ 'vertex-shared': '/keys/sa.json' });
    expect(cfg.embedModel).toBe('vertex-embed');
  });

  it('sends no apiKeys field at all when no key was entered', async () => {
    mount();
    fireEvent.click(cloudModeBtn());
    fireEvent.click(continueBtn());
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    const cfg = saveConfigMock().mock.calls[0]![0] as Record<string, unknown>;
    expect('apiKeys' in cfg).toBe(false);
  });
});

describe('StepEmbedding — hybrid mode has no cloud provider to pick', () => {
  it('does not render the Jina/OpenAI/Vertex picker in hybrid mode', () => {
    // Hybrid's cloud secondary is hardcoded to Vertex (models.catalog.ts,
    // resolveDualEmbedding "no manual secondary") and this step never even
    // persists an API key outside 'cloud' mode (see handleContinue) — the
    // provider tile grid used to render here anyway, offering a choice that
    // silently did nothing.
    mount();
    fireEvent.click(hybridModeBtn());
    expect(screen.queryByText('Jina AI')).toBeNull();
    expect(screen.queryByText('OpenAI')).toBeNull();
  });

  it('still offers the local model picker in hybrid mode', () => {
    mount();
    fireEvent.click(hybridModeBtn());
    expect(screen.getByText(/onboarding\.embedding\.download/)).toBeTruthy();
  });
});

describe('StepEmbedding — a failed model download', () => {
  it('does not leave the card stuck on "downloading" forever', async () => {
    (window.mnemo.model.download as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('disk full'));
    mount();
    fireEvent.click(screen.getByText(/onboarding\.embedding\.download/));
    await waitFor(() => expect(screen.queryByText('onboarding.embedding.cancelDownload')).toBeNull());
    // The card offers a retry rather than staying blank forever.
    expect(screen.getByText(/onboarding\.embedding\.download/)).toBeTruthy();
  });

  it('says it failed, offers Retry, and gives skipping back as a full button', async () => {
    (window.mnemo.model.download as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('disk full'));
    mount();
    fireEvent.click(screen.getByText(/onboarding\.embedding\.download/));
    await waitFor(() => expect(screen.getByTestId('embedding-download-failed')).toBeTruthy());
    expect(screen.getByText('onboarding.embeddingSkip.retry')).toBeTruthy();
    expect(screen.queryByTestId('embedding-skip-link')).toBeNull();
  });
});

describe('StepEmbedding — skipping before any download', () => {
  it('is a small link, not the way on', () => {
    mount();
    expect(screen.getByTestId('embedding-skip-link').textContent).toBe('onboarding.embedding.skip_for_now');
    expect(screen.queryByTestId('embedding-download-failed')).toBeNull();
  });
});
