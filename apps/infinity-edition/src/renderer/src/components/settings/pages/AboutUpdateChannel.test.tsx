// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AboutUpdateChannel.test — the card shows the channel main KEPT, never the
 * button that was pressed, and offers no choice on a channel it could not read.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import AboutUpdateChannel from './AboutUpdateChannel';

/** Pinned literally: the repo AND the `latest` path are both part of the promise. */
const LATEST_RELEASE_URL = 'https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/latest';

const getChannel = () => vi.mocked(window.mnemo.update.getChannel);
const setChannel = () => vi.mocked(window.mnemo.update.setChannel);

const checked = (id: string) => screen.getByTestId(id).getAttribute('aria-checked');

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

describe('the update channel card', () => {
  it('shows stable as chosen on a fresh install', async () => {
    getChannel().mockResolvedValue({ success: true, data: { channel: 'stable', active: true } });
    render(<AboutUpdateChannel />);
    await screen.findByTestId('about-update-channel');
    expect(checked('about-update-channel-stable')).toBe('true');
    expect(checked('about-update-channel-beta')).toBe('false');
    expect(screen.queryByTestId('about-update-channel-inactive')).toBeNull();
  });

  it('moves to beta once main answered that it kept it', async () => {
    getChannel().mockResolvedValue({ success: true, data: { channel: 'stable', active: true } });
    setChannel().mockResolvedValue({ success: true, data: { channel: 'beta', active: true } });
    render(<AboutUpdateChannel />);
    fireEvent.click(await screen.findByTestId('about-update-channel-beta'));
    expect(setChannel()).toHaveBeenCalledExactlyOnceWith('beta');
    await waitFor(() => expect(checked('about-update-channel-beta')).toBe('true'));
  });

  it('stays on the channel still on disk when the write failed, and says so', async () => {
    getChannel().mockResolvedValue({ success: true, data: { channel: 'stable', active: true } });
    setChannel().mockResolvedValue({ success: false, error: 'EACCES' });
    render(<AboutUpdateChannel />);
    fireEvent.click(await screen.findByTestId('about-update-channel-beta'));
    const err = await screen.findByTestId('about-update-channel-error');
    expect(err.textContent).toContain('EACCES');
    expect(checked('about-update-channel-stable')).toBe('true');
    expect(checked('about-update-channel-beta')).toBe('false');
  });

  it('does not ask main again for the channel already chosen', async () => {
    getChannel().mockResolvedValue({ success: true, data: { channel: 'beta', active: true } });
    render(<AboutUpdateChannel />);
    fireEvent.click(await screen.findByTestId('about-update-channel-beta'));
    expect(setChannel()).not.toHaveBeenCalled();
  });

  it('says when this build does not update itself', async () => {
    getChannel().mockResolvedValue({ success: true, data: { channel: 'stable', active: false } });
    render(<AboutUpdateChannel />);
    await screen.findByTestId('about-update-channel-inactive');
  });

  it('offers no choice when the channel could not be read', async () => {
    getChannel().mockResolvedValue({ success: false, error: 'boom' });
    render(<AboutUpdateChannel />);
    await screen.findByTestId('about-update-channel');
    expect(screen.queryByTestId('about-update-channel-stable')).toBeNull();
    expect(screen.queryByTestId('about-update-channel-beta')).toBeNull();
  });

  it('offers no choice when the call itself rejected', async () => {
    getChannel().mockRejectedValue(new Error('ipc down'));
    render(<AboutUpdateChannel />);
    await screen.findByTestId('about-update-channel');
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('getting the latest version by hand', () => {
  const checkNow = () => vi.mocked(window.mnemo.update.checkNow);

  async function clickCheck(answer: Awaited<ReturnType<typeof window.mnemo.update.checkNow>>) {
    getChannel().mockResolvedValue({ success: true, data: { channel: 'stable', active: true } });
    checkNow().mockResolvedValue(answer);
    render(<AboutUpdateChannel />);
    fireEvent.click(await screen.findByTestId('about-update-check-now'));
    return (await screen.findByTestId('about-update-check-result')).textContent ?? '';
  }

  it('names the version found and asks main exactly once', async () => {
    const line = await clickCheck({ success: true, data: { status: 'available', version: '2.4.0' } });
    expect(line).toContain('2.4.0');
    expect(checkNow()).toHaveBeenCalledTimes(1);
  });

  it('says up to date with the running version', async () => {
    expect(await clickCheck({ success: true, data: { status: 'upToDate', version: '2.4.0' } })).toContain('2.4.0');
  });

  it('says why the check failed', async () => {
    expect(await clickCheck({ success: false, error: 'CHECK_TIMEOUT' })).toContain('CHECK_TIMEOUT');
  });

  it('opens the latest release page, even on a build that does not update itself', async () => {
    getChannel().mockResolvedValue({ success: true, data: { channel: 'stable', active: false } });
    render(<AboutUpdateChannel />);
    fireEvent.click(await screen.findByTestId('about-update-open-latest'));
    expect(window.mnemo.openExternal).toHaveBeenCalledWith(LATEST_RELEASE_URL);
  });
});
