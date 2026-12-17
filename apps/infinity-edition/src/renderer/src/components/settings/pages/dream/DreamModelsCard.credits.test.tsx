// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamModelsCard.credits.test.tsx — doc 169 §6.2 (written as a verifier
 * probe, pass 2). An input the main suite never gives the card: the credits
 * route (`mnemo`). No model list is asked for, and the cloud group is
 * labelled as the credits route. Kills M54.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../../../lib/settingsDeepLink', () => ({ openSettingsAt: vi.fn() }));

import DreamModelsCard from './DreamModelsCard';

const getRouting = vi.mocked(window.mnemo.tasks.getRouting);
const getConfig = vi.mocked(window.mnemo.model.getConfig);
const listCloudModels = vi.mocked(window.mnemo.model.listCloudModels);

const routing = () => ({
  success: true,
  data: {
    tasks: { 'spine.sort': { route: 'auto' }, 'dream.consolidate': { route: 'auto' }, 'dream.interpret': { route: 'auto' } },
    resolved: [
      { id: 'spine.sort', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'local:qwen3-4b', mode: 'local' },
      { id: 'dream.consolidate', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'cloud:gemini-3.1-flash-lite', mode: 'cloud' },
      { id: 'dream.interpret', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'local:qwen3-4b', mode: 'local' },
    ],
    localModels: [{ id: 'qwen3-4b', label: 'Qwen3 4B', ready: true }],
  },
}) as never;

beforeEach(() => {
  getRouting.mockResolvedValue(routing());
  listCloudModels.mockResolvedValue({ success: true, models: [{ id: 'gemini-3.5-flash' }], cached: false });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('DreamModelsCard — the credits route', () => {
  it('asks for no model list and names itself', async () => {
    getConfig.mockResolvedValue({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.1-flash-lite' } });
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    const select = await screen.findByTestId('dream-model-dream.consolidate');
    await waitFor(() => expect(select.querySelectorAll('optgroup').length).toBe(2));
    expect(listCloudModels).not.toHaveBeenCalled();
    const groups = [...select.querySelectorAll('optgroup')].map(g => g.getAttribute('label'));
    expect(groups.some(l => /credit/i.test(l ?? ''))).toBe(true);
    expect(screen.queryByTestId('dream-models-no-cloud')).toBeNull();
  });
});
