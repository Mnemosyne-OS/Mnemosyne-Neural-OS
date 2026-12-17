// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepLlm.storedKey.test.tsx — a replayed onboarding over a key already sealed.
 *
 * The step used to demand the key again before Continue would move, so
 * replaying the onboarding meant digging out every API key. An empty field
 * over a sealed key now switches the route and leaves the key where it is:
 * no `apiKeys` in the payload, no `llmApiKey` handed to the wizard's end.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepLlm from './StepLlm';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const saveConfig = vi.fn().mockResolvedValue({ success: true });
const infer = vi.fn().mockResolvedValue({ success: true });
const getCloudKeyStatus = vi.fn();

beforeEach(() => {
  resetModelQueue();
  saveConfig.mockClear();
  infer.mockClear();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      model: {
        saveConfig, infer, getCloudKeyStatus,
        listCloudModels: vi.fn().mockResolvedValue({ success: true, models: [] }),
        download: vi.fn().mockResolvedValue(undefined),
        cancelDownload: vi.fn(),
      },
      dialog: { selectFile: vi.fn() },
    },
  });
});

afterEach(() => cleanup());

function mount(stored: string[]) {
  getCloudKeyStatus.mockResolvedValue({ providers: stored, serviceAccountJsonPath: null, secure: true, seal: 'sealed' });
  const onNext = vi.fn();
  const r = render(<StepLlm aiName="Mnemosyne" profile={{ llmModel: 'claude' }} onNext={onNext} />);
  return { onNext, ...r };
}

describe('StepLlm — a key already sealed on this machine', () => {
  it('lets an empty field through and keeps the sealed key', async () => {
    const { onNext, container } = mount(['anthropic']);
    await waitFor(() => expect(container.querySelector('input[placeholder="llm.keySavedPlaceholder"]')).not.toBeNull());
    fireEvent.click(screen.getByTestId('llm-continue'));
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(saveConfig.mock.calls[0]![0]).toEqual({ llmModel: 'claude' });
    expect(onNext.mock.calls[0]![0]).toMatchObject({ llmModel: 'claude', llmApiKey: undefined });
  });

  it('still asks for a key when the sealed one belongs to another provider', async () => {
    const { container } = mount(['openai']);
    await waitFor(() => expect(getCloudKeyStatus).toHaveBeenCalled());
    expect(container.querySelector('input[placeholder="llm.keySavedPlaceholder"]')).toBeNull();
    fireEvent.click(screen.getByTestId('llm-continue'));
    await new Promise(r => setTimeout(r, 20));
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it('sends a newly typed key over the sealed one', async () => {
    const { onNext, container } = mount(['anthropic']);
    await waitFor(() => expect(container.querySelector('input[placeholder="llm.keySavedPlaceholder"]')).not.toBeNull());
    fireEvent.change(container.querySelector('input[type="password"]')!, { target: { value: 'sk-ant-new-123456' } });
    fireEvent.click(screen.getByTestId('llm-continue'));
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(saveConfig.mock.calls[0]![0]).toEqual({ llmModel: 'claude', apiKeys: { claude: 'sk-ant-new-123456' } });
  });
});
