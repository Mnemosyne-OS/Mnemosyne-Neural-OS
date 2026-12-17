// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalLoadModal.test.tsx — the load ritual's stuck-forever bug: warmLocal()
 * was awaited with no timeout, and the Close button stays `disabled={!finished}`
 * with no backdrop-click or Escape dismissal — so a hang (a stuck sidecar
 * spawn, a corrupted weights file) trapped the user with literally no way out
 * short of restarting the app.
 *
 * ChatModelPill.test.ts never renders anything (pure-helper tests only), so
 * this whole state machine had zero coverage before this file.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { LocalLoadModal } from './ChatModelPill';

const t = (k: string) => k;
const option = { id: 'llama3-8b-q4', label: 'Llama 3 8B', group: 'local' as const, minRamGb: 6 };

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(window.mnemo.metrics.get).mockResolvedValue({
    cpuLoad: 0, memUsed: 50, memTotal: 16, memUsedBytes: 8 * 1024 ** 3,
  } as never);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('🚨 warmLocal() hanging must not trap the user forever', () => {
  it('transitions to the error stage and re-enables Close after the load timeout', async () => {
    // Never resolves — the exact shape of a stuck sidecar spawn.
    vi.mocked(window.mnemo.model.warmLocal).mockReturnValue(new Promise(() => {}));
    const onClose = vi.fn();

    render(<LocalLoadModal option={option} t={t} onDone={vi.fn()} onClose={onClose} />);

    // Let the RAM check resolve and the load stage begin.
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getByRole('button', { name: 'chat.modelLoadWorking' })).toBeDisabled();

    // Blow through the 300s load ceiling.
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });

    const closeBtn = screen.getByRole('button', { name: 'chat.modelLoadClose' });
    expect(closeBtn, 'Close stayed disabled after the load timed out').not.toBeDisabled();

    closeBtn.click();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not fire the timeout at all when the load finishes normally', async () => {
    vi.mocked(window.mnemo.model.warmLocal).mockResolvedValue({ success: true, loaded: true });
    const onDone = vi.fn();

    render(<LocalLoadModal option={option} t={t} onDone={onDone} onClose={vi.fn()} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    expect(screen.getByRole('button', { name: 'chat.modelLoadClose' })).not.toBeDisabled();
    expect(screen.queryByText(/timed out/i, { exact: false })).not.toBeInTheDocument();
  });
});
