// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalLoadModal.memory.test.tsx — short of memory is a warning with levers,
 * never a wall.
 *
 * Field report 2026-09-27: the dialog refused Ministral 3 3B (2.1 GB of
 * weights) for having 4.7 GB free against « 5 GB » — it compared FREE memory to
 * the registry's floor on the machine's TOTAL — and offered only Close.
 */
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LocalLoadModal } from './ChatModelPill';

const t = (k: string) => k;
const option = {
  id: 'ministral3-3b-q4', label: 'Ministral 3 3B', group: 'local' as const,
  minRamGb: 5, weightsGb: 2.15,
};

function ram(freeGb: number, totalGb = 16) {
  vi.mocked(window.mnemo.model.getSystemRam).mockResolvedValue({ freeGb, totalGb });
}

beforeEach(() => {
  vi.mocked(window.mnemo.model.getSystemRam).mockReset();
  vi.mocked(window.mnemo.model.warmLocal).mockReset();
  vi.mocked(window.mnemo.model.warmLocal).mockResolvedValue({ success: true, loaded: true });
  vi.mocked(window.mnemo.runtime.list).mockResolvedValue({ success: true, data: { runtimes: [] } });
  vi.mocked(window.mnemo.runtime.otherApps).mockResolvedValue({ success: true, data: { apps: [] } });
});

describe('the memory check compares free memory to the WEIGHT of the file', () => {
  it('loads straight away when the weights fit — the machine floor is not a free-memory floor', async () => {
    ram(4.7); // the field case: 4.7 GB free, minRamGb 5, weights 2.15
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(window.mnemo.model.warmLocal).toHaveBeenCalledWith('ministral3-3b-q4'));
    expect(screen.queryByText('chat.modelLoadShort')).toBeNull();
  });

  it('an unreadable reading never blocks the load', async () => {
    vi.mocked(window.mnemo.model.getSystemRam).mockRejectedValue(new Error('no probe'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(window.mnemo.model.warmLocal).toHaveBeenCalled());
    warn.mockRestore();
  });

  it('an undeclared weight never blocks the load', async () => {
    ram(0.5);
    const { weightsGb: _drop, ...noWeight } = option;
    render(<LocalLoadModal option={noWeight} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(window.mnemo.model.warmLocal).toHaveBeenCalled());
  });
});

describe('short of memory: the levers, and « load anyway »', () => {
  it('stops before loading, shows the room, and « load anyway » loads', async () => {
    ram(1.2);
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    await screen.findByText('chat.modelLoadShort');
    expect(window.mnemo.model.warmLocal).not.toHaveBeenCalled();
    expect(screen.getByText('chat.memoryRoom.ours')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'chat.memoryRoom.loadAnyway' }));
    await waitFor(() => expect(window.mnemo.model.warmLocal).toHaveBeenCalledWith('ministral3-3b-q4'));
  });

  it('lists other programs, read only — no close button anywhere', async () => {
    ram(1.2);
    vi.mocked(window.mnemo.runtime.otherApps).mockResolvedValue({
      success: true, data: { apps: [{ name: 'chrome', bytes: 3.2 * 1024 ** 3, processes: 24 }] },
    });
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText('chrome')).toBeInTheDocument();
    expect(screen.getByText('3.2 GB')).toBeInTheDocument();
    expect(screen.getByText('chat.memoryRoom.othersHint')).toBeInTheDocument();
  });

  it('an unreadable program list is said, never shown as nothing to free', async () => {
    ram(1.2);
    vi.mocked(window.mnemo.runtime.otherApps).mockResolvedValue({ success: true, data: { apps: null } });
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText('chat.memoryRoom.othersUnreadable')).toBeInTheDocument();
    expect(screen.queryByText('chat.memoryRoom.othersNone')).toBeNull();
  });

  it('freeing idle models re-reads memory, and once it fits the button says « load »', async () => {
    ram(1.2);
    vi.mocked(window.mnemo.runtime.list).mockResolvedValue({
      success: true,
      data: { runtimes: [{ id: 'tts-qwen3', kind: 'tts-neural', detail: null, busy: false, approxBytes: 2e9, device: 'cuda' }] },
    } as never);
    vi.mocked(window.mnemo.runtime.unloadIdle).mockResolvedValue({
      success: true, data: { unloaded: ['tts-qwen3'], skipped: [], runtimes: [] },
    });
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    const freeIdle = await screen.findByRole('button', { name: 'chat.memoryRoom.freeIdle' });

    ram(3.4);
    fireEvent.click(freeIdle);
    await waitFor(() => expect(window.mnemo.runtime.unloadIdle).toHaveBeenCalled());
    expect(await screen.findByText('chat.memoryRoom.enough')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'chat.memoryRoom.load' })).toBeInTheDocument();
    expect(window.mnemo.model.warmLocal).not.toHaveBeenCalled();
  });
});

describe('one open dialog is ONE load, development double-run included', () => {
  // Field report 2026-09-27: ERR_LLM_LOAD_SUPERSEDED. The log showed two
  // warm-loads of the same GGUF 2 ms apart — React's development double effect
  // run started the load twice, and the second spawn superseded the first.
  it('calls warmLocal exactly once under StrictMode', async () => {
    ram(8);
    render(
      <StrictMode>
        <LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />
      </StrictMode>,
    );
    await waitFor(() => expect(window.mnemo.model.warmLocal).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 20));
    expect(window.mnemo.model.warmLocal).toHaveBeenCalledTimes(1);
  });
});

describe('cold verification follow-ups (T7, M21, M24, M25)', () => {
  const QWEN3 = { id: 'tts-qwen3', kind: 'tts-neural', detail: null, busy: false, approxBytes: 2e9, device: 'cuda' };

  it('the local model this load REPLACES counts as room — switching models is not « short »', async () => {
    ram(1.5);
    vi.mocked(window.mnemo.runtime.list).mockResolvedValue({
      success: true,
      data: { runtimes: [{ id: 'llm', kind: 'llm', detail: 'Qwen3.5-4B', busy: false, approxBytes: 2.7 * 1024 ** 3, device: 'cuda' }] },
    } as never);
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(window.mnemo.model.warmLocal).toHaveBeenCalled());
    expect(screen.queryByText('chat.modelLoadShort')).toBeNull();
  });

  it('unloading ONE model re-reads memory, and the button follows', async () => {
    ram(1.2);
    vi.mocked(window.mnemo.runtime.list).mockResolvedValue({ success: true, data: { runtimes: [QWEN3] } } as never);
    vi.mocked(window.mnemo.runtime.unload).mockResolvedValue({ success: true, data: { dropped: true, runtimes: [] } });
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    const unload = await screen.findByRole('button', { name: 'devDiagnostics.runtime.unload' });
    ram(3.4);
    unload.click();
    expect(await screen.findByText('chat.memoryRoom.enough')).toBeInTheDocument();
    expect(window.mnemo.runtime.unload).toHaveBeenCalledWith('tts-qwen3');
  });

  it('an unreadable list of our models is said, never shown as nothing loaded', async () => {
    ram(1.2);
    vi.mocked(window.mnemo.runtime.list).mockResolvedValue({ success: false, error: 'boom' });
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText('chat.memoryRoom.unreadable')).toBeInTheDocument();
    expect(screen.queryByText('devDiagnostics.runtime.empty')).toBeNull();
  });

  it('a model that refused to unload (busy) says so, it does not turn green', async () => {
    ram(1.2);
    vi.mocked(window.mnemo.runtime.list).mockResolvedValue({ success: true, data: { runtimes: [QWEN3] } } as never);
    vi.mocked(window.mnemo.runtime.unload).mockResolvedValue({ success: true, data: { dropped: false, runtimes: [QWEN3] } } as never);
    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={vi.fn()} />);
    (await screen.findByRole('button', { name: 'devDiagnostics.runtime.unload' })).click();
    expect(await screen.findByText('devDiagnostics.runtime.stillBusy')).toBeInTheDocument();
  });
});
