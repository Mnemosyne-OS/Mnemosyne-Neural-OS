// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RetiredXttsNotice — Settings › Voice says why XTTS left, keeps the voice,
 * and frees the disk only on a confirmed click (doc 31 §13.6).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { RetiredXttsNotice } from './RetiredXttsNotice';
import { RETIRED_NOTICE_KEY } from '../../../widgets/chat/localTtsEngines';

const t = (k: string) => k;

beforeEach(() => {
  localStorage.clear();
  vi.mocked(window.mnemo.tts.xttsLeftover).mockReset();
  vi.mocked(window.mnemo.tts.xttsFree).mockReset();
});

describe('RetiredXttsNotice', () => {
  it('draws nothing when XTTS is not on the disk and no choice was left without an engine', async () => {
    vi.mocked(window.mnemo.tts.xttsLeftover).mockResolvedValue({ success: true, data: { bytes: null } });
    const { container } = render(<RetiredXttsNotice t={t} />);
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toBe('');
  });

  it('says what is still on the disk, and frees it on the SECOND click only', async () => {
    vi.mocked(window.mnemo.tts.xttsLeftover).mockResolvedValue({ success: true, data: { bytes: 7 * 1024 ** 3 } });
    vi.mocked(window.mnemo.tts.xttsFree).mockResolvedValue({ success: true, data: { freedBytes: 7 * 1024 ** 3 } });
    render(<RetiredXttsNotice t={t} />);
    const button = await screen.findByText('voice.xttsFree');
    expect(screen.getByText('voice.retiredTitle')).toBeTruthy();
    expect(screen.getByText('voice.xttsLeftover')).toBeTruthy();
    fireEvent.click(button);
    expect(window.mnemo.tts.xttsFree).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('voice.xttsFreeConfirm'));
    await waitFor(() => expect(screen.getByText('voice.xttsFreed')).toBeTruthy());
    expect(window.mnemo.tts.xttsFree).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('voice.xttsFree')).toBeNull();
  });

  it('says a refused removal instead of claiming it', async () => {
    vi.mocked(window.mnemo.tts.xttsLeftover).mockResolvedValue({ success: true, data: { bytes: 5_000_000_000 } });
    vi.mocked(window.mnemo.tts.xttsFree).mockResolvedValue({ success: false, error: 'EBUSY' });
    render(<RetiredXttsNotice t={t} />);
    fireEvent.click(await screen.findByText('voice.xttsFree'));
    fireEvent.click(screen.getByText('voice.xttsFreeConfirm'));
    await waitFor(() => expect(screen.getByText(/EBUSY/)).toBeTruthy());
    expect(screen.queryByText('voice.xttsFreed')).toBeNull();
  });

  it('tells a person whose choice found no cloning engine that Piper reads meanwhile', async () => {
    localStorage.setItem(RETIRED_NOTICE_KEY, 'xtts');
    vi.mocked(window.mnemo.tts.xttsLeftover).mockResolvedValue({ success: true, data: { bytes: null } });
    render(<RetiredXttsNotice t={t} />);
    expect(await screen.findByText('voice.retiredNoEngine')).toBeTruthy();
    expect(screen.queryByText('voice.xttsFree')).toBeNull();
  });
});
