// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasCapture.doors.test.tsx — the doors on inputs the first suite never
 * gave them (verifier pass 2026-09-26): a second capture while one is being
 * worked on, one unreadable file among readable ones, an image format only
 * the review's definition knew, the cap note on the PICKER route, the Hermes
 * door reviewing ONE image, a stopped send, and the remembered sticker route
 * handed a mixed batch. Each of these was a surviving mutant or a measured
 * defect before this file existed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import CanvasCapture from './CanvasCapture';
import { requestCaptureFlow, type CaptureDoorDetail } from './captureDoorEvent';

const destinations = vi.mocked(window.mnemo.capture.destinations);
const toVault = vi.mocked(window.mnemo.capture.toVault);
const toStickers = vi.mocked(window.mnemo.capture.toStickers);
const preview = vi.mocked(window.mnemo.capture.preview);

function mountWithCanvas() {
  const canvasEl = document.createElement('div');
  document.body.appendChild(canvasEl);
  const ref = createRef<HTMLDivElement>();
  (ref as { current: HTMLDivElement | null }).current = canvasEl;
  const utils = render(<CanvasCapture canvasRef={ref} />);
  return { canvasEl, ...utils };
}

function dropFiles(canvasEl: HTMLElement, files: unknown[]): void {
  const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(e, 'dataTransfer', { value: { files, getData: () => '' } });
  Object.defineProperty(e, 'target', { value: canvasEl });
  canvasEl.dispatchEvent(e);
}

function dropUrls(canvasEl: HTMLElement, urls: string[]): void {
  const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(e, 'dataTransfer', { value: { files: [], getData: (t: string) => (t === 'text/uri-list' ? urls.join('\n') : '') } });
  Object.defineProperty(e, 'target', { value: canvasEl });
  canvasEl.dispatchEvent(e);
}

function paste(names: string[]): void {
  const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(e, 'clipboardData', { value: { items: names.map(n => ({ kind: 'file', getAsFile: () => png(n) })) } });
  Object.defineProperty(e, 'target', { value: document.body });
  window.dispatchEvent(e);
}

const png = (name: string) => new File([Uint8Array.from([1, 2, 3])], name, { type: 'image/png' });
const imagePreview = (index: number) => ({ index, thumbBase64: null, rawBase64: null, mime: 'image/gif', bytes: 10, width: 200, height: 200, isImage: true });
const sentNames = () => toVault.mock.calls.flatMap(c => (c[0] as { items: Array<{ suggestedName?: string }> }).items.map(i => i.suggestedName));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  sessionStorage.setItem('mnemo:capture-engine-offer-dismissed', '1');
  destinations.mockResolvedValue({
    success: true,
    data: { vaults: [{ workspaceId: 'ceramik', name: 'CERAMIK', extensions: ['.png', '.jpg', '.gif', '.pdf', '.md'] }] },
  });
  toVault.mockResolvedValue({ success: true, data: { saved: 1, failed: [] } });
  toStickers.mockResolvedValue({ success: true, data: { saved: [], failed: [] } });
  preview.mockResolvedValue({ success: true, data: { previews: [] } });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.querySelectorAll('body > div').forEach(d => d.remove());
});

describe('a second capture while one is being worked on WAITS its turn (§8 backlog #3)', () => {
  it('🚨 a browser item arriving during a review is queued, said, and opened after — never lost', async () => {
    let fromBrowser: ((p: { items: Array<{ bytesBase64?: string; suggestedName?: string; mime?: string }> }) => void) | null = null;
    vi.mocked(window.mnemo.capture.onFromBrowser).mockImplementation((cb) => { fromBrowser = cb; return () => {}; });
    mountWithCanvas();
    paste(['a.png', 'b.png', 'c.png']);
    await screen.findByTestId('capture-review');

    fromBrowser!({ items: [{ bytesBase64: 'AQID', suggestedName: 'from-browser.png', mime: 'image/png' }] });
    // Nothing opens under the review; the wait is said.
    await screen.findByTestId('capture-queued');
    expect(screen.getByTestId('capture-queued').textContent).toContain('1 capture(s) waiting');
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
    expect(screen.getByTestId('capture-review')).toBeTruthy();

    // The human finishes the review and sends the three.
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByText('3 item(s) to memorize');
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalledTimes(1));
    expect(sentNames()).toEqual(['a.png', 'b.png', 'c.png']);

    // The queued item opens on its own once the picker has closed.
    await screen.findByText('1 item(s) to memorize');
    expect(screen.queryByTestId('capture-queued')).toBeNull();
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalledTimes(2));
    expect(sentNames()).toContain('from-browser.png');
  });
});

describe('one unreadable file does not take the gesture with it', () => {
  it('two readable PNGs and one ghost: the review opens on the two, the ghost is COUNTED in a banner', async () => {
    const { canvasEl } = mountWithCanvas();
    // A non-Blob makes jsdom's FileReader throw on the spot — the reader
    // rejects for that one file only.
    dropFiles(canvasEl, [png('a.png'), png('b.png'), { name: 'ghost.png', type: 'image/png' }]);
    await screen.findByTestId('capture-review');
    expect(screen.getAllByTestId('review-image')).toHaveLength(2);
    expect(screen.getByText(/1 file\(s\) could not be read/)).toBeTruthy();
  });

  it('every file unreadable: no picker, no review, and the banner says why nothing opened', async () => {
    const { canvasEl } = mountWithCanvas();
    dropFiles(canvasEl, [{ name: 'ghost.png', type: 'image/png' }]);
    await screen.findByText(/1 file\(s\) could not be read/);
    expect(screen.queryByTestId('capture-review')).toBeNull();
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
  });
});

describe('ONE definition of « image » for the whole flow', () => {
  it('two .gif URLs under the remembered sticker route go to the sticker library, no picker', async () => {
    localStorage.setItem('mnemo:capture-vault:drop', '::stickers::');
    preview.mockResolvedValue({ success: true, data: { previews: [imagePreview(0), imagePreview(1)] } });
    const { canvasEl } = mountWithCanvas();
    dropUrls(canvasEl, ['https://ex.com/a.gif', 'https://ex.com/b.gif']);
    await screen.findByTestId('capture-review');
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await waitFor(() => expect(toStickers).toHaveBeenCalledTimes(1));
    expect((toStickers.mock.calls[0]![0] as { items: unknown[] }).items).toHaveLength(2);
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
  });

  it('a single .gif URL reaches the picker WITH the sticker exit', async () => {
    const { canvasEl } = mountWithCanvas();
    dropUrls(canvasEl, ['https://ex.com/a.gif']);
    await screen.findByText(/send to a vault/i);
    expect(screen.getByRole('button', { name: /place on the canvas as sticker/i })).toBeTruthy();
  });

  it('🚨 the remembered sticker route refuses a MIXED batch: the picker opens instead', async () => {
    localStorage.setItem('mnemo:capture-vault:drop', '::stickers::');
    const { canvasEl } = mountWithCanvas();
    dropUrls(canvasEl, ['https://ex.com/a.png', 'https://ex.com/doc.pdf']);
    await screen.findByText(/send to a vault/i);
    expect(toStickers).not.toHaveBeenCalled();
  });
});

describe('the cap note reaches the closing banner of EVERY route', () => {
  it('30 files through the picker: the card names the 6, and so does the banner after the send', async () => {
    const { canvasEl } = mountWithCanvas();
    dropFiles(canvasEl, Array.from({ length: 30 }, (_, i) => png(`f${i}.png`)));
    await screen.findByTestId('capture-review');
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByText(/send to a vault/i);
    expect(screen.getByTestId('capture-too-many').textContent).toContain('6 more were not taken');
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(/send to a vault/i)).toBeNull());
    await screen.findByText(/6 more were not taken/);
  });
});

describe('the Hermes door reviews ONE image big; a gesture door does not', () => {
  it('the door event opens the review for a lone image, and the send takes the ordinary route', async () => {
    mountWithCanvas();
    expect(requestCaptureFlow({ items: [{ bytesBase64: 'AQID', suggestedName: 'made.png', mime: 'image/png', hint: 'image' }], door: 'hermes' })).toBe(true);
    await screen.findByTestId('capture-review');
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByText(/send to a vault/i);
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalled());
    expect(localStorage.getItem('mnemo:capture-vault:hermes')).toBeNull();
  });

  it('« Garder la capture » of the screen (doc 154 lot 7): the same big review, then the picker', async () => {
    mountWithCanvas();
    expect(requestCaptureFlow({ items: [{ bytesBase64: 'AQID', suggestedName: 'ecran.jpg', mime: 'image/jpeg', hint: 'image' }], door: 'screen' })).toBe(true);
    await screen.findByTestId('capture-review');
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByText(/send to a vault/i);
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalled());
  });

  it('one pasted image goes straight to the picker', async () => {
    mountWithCanvas();
    paste(['one.png']);
    await screen.findByText(/send to a vault/i);
    expect(screen.queryByTestId('capture-review')).toBeNull();
  });
});

describe('a STOPPED send skips the sticker leg', () => {
  it('« Stop » between two tranches: what is saved is said, no sticker is placed, no placement is asked', async () => {
    localStorage.setItem('mnemo:capture-also-sticker', '1');
    let release: (v: { success: boolean; data: { saved: number; failed: [] } }) => void = () => {};
    toVault.mockImplementationOnce(() => new Promise(r => { release = r; }));
    mountWithCanvas();
    paste(Array.from({ length: 9 }, (_, i) => `p${i}.png`));
    await screen.findByTestId('capture-review');
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByText(/send to a vault/i);
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /^stop$/i }));
    release({ success: true, data: { saved: 8, failed: [] } });
    await screen.findByText(/stopped by you/);
    expect(toVault).toHaveBeenCalledTimes(1);
    expect(toStickers).not.toHaveBeenCalled();
    expect(screen.queryByTestId('sticker-placement')).toBeNull();
  });
});

describe('the studio door and the vault search (doc 92 §27)', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ workspaceId: `w${i}`, name: `Vault ${i}`, extensions: ['.png'] }));

  it('a studio picture goes to the picker (no big review), under its own remembered door', async () => {
    mountWithCanvas();
    requestCaptureFlow({ items: [{ bytesBase64: 'AQID', suggestedName: 'made.png', mime: 'image/png', hint: 'image' }], door: 'studio' });
    await screen.findByText(/send to a vault/i);
    expect(screen.queryByTestId('capture-review')).toBeNull();
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalled());
  });

  it('a 3D object (doc 163 §10): the board marks the batch it takes, and its note and thumbnail go to the vault picked', async () => {
    mountWithCanvas();
    const detail: CaptureDoorDetail = { door: 'splat', items: [
      { bytesBase64: 'IyBPYmpldA==', suggestedName: '3d-object-x.md', mime: 'text/markdown' },
      { bytesBase64: 'AQID', suggestedName: '3d-object-x.jpg', mime: 'image/jpeg', hint: 'image' },
    ] };
    requestCaptureFlow(detail);
    expect(detail.claimed).toBe(true);
    fireEvent.click(await screen.findByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalled());
    expect(toVault.mock.calls[0]![0]).toMatchObject({ items: detail.items });
  });

  it('many vaults: a search field filters by name, accents and case aside, and says when nothing matches', async () => {
    destinations.mockResolvedValue({
      success: true,
      data: { vaults: [...many, { workspaceId: 'cer', name: 'Céramique', extensions: ['.png'] }] },
    });
    mountWithCanvas();
    requestCaptureFlow({ items: [{ bytesBase64: 'AQID', suggestedName: 'made.png', mime: 'image/png', hint: 'image' }], door: 'studio' });
    const search = await screen.findByTestId('capture-vault-search');
    fireEvent.change(search, { target: { value: 'CERAM' } });
    expect(screen.getByText('Céramique')).toBeInTheDocument();
    expect(screen.queryByText('Vault 3')).toBeNull();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No vault by that name.')).toBeInTheDocument();
  });

  it('a short list has no search field', async () => {
    mountWithCanvas();
    requestCaptureFlow({ items: [{ bytesBase64: 'AQID', suggestedName: 'made.png', mime: 'image/png', hint: 'image' }], door: 'studio' });
    await screen.findByText('CERAMIK');
    expect(screen.queryByTestId('capture-vault-search')).toBeNull();
  });
});
