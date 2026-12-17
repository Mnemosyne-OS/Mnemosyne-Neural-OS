// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepLlm — a server-only model (Carbon-X) is offered on the first screen only
 * where llama-server would run it (doc 76 §11.7, the rule of blockedModels.ts).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepLlm from './StepLlm';
import { resetMachineRamCache } from '../../settings/api/useMachineRam';
import { resetLocalServerRunsCache } from '../../settings/api/useLocalServerRuns';
import { resetModelQueue } from '../modelDownloadQueue';

beforeEach(() => resetModelQueue());

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({
    t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k),
    tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {},
  }),
}));

const CARBON_X = /Carbon-X 14B DNA \(Q4\)/;

function machine(platform: string, backend: string): void {
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      window: { platform },
      model: {
        saveConfig: vi.fn(), listCloudModels: vi.fn().mockResolvedValue({ success: true, models: [] }), infer: vi.fn(),
        download: vi.fn(), cancelDownload: vi.fn(),
        getSystemRam: vi.fn().mockResolvedValue({ totalGb: 32, freeGb: 20 }),
        getGpu: vi.fn().mockResolvedValue({ available: true, backend }),
      },
      dialog: { selectFile: vi.fn() },
    },
  });
}

async function openLocal(): Promise<void> {
  render(<StepLlm aiName="Mnemosyne" profile={{ llmModel: 'qwen35-2b-q4' }} onNext={vi.fn()} />);
  fireEvent.click(screen.getByTestId('llm-mode-local'));
  await screen.findByText(/Qwen3\.5 2B \(Q4\)/);
}

beforeEach(() => { resetMachineRamCache(); resetLocalServerRunsCache(); });
afterEach(() => cleanup());

describe('StepLlm — the server-only row', () => {
  it('is offered on Windows with an NVIDIA card', async () => {
    machine('win32', 'cuda');
    await openLocal();
    await waitFor(() => expect(screen.getByText(CARBON_X)).toBeInTheDocument());
  });

  it('is absent on a Mac, even behind « show more »', async () => {
    machine('darwin', 'metal');
    await openLocal();
    await waitFor(() => expect(window.mnemo.model.getGpu).toHaveBeenCalled());
    const more = screen.queryByText(/api\.localFilter\.showMore/);
    if (more) fireEvent.click(more);
    expect(screen.queryByText(CARBON_X)).toBeNull();
  });

  it('is absent on a Windows machine whose card is not NVIDIA', async () => {
    machine('win32', 'vulkan');
    await openLocal();
    await waitFor(() => expect(window.mnemo.model.getGpu).toHaveBeenCalled());
    const more = screen.queryByText(/api\.localFilter\.showMore/);
    if (more) fireEvent.click(more);
    expect(screen.queryByText(CARBON_X)).toBeNull();
  });
});
