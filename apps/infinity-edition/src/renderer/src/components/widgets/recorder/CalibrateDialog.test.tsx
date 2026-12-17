// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CalibrateDialog.test — the microphone never outlives the dialog, and the
 * clip goes where it was going.
 *
 * 🚨 The one that hurts: `getUserMedia` pends for as long as the person takes
 * to answer the OS prompt. If the dialog is gone by then, nothing would ever
 * stop the recorder that starts — it would run its cap behind a closed window
 * and then write a sample into the voiceprint. The same defect was found in
 * the voice-cloning recorder; this is the same shape, one panel over.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';
import CalibrateDialog from './CalibrateDialog';

const openMic = vi.fn();
vi.mock('../chat/micDevice', () => ({ openMic: (label: string) => openMic(label) }));
vi.mock('../chat/audioDecode', () => ({
  // jsdom has no AudioContext, and neither of these is what this file is about.
  blobToPcm16k: vi.fn(async () => new Float32Array(16_000 * 6)),
  pcmToWav: vi.fn(() => new ArrayBuffer(44 + 16_000 * 6 * 2)),
}));

function fakeStream() {
  const stop = vi.fn();
  return { stream: { getTracks: () => [{ stop }] } as unknown as MediaStream, stop };
}

/** A MediaRecorder whose `stop()` fires `onstop`, like the real one. */
interface FakeRec {
  state: string;
  start: () => void;
  stop: ReturnType<typeof vi.fn<(...args: []) => void>>;
  ondataavailable?: (e: { data: Blob }) => void;
  onstop?: () => void | Promise<void>;
  mimeType?: string;
}

function fakeRecorder() {
  const made: FakeRec[] = [];
  // An object literal rather than a constructor with `this`: the recorder is
  // built with `new`, and returning an object from a constructor is what `new`
  // then hands back.
  (globalThis as { MediaRecorder?: unknown }).MediaRecorder = function () {
    const rec: FakeRec = {
      state: 'recording',
      start: vi.fn(),
      stop: vi.fn(() => {
        rec.state = 'inactive';
        rec.ondataavailable?.({ data: new Blob(['x']) });
        void rec.onstop?.();
      }),
    };
    made.push(rec);
    return rec;
  } as unknown as typeof MediaRecorder;
  return made;
}

const OriginalRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
let enrol: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  enrol = vi.fn().mockResolvedValue({ success: true, data: { sample: { id: 'v1' } } });
  window.mnemo.voiceprint.enrolFromWav = enrol as never;
});
afterEach(() => {
  cleanup();
  (globalThis as { MediaRecorder?: unknown }).MediaRecorder = OriginalRecorder;
});

const show = (over: Partial<Parameters<typeof CalibrateDialog>[0]> = {}) =>
  render(
    <CalibrateDialog
      label="quiet room" onDone={vi.fn()} onClose={vi.fn()} {...over}
    />,
  );

describe('what it puts on screen', () => {
  it('gives a text to read, in the language the app is in', () => {
    // Field report: « record bouton et le texte dans la langue ».
    show();
    const script = screen.getByTestId('calibrate-script');
    expect(script.textContent!.length).toBeGreaterThan(80);
    expect(screen.getByTestId('calibrate-start')).toBeTruthy();
  });

  it('is opaque, over a scrim that blurs what is behind it', () => {
    // 🚨 `--bg-surface` is rgba(255,255,255,0.04) in the dark theme. Used as a
    // dialog background it let the panel behind read straight through the text
    // to read: « enlève la transparence ». `--bg-panel` is the opaque one, and
    // it is what every other modal in the app uses.
    show();
    const scrim = screen.getByTestId('calibrate-dialog');
    expect(scrim.style.backdropFilter).toContain('blur');
    const card = scrim.firstElementChild as HTMLElement;
    expect(card.style.background).toBe('var(--bg-panel)');
  });

  it('says the clip stays here', () => {
    show();
    expect(screen.getByText(/does not leave this machine/i)).toBeTruthy();
  });
});

describe('recording it', () => {
  it('opens the microphone under a label that names what it is for', async () => {
    const { stream } = fakeStream();
    openMic.mockResolvedValue(stream);
    fakeRecorder();
    show();
    await act(async () => { fireEvent.click(screen.getByTestId('calibrate-start')); });
    expect(openMic).toHaveBeenCalledWith('voice sample');
  });

  it('counts the seconds out loud, and refuses to stop below the floor', async () => {
    vi.useFakeTimers();
    try {
      const { stream } = fakeStream();
      openMic.mockResolvedValue(stream);
      fakeRecorder();
      show();
      await act(async () => { fireEvent.click(screen.getByTestId('calibrate-start')); });
      // 🎭 A clock, which cannot be wrong, rather than a percentage of a total
      // nobody measured.
      expect(screen.getByTestId('calibrate-stop')).toBeDisabled();
      await act(async () => { vi.advanceTimersByTime(4_000); });
      expect(screen.getByTestId('calibrate-clock').textContent).toMatch(/4s \/ 30s/);
      expect(screen.getByTestId('calibrate-stop')).not.toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('hands the clip over with the note and the code, then says it is done', async () => {
    const { stream, stop } = fakeStream();
    openMic.mockResolvedValue(stream);
    const made = fakeRecorder();
    const onDone = vi.fn();
    show({ onDone, code: '123456' });
    await act(async () => { fireEvent.click(screen.getByTestId('calibrate-start')); });
    await act(async () => { made[0]!.stop(); });

    await waitFor(() => expect(enrol).toHaveBeenCalled());
    expect(enrol.mock.calls[0]![0]).toMatchObject({ label: 'quiet room', code: '123456' });
    expect(onDone).toHaveBeenCalled();
    // The microphone light goes out with the recording.
    expect(stop).toHaveBeenCalled();
  });

  it('says what failed instead of closing on a refusal', async () => {
    enrol.mockResolvedValue({ success: false, error: 'CODE_REFUSED' });
    const { stream } = fakeStream();
    openMic.mockResolvedValue(stream);
    const made = fakeRecorder();
    const onDone = vi.fn();
    show({ onDone });
    await act(async () => { fireEvent.click(screen.getByTestId('calibrate-start')); });
    await act(async () => { made[0]!.stop(); });

    expect((await screen.findByTestId('calibrate-error')).textContent).toContain('CODE_REFUSED');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('says a refused microphone rather than doing nothing', async () => {
    openMic.mockRejectedValue(new Error('NotAllowedError'));
    show();
    await act(async () => { fireEvent.click(screen.getByTestId('calibrate-start')); });
    expect((await screen.findByTestId('calibrate-error')).textContent).toContain('NotAllowedError');
  });
});

describe('the microphone never outlives the dialog', () => {
  it('closes a stream that arrives AFTER the dialog was closed, and records nothing', async () => {
    const { stream, stop } = fakeStream();
    let release!: (s: MediaStream) => void;
    openMic.mockReturnValue(new Promise<MediaStream>((res) => { release = res; }));
    const made = fakeRecorder();

    show();
    act(() => { fireEvent.click(screen.getByTestId('calibrate-start')); });
    cleanup();                                    // the person closes it
    await act(async () => { release(stream); await Promise.resolve(); });

    expect(stop).toHaveBeenCalled();              // the light goes out
    expect(made).toHaveLength(0);                 // nothing starts recording
    expect(enrol).not.toHaveBeenCalled();         // and nothing is enrolled
  });

  it('stops the capture when it is closed mid-recording', async () => {
    const { stream, stop } = fakeStream();
    openMic.mockResolvedValue(stream);
    const made = fakeRecorder();
    const onClose = vi.fn();
    show({ onClose });
    await act(async () => { fireEvent.click(screen.getByTestId('calibrate-start')); });
    await act(async () => { fireEvent.click(screen.getByTestId('calibrate-close')); });

    expect(made[0]!.stop).toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('stops it on unmount too, whatever closed the panel', async () => {
    const { stream } = fakeStream();
    openMic.mockResolvedValue(stream);
    const made = fakeRecorder();
    const view = show();
    await act(async () => { fireEvent.click(screen.getByTestId('calibrate-start')); });
    await act(async () => { view.unmount(); });
    expect(made[0]!.stop).toHaveBeenCalled();
  });
});
