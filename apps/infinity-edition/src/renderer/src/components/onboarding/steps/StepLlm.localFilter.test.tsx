// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepLlm.localFilter.test.tsx — the first screen follows the same « for my
 * machine » rule as Settings (cold verification T6: it offered a 16.5 GB
 * model to an 8 GB laptop, with no size on the button and no warning).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import StepLlm from './StepLlm';
import { resetMachineRamCache } from '../../settings/api/useMachineRam';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({
    t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k),
    tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {},
  }),
}));

beforeEach(() => {
  // The download queue is a module store: each test starts with none in line.
  resetModelQueue();
  resetMachineRamCache();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      model: {
        saveConfig: vi.fn(), listCloudModels: vi.fn().mockResolvedValue({ success: true, models: [] }), infer: vi.fn(),
        download: vi.fn().mockResolvedValue(undefined), cancelDownload: vi.fn(),
        getSystemRam: vi.fn().mockResolvedValue({ totalGb: 7.8, freeGb: 3 }),
      },
      dialog: { selectFile: vi.fn() },
    },
  });
});
afterEach(() => cleanup());

describe('StepLlm — local models on an 8 GB machine', () => {
  it('opens on what fits, keeps the rest one press away, and flags what is too heavy', async () => {
    render(<StepLlm aiName="Mnemosyne" profile={{ llmModel: 'qwen35-2b-q4' }} onNext={vi.fn()} />);
    const more = await screen.findByText(/^api\.localFilter\.showMore/);
    expect(screen.queryByText(/Qwen3\.8 27B/)).toBeNull();

    fireEvent.click(more);
    expect(within(screen.getByTestId('llm-tile-qwen38-27b-q4')).getByText('api.localFilter.tooHeavy')).toBeInTheDocument();
  });

  it('the selected model stays even when it would be filtered out', async () => {
    render(<StepLlm aiName="Mnemosyne" profile={{ llmModel: 'qwen38-27b-q4' }} onNext={vi.fn()} />);
    await screen.findByText(/^api\.localFilter\.showMore/);
    expect(screen.getByText(/Qwen3\.8 27B/)).toBeInTheDocument();
  });

  it('the Download button names the weight it will fetch', async () => {
    render(<StepLlm aiName="Mnemosyne" profile={{ llmModel: 'qwen35-2b-q4' }} onNext={vi.fn()} />);
    expect(await screen.findByText('llm.downloadPicked:{"count":1,"size":"1.3"}')).toBeInTheDocument();
  });

  it('a fresh install picks no model for the person; the first box ticked becomes the main one', async () => {
    render(<StepLlm aiName="Mnemosyne" profile={{}} onNext={vi.fn()} />);
    // Local with nothing picked says so, never « API key required ».
    expect(await screen.findByText('llm.pickFirst', { selector: 'button *, button' })).toBeTruthy();
    expect(screen.queryByText('llm.keyRequired')).toBeNull();
    const tile = await screen.findByTestId('llm-tile-qwen35-0.8b-q4');
    expect(screen.queryAllByText(/llm\.mainModel/)).toHaveLength(0);
    expect(screen.getByTestId('llm-download-picked').hasAttribute('disabled')).toBe(true);
    fireEvent.click(within(tile).getByRole('checkbox'));
    expect(within(tile).getByText(/llm\.mainModel/)).toBeInTheDocument();
    expect(screen.getByTestId('llm-download-picked').textContent).toMatch(/"count":1/);
  });

  it('a failed download still lets the person through, offline included', async () => {
    (window.mnemo.model.download as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('offline'));
    render(<StepLlm aiName="Mnemosyne" profile={{}} onNext={vi.fn()} />);
    const tile = await screen.findByTestId('llm-tile-qwen35-0.8b-q4');
    fireEvent.click(within(tile).getByRole('checkbox'));
    fireEvent.click(screen.getByTestId('llm-download-picked'));
    await screen.findByText('api.download_failed');
    // framer-motion is a plain element in tests: the label says whether the way is open.
    expect(screen.getByText('llm.continue')).toBeInTheDocument();
    expect(screen.queryByText('llm.downloadMainFirst')).toBeNull();
  });

  it('a second model picked adds its weight to the one download', async () => {
    render(<StepLlm aiName="Mnemosyne" profile={{ llmModel: 'qwen35-2b-q4' }} onNext={vi.fn()} />);
    const tile = await screen.findByTestId('llm-tile-qwen35-0.8b-q4');
    fireEvent.click(within(tile).getByRole('checkbox'));
    expect(screen.getByTestId('llm-download-picked').textContent).toMatch(/"count":2/);
  });
});
