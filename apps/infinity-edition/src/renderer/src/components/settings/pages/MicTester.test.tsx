// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MicTester.test.tsx — the microphone that outlived the page.
 *
 * Switching input device while a test runs stops the meter and re-`start()`s it
 * 60 ms later. That timeout was untracked, so leaving Settings inside that
 * window ran `start()` on a component whose cleanup had ALREADY run: the new
 * `getUserMedia` stream was assigned to a ref nothing would ever read again,
 * and the rAF loop it kicks off had no cancel left. The recording light stays
 * on until the app quits.
 *
 * The same hole exists without any timer: a `getUserMedia` that resolves after
 * the page is gone has to hang up on itself.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MicTester } from './MicTester';

vi.mock('../../widgets/chat/micDevice', () => ({
  listMicrophones: vi.fn().mockResolvedValue([
    { deviceId: 'a', label: 'Mic A', kind: 'audioinput' },
    { deviceId: 'b', label: 'Mic B', kind: 'audioinput' },
  ]),
  readMicDeviceId: () => '',
  writeMicDeviceId: vi.fn(),
  micConstraints: () => ({ audio: true }),
  // The registry is exercised in micDevice.test.ts; here it would only stand
  // between this test and the fake stream it already installs.
  openMic: () => navigator.mediaDevices.getUserMedia({ audio: true }),
}));

/** A stream whose tracks report whether anyone stopped them. */
function fakeStream() {
  const track = { stop: vi.fn(), kind: 'audio' };
  return { stream: { getTracks: () => [track] } as unknown as MediaStream, track };
}

const t = (key: string) => key;
const getUserMedia = vi.fn();

beforeEach(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: () => {}, writable: true });
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia, enumerateDevices: vi.fn().mockResolvedValue([]) },
    configurable: true,
  });
  // A minimal AudioContext: the meter only needs an analyser it can poll.
  (window as unknown as { AudioContext: unknown }).AudioContext = class {
    createMediaStreamSource() { return { connect: () => {} }; }
    createAnalyser() { return { fftSize: 1024, getByteTimeDomainData: () => {} }; }
    close() { return Promise.resolve(); }
  };
  getUserMedia.mockReset();
});

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('MicTester lifecycle', () => {
  it('stops the stream when the page leaves while the meter is running', async () => {
    const { stream, track } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    const view = render(<MicTester t={t} />);

    await userEvent.click(screen.getByRole('button'));
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(track.stop).toHaveBeenCalled();
  });

  it('does not open a microphone the unmounted page can never close', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const first = fakeStream();
    getUserMedia.mockResolvedValue(first.stream);
    const view = render(<MicTester t={t} />);

    await user.click(screen.getByRole('button'));
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    // Switch device: stop now, restart in 60 ms. The picker opens on its
    // current value, which is the "system default" entry.
    await user.click(await screen.findByText('voice.micDefault'));
    await user.click(await screen.findByText('Mic B'));

    // ...and leave before the restart fires.
    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });

    // The restart was cancelled with the rest of the page. One call, ever.
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('hangs up on a stream that arrives after the page is gone', async () => {
    const late = fakeStream();
    let resolveStream: ((s: MediaStream) => void) | null = null;
    getUserMedia.mockImplementation(() => new Promise<MediaStream>(res => { resolveStream = res; }));
    const view = render(<MicTester t={t} />);

    await userEvent.click(screen.getByRole('button'));
    expect(resolveStream).not.toBeNull();

    view.unmount();
    await act(async () => { resolveStream?.(late.stream); await Promise.resolve(); });

    // Nothing on the page can reach this stream any more, so it stops itself.
    expect(late.track.stop).toHaveBeenCalled();
  });

  it('says « no signal » in 12 px, the diagnosis of a dead microphone (voix-texte-10px)', async () => {
    // A silent input: every sample sits on the 128 midline.
    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      createMediaStreamSource() { return { connect: () => {} }; }
      createAnalyser() { return { fftSize: 1024, getByteTimeDomainData: (d: Uint8Array) => { d.fill(128); } }; }
      close() { return Promise.resolve(); }
    };
    const { stream } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    render(<MicTester t={t} />);

    await userEvent.click(screen.getByRole('button'));
    const line = await screen.findByText('voice.micNoSignal');
    expect(line.style.fontSize).toBe('12px');
  });

  it('still works on a second mount — the "gone" flag is re-armed, not one-way', async () => {
    const first = fakeStream();
    getUserMedia.mockResolvedValue(first.stream);
    render(<MicTester t={t} />).unmount();

    // React remounts an effect after its cleanup (StrictMode does it every
    // time). A flag that only ever goes true would leave the meter dead here.
    const second = fakeStream();
    getUserMedia.mockResolvedValue(second.stream);
    render(<MicTester t={t} />);
    await userEvent.click(screen.getByRole('button'));

    await waitFor(() => expect(screen.getByText('voice.micSpeak')).toBeInTheDocument());
    expect(second.track.stop).not.toHaveBeenCalled();
  });
});
