// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PhraseMatteCard.test.tsx — the phrase matte's doors in Settings › Images
 * (doc 189 §4): no install offered without a card, the switch only once it is
 * installed, removal asked twice.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';
import PhraseMatteCard from './PhraseMatteCard';

const statusMock = vi.mocked(window.mnemo.phraseMatte.status);
const setEnabled = vi.mocked(window.mnemo.phraseMatte.setEnabled);
const remove = vi.mocked(window.mnemo.phraseMatte.remove);

const base: PhraseMatteStatus = {
  gpu: { name: 'NVIDIA GeForce RTX 4050 Laptop GPU', vramMb: 6141 },
  hardware: { ok: true, reason: null, haveMb: 6141, needMb: 5900 }, install: null, filesReady: false,
  downloadBytes: 4_933_347_610, partBytes: 0, enabled: false, installing: false,
  server: { warm: false, busy: false, lastError: null }, update: null,
};
const installed: PhraseMatteStatus = { ...base, install: { at: '2026-10-28T20:00:00Z', torch: '2.6.0+cu124' }, filesReady: true, downloadBytes: 0 };
const answer = (data: PhraseMatteStatus) => ({ success: true, data });

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('PhraseMatteCard', () => {
  it('🚨 without an NVIDIA card: the install is shown GREYED, and the line says why', async () => {
    statusMock.mockResolvedValueOnce(answer({ ...base, gpu: null, hardware: { ok: false, reason: 'NO_GPU', haveMb: null, needMb: 5900 } }));
    const install = vi.mocked(window.mnemo.phraseMatte.install);
    install.mockClear();
    render(<PhraseMatteCard />);
    const btn = await screen.findByTestId('phrase-matte-install') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(install).not.toHaveBeenCalled();
    expect(screen.getByTestId('phrase-matte-hardware')).toBeTruthy();
  });

  it('a card too small: greyed, and the line gives both sizes', async () => {
    statusMock.mockResolvedValueOnce(answer({ ...base, gpu: { name: 'RTX 3050', vramMb: 4096 }, hardware: { ok: false, reason: 'VRAM_TOO_SMALL', haveMb: 4096, needMb: 5900 } }));
    render(<PhraseMatteCard />);
    expect((await screen.findByTestId('phrase-matte-install') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('phrase-matte-hardware').textContent).toMatch(/4.*5[.,]8/);
  });

  it('with a card, not installed: the install says its size, and no switch is drawn', async () => {
    statusMock.mockResolvedValueOnce(answer(base));
    render(<PhraseMatteCard />);
    const btn = await screen.findByTestId('phrase-matte-install') as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(screen.getByText(/4\.9/)).toBeTruthy();
    expect(screen.queryByTestId('phrase-matte-hardware')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('installed: the switch is drawn off, and turning it on asks main', async () => {
    statusMock.mockResolvedValueOnce(answer(installed));
    setEnabled.mockResolvedValueOnce(answer({ ...installed, enabled: true }));
    render(<PhraseMatteCard />);
    const sw = await screen.findByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    await waitFor(() => expect(setEnabled).toHaveBeenCalledWith(true));
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true'));
  });

  it('removal is asked twice: the first click only arms it', async () => {
    statusMock.mockResolvedValueOnce(answer(installed));
    remove.mockResolvedValueOnce(answer(base));
    render(<PhraseMatteCard />);
    const btn = await screen.findByTestId('phrase-matte-remove');
    fireEvent.click(btn);
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('phrase-matte-remove'));
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('phrase-matte-install')).toBeTruthy();
  });

  it('a refused switch is said, and the switch stays where it was', async () => {
    statusMock.mockResolvedValueOnce(answer(installed));
    setEnabled.mockResolvedValueOnce({ success: false, error: 'PHRASE_MATTE_NOT_INSTALLED' });
    render(<PhraseMatteCard />);
    fireEvent.click(await screen.findByRole('switch'));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  });

  it('an unreadable status is said, with a retry', async () => {
    statusMock.mockResolvedValueOnce({ success: false, error: 'boom' });
    render(<PhraseMatteCard />);
    expect(await screen.findByText(/boom/)).toBeTruthy();
  });
});

describe('PhraseMatteCard install line', () => {
  it('🚨 a download in progress says how much has landed, never a frozen « 0 / 4,9 Go · 0 % »', async () => {
    statusMock.mockResolvedValueOnce(answer({ ...base, installing: true }));
    let push: ((p: { pct: number; stage: string; received?: number; total?: number }) => void) | null = null;
    vi.mocked(window.mnemo.phraseMatte.onInstallProgress).mockImplementationOnce((cb) => { push = cb; return () => {}; });
    render(<PhraseMatteCard />);
    await screen.findByTestId('phrase-matte-installing');
    act(() => { push!({ pct: 0, stage: 'download', received: 0, total: 4_933_347_610 }); });
    act(() => { push!({ pct: 2, stage: 'download', received: 154_596_010, total: 4_933_347_610 }); });
    const text = screen.getByTestId('phrase-matte-installing').textContent ?? '';
    expect(text).toMatch(/154|155|147/);
    expect(text).not.toMatch(/0 %/);
  });
});

describe('PhraseMatteCard pause and resume', () => {
  it('a paused download says what it holds, and the button resumes', async () => {
    statusMock.mockResolvedValueOnce(answer({ ...base, partBytes: 2_828_755_397 }));
    render(<PhraseMatteCard />);
    expect((await screen.findByTestId('phrase-matte-install')).textContent).toMatch(/Resume|Reprendre/);
    expect(screen.getByTestId('phrase-matte-paused').textContent).toMatch(/2[.,]8/);
  });

  it('🚨 the end of an install the card did not start reads main back, never spins on « Starting » forever', async () => {
    statusMock.mockResolvedValueOnce(answer({ ...base, installing: true }));
    statusMock.mockResolvedValueOnce(answer({ ...base, installing: false, partBytes: 2_828_755_397 }));
    let push: ((p: { pct: number; stage: string }) => void) | null = null;
    vi.mocked(window.mnemo.phraseMatte.onInstallProgress).mockImplementationOnce((cb) => { push = cb; return () => {}; });
    render(<PhraseMatteCard />);
    await screen.findByTestId('phrase-matte-installing');
    act(() => { push!({ pct: 100, stage: 'done' }); });
    expect(await screen.findByTestId('phrase-matte-paused')).toBeTruthy();
    expect(screen.queryByTestId('phrase-matte-installing')).toBeNull();
  });
});
