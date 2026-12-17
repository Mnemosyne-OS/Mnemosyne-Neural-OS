// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasCapture.test.tsx — the canvas capture doors (doc 87 lot 1).
 * What the doors owe: a paste/drop becomes items → the vault picker (or its
 * remembered standing choice) → capture:toVault; editable fields and widgets
 * are never claimed; Shift re-opens the picker.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act, within } from '@testing-library/react';
import { createRef } from 'react';
import CanvasCapture from './CanvasCapture';
import { MNEMO_IMAGES_MIME, REVIEW_FILM_MIME } from '../../lib/mnemoImagesDrag';
import { OPEN_CHAT_IMPORT_EVENT } from '../widgets/chatimport/exportHandoff';

const destinations = vi.mocked(window.mnemo.capture.destinations);
const toVault = vi.mocked(window.mnemo.capture.toVault);

function mountWithCanvas() {
  const canvasEl = document.createElement('div');
  document.body.appendChild(canvasEl);
  const ref = createRef<HTMLDivElement>();
  (ref as { current: HTMLDivElement | null }).current = canvasEl;
  const utils = render(<CanvasCapture canvasRef={ref} />);
  return { canvasEl, ...utils };
}

/** A paste event carrying one fake image file. */
function pasteEvent(target: EventTarget, shiftKey = false): ClipboardEvent {
  const file = new File([Uint8Array.from([1, 2, 3])], 'screen.png', { type: 'image/png' });
  const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(e, 'clipboardData', {
    value: { items: [{ kind: 'file', getAsFile: () => file }] },
  });
  Object.defineProperty(e, 'shiftKey', { value: shiftKey });
  Object.defineProperty(e, 'target', { value: target });
  return e;
}

/** The placement layer (« clique où poser ») — one click on the plane. */
async function placeAt(clientX: number, clientY: number): Promise<void> {
  const layer = await screen.findByTestId('sticker-placement');
  fireEvent.click(layer, { clientX, clientY });
}

/** A paste event carrying several fake image files. */
function multiPasteEvent(target: EventTarget, names: string[]): ClipboardEvent {
  const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(e, 'clipboardData', {
    value: { items: names.map(n => ({ kind: 'file', getAsFile: () => new File([Uint8Array.from([1, 2, 3])], n, { type: 'image/png' }) })) },
  });
  Object.defineProperty(e, 'shiftKey', { value: false });
  Object.defineProperty(e, 'target', { value: target });
  return e;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // Most tests are not about the post-send engine offer — hold it dismissed
  // so the async probe never mutates state after their assertions.
  sessionStorage.setItem('mnemo:capture-engine-offer-dismissed', '1');
  destinations.mockResolvedValue({
    success: true,
    data: { vaults: [{ workspaceId: 'ceramik', name: 'CERAMIK', extensions: ['.png', '.jpg', '.pdf', '.md'] }] },
  });
  toVault.mockResolvedValue({ success: true, data: { saved: 1, failed: [] } });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.querySelectorAll('body > div').forEach(d => d.remove());
});

describe('CanvasCapture', () => {
  it('a pasted screenshot opens the picker; choosing a vault lands the bytes and ANNOUNCES them', async () => {
    const pending: unknown[] = [];
    const onPending = (e: Event): void => { pending.push((e as CustomEvent).detail); };
    window.addEventListener('mnemo:capture-pending', onPending);
    try {
      mountWithCanvas();
      window.dispatchEvent(pasteEvent(document.body));
      await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
      fireEvent.click(screen.getByText('CERAMIK'));
      await waitFor(() => expect(toVault).toHaveBeenCalledWith({
        workspaceId: 'ceramik',
        items: [expect.objectContaining({ suggestedName: 'screen.png', mime: 'image/png', bytesBase64: expect.any(String) })],
      }));
      // The gallery's ghost cells feed on this — ingestion takes seconds. The
      // names say WHICH files went in (the studio's far view marks those as
      // kept, doc 92 §33), under `vaultLabel`: `vaultName` would read to the
      // gallery as a vault created seconds ago.
      await waitFor(() => expect(pending).toEqual([
        { workspaceId: 'ceramik', count: 1, names: ['screen.png'], vaultLabel: 'CERAMIK' },
      ]));
    } finally {
      window.removeEventListener('mnemo:capture-pending', onPending);
    }
  });

  it('the remembered choice skips the picker — and SHIFT re-opens it', async () => {
    localStorage.setItem('mnemo:capture-vault:paste', 'ceramik');
    mountWithCanvas();
    window.dispatchEvent(pasteEvent(document.body));
    await waitFor(() => expect(toVault).toHaveBeenCalled());
    expect(screen.queryByText(/send to a vault/i)).toBeNull(); // routed, not asked
    // SHIFT held (tracked from the keyboard): the human wants to choose again.
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    window.dispatchEvent(pasteEvent(document.body));
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    fireEvent.keyUp(window, { key: 'Shift', shiftKey: false });
  });

  it('« Poser en sticker » lands the image in the sticker library and pins it on the canvas', async () => {
    const toStickers = vi.mocked(window.mnemo.capture.toStickers);
    toStickers.mockResolvedValue({
      success: true,
      data: { saved: [{ path: 'C:/mnemo/stickers/screen.png' }], failed: [] },
    });
    mountWithCanvas();
    window.dispatchEvent(pasteEvent(document.body));
    // By ROLE: the « aussi en sticker » checkbox label matches the same text.
    await waitFor(() => expect(screen.getByRole('button', { name: /place on the canvas as sticker/i })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /place on the canvas as sticker/i }));
    // A paste has no pointer: the crosshair layer asks WHERE, and nothing is
    // written until the human clicks (field 2026-09-02).
    await screen.findByText(/click on the canvas to place/i);
    expect(toStickers).not.toHaveBeenCalled();
    await placeAt(300, 200);
    await waitFor(() => expect(toStickers).toHaveBeenCalledWith({
      items: [expect.objectContaining({ suggestedName: 'screen.png', mime: 'image/png' })],
    }));
    // The store adopted the returned path — canvas decoration, not memory —
    // CENTRED under the click (jsdom: plane at 0,0, pan 0, zoom 1).
    await waitFor(() => {
      const cur = JSON.parse(localStorage.getItem('mnemo_canvas_ornaments') ?? '{}');
      expect(cur.stickers?.[0]?.path).toBe('C:/mnemo/stickers/screen.png');
      expect(cur.stickers[0].x).toBe(300 - cur.stickers[0].w / 2);
      expect(cur.stickers[0].y).toBe(200 - cur.stickers[0].w / 2);
    });
    expect(toVault).not.toHaveBeenCalled();
    expect(screen.queryByTestId('sticker-placement')).toBeNull();
  });

  it('Escape during placement writes NOTHING and says so', async () => {
    const toStickers = vi.mocked(window.mnemo.capture.toStickers);
    mountWithCanvas();
    window.dispatchEvent(pasteEvent(document.body));
    await waitFor(() => expect(screen.getByRole('button', { name: /place on the canvas as sticker/i })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /place on the canvas as sticker/i }));
    await screen.findByTestId('sticker-placement');
    fireEvent.keyDown(window, { key: 'Escape' });
    await screen.findByText(/sticker placement cancelled/i);
    expect(toStickers).not.toHaveBeenCalled();
    expect(localStorage.getItem('mnemo_canvas_ornaments')).toBeNull();
    expect(screen.queryByTestId('sticker-placement')).toBeNull();
  });

  it('« aussi en sticker » sends to the vault AND pins the images (one gesture, both)', async () => {
    localStorage.setItem('mnemo:capture-also-sticker', '1');
    const toStickers = vi.mocked(window.mnemo.capture.toStickers);
    toStickers.mockResolvedValue({
      success: true,
      data: { saved: [{ path: 'C:/mnemo/stickers/screen.png' }], failed: [] },
    });
    mountWithCanvas();
    window.dispatchEvent(pasteEvent(document.body));
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalled());
    // The vault leg is done; the sticker leg asks where, like the plain route.
    await placeAt(120, 80);
    await waitFor(() => expect(toStickers).toHaveBeenCalled());
    await waitFor(() => {
      const cur = JSON.parse(localStorage.getItem('mnemo_canvas_ornaments') ?? '{}');
      expect(cur.stickers?.[0]?.path).toBe('C:/mnemo/stickers/screen.png');
    });
  });

  it('the remembered sticker choice routes an all-images paste straight to the canvas', async () => {
    const toStickers = vi.mocked(window.mnemo.capture.toStickers);
    toStickers.mockResolvedValue({ success: true, data: { saved: [], failed: [] } });
    localStorage.setItem('mnemo:capture-vault:paste', '::stickers::');
    mountWithCanvas();
    window.dispatchEvent(pasteEvent(document.body));
    // The remembered ROUTE skips the picker, never the question of WHERE.
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
    await placeAt(50, 50);
    await waitFor(() => expect(toStickers).toHaveBeenCalled());
    expect(screen.queryByText(/send to a vault/i)).toBeNull(); // routed, not asked
  });

  it('a paste inside an editable field is NEVER claimed (the chat keeps its meaning)', async () => {
    mountWithCanvas();
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);
    window.dispatchEvent(pasteEvent(textarea));
    await new Promise(r => setTimeout(r, 30));
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
    expect(toVault).not.toHaveBeenCalled();
  });

  it('a URL dragged onto the empty plane becomes a download item', async () => {
    const { canvasEl } = mountWithCanvas();
    const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(e, 'dataTransfer', {
      value: { files: [], getData: (t: string) => t === 'text/uri-list' ? 'https://example.com/pot.jpg' : '' },
    });
    Object.defineProperty(e, 'target', { value: canvasEl });
    canvasEl.dispatchEvent(e);
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalledWith({
      workspaceId: 'ceramik',
      items: [{ url: 'https://example.com/pot.jpg' }],
    }));
  });

  describe('a conversation export dropped on the plane (doc 118 §16)', () => {
    const dropFile = (canvasEl: HTMLElement, name: string, filePath: string): void => {
      const file = Object.assign(new File([Uint8Array.from([0x50, 0x4b, 3, 4])], name), { path: filePath });
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', { value: { files: [file], items: [], getData: () => '' } });
      Object.defineProperty(e, 'target', { value: canvasEl });
      canvasEl.dispatchEvent(e);
    };
    const inspect = () => vi.mocked(window.mnemo.chatImport.inspect);

    it('🚨 an export main reads opens Conversations on it, and never reaches the capture', async () => {
      inspect().mockResolvedValue({ success: true, data: {} as never });
      const opened: string[] = [];
      const onOpen = (ev: Event) => opened.push((ev as CustomEvent<{ path: string }>).detail.path);
      window.addEventListener(OPEN_CHAT_IMPORT_EVENT, onOpen);
      try {
        const { canvasEl } = mountWithCanvas();
        dropFile(canvasEl, 'takeout-2026.zip', 'C:/Downloads/takeout-2026.zip');
        await waitFor(() => expect(opened).toEqual(['C:/Downloads/takeout-2026.zip']));
        expect(inspect()).toHaveBeenCalledWith({ path: 'C:/Downloads/takeout-2026.zip' });
        expect(screen.queryByText(/send to a vault/i)).toBeNull();
        expect(toVault).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener(OPEN_CHAT_IMPORT_EVENT, onOpen);
      }
    });

    it('a zip that is NOT an export goes on to the capture, as before', async () => {
      inspect().mockResolvedValue({ success: false, error: 'EMPTY_ZIP' });
      const { canvasEl } = mountWithCanvas();
      dropFile(canvasEl, 'photos.zip', 'C:/Downloads/photos.zip');
      await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    });

    it('a photo is never shown to the chat import at all', async () => {
      inspect().mockClear();
      const { canvasEl } = mountWithCanvas();
      const file = new File([Uint8Array.from([1, 2, 3])], 'pot.png', { type: 'image/png' });
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', { value: { files: [file], items: [], getData: () => '' } });
      Object.defineProperty(e, 'target', { value: canvasEl });
      canvasEl.dispatchEvent(e);
      await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
      expect(inspect()).not.toHaveBeenCalled();
    });
  });

  it('a review film card dropped on the empty plane is refused: no capture, no drop allowed (doc 196 §19)', async () => {
    const { canvasEl } = mountWithCanvas();
    const card = { files: [], types: [REVIEW_FILM_MIME], getData: (t: string) => (t === REVIEW_FILM_MIME ? 'rv_000000000000000a' : '') };
    const over = new Event('dragover', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(over, 'dataTransfer', { value: card });
    Object.defineProperty(over, 'target', { value: canvasEl });
    canvasEl.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(false);
    const drop = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(drop, 'dataTransfer', { value: { ...card, getData: (t: string) => (t === 'text/plain' ? 'rv_000000000000000a' : card.getData(t)) } });
    Object.defineProperty(drop, 'target', { value: canvasEl });
    canvasEl.dispatchEvent(drop);
    await new Promise(r => setTimeout(r, 30));
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
    expect(toVault).not.toHaveBeenCalled();
  });

  describe('a gallery selection dragged onto the EMPTY plane (field: « ça s\'ancre pas dans le dashboard »)', () => {
    const dropImageCollection = (canvasEl: HTMLElement, refs: unknown[], point = { x: 300, y: 200 }): void => {
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', {
        value: { files: [], getData: (t: string) => t === MNEMO_IMAGES_MIME ? JSON.stringify(refs) : '' },
      });
      Object.defineProperty(e, 'target', { value: canvasEl });
      Object.defineProperty(e, 'clientX', { value: point.x });
      Object.defineProperty(e, 'clientY', { value: point.y });
      canvasEl.dispatchEvent(e);
    };

    it('pins straight to the drop point — no vault picker, no bytes copied', async () => {
      const { canvasEl } = mountWithCanvas();
      dropImageCollection(canvasEl, [{ filePath: 'C:/vault/photos/cat.jpg', fileName: 'cat.jpg', thumbDataUrl: null }]);
      await waitFor(() => {
        const cur = JSON.parse(localStorage.getItem('mnemo_canvas_ornaments') ?? '{}');
        expect(cur.stickers?.[0]?.path).toBe('C:/vault/photos/cat.jpg');
        expect(cur.stickers[0].x).toBe(300 - cur.stickers[0].w / 2);
        expect(cur.stickers[0].y).toBe(200 - cur.stickers[0].w / 2);
      });
      expect(toVault).not.toHaveBeenCalled();
      expect(screen.queryByText(/send to a vault/i)).toBeNull();
    });

    it('a multi-image selection pins every one of them', async () => {
      const { canvasEl } = mountWithCanvas();
      dropImageCollection(canvasEl, [
        { filePath: 'C:/vault/a.jpg', fileName: 'a.jpg', thumbDataUrl: null },
        { filePath: 'C:/vault/b.jpg', fileName: 'b.jpg', thumbDataUrl: null },
      ]);
      await waitFor(() => {
        const cur = JSON.parse(localStorage.getItem('mnemo_canvas_ornaments') ?? '{}');
        expect((cur.stickers ?? []).map((s: { path: string }) => s.path)).toEqual(['C:/vault/a.jpg', 'C:/vault/b.jpg']);
      });
    });

    it('a malformed payload is refused, not thrown', async () => {
      const { canvasEl } = mountWithCanvas();
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', {
        value: { files: [], getData: (t: string) => t === MNEMO_IMAGES_MIME ? 'not json at all' : '' },
      });
      Object.defineProperty(e, 'target', { value: canvasEl });
      expect(() => canvasEl.dispatchEvent(e)).not.toThrow();
      await new Promise(r => setTimeout(r, 10));
      expect(localStorage.getItem('mnemo_canvas_ornaments')).toBeNull();
      expect(toVault).not.toHaveBeenCalled();
    });
  });

  it('« + Nouveau coffre » creates the vault, wires the receiving folder, and sends the capture', async () => {
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue('C:/Screens');
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/infinity' });
    vi.mocked(window.mnemo.vault.create).mockResolvedValue({
      success: true, manifest: { absolutePath: 'C:/infinity/screens', displayName: 'Screens' },
    } as Awaited<ReturnType<typeof window.mnemo.vault.create>>);
    vi.mocked(window.mnemo.vault.setDocWatch).mockResolvedValue({
      success: true,
    } as Awaited<ReturnType<typeof window.mnemo.vault.setDocWatch>>);
    vi.mocked(window.mnemo.theia.status).mockResolvedValue({
      success: true,
      data: {
        config: { enabled: true }, engineReady: true, modelReady: true, warm: true,
        device: 'cpu', modelId: 'm', indexRunning: false, activeJob: null,
      },
    } as Awaited<ReturnType<typeof window.mnemo.theia.status>>);

    mountWithCanvas();
    window.dispatchEvent(pasteEvent(document.body));
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    // Once created, the destinations census answers with the NEW vault too.
    destinations.mockResolvedValue({
      success: true,
      data: { vaults: [
        { workspaceId: 'ceramik', name: 'CERAMIK', extensions: ['.png', '.jpg', '.pdf', '.md'] },
        { workspaceId: 'screens', name: 'Screens', extensions: ['.png'] },
      ] },
    });
    fireEvent.click(screen.getByText(/new vault/i));
    await waitFor(() => expect(screen.getByDisplayValue('Screens')).toBeTruthy());
    fireEvent.click(screen.getByText(/create and send/i));
    await waitFor(() => expect(window.mnemo.vault.create).toHaveBeenCalledWith(
      expect.objectContaining({ parentDir: 'C:/infinity', displayName: 'Screens', type: 'CREATIVE' }),
    ));
    // The contract accepts the pending bytes (the galleryMove lesson) + docs.
    expect(window.mnemo.vault.setDocWatch).toHaveBeenCalledWith(
      'C:/infinity/screens',
      expect.objectContaining({ path: 'C:/Screens', enabled: true, extensions: expect.arrayContaining(['.png', '.pdf', '.md']) }),
    );
    await waitFor(() => expect(toVault).toHaveBeenCalledWith({
      workspaceId: 'screens',
      items: [expect.objectContaining({ suggestedName: 'screen.png' })],
    }));
  });

  it('a failed target attach rolls back the fresh vault and SAYS why — nothing is sent', async () => {
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue('C:/Screens');
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/infinity' });
    vi.mocked(window.mnemo.vault.create).mockResolvedValue({
      success: true, manifest: { absolutePath: 'C:/infinity/screens', displayName: 'Screens' },
    } as Awaited<ReturnType<typeof window.mnemo.vault.create>>);
    vi.mocked(window.mnemo.vault.setDocWatch).mockResolvedValue({ success: false, error: 'TARGET_OVERLAP' });
    vi.mocked(window.mnemo.vault.delete).mockResolvedValue({ success: true });

    mountWithCanvas();
    window.dispatchEvent(pasteEvent(document.body));
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/new vault/i));
    await waitFor(() => expect(screen.getByDisplayValue('Screens')).toBeTruthy());
    fireEvent.click(screen.getByText(/create and send/i));
    await waitFor(() => expect(window.mnemo.vault.delete).toHaveBeenCalledWith(
      { path: 'C:/infinity/screens', deleteDocs: false },
    ));
    await waitFor(() => expect(screen.getByText(/already watched/i)).toBeTruthy());
    expect(toVault).not.toHaveBeenCalled();
  });

  it('a captured PDF with no OCR engine OFFERS the setup — « Later » holds for the session', async () => {
    sessionStorage.removeItem('mnemo:capture-engine-offer-dismissed');
    vi.mocked(window.mnemo.ocr.engines).mockResolvedValue({
      success: true,
      data: { engines: [{ id: 'rapidocr', label: 'RapidOCR', gpu: false }], active: 'rapidocr' },
    });
    const { canvasEl } = mountWithCanvas();
    const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(e, 'dataTransfer', {
      value: { files: [], getData: (tp: string) => tp === 'text/uri-list' ? 'https://example.com/doc.pdf' : '' },
    });
    Object.defineProperty(e, 'target', { value: canvasEl });
    canvasEl.dispatchEvent(e);
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalled());
    // The file is SAVED — the offer is about making it readable, not a gate.
    await waitFor(() => expect(screen.getByText(/make this capture readable/i)).toBeTruthy());
    // The panel INSIDE the offer is behind a lazy boundary and arrives with its
    // chunk; the offer's own wrapper, asserted above, is not.
    expect(await screen.findByText(/ocr engine/i)).toBeTruthy();
    fireEvent.click(screen.getByText('Later', { exact: true }));
    expect(screen.queryByText(/make this capture readable/i)).toBeNull();
    expect(sessionStorage.getItem('mnemo:capture-engine-offer-dismissed')).toBe('1');
  });

  it('an item grabbed IN the capture browser lands on THIS picker, kind \'browser\'', async () => {
    const onFromBrowser = vi.mocked(window.mnemo.capture.onFromBrowser);
    mountWithCanvas();
    const cb = onFromBrowser.mock.calls[0]?.[0];
    expect(cb).toBeTruthy();
    await act(async () => {
      cb?.({ items: [{ url: 'https://example.com/pot.jpg' }] });
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    // Named: the picker now carries TWO checkboxes (remember + also-sticker).
    fireEvent.click(screen.getByRole('checkbox', { name: /remember/i }));
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalledWith({
      workspaceId: 'ceramik', items: [{ url: 'https://example.com/pot.jpg' }],
    }));
    // The standing choice lives under ITS OWN door — never paste's or drop's.
    expect(localStorage.getItem('mnemo:capture-vault:browser')).toBe('ceramik');
    expect(localStorage.getItem('mnemo:capture-vault:paste')).toBeNull();
  });

  it('a drop on a WIDGET is the widget\'s — the canvas never claims it', async () => {
    const { canvasEl } = mountWithCanvas();
    const widget = document.createElement('div');
    widget.setAttribute('data-widget-id', 'chat');
    canvasEl.appendChild(widget);
    const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(e, 'dataTransfer', {
      value: { files: [], getData: () => 'https://example.com/pot.jpg' },
    });
    Object.defineProperty(e, 'target', { value: widget });
    canvasEl.dispatchEvent(e);
    await new Promise(r => setTimeout(r, 30));
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
  });
  it('several images open the REVIEW first; what survives it reaches the picker, then the vault', async () => {
    mountWithCanvas();
    window.dispatchEvent(multiPasteEvent(document.body, ['a.png', 'b.png', 'c.png']));
    // The review, not the picker: the human sorts before choosing a vault.
    await screen.findByTestId('capture-review');
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /^remove$/i })[1]!);
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    expect(screen.getByText('2 item(s) to memorize')).toBeTruthy();
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(toVault).toHaveBeenCalledWith({
      workspaceId: 'ceramik',
      items: [expect.objectContaining({ suggestedName: 'a.png' }), expect.objectContaining({ suggestedName: 'c.png' })],
    }));
  });

  it('a big batch is sent in tranches of 8, the count moves, and « Stop » keeps what is saved', async () => {
    const names = Array.from({ length: 20 }, (_, i) => `img-${i}.png`);
    let releaseFirst: (() => void) | null = null;
    toVault
      .mockImplementationOnce(() => new Promise(resolve => { releaseFirst = () => resolve({ success: true, data: { saved: 8, failed: [] } }); }))
      .mockResolvedValue({ success: true, data: { saved: 8, failed: [] } });
    mountWithCanvas();
    window.dispatchEvent(multiPasteEvent(document.body, names));
    await screen.findByTestId('capture-review');
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    fireEvent.click(screen.getByText('CERAMIK'));
    // First tranche in flight: 8 items, the count says so, the door is « Stop », not locked.
    await waitFor(() => expect(toVault).toHaveBeenCalledTimes(1));
    expect(toVault.mock.calls[0]![0].items).toHaveLength(8);
    expect(screen.getByRole('status').textContent).toContain('0/20');
    fireEvent.click(screen.getByRole('button', { name: /^stop$/i }));
    releaseFirst!();
    // Stopped after the tranche in flight: no second call, the banner says what stayed.
    await screen.findByText(/8 saved.*stopped by you/);
    expect(toVault).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
  });

  it('the browser\'s batch (names without extension, hint: image) is ALL images: review, then a sticker exit without a ratio', async () => {
    let fromBrowser: ((p: { items: Array<{ url?: string; suggestedName?: string; hint?: 'image' }> }) => void) | null = null;
    vi.mocked(window.mnemo.capture.onFromBrowser).mockImplementation((cb) => { fromBrowser = cb; return () => {}; });
    mountWithCanvas();
    expect(fromBrowser).not.toBeNull();
    fromBrowser!({ items: [
      { url: 'https://ex.com/img?id=1', suggestedName: 'image-001', hint: 'image' },
      { url: 'https://ex.com/img?id=2', suggestedName: 'image-002', hint: 'image' },
    ] });
    await screen.findByTestId('capture-review');
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    // Field 2026-09-02: this read « 10/44 » — the ratio only shows on a MIXED batch.
    const sticker = screen.getByRole('button', { name: /place on the canvas as sticker/i });
    expect(sticker.textContent).not.toMatch(/\d+\/\d+/);
  });

  it('a tranche that FAILS keeps what the earlier ones saved, and the banner says both', async () => {
    // Review 2026-09-02: the send threw on a failed tranche and the banner
    // showed the error alone — 8 files in the vault, unsaid, re-sent as _1.
    const names = Array.from({ length: 20 }, (_, i) => `img-${i}.png`);
    toVault
      .mockResolvedValueOnce({ success: true, data: { saved: 8, failed: [] } })
      .mockResolvedValueOnce({ success: false, error: 'NO_TARGET' });
    mountWithCanvas();
    window.dispatchEvent(multiPasteEvent(document.body, names));
    await screen.findByTestId('capture-review');
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    fireEvent.click(screen.getByText('CERAMIK'));
    // The first tranche is in the vault, the second failed with a reason, the
    // third is not attempted: saved AND failed are said, with the reason.
    await screen.findByText(/8 saved.*8 failed \(NO_TARGET\)/);
    expect(toVault).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
  });

  it('announces only the files a tranche ACCEPTED, by name (doc 92 §33: the far view marks those kept)', async () => {
    const pending: unknown[] = [];
    const onPending = (e: Event): void => { pending.push((e as CustomEvent).detail); };
    window.addEventListener('mnemo:capture-pending', onPending);
    try {
      toVault.mockResolvedValueOnce({ success: true, data: { saved: 1, failed: [{ name: 'b.png', error: 'TOO_LARGE' }] } });
      mountWithCanvas();
      window.dispatchEvent(multiPasteEvent(document.body, ['a.png', 'b.png']));
      await screen.findByTestId('capture-review');
      fireEvent.click(screen.getByRole('button', { name: /continue/i }));
      await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
      fireEvent.click(screen.getByText('CERAMIK'));
      await waitFor(() => expect(pending).toHaveLength(1));
      expect(pending[0]).toMatchObject({ names: ['a.png'], vaultLabel: 'CERAMIK' });
    } finally {
      window.removeEventListener('mnemo:capture-pending', onPending);
    }
  });

  it('cancelling the review sends nothing and opens no picker', async () => {
    mountWithCanvas();
    window.dispatchEvent(multiPasteEvent(document.body, ['a.png', 'b.png']));
    await screen.findByTestId('capture-review');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('capture-review')).toBeNull());
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
    expect(toVault).not.toHaveBeenCalled();
  });


  describe('the cap says what it dropped (a silent cap is a lie about the batch)', () => {
    /** N http(s) URLs dragged at once — non-image, so the review is skipped. */
    const dropUrls = (canvasEl: HTMLElement, n: number): void => {
      const list = Array.from({ length: n }, (_, i) => `https://example.com/doc-${i}.html`).join('\n');
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', {
        value: { files: [], getData: (t: string) => (t === 'text/uri-list' ? list : '') },
      });
      Object.defineProperty(e, 'target', { value: canvasEl });
      canvasEl.dispatchEvent(e);
    };

    it('the picker NAMES the items the drop had to leave behind', async () => {
      const { canvasEl } = mountWithCanvas();
      dropUrls(canvasEl, 30);
      await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy(), { timeout: 5_000 });
      // The count above says 24; without this line that number reads as "all
      // of them" and six documents are nowhere.
      const note = screen.getByTestId('capture-too-many');
      expect(note.textContent).toMatch(/6/);
      expect(note.textContent).toMatch(/24/);
    });

    it('the remembered route has no picker — the closing banner carries it', async () => {
      localStorage.setItem('mnemo:capture-vault:drop', 'ceramik');
      toVault.mockResolvedValue({ success: true, data: { saved: 8, failed: [] } });
      const { canvasEl } = mountWithCanvas();
      dropUrls(canvasEl, 30);
      // 24 kept, in tranches of 8, and never the 30 that were dropped.
      await waitFor(() => expect(toVault).toHaveBeenCalledTimes(3), { timeout: 5_000 });
      const sent = toVault.mock.calls.reduce((n, c) => n + (c[0] as { items: unknown[] }).items.length, 0);
      expect(sent).toBe(24);
      expect(screen.queryByTestId('capture-too-many')).toBeNull(); // no picker at all
      await waitFor(() => expect(screen.getByText(/6 more were not taken/i)).toBeTruthy(), { timeout: 5_000 });
    });

    it('a batch that FITS says nothing about a cap', async () => {
      const { canvasEl } = mountWithCanvas();
      dropUrls(canvasEl, 3);
      await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy(), { timeout: 5_000 });
      expect(screen.queryByTestId('capture-too-many')).toBeNull();
    });

    it('30 FILES dropped at once: 24 travel, and the six are named', async () => {
      // The file branch of the collector, which is the one an OS drag uses.
      const files = Array.from({ length: 30 }, (_, i) =>
        new File([Uint8Array.from([1, 2, 3])], `page-${i}.html`, { type: 'text/html' }));
      const { canvasEl } = mountWithCanvas();
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', { value: { files, getData: () => '' } });
      Object.defineProperty(e, 'target', { value: canvasEl });
      canvasEl.dispatchEvent(e);
      await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy(), { timeout: 5_000 });
      expect(screen.getByText(/24 item/i)).toBeTruthy();
      expect(screen.getByTestId('capture-too-many').textContent).toMatch(/6/);
    });

    it('a paste of 30 images: the count survives the review screen', async () => {
      // The review hands its kept items back to the router; the number the
      // gesture never took has to ride along or it is lost at that door.
      const names = Array.from({ length: 30 }, (_, i) => `img-${i}.png`);
      mountWithCanvas();
      window.dispatchEvent(multiPasteEvent(document.body, names));
      await screen.findByTestId('capture-review');
      expect(screen.getAllByTestId('review-image')).toHaveLength(24);
      fireEvent.click(screen.getByRole('button', { name: /continue/i }));
      await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy(), { timeout: 5_000 });
      expect(screen.getByTestId('capture-too-many').textContent).toMatch(/6/);
    });
  });

  it('« Arrêter » is acknowledged on the press, not two minutes later', async () => {
    // The stop flag is a ref (the loop reads it between tranches) and writing a
    // ref renders nothing: the button's `disabled` used to hang off that ref, so
    // the press produced no visible change at all while a tranche ran.
    type ToVaultResult = Awaited<ReturnType<typeof window.mnemo.capture.toVault>>;
    let releaseFirst: (v: ToVaultResult) => void = () => {};
    toVault.mockImplementationOnce(() => new Promise<ToVaultResult>(r => { releaseFirst = r; }));
    const list = Array.from({ length: 20 }, (_, i) => `https://example.com/doc-${i}.html`).join('\n');
    const { canvasEl } = mountWithCanvas();
    const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(e, 'dataTransfer', {
      value: { files: [], getData: (t: string) => (t === 'text/uri-list' ? list : '') },
    });
    Object.defineProperty(e, 'target', { value: canvasEl });
    canvasEl.dispatchEvent(e);
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy(), { timeout: 5_000 });
    fireEvent.click(screen.getByText('CERAMIK'));
    // The send is in flight and the cancel button has become « Arrêter ».
    const stop = await screen.findByRole('button', { name: /^stop$/i }, { timeout: 5_000 });
    expect((stop as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(stop);
    // Immediately, with the first tranche still hanging: the press is visible.
    await waitFor(() => expect((screen.getByRole('button', { name: /^stop$/i }) as HTMLButtonElement).disabled).toBe(true), { timeout: 5_000 });
    await act(async () => { releaseFirst({ success: true, data: { saved: 8, failed: [] } }); });
    // And it really stopped: the second tranche was never attempted.
    await waitFor(() => expect(screen.getByText(/stopped by you/i)).toBeTruthy(), { timeout: 5_000 });
    expect(toVault).toHaveBeenCalledTimes(1);
  });

});

/** A drop carrying what the runtime DECLARES a directory (G25). */
function folderDropEvent(target: EventTarget, folders: Array<{ name: string; path?: string }>, looseFiles = 0): DragEvent {
  const files: File[] = folders.map(f => {
    const file = new File([], f.name, { type: '' });
    if (f.path !== undefined) Object.defineProperty(file, 'path', { value: f.path });
    return file;
  });
  const items = folders.map(() => ({ webkitGetAsEntry: () => ({ isDirectory: true }) }));
  for (let i = 0; i < looseFiles; i++) {
    files.push(new File([Uint8Array.from([1, 2, 3])], `loose-${i}.png`, { type: 'image/png' }));
    items.push({ webkitGetAsEntry: () => ({ isDirectory: false }) });
  }
  const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(e, 'dataTransfer', { value: { files, items, types: ['Files'], getData: () => '' } });
  Object.defineProperty(e, 'target', { value: target });
  Object.defineProperty(e, 'clientX', { value: 10 });
  Object.defineProperty(e, 'clientY', { value: 10 });
  return e;
}

describe('CanvasCapture — a dropped FOLDER is watched, never copied (G25)', () => {
  const vaultCreate = vi.mocked(window.mnemo.vault.create);
  const setDocWatch = vi.mocked(window.mnemo.vault.setDocWatch);
  const getConfig = vi.mocked(window.mnemo.vault.getConfig);
  const scanTree = vi.mocked(window.mnemo.vault.scanTree);

  beforeEach(() => {
    getConfig.mockResolvedValue({ rootPath: '/root' } as never);
    vaultCreate.mockResolvedValue({ success: true, manifest: { id: 'uuid-1', displayName: 'Vacances', absolutePath: '/root/vacances', type: 'CREATIVE' } } as never);
    setDocWatch.mockResolvedValue({ success: true } as never);
  });

  it('opens the folder question (not the picker); « create and watch » makes a vault whose target IS the folder, and no byte is sent', async () => {
    const { canvasEl } = mountWithCanvas();
    canvasEl.dispatchEvent(folderDropEvent(canvasEl, [{ name: 'Vacances', path: 'C:\\Photos\\Vacances' }]));
    const card = await screen.findByTestId('capture-folder-ask');
    expect(card.textContent).toContain('Folder dropped: Vacances');
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
    fireEvent.click(screen.getByText('Create and watch'));
    await waitFor(() => expect(setDocWatch).toHaveBeenCalledWith('/root/vacances', expect.objectContaining({
      path: 'C:\\Photos\\Vacances', enabled: true, lastSyncAt: null, depth: 5,
    })));
    expect(vaultCreate).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Vacances', parentDir: '/root' }));
    expect(toVault).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId('capture-folder-ask')).toBeNull());
    expect(screen.getByText(/Vacances now watches C:\\Photos\\Vacances/)).toBeTruthy();
  });

  it('« existing vault » lists the adoptable vaults from the tree and adds the folder as THEIR target, creating nothing', async () => {
    scanTree.mockResolvedValue({ success: true, nodes: [
      { manifest: { id: 'a', displayName: 'CERAMIK', absolutePath: '/root/ceramik' }, children: [] },
      { manifest: { id: 'app', displayName: 'app-x', absolutePath: '/root/app-x', appSandbox: { appId: 'x' } }, children: [] },
    ] } as never);
    const { canvasEl } = mountWithCanvas();
    canvasEl.dispatchEvent(folderDropEvent(canvasEl, [{ name: 'Vacances', path: '/photos/vacances' }]));
    await screen.findByTestId('capture-folder-ask');
    fireEvent.click(screen.getByText('Add this folder to an existing vault'));
    await waitFor(() => expect(screen.getByText('CERAMIK')).toBeTruthy());
    expect(screen.queryByText('app-x')).toBeNull();
    fireEvent.click(screen.getByText('CERAMIK'));
    await waitFor(() => expect(setDocWatch).toHaveBeenCalledWith('/root/ceramik', expect.objectContaining({ path: '/photos/vacances', enabled: true })));
    expect(vaultCreate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/CERAMIK now watches \/photos\/vacances/)).toBeTruthy());
  });

  it('a refused target (overlap) is SAID on the card and the seconds-old vault is rolled back', async () => {
    setDocWatch.mockResolvedValue({ success: false, error: 'TARGET_OVERLAP', overlapPath: '/photos' } as never);
    const vaultDelete = vi.mocked(window.mnemo.vault.delete);
    const { canvasEl } = mountWithCanvas();
    canvasEl.dispatchEvent(folderDropEvent(canvasEl, [{ name: 'Vacances', path: '/photos/vacances' }]));
    await screen.findByTestId('capture-folder-ask');
    fireEvent.click(screen.getByText('Create and watch'));
    await waitFor(() => expect(vaultDelete).toHaveBeenCalledWith({ path: '/root/vacances', deleteDocs: false }));
    expect(screen.getByTestId('capture-folder-ask').textContent).toContain('already');
  });

  it('a folder the runtime gave no path for is refused on the banner, with what to do instead', async () => {
    const { canvasEl } = mountWithCanvas();
    canvasEl.dispatchEvent(folderDropEvent(canvasEl, [{ name: 'Vacances' }]));
    await waitFor(() => expect(screen.getByText(/no readable path/i)).toBeTruthy());
    expect(screen.queryByTestId('capture-folder-ask')).toBeNull();
    expect(vaultCreate).not.toHaveBeenCalled();
  });

  it('whatever rode along with the folder is COUNTED on the card, never dropped mute', async () => {
    const { canvasEl } = mountWithCanvas();
    canvasEl.dispatchEvent(folderDropEvent(canvasEl, [{ name: 'A', path: '/a' }, { name: 'B', path: '/b' }], 3));
    await screen.findByTestId('capture-folder-ask');
    expect(screen.getByTestId('capture-folder-skipped').textContent).toContain('4 other item(s)');
  });

  describe('a dropped git REPO is offered its split first (doc 204)', () => {
    const analyze = vi.mocked(window.mnemo.vault.analyzeRepoFolder);
    const repo = {
      isRepo: true, repoRoot: 'C:/dev/Orchard', isRepoRoot: true, name: 'Orchard',
      docs: { files: 2, readableFiles: 2, extensions: ['.md'] },
      code: [{ language: 'python', files: 3, readableFiles: 3, extensions: ['.py'] }],
      config: { files: 0, readableFiles: 0, extensions: [] },
      commits: 12, totalFiles: 5, truncated: false,
    };
    afterEach(() => { analyze.mockResolvedValue({ success: true, data: { isRepo: false } } as never); });

    it('the triage opens instead of the folder card, and nothing is watched before the answer', async () => {
      analyze.mockResolvedValue({ success: true, data: repo } as never);
      const { canvasEl } = mountWithCanvas();
      canvasEl.dispatchEvent(folderDropEvent(canvasEl, [{ name: 'Orchard', path: 'C:\\dev\\Orchard' }]));
      await screen.findByRole('dialog', { name: 'Git repository' });
      expect(analyze).toHaveBeenCalledWith('C:\\dev\\Orchard');
      expect(screen.queryByTestId('capture-folder-ask')).toBeNull();
      expect(setDocWatch).not.toHaveBeenCalled();
      expect(vaultCreate).not.toHaveBeenCalled();
    });

    it('« all in one vault » goes on to the usual folder card', async () => {
      analyze.mockResolvedValue({ success: true, data: repo } as never);
      const { canvasEl } = mountWithCanvas();
      canvasEl.dispatchEvent(folderDropEvent(canvasEl, [{ name: 'Orchard', path: 'C:\\dev\\Orchard' }]));
      fireEvent.click(await screen.findByText('All in one vault'));
      expect(await screen.findByTestId('capture-folder-ask')).toBeTruthy();
    });

    it('« cancel » ends there: no folder card, nothing watched (review M35)', async () => {
      analyze.mockResolvedValue({ success: true, data: repo } as never);
      const { canvasEl } = mountWithCanvas();
      canvasEl.dispatchEvent(folderDropEvent(canvasEl, [{ name: 'Orchard', path: 'C:\\dev\\Orchard' }]));
      const dialog = await screen.findByRole('dialog', { name: 'Git repository' });
      fireEvent.click(within(dialog).getByText('Cancel'));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Git repository' })).toBeNull());
      expect(screen.queryByTestId('capture-folder-ask')).toBeNull();
      expect(setDocWatch).not.toHaveBeenCalled();
    });
  });
});
