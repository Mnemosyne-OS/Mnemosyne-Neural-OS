// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WhatsNewHost.test.tsx — the wiring: what main says decides, a close is
 * recorded, and the dev preview writes nothing.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import WhatsNewHost from './WhatsNewHost';
import { WHATS_NEW_CLOSED_EVENT, type WhatsNewClosedDetail } from './whatsNewModel';
import { setDevMode, setDevFlag, DEV_FLAG_WHATS_NEW } from '../../lib/devMode';

const page: WhatsNewPage = {
  version: '1.4.4', locale: 'en', date: '2026-09-02', title: 'The Whole Document', intro: '',
  sections: [{ category: 'added', heading: 'Added', items: [{ lead: 'Lead.', text: 'Text.' }] }],
};

function answer(over: Partial<WhatsNewStatus> = {}): void {
  window.mnemo.whatsNew.status = vi.fn().mockResolvedValue({
    success: true,
    data: {
      version: '1.4.4', seenVersion: null, show: true,
      page, pageVersion: '1.4.4', pageLocale: 'en', folder: 'C:/notes',
      ...over,
    },
  });
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  window.mnemo.whatsNew.update = vi.fn().mockResolvedValue({ success: true, data: { seenVersion: '1.4.4' } });
});

describe('WhatsNewHost', () => {
  it('🚨 a failed status reaches the JOURNAL, not only DevTools', async () => {
    // Doc 105 §9: a renderer console.warn reaches no file, so "the modal never
    // showed" would read like "it was never asked". A mutant that dropped the
    // logs.error call left every test green (verifier pass, 2026-09-25).
    window.mnemo.whatsNew.status = vi.fn().mockResolvedValue({ success: false, error: 'DISK_LOCKED' });
    const logError = vi.fn();
    window.mnemo.logs = { ...(window.mnemo.logs ?? {}), error: logError } as typeof window.mnemo.logs;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<WhatsNewHost />);
    await waitFor(() => expect(logError).toHaveBeenCalledWith('[whats-new] status failed: DISK_LOCKED'));
    warn.mockRestore();
  });

  it('shows the notes when main says so, in the UI language', async () => {
    answer();
    render(<WhatsNewHost />);
    expect(await screen.findByTestId('whats-new-modal')).toBeTruthy();
    expect(window.mnemo.whatsNew.status).toHaveBeenCalledWith('en');
  });

  it('shows nothing when main says the version was seen', async () => {
    answer({ show: false, seenVersion: '1.4.4' });
    render(<WhatsNewHost />);
    await waitFor(() => expect(window.mnemo.whatsNew.status).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('whats-new-modal')).toBeNull();
  });

  it('a close records the version as seen, and the modal does not return', async () => {
    answer();
    render(<WhatsNewHost />);
    await screen.findByTestId('whats-new-modal');
    fireEvent.click(screen.getByTestId('whats-new-got-it'));
    expect(window.mnemo.whatsNew.update).toHaveBeenCalledWith({ markSeen: true });
    expect(screen.queryByTestId('whats-new-modal')).toBeNull();
  });

  it('tells the waiting modals how the notes closed: by the person, or by an app: link', async () => {
    const heard: WhatsNewClosedDetail[] = [];
    const listen = (e: Event): void => { heard.push((e as CustomEvent<WhatsNewClosedDetail>).detail); };
    window.addEventListener(WHATS_NEW_CLOSED_EVENT, listen);
    answer({ page: { ...page, sections: [{ category: 'added', heading: 'Added', items: [
      { lead: 'Partners.', text: '[Become a partner](app:partner-contact)' },
    ] }] } });
    const { unmount } = render(<WhatsNewHost />);
    await screen.findByTestId('whats-new-modal');
    fireEvent.click(screen.getByRole('button', { name: 'Become a partner' }));
    unmount();
    answer();
    render(<WhatsNewHost />);
    await screen.findByTestId('whats-new-modal');
    fireEvent.click(screen.getByTestId('whats-new-got-it'));
    window.removeEventListener(WHATS_NEW_CLOSED_EVENT, listen);
    expect(heard).toEqual([{ via: 'action' }, { via: 'close' }]);
  });

  it('a failed status call is logged and shows nothing', async () => {
    window.mnemo.whatsNew.status = vi.fn().mockResolvedValue({ success: false, error: 'boom' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<WhatsNewHost />);
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(screen.queryByTestId('whats-new-modal')).toBeNull();
  });
});

describe('WhatsNewHost — dev preview', () => {
  it('forces the notes up although the version was seen, and writes NOTHING on close', async () => {
    answer({ show: false, seenVersion: '1.4.4' });
    setDevMode(true);
    setDevFlag(DEV_FLAG_WHATS_NEW, true);
    render(<WhatsNewHost />);
    expect(await screen.findByTestId('whats-new-modal')).toBeTruthy();
    expect(screen.getByTestId('whats-new-dev-note')).toBeTruthy();
    fireEvent.click(screen.getByTestId('whats-new-got-it'));
    expect(screen.queryByTestId('whats-new-modal')).toBeNull();
    expect(window.mnemo.whatsNew.update).not.toHaveBeenCalled();
  });

  it('the flag alone, without dev mode, forces nothing', async () => {
    answer({ show: false, seenVersion: '1.4.4' });
    setDevFlag(DEV_FLAG_WHATS_NEW, true);
    render(<WhatsNewHost />);
    await waitFor(() => expect(window.mnemo.whatsNew.status).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('whats-new-modal')).toBeNull();
  });

  it('flipping the flag off and on brings a closed preview back', async () => {
    answer({ show: false, seenVersion: '1.4.4' });
    setDevMode(true);
    setDevFlag(DEV_FLAG_WHATS_NEW, true);
    render(<WhatsNewHost />);
    await screen.findByTestId('whats-new-modal');
    fireEvent.click(screen.getByTestId('whats-new-close'));
    expect(screen.queryByTestId('whats-new-modal')).toBeNull();
    act(() => { setDevFlag(DEV_FLAG_WHATS_NEW, false); });
    act(() => { setDevFlag(DEV_FLAG_WHATS_NEW, true); });
    expect(await screen.findByTestId('whats-new-modal')).toBeTruthy();
  });

  it('with no page at all there is nothing to force', async () => {
    answer({ show: false, page: null, pageVersion: null, pageLocale: null });
    setDevMode(true);
    setDevFlag(DEV_FLAG_WHATS_NEW, true);
    render(<WhatsNewHost />);
    await waitFor(() => expect(window.mnemo.whatsNew.status).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('whats-new-modal')).toBeNull();
  });
});
