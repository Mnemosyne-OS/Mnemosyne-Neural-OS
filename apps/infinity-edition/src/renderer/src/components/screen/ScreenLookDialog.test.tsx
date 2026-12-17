// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScreenLookDialog (doc 154 lot 7): the picture is SHOWN before anything
 * leaves, a model that cannot see is refused, the crop is what is sent, and
 * « Garder » hands the picture to the capture flow. No screen is captured: the
 * bridge is the shared mock.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import ScreenLookDialog from './ScreenLookDialog';
import { CAPTURE_ITEMS_EVENT, type CaptureDoorDetail } from '../canvas/captureDoorEvent';

vi.mock('./screenCrop', () => ({ cropJpeg: vi.fn(async () => 'CROPPED') }));
import { cropJpeg } from './screenCrop';

const m = () => window.mnemo as unknown as {
  screenLook: { sources: ReturnType<typeof vi.fn>; capture: ReturnType<typeof vi.fn> };
  model: { getConfig: ReturnType<typeof vi.fn>; getStatus: ReturnType<typeof vi.fn>; infer: ReturnType<typeof vi.fn>; getCallLog: ReturnType<typeof vi.fn> };
};

function seeing(images: boolean | undefined) {
  m().model.getConfig.mockResolvedValue({ mode: 'cloud', cloud: { provider: 'mnemo' } });
  m().model.getStatus.mockResolvedValue(images === undefined ? { state: 'idle' } : { vision: { images } });
}

beforeEach(() => {
  vi.clearAllMocks();
  m().screenLook.sources.mockResolvedValue({ success: true, data: { sources: [{ id: 'screen:0:0', name: 'Screen 1', width: 1920, height: 1080 }] } });
  m().screenLook.capture.mockResolvedValue({ success: true, data: { jpegBase64: 'SHOT', width: 400, height: 300, sourceName: 'Screen 1', selfExcluded: true } });
  m().model.infer.mockResolvedValue({ success: true, text: 'Un tableur.' });
  m().model.getCallLog.mockResolvedValue({ success: true, data: { entries: [{ ts: Date.now() + 1000, route: 'sponsored', costUsd: 0.0012, tokensOut: 40 }] } });
  seeing(true);
});

describe('ScreenLookDialog', () => {
  it('captures the only screen at once and SHOWS it; nothing is sent before the click', async () => {
    render(<ScreenLookDialog question="qu'est-ce que je regarde" onClose={() => {}} />);
    expect(await screen.findByTestId('screen-look-preview')).toBeTruthy();
    expect(m().screenLook.capture).toHaveBeenCalledWith({ sourceId: 'screen:0:0' });
    expect(screen.getByTestId('screen-look-self').textContent).toMatch(/exclu|left out/i);
    await waitFor(() => expect(screen.getByTestId('screen-look-route').textContent).toMatch(/Mnemosyne/));
    expect(m().model.infer).not.toHaveBeenCalled();
  });

  it('sends the picture with memory off, shows the answer and the MEASURED cost', async () => {
    render(<ScreenLookDialog question="c'est quoi ?" onClose={() => {}} />);
    await screen.findByTestId('screen-look-preview');
    const send = screen.getByTestId('screen-look-send') as HTMLButtonElement;
    await waitFor(() => expect(send.disabled).toBe(false));
    fireEvent.click(send);
    expect(await screen.findByTestId('screen-look-answer')).toBeTruthy();
    const req = m().model.infer.mock.calls[0]![0] as { disableRAG: boolean; images: Array<{ mimeType: string; data: string }>; prompt: string };
    expect(req.disableRAG).toBe(true);
    expect(req.images).toEqual([{ mimeType: 'image/jpeg', data: 'SHOT' }]);
    expect(req.prompt).toBe("c'est quoi ?");
    expect((await screen.findByTestId('screen-look-cost')).textContent).toMatch(/0\.0012/);
  });

  it('a model that cannot see: said, and the button stays off', async () => {
    seeing(false);
    render(<ScreenLookDialog onClose={() => {}} />);
    expect(await screen.findByTestId('screen-look-blind')).toBeTruthy();
    expect((screen.getByTestId('screen-look-send') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('screen-look-send'));
    expect(m().model.infer).not.toHaveBeenCalled();
  });

  it('🎭 an unknown vision verdict is not a yes', async () => {
    seeing(undefined);
    render(<ScreenLookDialog onClose={() => {}} />);
    expect(await screen.findByTestId('screen-look-unknown')).toBeTruthy();
    expect((screen.getByTestId('screen-look-send') as HTMLButtonElement).disabled).toBe(true);
  });

  it('main\'s NO_VISION (the resolved route) is named, never an answer', async () => {
    m().model.infer.mockResolvedValue({ success: false, errorCode: 'NO_VISION', error: 'NO_VISION: ...' });
    render(<ScreenLookDialog onClose={() => {}} />);
    await screen.findByTestId('screen-look-preview');
    await waitFor(() => expect((screen.getByTestId('screen-look-send') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('screen-look-send'));
    expect((await screen.findByTestId('screen-look-error')).textContent).toMatch(/images/);
    expect(screen.queryByTestId('screen-look-answer')).toBeNull();
  });

  it('a look refused for want of credit shows the packs under its line; another refusal does not', async () => {
    m().model.infer.mockResolvedValueOnce({ success: false, error: 'No Mnemosyne account.', errorCode: 'no_account' });
    const { unmount } = render(<ScreenLookDialog onClose={() => {}} />);
    await screen.findByTestId('screen-look-preview');
    await waitFor(() => expect((screen.getByTestId('screen-look-send') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('screen-look-send'));
    await screen.findByTestId('screen-look-error');
    expect(screen.getByTestId('screen-look-credit-packs')).toBeTruthy();
    unmount();

    m().model.infer.mockResolvedValueOnce({ success: false, error: 'Key refused.', errorCode: 'CLOUD_AUTH_FAILED' });
    render(<ScreenLookDialog onClose={() => {}} />);
    await screen.findByTestId('screen-look-preview');
    await waitFor(() => expect((screen.getByTestId('screen-look-send') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('screen-look-send'));
    await screen.findByTestId('screen-look-error');
    expect(screen.queryByTestId('screen-look-credit-packs')).toBeNull();
  });

  it('several screens: the person picks one, and THAT one is captured', async () => {
    m().screenLook.sources.mockResolvedValue({ success: true, data: { sources: [{ id: 'a', name: 'Left' }, { id: 'b', name: 'Right' }] } });
    render(<ScreenLookDialog onClose={() => {}} />);
    const picks = await screen.findAllByTestId('screen-look-source');
    expect(m().screenLook.capture).not.toHaveBeenCalled();
    fireEvent.click(picks[1]!);
    await screen.findByTestId('screen-look-preview');
    expect(m().screenLook.capture).toHaveBeenCalledWith({ sourceId: 'b' });
  });

  it('a refused capture is said with its own sentence', async () => {
    m().screenLook.capture.mockResolvedValue({ success: false, error: 'NOT_A_SHELL_WINDOW' });
    render(<ScreenLookDialog onClose={() => {}} />);
    expect((await screen.findByTestId('screen-look-failed')).textContent).toMatch(/Mnemosyne/);
  });

  it('the crop is what leaves', async () => {
    render(<ScreenLookDialog onClose={() => {}} />);
    const box = await screen.findByTestId('screen-look-preview');
    fireEvent.click(screen.getByTestId('screen-look-crop-toggle'));
    fireEvent.pointerDown(box, { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(box, { clientX: 210, clientY: 110 });
    fireEvent.pointerUp(box, { clientX: 210, clientY: 110 });
    expect(await screen.findByTestId('screen-look-crop')).toBeTruthy();
    await waitFor(() => expect((screen.getByTestId('screen-look-send') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('screen-look-send'));
    await screen.findByTestId('screen-look-answer');
    expect(cropJpeg).toHaveBeenCalledWith('SHOT', { x: 10, y: 10, width: 200, height: 100 });
    const req = m().model.infer.mock.calls[0]![0] as { images: Array<{ data: string }> };
    expect(req.images[0]!.data).toBe('CROPPED');
  });

  it('« Garder la capture » hands it to the capture flow, door « screen »', async () => {
    const seen: CaptureDoorDetail[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<CaptureDoorDetail>).detail);
    window.addEventListener(CAPTURE_ITEMS_EVENT, on);
    try {
      render(<ScreenLookDialog onClose={() => {}} />);
      await screen.findByTestId('screen-look-preview');
      await act(async () => { fireEvent.click(screen.getByTestId('screen-look-keep')); });
      await waitFor(() => expect(seen).toHaveLength(1));
      expect(seen[0]!.door).toBe('screen');
      expect(seen[0]!.items[0]).toMatchObject({ bytesBase64: 'SHOT', mime: 'image/jpeg' });
      expect(seen[0]!.items[0]!.suggestedName).toMatch(/^ecran-.*\.jpg$/);
    } finally {
      window.removeEventListener(CAPTURE_ITEMS_EVENT, on);
    }
  });

  it('Escape closes; a click outside does not', async () => {
    const onClose = vi.fn();
    render(<ScreenLookDialog onClose={onClose} />);
    await screen.findByTestId('screen-look-preview');
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
