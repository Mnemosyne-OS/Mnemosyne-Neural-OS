// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepLlm.selfHostedReturn.test.tsx — coming back to the step with a
 * self-hosted route already saved (doc 97, verification pass of 2026-09-30).
 * The profile only remembers the route; the address and the model name are in
 * main, where Continue wrote them. The form reopened blank and Continue named as
 * missing what had just been saved.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import StepLlm from './StepLlm';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const saveConfig = vi.fn().mockResolvedValue(undefined);
const getConfig = vi.fn();
const listCloudModels = vi.fn().mockResolvedValue({ success: true, models: [] });

beforeEach(() => {
  // The download queue is a module store: each test starts with none in line.
  resetModelQueue();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      model: {
        saveConfig, listCloudModels, infer: vi.fn(), getConfig,
        download: vi.fn().mockResolvedValue(undefined), cancelDownload: vi.fn(),
        getSystemRam: vi.fn().mockResolvedValue({ totalGb: 32, freeGb: 20 }),
      },
      dialog: { selectFile: vi.fn() },
    },
  });
});
afterEach(() => cleanup());

describe('coming back to the step with a self-hosted route already saved', () => {
  it('refills the address and the model name from main, and Continue is open', async () => {
    getConfig.mockResolvedValueOnce({
      cloud: { provider: 'selfhosted', baseUrl: 'http://10.0.0.12:8000/v1' },
      cloudModelOverrides: { selfhosted: 'qwen-local' },
    });
    const { container } = render(<StepLlm aiName="M" profile={{ llmModel: 'selfhosted', enterprise: true }} onNext={vi.fn()} />);
    const url = container.querySelector<HTMLInputElement>('#selfhosted-base-url')!;
    const model = container.querySelector<HTMLInputElement>('#selfhosted-model')!;
    await waitFor(() => expect(url.value).toBe('http://10.0.0.12:8000/v1'));
    expect(model.value).toBe('qwen-local');
    expect(screen.getByTestId('llm-continue').textContent).not.toContain('llm.selfHostedNeeded');
  });

  it('a first visit through the enterprise door asks main nothing', () => {
    getConfig.mockClear();
    render(<StepLlm aiName="M" profile={{ enterprise: true }} onNext={vi.fn()} />);
    expect(getConfig).not.toHaveBeenCalled();
  });
});
