// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamSettings.models.test.tsx — doc 169 §6.2 (written as a verifier probe,
 * pass 2). The CABLE between the Models card and the dream config:
 * picking a cloud model on the interpretation row must write
 * `interpret.model = 'cloud'` through `dream:setConfig`. The card's own test
 * only checks that `onInterpretLeg` is called; the page's test never drives
 * the card. Kills M48.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DreamSettings from './DreamSettings';

const dreamGet = vi.mocked(window.mnemo.dream.getConfig);
const dreamSet = vi.mocked(window.mnemo.dream.setConfig);
const getRouting = vi.mocked(window.mnemo.tasks.getRouting);
const setRouting = vi.mocked(window.mnemo.tasks.setRouting);
const modelGetConfig = vi.mocked(window.mnemo.model.getConfig);
const listCloudModels = vi.mocked(window.mnemo.model.listCloudModels);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const routing = (tasks: Record<string, unknown>) => ({
  success: true,
  data: {
    tasks,
    resolved: [
      { id: 'spine.sort', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'local:qwen3-4b', mode: 'local' },
      { id: 'dream.consolidate', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'cloud:default', mode: 'cloud' },
      { id: 'dream.interpret', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'local:qwen3-4b', mode: 'local' },
    ],
    localModels: [{ id: 'qwen3-4b', label: 'Qwen3 4B', ready: true }],
  },
}) as never;

describe('DreamSettings — the Models card writes the interpretation leg', () => {
  it('a cloud model on the interpretation row writes interpret.model = cloud', async () => {
    dreamGet.mockResolvedValue({
      success: true,
      data: {
        config: { categories: { code: true }, interpret: { enabled: true, model: 'local', kinds: { bug: true }, offer: 'surprising', dailyCap: 20 } },
        categories: { code: ['CODE'] },
      },
    } as never);
    dreamSet.mockResolvedValue({ success: true, data: { config: { categories: { code: true } } } } as never);
    const auto = { 'spine.sort': { route: 'auto' }, 'dream.consolidate': { route: 'auto' }, 'dream.interpret': { route: 'auto' } };
    getRouting.mockResolvedValue(routing(auto));
    setRouting.mockImplementation(async (args) => routing(args.tasks as Record<string, unknown>));
    modelGetConfig.mockResolvedValue({ cloud: { provider: 'gemini' } });
    listCloudModels.mockResolvedValue({ success: true, models: [{ id: 'gemini-3.5-flash' }], cached: false });

    render(<DreamSettings />);
    const select = await screen.findByTestId('dream-model-dream.interpret');
    await waitFor(() => expect(select.querySelectorAll('option').length).toBeGreaterThan(4));
    await userEvent.selectOptions(select, 'cloud:gemini-3.5-flash');

    await waitFor(() => expect(setRouting).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(dreamSet).toHaveBeenCalled());
    // The leg alone (review, 2026-11-14): main lays it over the config it
    // holds, and the page's copy of the rest is not written back with it.
    expect(dreamSet).toHaveBeenLastCalledWith({ categories: {}, interpret: { model: 'cloud' } });
  });
});
