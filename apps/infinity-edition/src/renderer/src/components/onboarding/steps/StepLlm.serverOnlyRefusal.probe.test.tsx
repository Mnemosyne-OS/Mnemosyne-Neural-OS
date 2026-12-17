// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepLlm.serverOnlyRefusal.probe.test.tsx — verification probe (doc 76 §11.7).
 * Carbon-X is the first catalogue entry whose download the
 * main process REFUSES before a byte (`[ERR_LLM_SERVER_ONLY]`, where llama-server
 * is not the engine: a Mac, Vulkan, the CPU). The IPC handler returns
 * `{ success: false, error }` and never rejects, and emits no progress event.
 * What does the onboarding step show for that answer?
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepLlm from './StepLlm';
import { resetMachineRamCache } from '../../settings/api/useMachineRam';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({
    t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k),
    tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {},
  }),
}));

const REFUSAL = "[ERR_LLM_SERVER_ONLY] Carbon-X 14B DNA (Q4) runs only in llama.cpp's server (Windows, an NVIDIA card, GPU set to auto or CUDA): llama-server is not the engine on this machine, so nothing was downloaded. The built-in engine would load it and answer wrongly.";
const download = vi.fn().mockResolvedValue({ success: false, error: REFUSAL });

beforeEach(() => {
  // The download queue is a module store: each test starts with none in line.
  resetModelQueue();
  resetMachineRamCache();
  download.mockClear();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      model: {
        saveConfig: vi.fn(), listCloudModels: vi.fn().mockResolvedValue({ success: true, models: [] }), infer: vi.fn(),
        download, cancelDownload: vi.fn(),
        getSystemRam: vi.fn().mockResolvedValue({ totalGb: 32, freeGb: 20 }),
      },
      dialog: { selectFile: vi.fn() },
    },
  });
});
afterEach(() => cleanup());

describe('PROBE onboarding: a download main REFUSED (server-only entry, not the engine here)', () => {
  it('is shown as a failure with its reason, never as « downloaded »', async () => {
    render(<StepLlm aiName="Mnemosyne" profile={{ llmModel: 'carbon-x-14b-q4' }} onNext={vi.fn()} />);
    fireEvent.click(screen.getByTestId('llm-mode-local'));
    const button = await screen.findByTestId('llm-download-picked');
    fireEvent.click(button);
    await waitFor(() => expect(download).toHaveBeenCalledWith('carbon-x-14b-q4'));
    await waitFor(() => expect(screen.queryByText('api.downloaded')).toBeNull(), { timeout: 1500 });
    expect(screen.getByText('api.download_failed')).toBeInTheDocument();
    expect(screen.getByText(REFUSAL)).toBeInTheDocument();
  });
});
