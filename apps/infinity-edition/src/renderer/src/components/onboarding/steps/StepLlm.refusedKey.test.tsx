// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepLlm.refusedKey.test.tsx — a key the provider refuses is never saved (doc 192, cold pass 946308da).
 *
 * « J'ai mon API » saved the typed key (sealed into keys.enc) and only then sent
 * the ping, so a refused key stayed stored. The key is now asked of the provider
 * first, through `model:listCloudModels`, which takes the key without saving it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepLlm from './StepLlm';
import { resetModelQueue } from '../modelDownloadQueue';
import { resetMachineRamCache } from '../../settings/api/useMachineRam';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k), tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const saveConfig = vi.fn();
const infer = vi.fn();
const listCloudModels = vi.fn();

beforeEach(() => {
  resetModelQueue();
  resetMachineRamCache();
  saveConfig.mockReset().mockResolvedValue({ success: true });
  infer.mockReset().mockResolvedValue({ success: true });
  listCloudModels.mockReset();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      model: {
        saveConfig, infer, listCloudModels,
        download: vi.fn(), cancelDownload: vi.fn(), onDownloadProgress: vi.fn(() => () => {}),
        getSystemRam: vi.fn().mockResolvedValue({ totalGb: 15.8, freeGb: 6 }),
        getInstalled: vi.fn().mockResolvedValue([]),
        getCloudKeyStatus: vi.fn().mockResolvedValue({ providers: [] }),
      },
      dialog: { selectFile: vi.fn() },
    },
  });
});
afterEach(() => cleanup());

function typeKeyAndContinue(key: string) {
  const onNext = vi.fn();
  const { container } = render(<StepLlm aiName="Mnemosyne" profile={{}} onNext={onNext} />);
  fireEvent.click(screen.getByTestId('llm-mode-cloud'));
  fireEvent.change(container.querySelector<HTMLInputElement>('input[type="password"]')!, { target: { value: key } });
  fireEvent.click(screen.getByTestId('llm-continue'));
  return onNext;
}

describe('« J\'ai mon API »: a refused key', () => {
  it('🚨 is said invalid and never reaches the model config', async () => {
    listCloudModels.mockResolvedValue({ success: false, error: 'HTTP 400: API key not valid', code: 'AUTH' });
    const onNext = typeKeyAndContinue('AIzaSy-WRONG-KEY-0000');
    await screen.findByText(/llm\.invalidKey/);
    expect(listCloudModels).toHaveBeenCalledWith('gemini', 'AIzaSy-WRONG-KEY-0000');
    expect(saveConfig).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });

  it('a provider the pre-check cannot ask goes on to the ping, as before', async () => {
    listCloudModels.mockResolvedValue({ success: false, error: 'unreachable', code: 'NETWORK' });
    const onNext = typeKeyAndContinue('AIzaSy-GOOD-KEY-0000');
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({ apiKeys: { 'gemini-2.5-pro': 'AIzaSy-GOOD-KEY-0000' } }));
  });
});
