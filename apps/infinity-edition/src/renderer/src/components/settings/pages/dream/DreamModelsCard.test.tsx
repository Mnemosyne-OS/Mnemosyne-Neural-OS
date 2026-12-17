// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamModelsCard.test.tsx — each task of the dream offers what this machine
 * can run: the downloaded local models and the configured provider's models.
 * A choice is saved in the routing table; a missing leg says where to fix it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../../../lib/settingsDeepLink', () => ({ openSettingsAt: vi.fn() }));

import { openSettingsAt } from '../../../../lib/settingsDeepLink';
import DreamModelsCard from './DreamModelsCard';

const getRouting = vi.mocked(window.mnemo.tasks.getRouting);
const setRouting = vi.mocked(window.mnemo.tasks.setRouting);
const getConfig = vi.mocked(window.mnemo.model.getConfig);
const listCloudModels = vi.mocked(window.mnemo.model.listCloudModels);

const routing = (over: { localModels?: Array<{ id: string; label: string; ready: boolean }>; tasks?: Record<string, unknown> } = {}) => ({
  success: true,
  data: {
    tasks: over.tasks ?? { 'spine.sort': { route: 'auto' }, 'dream.consolidate': { route: 'auto' }, 'dream.interpret': { route: 'auto' } },
    resolved: [
      { id: 'spine.sort', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'local:qwen3-4b', mode: 'local' },
      { id: 'dream.consolidate', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'cloud:gemini-3.5-pro', mode: 'cloud' },
      { id: 'dream.interpret', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'cloud:default', mode: 'cloud' },
    ],
    localModels: over.localModels ?? [{ id: 'qwen3-4b', label: 'Qwen3 4B', ready: true }],
  },
}) as never;

beforeEach(() => {
  getRouting.mockResolvedValue(routing());
  setRouting.mockImplementation(async (args) => ({ success: true, data: { ...(routing() as { data: object }).data, tasks: args.tasks } }) as never);
  getConfig.mockResolvedValue({ cloud: { provider: 'gemini' } });
  listCloudModels.mockResolvedValue({ success: true, models: [{ id: 'gemini-3.5-flash' }, { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' }], cached: false });
});

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('DreamModelsCard', () => {
  it('offers the downloaded local models and the provider models, and says what runs now', async () => {
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    const select = await screen.findByTestId('dream-model-spine.sort');
    const labels = [...select.querySelectorAll('option')].map(o => o.textContent);
    expect(labels).toContain('Qwen3 4B');
    expect(labels).toContain('gemini-3.5-flash');
    expect(labels).toContain('Gemini 3.5 Pro');
    expect(select.querySelector('optgroup:last-of-type')?.getAttribute('label')).toContain('Google AI Studio');
    expect(listCloudModels).toHaveBeenCalledWith('gemini', undefined, undefined);
    expect(screen.getByTestId('dream-model-uses-spine.sort')).toHaveTextContent('Qwen3 4B');
    expect(screen.getByTestId('dream-model-uses-dream.consolidate')).toHaveTextContent('gemini-3.5-pro');
  });

  it('saves a cloud pin for one task and keeps the others; the interpretation leg follows', async () => {
    const onInterpretLeg = vi.fn();
    render(<DreamModelsCard onInterpretLeg={onInterpretLeg} />);
    await screen.findByTestId('dream-model-dream.interpret');
    await waitFor(() => expect(screen.getByTestId('dream-model-dream.interpret').querySelectorAll('option').length).toBeGreaterThan(4));
    await userEvent.selectOptions(screen.getByTestId('dream-model-dream.interpret'), 'cloud:gemini-3.5-flash');
    await waitFor(() => expect(setRouting).toHaveBeenCalledTimes(1));
    const tasks = setRouting.mock.calls[0]![0].tasks;
    expect(tasks['dream.interpret']).toEqual({ route: 'cloud', cloudModelId: 'gemini-3.5-flash' });
    expect(tasks['spine.sort']).toEqual({ route: 'auto' });
    expect(onInterpretLeg).toHaveBeenCalledWith('cloud');
  });

  it('with no downloaded model, says so and opens the local model tab', async () => {
    getRouting.mockResolvedValue(routing({ localModels: [] }));
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    const notice = await screen.findByTestId('dream-models-no-local');
    await userEvent.click(notice.querySelector('button')!);
    expect(openSettingsAt).toHaveBeenCalledWith({ page: 'api', tab: 'model' });
  });

  it('with no cloud provider, says so and opens the keys tab', async () => {
    getConfig.mockResolvedValue({ mode: 'local' });
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    const notice = await screen.findByTestId('dream-models-no-cloud');
    await userEvent.click(notice.querySelector('button')!);
    expect(openSettingsAt).toHaveBeenCalledWith({ page: 'api', tab: 'keys' });
    expect(listCloudModels).not.toHaveBeenCalled();
  });

  it('a provider without a key names the provider; another refusal shows its code', async () => {
    listCloudModels.mockResolvedValue({ success: false, code: 'NO_KEY', error: 'no key' });
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    expect(await screen.findByTestId('dream-models-cloud-error')).toHaveTextContent('Google AI Studio');
    cleanup();
    listCloudModels.mockResolvedValue({ success: false, code: 'NETWORK', error: 'offline' });
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    expect(await screen.findByTestId('dream-models-cloud-error')).toHaveTextContent('NETWORK');
  });

  it('a list that runs past its deadline says TIMEOUT, not a network failure', async () => {
    listCloudModels.mockRejectedValue(new Error('model.listCloudModels timed out'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    expect(await screen.findByTestId('dream-models-cloud-error')).toHaveTextContent('TIMEOUT');
  });

  it('says the provider list is loading while it loads', async () => {
    listCloudModels.mockReturnValue(new Promise(() => undefined));
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    const select = await screen.findByTestId('dream-model-spine.sort');
    await waitFor(() => expect([...select.querySelectorAll('option')].some(o => o.disabled && /loading/i.test(o.textContent ?? ''))).toBe(true));
  });

  it('keeps showing a pin that is no longer in the lists', async () => {
    getRouting.mockResolvedValue(routing({ tasks: { 'spine.sort': { route: 'local', localModelId: 'gone-model' }, 'dream.consolidate': { route: 'auto' }, 'dream.interpret': { route: 'auto' } } }));
    render(<DreamModelsCard onInterpretLeg={vi.fn()} />);
    const select = await screen.findByTestId('dream-model-spine.sort') as HTMLSelectElement;
    expect(select.value).toBe('local:gone-model');
  });
});
