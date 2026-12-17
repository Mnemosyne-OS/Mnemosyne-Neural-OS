// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Forge 3D's two doors (doc 235 §5): the model's state, and the streamed
 * generation, which only ever forwards ITS OWN request's text and stops main
 * when the cartridge stops. No door downloads (rule of 2026-10-09).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forge3dActions } from './pluginForge3dActions';
import { actionRegistry } from '../pluginBridgeHandlers';

type Delta = { requestId: string; thought: string; answer: string; tokens: number };

describe('forge3d bridge actions', () => {
  let deltaListener: ((d: Delta) => void) | null;
  const off = vi.fn();
  const status = vi.fn();
  const generate = vi.fn();
  const cancel = vi.fn();
  beforeEach(() => {
    deltaListener = null;
    off.mockReset();
    status.mockReset();
    generate.mockReset();
    cancel.mockReset().mockResolvedValue({ success: true });
    (window as unknown as { mnemo: unknown }).mnemo = {
      forge3d: {
        status, generate, cancel,
        onDelta: (cb: (d: Delta) => void) => { deltaListener = cb; return off; },
      },
    };
  });

  it('are in the registry under model:infer, and no download is', () => {
    expect(actionRegistry['forge3d.status']?.permission).toBe('model:infer');
    expect(actionRegistry['forge3d.generate']?.permission).toBe('model:infer');
    expect(Object.keys(actionRegistry).filter((k) => k.startsWith('forge3d.')).sort()).toEqual(['forge3d.generate', 'forge3d.status']);
  });

  it('status answers the data, and a refusal throws its code', async () => {
    status.mockResolvedValueOnce({ success: true, data: { supported: true, ready: false, busy: false, downloadBytes: 9, reason: 'FORGE_NOT_INSTALLED' } });
    await expect(forge3dActions['forge3d.status']!.handler({ pluginId: 'p', payload: {} })).resolves.toMatchObject({ ready: false, downloadBytes: 9 });
    status.mockResolvedValueOnce({ success: false, error: 'boom' });
    await expect(forge3dActions['forge3d.status']!.handler({ pluginId: 'p', payload: {} })).rejects.toThrow('boom');
  });

  it('a stream already stopped when it arrives never reaches main', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(forge3dActions['forge3d.generate']!.handler({ pluginId: 'p', payload: { prompt: 'Create a lamp.' }, sendChunk: vi.fn(), signal: ctrl.signal })).rejects.toThrow('FORGE_STOPPED');
    expect(generate).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('generate refuses a plain invoke and an empty sentence', async () => {
    await expect(forge3dActions['forge3d.generate']!.handler({ pluginId: 'p', payload: { prompt: 'x' } })).rejects.toThrow('FORGE_NEEDS_STREAM');
    await expect(forge3dActions['forge3d.generate']!.handler({ pluginId: 'p', payload: { prompt: '  ' }, sendChunk: vi.fn() })).rejects.toThrow('FORGE_BAD_PROMPT');
    expect(generate).not.toHaveBeenCalled();
  });

  it('forwards only its own request\'s batches, as JSON chunks, and returns the end', async () => {
    const chunks: string[] = [];
    generate.mockImplementation(async (requestId: string) => {
      deltaListener!({ requestId: 'someone-else', thought: 'secret', answer: '', tokens: 1 });
      deltaListener!({ requestId, thought: 'plan', answer: '', tokens: 4 });
      deltaListener!({ requestId, thought: '', answer: '<html>', tokens: 9 });
      return { success: true, data: { finishReason: 'stop', outputTokens: 9 } };
    });
    const res = await forge3dActions['forge3d.generate']!.handler({ pluginId: '@mnemosyne-plugins/mnemo-forge-3d', payload: { prompt: 'Create a lamp.' }, sendChunk: (t) => chunks.push(t) });
    expect(res).toEqual({ finishReason: 'stop', outputTokens: 9 });
    expect(chunks.map((c) => JSON.parse(c))).toEqual([
      { thought: 'plan', answer: '', tokens: 4 },
      { thought: '', answer: '<html>', tokens: 9 },
    ]);
    expect(generate.mock.calls[0]![1]).toBe('Create a lamp.');
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('the request id is made by the bridge, never taken from the payload', async () => {
    generate.mockResolvedValue({ success: true, data: {} });
    await forge3dActions['forge3d.generate']!.handler({ pluginId: 'p', payload: { prompt: 'x', requestId: 'forged' }, sendChunk: vi.fn() });
    expect(generate.mock.calls[0]![0]).not.toBe('forged');
  });

  it('stopping the stream cancels that request in main, and a failure is thrown, not returned as data', async () => {
    const ctrl = new AbortController();
    let seenId = '';
    generate.mockImplementation(async (requestId: string) => {
      seenId = requestId;
      ctrl.abort();
      return { success: false, error: 'FORGE_STOPPED' };
    });
    await expect(forge3dActions['forge3d.generate']!.handler({ pluginId: 'p', payload: { prompt: 'x' }, sendChunk: vi.fn(), signal: ctrl.signal })).rejects.toThrow('FORGE_STOPPED');
    expect(cancel).toHaveBeenCalledWith(seenId);
    expect(off).toHaveBeenCalledTimes(1);
  });
});
