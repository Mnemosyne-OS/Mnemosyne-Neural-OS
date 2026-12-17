// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * [DOC-214 D1, D4] A cartridge asks for the chat's loading ritual: the host
 * draws the same dialog WITHOUT saving the model config (the chat keeps its
 * model), and answers the caller once the person is done.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import OrbModelLoadHost from './OrbModelLoadHost';
import { localOption, requestLoadRitual } from '../../../lib/modelLoadRitual';
import { LocalLoadModal } from '../../widgets/chat/ChatModelPill';
import { ORB_MODEL_LOAD_EVENT } from './orbRingToolsModel';

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(window.mnemo.model.saveConfig).mockClear();
  vi.mocked(window.mnemo.model.warmLocal).mockReset();
  vi.mocked(window.mnemo.model.getSystemRam).mockResolvedValue({ freeGb: 30, totalGb: 32 } as never);
  vi.mocked(window.mnemo.runtime.list).mockResolvedValue({ success: true, data: { runtimes: [] } } as never);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('requestLoadRitual', () => {
  it('says no host heard it when no canvas is mounted, never « loaded »', async () => {
    await expect(requestLoadRitual(localOption({ id: 'm' }))).resolves.toEqual({ loaded: false, cancelled: false, error: 'NO_RITUAL_HOST' });
  });

  it('loads for the caller only: no saveConfig, no modelChanged, answered loaded', async () => {
    vi.mocked(window.mnemo.model.warmLocal).mockResolvedValue({ success: true, loaded: true });
    const changed = vi.fn();
    window.addEventListener('mnemo:modelChanged', changed);
    render(<OrbModelLoadHost />);
    let result: unknown;
    await act(async () => {
      void requestLoadRitual(localOption({ id: 'qwen3-4b', label: 'Qwen3 4B', sizeBytes: 2 * 1024 ** 3 })).then((r) => { result = r; });
      await flush();
    });
    expect(window.mnemo.model.warmLocal).toHaveBeenCalledWith('qwen3-4b');
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(result).toEqual({ loaded: true, cancelled: false, error: null });
    expect(window.mnemo.model.saveConfig).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    window.removeEventListener('mnemo:modelChanged', changed);
  });

  it('refuses a second request while the dialog is open', async () => {
    vi.mocked(window.mnemo.model.warmLocal).mockReturnValue(new Promise(() => {}));
    render(<OrbModelLoadHost />);
    await act(async () => {
      void requestLoadRitual(localOption({ id: 'a' }));
      await flush();
    });
    await expect(requestLoadRitual(localOption({ id: 'b' }))).resolves.toMatchObject({ loaded: false, error: 'RITUAL_BUSY' });
  });

  it('a failed load is answered with the error the dialog showed, not as a cancel', async () => {
    vi.mocked(window.mnemo.model.warmLocal).mockResolvedValue({ success: false, error: 'boom' });
    render(<OrbModelLoadHost />);
    let result: { loaded: boolean; cancelled: boolean; error: string | null } | undefined;
    await act(async () => {
      void requestLoadRitual(localOption({ id: 'c' })).then((r) => { result = r; });
      await flush();
    });
    await act(async () => { screen.getByRole('button', { name: /close|modelLoadClose|Fermer/i }).click(); await flush(); });
    expect(result?.loaded).toBe(false);
    expect(result?.cancelled).toBe(false);
    expect(result?.error).toBeTruthy();
  });

  it('a load picked on the orb ring while a cartridge waits answers the cartridge « cancelled »', async () => {
    vi.mocked(window.mnemo.model.warmLocal).mockReturnValue(new Promise(() => {}));
    render(<OrbModelLoadHost />);
    let result: unknown;
    await act(async () => {
      void requestLoadRitual(localOption({ id: 'caller' })).then((r) => { result = r; });
      await flush();
    });
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ORB_MODEL_LOAD_EVENT, { detail: localOption({ id: 'ring' }) }));
      await flush();
    });
    expect(result).toEqual({ loaded: false, cancelled: true, error: null });
  });

  it('a host that goes away answers « cancelled » instead of leaving the caller waiting', async () => {
    vi.mocked(window.mnemo.model.warmLocal).mockReturnValue(new Promise(() => {}));
    const view = render(<OrbModelLoadHost />);
    let result: unknown;
    await act(async () => {
      void requestLoadRitual(localOption({ id: 'd' })).then((r) => { result = r; });
      await flush();
    });
    view.unmount();
    await act(async () => { await flush(); });
    expect(result).toEqual({ loaded: false, cancelled: true, error: null });
  });
});

describe('LocalLoadModal persist (the chat and the ring keep saving)', () => {
  it('persist by default: the model config is saved and announced', async () => {
    vi.mocked(window.mnemo.model.warmLocal).mockResolvedValue({ success: true, loaded: true });
    const changed = vi.fn();
    window.addEventListener('mnemo:modelChanged', changed);
    render(<LocalLoadModal option={localOption({ id: 'e' })} t={(k) => k} onDone={vi.fn()} onClose={vi.fn()} />);
    await act(async () => { await flush(); });
    expect(window.mnemo.model.saveConfig).toHaveBeenCalledWith({ llmModel: 'e' });
    expect(changed).toHaveBeenCalledOnce();
    window.removeEventListener('mnemo:modelChanged', changed);
  });
});
