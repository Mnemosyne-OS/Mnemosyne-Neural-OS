// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The chat's far view right click during a listen (doc 31 §14.14, Tony
 * 2026-10-16: « faire comme l'orbe »): never out of Mnemosyne while a listen
 * runs (out there the orb wears no icon to stop it), the screen still offered,
 * as on her ring and on the menu of the orb fixed on the screen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';
import OrbPinMenu from './OrbPinMenu';
import { readScreenOrb } from './screenOrbStore';
import { requestOrbListen, resetOrbListenForTests } from './orbListenStore';
import { ORB_KEEP_EVENT } from './summonedOrbModel';

const item = (label: string) => screen.queryByRole('menuitem', { name: new RegExp(label) }) as HTMLButtonElement | null;
/** Main has said whether the orb is out: the two pin entries are live. */
const known = () => waitFor(() => expect(item(en.voice.floatOrb.pinScreen)?.disabled).toBe(false));

beforeEach(() => {
  localStorage.clear();
  resetOrbListenForTests();
  vi.mocked(window.mnemo.orbFloat.set).mockClear();
});
afterEach(() => { resetOrbListenForTests(); });

describe('OrbPinMenu during a listen', () => {
  it('« Sortir » is greyed with its reason, and does nothing', async () => {
    act(() => { requestOrbListen(); });
    render(<OrbPinMenu x={10} y={10} onClose={() => {}} />);
    await known();
    expect(item(en.voice.floatOrb.takeOut)).toBeNull();
    const out = item(en.voice.ringTools.detachListening);
    expect(out?.disabled).toBe(true);
    fireEvent.click(out as Element);
    expect(window.mnemo.orbFloat.set).not.toHaveBeenCalled();
  });

  it('« Fixer l’orbe à l’écran » stays offered, and pins her', async () => {
    act(() => { requestOrbListen(); });
    render(<OrbPinMenu x={10} y={10} onClose={() => {}} />);
    await known();
    fireEvent.click(item(en.voice.floatOrb.pinScreen) as Element);
    await waitFor(() => expect(readScreenOrb().open).toBe(true));
  });

  it('the orb already out: « Rentrer » stays offered during a listen (it brings her back in)', async () => {
    vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: true } });
    try {
      act(() => { requestOrbListen(); });
      render(<OrbPinMenu x={10} y={10} onClose={() => {}} />);
      await waitFor(() => expect(item(en.voice.floatOrb.return)?.disabled).toBe(false));
    } finally {
      vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: false } });
    }
  });

  it('« Rentrer » brings her back resting on the board, like « Ramener » (Tony, 2026-10-16)', async () => {
    vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: true } });
    const kept = vi.fn();
    window.addEventListener(ORB_KEEP_EVENT, kept);
    try {
      render(<OrbPinMenu x={10} y={10} onClose={() => {}} />);
      await waitFor(() => expect(item(en.voice.floatOrb.return)?.disabled).toBe(false));
      fireEvent.click(item(en.voice.floatOrb.return) as Element);
      await waitFor(() => expect(kept).toHaveBeenCalledTimes(1));
      expect(window.mnemo.orbFloat.set).toHaveBeenCalledWith(false);
    } finally {
      window.removeEventListener(ORB_KEEP_EVENT, kept);
      vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: false } });
    }
  });

  it('« Rentrer » refused by main: nothing is kept (she is still out)', async () => {
    vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: true } });
    vi.mocked(window.mnemo.orbFloat.set).mockResolvedValueOnce({ success: false, error: 'NO' } as never);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const kept = vi.fn();
    window.addEventListener(ORB_KEEP_EVENT, kept);
    try {
      render(<OrbPinMenu x={10} y={10} onClose={() => {}} />);
      await waitFor(() => expect(item(en.voice.floatOrb.return)?.disabled).toBe(false));
      fireEvent.click(item(en.voice.floatOrb.return) as Element);
      await waitFor(() => expect(warn).toHaveBeenCalled());
      expect(kept).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(ORB_KEEP_EVENT, kept);
      warn.mockRestore();
      vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: false } });
    }
  });

  it('no listen: « Sortir » as before', async () => {
    render(<OrbPinMenu x={10} y={10} onClose={() => {}} />);
    await known();
    expect(item(en.voice.floatOrb.takeOut)?.disabled).toBe(false);
  });
});
