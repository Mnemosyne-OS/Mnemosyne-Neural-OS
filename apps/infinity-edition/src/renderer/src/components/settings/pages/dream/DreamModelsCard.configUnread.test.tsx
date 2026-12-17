// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamModelsCard.configUnread.test.tsx — doc 169 §6.2, from a verifier
 * finding (pass 2). It failed before the fix.
 *
 * `model.getConfig` rejects (an IPC timeout, a failed read). The card turns
 * `cfg = null` into `provider = null`, and `provider === null` is the state it
 * draws as « No cloud provider configured. » with an « Add an API key » button.
 * A config nobody could read is not an install without a provider: the card
 * should say the config could not be read (or say nothing about the cloud),
 * never send the person to add a key they may already have saved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../../../lib/settingsDeepLink', () => ({ openSettingsAt: vi.fn() }));

import DreamModelsCard from './DreamModelsCard';

const getRouting = vi.mocked(window.mnemo.tasks.getRouting);
const getConfig = vi.mocked(window.mnemo.model.getConfig);

beforeEach(() => {
  getRouting.mockResolvedValue({
    success: true,
    data: {
      tasks: { 'spine.sort': { route: 'auto' }, 'dream.consolidate': { route: 'auto' }, 'dream.interpret': { route: 'auto' } },
      resolved: [],
      localModels: [{ id: 'qwen3-4b', label: 'Qwen3 4B', ready: true }],
    },
  } as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('DreamModelsCard — a config that could not be read', () => {
  it('is not « no cloud provider configured »: it says the config was not read', async () => {
    getConfig.mockRejectedValue(new Error('IPC_TIMEOUT'));
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    await screen.findByTestId('dream-model-spine.sort');
    await waitFor(() => expect(getConfig).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 50));
    expect(screen.queryByTestId('dream-models-no-cloud')).toBeNull();
    expect(screen.getByTestId('dream-models-config-unread')).toBeInTheDocument();
  });
});

describe('DreamModelsCard — the interpretation switched off', () => {
  it('says the interpretation is off instead of naming the model it would use', async () => {
    getConfig.mockResolvedValue({ cloud: { provider: 'mnemo' } });
    render(<DreamModelsCard onInterpretLeg={vi.fn()} interpretEnabled={false} />);
    expect(await screen.findByTestId('dream-model-uses-dream.interpret')).toHaveTextContent(/interpretation off/i);
    expect(screen.getByTestId('dream-model-uses-spine.sort')).not.toHaveTextContent(/interpretation off/i);
  });
});
