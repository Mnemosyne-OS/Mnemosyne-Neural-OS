// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepLlm.creditRefusal.test.tsx — the first-run ping of a cloud model refused
 * for want of Mnemosyne credit shows the credit packs, and is never read as a
 * bad key. The gate's sentence ends « …or switch to your own API key », which
 * the auth test on the sentence used to take for a refused key.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import StepLlm from './StepLlm';
import { resetModelQueue } from '../modelDownloadQueue';
import { resetMachineRamCache } from '../../settings/api/useMachineRam';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k), tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const infer = vi.fn();

beforeEach(() => {
  resetModelQueue();
  resetMachineRamCache();
  infer.mockReset();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      model: {
        saveConfig: vi.fn().mockResolvedValue({ success: true }),
        infer,
        listCloudModels: vi.fn().mockResolvedValue({ success: true, data: [] }),
        download: vi.fn(), cancelDownload: vi.fn(), onDownloadProgress: vi.fn(() => () => {}),
        getSystemRam: vi.fn().mockResolvedValue({ totalGb: 15.8, freeGb: 6 }),
        getInstalled: vi.fn().mockResolvedValue([]),
        getCloudKeyStatus: vi.fn().mockResolvedValue({ providers: [] }),
      },
      credits: {
        status: vi.fn().mockResolvedValue({ success: false, error: 'no_account' }),
        purchaseOptions: vi.fn().mockResolvedValue({
          success: true, data: { enabled: true, packs: [{ id: 'p5', usdMicro: 5_000_000, url: 'https://checkout.example/p5' }], license: null },
        }),
      },
      dialog: { selectFile: vi.fn() },
    },
  });
});
afterEach(() => cleanup());

function typeKeyAndContinue() {
  const onNext = vi.fn();
  const { container } = render(<StepLlm aiName="Mnemosyne" profile={{}} onNext={onNext} />);
  fireEvent.click(screen.getByTestId('llm-mode-cloud'));
  fireEvent.change(container.querySelector<HTMLInputElement>('input[type="password"]')!, { target: { value: 'AIzaSy-SOME-KEY-0000' } });
  fireEvent.click(screen.getByTestId('llm-continue'));
  return onNext;
}

describe('« J\'ai mon API »: the test ping refused for want of credit', () => {
  it('shows the packs, and never says the key is invalid', async () => {
    infer.mockResolvedValue({
      success: false, errorCode: 'CLOUD_CREDITS_EXHAUSTED',
      error: '[Mnemosyne Cloud] Credit budget exhausted. Top up, or switch to your own API key.',
    });
    const onNext = typeKeyAndContinue();
    const packs = await screen.findByTestId('llm-test-credit-packs');
    // The onboarding's own packs (nothing bought here), in the person's language.
    expect(await within(packs).findByText('$5')).toBeTruthy();
    expect(screen.getByText(/imageStudio\.errCreditsOut/)).toBeTruthy();
    expect(screen.queryByText(/llm\.invalidKey/)).toBeNull();
    expect(onNext).not.toHaveBeenCalled();
  });

  it('a refused key is still a refused key, with no packs', async () => {
    infer.mockResolvedValue({ success: false, errorCode: 'CLOUD_AUTH_FAILED', error: 'HTTP 401: API key not valid' });
    const onNext = typeKeyAndContinue();
    await screen.findByText(/llm\.invalidKey/);
    expect(screen.queryByTestId('llm-test-credit-packs')).toBeNull();
    expect(onNext).not.toHaveBeenCalled();
  });
});
