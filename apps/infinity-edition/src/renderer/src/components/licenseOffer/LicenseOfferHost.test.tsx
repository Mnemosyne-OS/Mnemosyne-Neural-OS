// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LicenseOfferHost.test.tsx — the wiring: eligibility written at status time,
 * the wait for the notes to close, the retirement, and the dev preview.
 *
 * The model is tested on its own; this is the seam no dev machine ever shows
 * (every one of them is a licence holder or a fresh profile).
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import LicenseOfferHost from './LicenseOfferHost';
import { LICENSE_OFFER_KEY, LICENSE_OFFER_ORIGIN_KEY } from './licenseOfferModel';
import { queueFarViewIntro, doneFarViewIntro } from '../canvas/farViewIntroStore';
import { WHATS_NEW_CLOSED_EVENT } from '../whatsNew/whatsNewModel';
import { LICENSE_STATUS_KEY } from '../widgets/wallet/walletShared';
import { setDevMode, setDevFlag, DEV_FLAG_LICENSE_OFFER } from '../../lib/devMode';

const page = { version: '1.8.0' } as unknown as WhatsNewPage;

function answer(over: Partial<WhatsNewStatus> = {}): void {
  window.mnemo.whatsNew.status = vi.fn().mockResolvedValue({
    success: true,
    data: {
      version: '1.8.0', seenVersion: '1.7.0', show: true,
      page, pageVersion: '1.8.0', pageLocale: 'en', folder: null,
      ...over,
    },
  });
}

const closeNotes = (): void => { act(() => { window.dispatchEvent(new Event(WHATS_NEW_CLOSED_EVENT)); }); };

// Warm the lazy dialog so "not on screen" means not rendered, not still loading.
beforeAll(async () => { await import('./LicenseOfferDialog'); });

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  window.mnemo.licenseRequest = {
    request: vi.fn().mockResolvedValue({ success: true, data: { status: 'sent' } }),
    requestStatus: vi.fn().mockResolvedValue({ success: true, data: { status: 'idle' } }),
    offerDeclined: vi.fn().mockResolvedValue({ success: true }),
  } as unknown as typeof window.mnemo.licenseRequest;
});

describe('LicenseOfferHost', () => {
  it('marks an updating install eligible, waits for the notes, then offers', async () => {
    answer();
    render(<LicenseOfferHost />);
    await waitFor(() => expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('eligible'));
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
    closeNotes();
    expect(await screen.findByTestId('license-offer-dialog')).toBeTruthy();
  });

  it('stays down when the notes closed to open another window (« Become a partner »), and keeps its mark', async () => {
    answer();
    render(<LicenseOfferHost />);
    await waitFor(() => expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('eligible'));
    act(() => { window.dispatchEvent(new CustomEvent(WHATS_NEW_CLOSED_EVENT, { detail: { via: 'action' } })); });
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
    // Next launch shows it: the mark is still there.
    expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('eligible');
  });

  // Tony, 2026-10-23: « un profil neuf peut avoir la modale aussi ».
  it('offers it to a new profile too (running version already seen), marked as such', async () => {
    answer({ show: false, seenVersion: '1.8.0' });
    render(<LicenseOfferHost />);
    expect(await screen.findByTestId('license-offer-dialog')).toBeTruthy();
    expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('eligible');
    expect(localStorage.getItem(LICENSE_OFFER_ORIGIN_KEY)).toBe('new-profile');
  });

  // App queues the introduction before the profile flips, so it is pending at mount.
  it('waits for the far view introduction of a new profile to close', async () => {
    queueFarViewIntro();
    answer({ show: false, seenVersion: '1.8.0' });
    render(<LicenseOfferHost />);
    await waitFor(() => expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('eligible'));
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
    act(() => { doneFarViewIntro(); });
    expect(await screen.findByTestId('license-offer-dialog')).toBeTruthy();
  });

  it('an introduction queued after mount holds it back as well', async () => {
    answer({ show: false, seenVersion: '1.8.0' });
    render(<LicenseOfferHost />);
    act(() => { queueFarViewIntro(); });
    await waitFor(() => expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('eligible'));
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
    act(() => { doneFarViewIntro(); });
    expect(await screen.findByTestId('license-offer-dialog')).toBeTruthy();
  });

  it('a new profile’s request is tagged as such for the Console', async () => {
    answer({ show: false, seenVersion: '1.8.0' });
    render(<LicenseOfferHost />);
    await sendForm();
    const note = (window.mnemo.licenseRequest.request as ReturnType<typeof vi.fn>).mock.calls[0]![0].note as string;
    expect(note.split('\n')[0]).toBe('Source: new-profile (1.8.0)');
  });

  // A mark written before 2026-10-23 has no origin: it came from an update.
  it('a mark without an origin is an early tester’s', async () => {
    localStorage.setItem(LICENSE_OFFER_KEY, 'eligible');
    answer({ show: false, seenVersion: '1.8.0' });
    render(<LicenseOfferHost />);
    await sendForm();
    const note = (window.mnemo.licenseRequest.request as ReturnType<typeof vi.fn>).mock.calls[0]![0].note as string;
    expect(note.split('\n')[0]).toBe('Source: early-tester (1.8.0)');
  });

  it('a mark from an earlier launch shows it even when this launch is no update', async () => {
    localStorage.setItem(LICENSE_OFFER_KEY, 'eligible');
    answer({ show: false, seenVersion: '1.8.0' });
    render(<LicenseOfferHost />);
    expect(await screen.findByTestId('license-offer-dialog')).toBeTruthy();
  });

  it('never shows to a licence holder, and retires the mark', async () => {
    localStorage.setItem(LICENSE_STATUS_KEY, 'active');
    answer();
    render(<LicenseOfferHost />);
    await waitFor(() => expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('retired'));
    expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
  });

  // 02/11: the wallet's cached verdict was wiped with localStorage, and the
  // offer came up for a licence holder. Main's answer wins over the cache.
  it('never shows when main holds a licence, even with no cached verdict', async () => {
    const getStatus = window.mnemo.license.getStatus;
    window.mnemo.license.getStatus = vi.fn().mockResolvedValue({ success: true, data: { licensed: true, source: 'NFT' } });
    try {
      answer();
      render(<LicenseOfferHost />);
      await waitFor(() => expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('retired'));
      closeNotes();
      await act(async () => { await new Promise(r => setTimeout(r, 50)); });
      expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
    } finally {
      window.mnemo.license.getStatus = getStatus;
    }
  });

  it('"later" retires it for good', async () => {
    answer();
    const { unmount } = render(<LicenseOfferHost />);
    closeNotes();
    fireEvent.click(await screen.findByTestId('license-offer-later'));
    expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
    expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('retired');
    unmount();
    render(<LicenseOfferHost />);
    closeNotes();
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
  });

  /** Opens the form from the offer and sends it. */
  async function sendForm(): Promise<void> {
    fireEvent.click(await screen.findByTestId('license-offer-request'));
    const inputs = screen.getAllByRole('textbox');
    fireEvent.change(inputs[0]!, { target: { value: 'Ana Lopez' } });
    fireEvent.change(inputs[1]!, { target: { value: 'Notes de cours, et la mémoire de toutes mes lectures du semestre' } });
    fireEvent.click(screen.getByTestId('license-request-profile-user'));
    fireEvent.click(screen.getByText(/licenseRequest\.form\.submit|Request|Demander/i, { selector: 'button' }));
    await waitFor(() => expect(window.mnemo.licenseRequest.request).toHaveBeenCalled());
  }

  it('sends the request tagged with its source, then the confirmation with the 24 h promise', async () => {
    answer();
    render(<LicenseOfferHost />);
    closeNotes();
    await sendForm();
    const note = (window.mnemo.licenseRequest.request as ReturnType<typeof vi.fn>).mock.calls[0]![0].note as string;
    expect(note.split('\n')[0]).toBe('Source: early-tester (1.8.0)');
    await waitFor(() => expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('retired'));
    expect((await screen.findByTestId('license-offer-done')).textContent).toMatch(/24 h/);
    expect(screen.getByTestId('license-offer-star')).toBeTruthy();
    expect(screen.getByTestId('license-offer-follow')).toBeTruthy();
  });

  it('a request queued offline is told as queued, never as sent', async () => {
    window.mnemo.licenseRequest.request = vi.fn().mockResolvedValue({ success: true, data: { status: 'queued' } });
    answer();
    render(<LicenseOfferHost />);
    closeNotes();
    await sendForm();
    expect((await screen.findByTestId('license-offer-done')).textContent).toMatch(/offline/i);
  });

  it('the support links open GitHub, X and Discord, and the heart sends nothing', async () => {
    window.mnemo.openExternal = vi.fn().mockResolvedValue(undefined);
    answer();
    render(<LicenseOfferHost />);
    closeNotes();
    await sendForm();
    fireEvent.click(await screen.findByTestId('license-offer-star'));
    fireEvent.click(screen.getByTestId('license-offer-follow'));
    fireEvent.click(screen.getByTestId('license-offer-discord'));
    const calls = (window.mnemo.openExternal as ReturnType<typeof vi.fn>).mock.calls.map(c => c[0]);
    expect(calls[0]).toMatch(/github\.com/);
    expect(calls[1]).toMatch(/x\.com/);
    expect(calls[2]).toMatch(/discord/);
    fireEvent.click(screen.getByTestId('license-offer-heart'));
    expect(window.mnemo.openExternal).toHaveBeenCalledTimes(3);
    expect(window.mnemo.licenseRequest.request).toHaveBeenCalledTimes(1);
  });

  it('Escape on an unsent form steps back instead of retiring', async () => {
    answer();
    render(<LicenseOfferHost />);
    closeNotes();
    fireEvent.click(await screen.findByTestId('license-offer-request'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(await screen.findByTestId('license-offer-request')).toBeTruthy();
    expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('eligible');
  });

  it('"not interested" ticked counts ONE decline, whichever close is used', async () => {
    answer();
    render(<LicenseOfferHost />);
    closeNotes();
    fireEvent.click(await screen.findByTestId('license-offer-not-interested'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
    expect(window.mnemo.licenseRequest.offerDeclined).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBe('retired');
  });

  it('a close without the box ticked counts nothing', async () => {
    answer();
    render(<LicenseOfferHost />);
    closeNotes();
    fireEvent.click(await screen.findByTestId('license-offer-later'));
    expect(window.mnemo.licenseRequest.offerDeclined).not.toHaveBeenCalled();
  });

  it('a ticked box does not count once the request was sent (the offer was answered)', async () => {
    answer();
    render(<LicenseOfferHost />);
    closeNotes();
    fireEvent.click(await screen.findByTestId('license-offer-not-interested'));
    await sendForm();
    await screen.findByTestId('license-offer-done');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(window.mnemo.licenseRequest.offerDeclined).not.toHaveBeenCalled();
  });

  it('the dev preview sends no decline', async () => {
    setDevMode(true);
    setDevFlag(DEV_FLAG_LICENSE_OFFER, true);
    answer({ show: false, seenVersion: '1.8.0' });
    render(<LicenseOfferHost />);
    fireEvent.click(await screen.findByTestId('license-offer-not-interested'));
    fireEvent.click(screen.getByTestId('license-offer-later'));
    expect(window.mnemo.licenseRequest.offerDeclined).not.toHaveBeenCalled();
  });

  it('the dev preview shows it to anyone and writes nothing', async () => {
    setDevMode(true);
    setDevFlag(DEV_FLAG_LICENSE_OFFER, true);
    localStorage.setItem(LICENSE_STATUS_KEY, 'active');
    answer({ show: false, seenVersion: '1.8.0' });
    render(<LicenseOfferHost />);
    fireEvent.click(await screen.findByTestId('license-offer-later'));
    expect(screen.queryByTestId('license-offer-dialog')).toBeNull();
    expect(localStorage.getItem(LICENSE_OFFER_KEY)).toBeNull();
  });
});
