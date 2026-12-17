// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerPdf.test.tsx — a PDF read inside the explorer (doc 174 §17).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ExplorerPdf from './ExplorerPdf';
import { docPanelKind } from './noteText';
import { guardedLeave, type PdfLeaveGuard } from './pdfLeaveGuard';
import { __resetPdfDraftsForTests } from './pdfDrafts';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key);
const PATH = 'C:/Docs/book.pdf';
const mount = () => render(<ExplorerPdf path={PATH} name="book.pdf" t={t} onClose={vi.fn()} onOpenWith={vi.fn()} />);

beforeEach(() => {
  __resetPdfDraftsForTests();
  vi.clearAllMocks();
  vi.mocked(window.mnemo.explorer.pdfInfo).mockResolvedValue({ success: true, data: { pages: 3 } });
  vi.mocked(window.mnemo.explorer.pdfPage).mockImplementation(async ({ page }) => (
    page === 2
      ? { success: false, error: 'NOT_DRAWN' }
      : { success: true, data: { dataUrl: `data:image/png;base64,p${page}`, width: 800, height: 1100 } }
  ));
});

describe('docPanelKind', () => {
  it('a note, plain text and a PDF open in the panel; code, JSON and Word do not', () => {
    expect(['a.md', 'b.txt', 'c.CSV', 'd.log', 'e.pdf', 'f.json', 'g.docx', 'h.ts'].map(docPanelKind))
      .toEqual(['note', 'text', 'text', 'text', 'pdf', null, null, null]);
  });
});

describe('ExplorerPdf', () => {
  it('says the page count and asks main for each page, at a width that is a step of 200 px', async () => {
    mount();
    expect(await screen.findByText('explorer.pdf.pages:{"count":3}')).toBeInTheDocument();
    expect(await screen.findByAltText('explorer.pdf.page:{"page":1}')).toHaveAttribute('src', 'data:image/png;base64,p1');
    const widths = vi.mocked(window.mnemo.explorer.pdfPage).mock.calls.map(c => c[0].width);
    expect(widths.every(w => w % 200 === 0)).toBe(true);
    expect(vi.mocked(window.mnemo.explorer.pdfPage).mock.calls.map(c => c[0].page).sort()).toEqual([1, 2, 3]);
  });

  it('a page that cannot be drawn says so in its own frame; the others still read', async () => {
    mount();
    expect(await screen.findByText('explorer.error.NOT_DRAWN')).toBeInTheDocument();
    expect(await screen.findByAltText('explorer.pdf.page:{"page":3}')).toBeInTheDocument();
  });

  it('zoom draws the pages again, wider', async () => {
    mount();
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    const before = Math.max(...vi.mocked(window.mnemo.explorer.pdfPage).mock.calls.map(c => c[0].width));
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.zoomIn' }));
    await waitFor(() => expect(Math.max(...vi.mocked(window.mnemo.explorer.pdfPage).mock.calls.map(c => c[0].width))).toBeGreaterThan(before));
  });

  it('a PDF it cannot open says why and offers the program of the OS', async () => {
    vi.mocked(window.mnemo.explorer.pdfInfo).mockResolvedValueOnce({ success: false, error: 'TOO_LARGE' });
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('explorer.error.TOO_LARGE');
    expect(window.mnemo.explorer.pdfPage).not.toHaveBeenCalled();
  });
});

describe('ExplorerPdf annotations (doc 248)', () => {
  // jsdom lays nothing out: each layer is said to be a 400 × 550 page at the origin.
  const rect = { left: 0, top: 0, width: 400, height: 550, right: 400, bottom: 550, x: 0, y: 0, toJSON: () => ({}) };
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
  });

  const layer = async () => {
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    return screen.getByTestId('pdf-layer-1');
  };
  const stroke = (el: HTMLElement, pts: Array<[number, number]>) => {
    fireEvent.pointerDown(el, { button: 0, buttons: 1, clientX: pts[0]![0], clientY: pts[0]![1], pointerId: 1 });
    for (const [x, y] of pts.slice(1)) fireEvent.pointerMove(el, { buttons: 1, clientX: x, clientY: y, pointerId: 1 });
    fireEvent.pointerUp(el, { pointerId: 1 });
  };

  it('without a tool the layer lets the page scroll; the pen draws a stroke; undo takes it back', async () => {
    mount();
    const el = await layer();
    expect(el.style.pointerEvents).toBe('none');
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    expect(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' })).toHaveAttribute('aria-pressed', 'true');
    expect(el.style.pointerEvents).toBe('auto');
    stroke(el, [[40, 55], [200, 110], [360, 55]]);
    const paths = el.querySelectorAll('path');
    expect(paths).toHaveLength(1);
    expect(paths[0]!.getAttribute('stroke')).toBe('rgb(214 40 40)');
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.undo' }));
    expect(el.querySelectorAll('path')).toHaveLength(0);
  });

  it('the highlighter draws wide and see-through, in its own colour', async () => {
    mount();
    const el = await layer();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.highlight' }));
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.colours.pink' }));
    stroke(el, [[40, 100], [360, 100]]);
    const p = el.querySelector('path')!;
    expect(p.getAttribute('stroke-opacity')).toBe('0.4');
    expect(p.getAttribute('stroke')).toBe('rgb(255 105 180)');
    expect(Number(p.getAttribute('stroke-width'))).toBeGreaterThan(5);
  });

  it('the text tool places a note where clicked; typed then left, it stays; left empty, it goes', async () => {
    mount();
    const el = await layer();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.text' }));
    fireEvent.pointerDown(el, { button: 0, buttons: 1, clientX: 100, clientY: 275 });
    const box = screen.getByRole('textbox', { name: 'explorer.pdf.annotate.text' });
    fireEvent.change(box, { target: { value: 'Validé' } });
    fireEvent.blur(box);
    const shown = screen.getByRole('note');
    expect(shown).toHaveTextContent('Validé');
    expect(shown.style.left).toBe('25%');
    expect(shown.style.top).toBe('50%');
    fireEvent.pointerDown(el, { button: 0, buttons: 1, clientX: 300, clientY: 400 });
    fireEvent.blur(screen.getByRole('textbox', { name: 'explorer.pdf.annotate.text' }));
    expect(screen.getAllByRole('note')).toHaveLength(1);
  });

  it('the eraser removes the stroke it passes over, and only that one', async () => {
    mount();
    const el = await layer();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    stroke(el, [[40, 55], [360, 55]]);
    stroke(el, [[40, 440], [360, 440]]);
    const bottom = el.querySelectorAll('path')[1]!.getAttribute('d');
    expect(el.querySelectorAll('path')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.eraser' }));
    stroke(el, [[200, 30], [200, 80]]);
    const left = el.querySelectorAll('path');
    expect(left).toHaveLength(1);
    expect(left[0]!.getAttribute('d')).toBe(bottom);
  });
});

describe('ExplorerPdf, the annotated copy (doc 248 lot 4)', () => {
  const rect = { left: 0, top: 0, width: 400, height: 550, right: 400, bottom: 550, x: 0, y: 0, toJSON: () => ({}) };
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
    vi.mocked(window.mnemo.explorer.pdfSaveAnnotated).mockResolvedValue({ success: true, data: { path: 'C:/Docs/book explorer.pdf.annotate.suffix.pdf', count: 1 } });
  });
  const draw = async () => {
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    const el = screen.getByTestId('pdf-layer-1');
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    fireEvent.pointerDown(el, { button: 0, buttons: 1, clientX: 40, clientY: 55 });
    fireEvent.pointerMove(el, { buttons: 1, clientX: 360, clientY: 55 });
    fireEvent.pointerUp(el);
  };

  it('nothing drawn, nothing to save; drawn, the copy is asked of main with the strokes in fractions and the word for its name', async () => {
    mount();
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    expect(screen.getByRole('button', { name: 'explorer.pdf.annotate.save' })).toBeDisabled();
    await draw();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.save' }));
    expect(await screen.findByRole('status')).toHaveTextContent('explorer.pdf.annotate.saved');
    const [req] = vi.mocked(window.mnemo.explorer.pdfSaveAnnotated).mock.calls[0]!;
    expect(req.path).toBe(PATH);
    expect(req.suffix).toBe('explorer.pdf.annotate.suffix');
    expect(req.annotations).toEqual([expect.objectContaining({ kind: 'ink', page: 1, color: 'red', points: [0.1, 0.1, 0.9, 0.1] })]);
    // Saved: nothing left to save until something new is drawn.
    expect(screen.getByRole('button', { name: 'explorer.pdf.annotate.save' })).toBeDisabled();
  });

  it('closing with strokes not saved asks once: « Don\'t save » closes, « Keep annotating » stays, a save that fails says why and stays', async () => {
    const onClose = vi.fn();
    render(<ExplorerPdf path={PATH} name="book.pdf" t={t} onClose={onClose} onOpenWith={vi.fn()} />);
    await draw();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.note.close' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.unsavedCancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.note.close' }));
    vi.mocked(window.mnemo.explorer.pdfSaveAnnotated).mockResolvedValueOnce({ success: false, error: 'OUTSIDE_PLACES' });
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.unsavedSave' }));
    expect(await screen.findByText(/explorer\.pdf\.annotate\.saveFailed/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.unsavedDiscard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('nothing drawn: closing closes at once', async () => {
    const onClose = vi.fn();
    render(<ExplorerPdf path={PATH} name="book.pdf" t={t} onClose={onClose} onOpenWith={vi.fn()} />);
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    fireEvent.click(screen.getByRole('button', { name: 'explorer.note.close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ExplorerPdf, sharing (doc 248 lot 5)', () => {
  const rect = { left: 0, top: 0, width: 400, height: 550, right: 400, bottom: 550, x: 0, y: 0, toJSON: () => ({}) };
  const COPY = 'C:/Docs/book annoté.pdf';
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
    vi.mocked(window.mnemo.explorer.pdfSaveAnnotated).mockResolvedValue({ success: true, data: { path: COPY, count: 1 } });
    vi.mocked(window.mnemo.explorer.dragOut).mockResolvedValue({ success: true });
    vi.mocked(window.mnemo.explorer.copyFile).mockResolvedValue({ success: true, data: { copied: 'file' } });
    vi.mocked(window.mnemo.explorer.reveal).mockResolvedValue({ success: true });
  });

  it('before any copy the PDF itself is dragged out; once saved, the annotated copy is', async () => {
    mount();
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    fireEvent.dragStart(screen.getByTestId('pdf-drag-out'));
    await waitFor(() => expect(window.mnemo.explorer.dragOut).toHaveBeenCalledWith({ path: PATH }));
    const el = screen.getByTestId('pdf-layer-1');
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    fireEvent.pointerDown(el, { button: 0, buttons: 1, clientX: 40, clientY: 55 });
    fireEvent.pointerUp(el);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.save' }));
    await screen.findByText(/explorer\.pdf\.annotate\.saved/);
    fireEvent.dragStart(screen.getByTestId('pdf-drag-out'));
    await waitFor(() => expect(window.mnemo.explorer.dragOut).toHaveBeenLastCalledWith({ path: COPY }));
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.share.reveal' }));
    await waitFor(() => expect(window.mnemo.explorer.reveal).toHaveBeenCalledWith({ path: COPY }));
  });

  it('« Copy the file » says what landed on the clipboard: the file, or only its path', async () => {
    mount();
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.share.copy' }));
    expect(await screen.findByText('explorer.pdf.share.copied')).toBeInTheDocument();
    vi.mocked(window.mnemo.explorer.copyFile).mockResolvedValueOnce({ success: true, data: { copied: 'path' } });
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.share.copy' }));
    expect(await screen.findByText('explorer.pdf.share.copiedPath')).toBeInTheDocument();
  });

  it('a refusal is said, never silent', async () => {
    vi.mocked(window.mnemo.explorer.dragOut).mockResolvedValueOnce({ success: false, error: 'OUTSIDE_PLACES' });
    mount();
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    fireEvent.dragStart(screen.getByTestId('pdf-drag-out'));
    expect(await screen.findByText(/explorer\.pdf\.share\.failed/)).toBeInTheDocument();
  });
});

describe('ExplorerPdf, the way out of its host (doc 248 §3 rule 6)', () => {
  const rect = { left: 0, top: 0, width: 400, height: 550, right: 400, bottom: 550, x: 0, y: 0, toJSON: () => ({}) };
  beforeEach(() => { vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect); });

  it("the window's ✕ or another file: nothing drawn, it goes at once; strokes not saved, it asks, and « Don't save » goes the HOST's way, not the reader's close", async () => {
    const guard: PdfLeaveGuard = { current: null };
    const onClose = vi.fn();
    render(<ExplorerPdf path={PATH} name="book.pdf" t={t} onClose={onClose} onOpenWith={vi.fn()} leaveGuard={guard} />);
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    const first = vi.fn();
    guardedLeave(guard, first);
    expect(first).toHaveBeenCalledTimes(1);

    const el = screen.getByTestId('pdf-layer-1');
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    fireEvent.pointerDown(el, { button: 0, buttons: 1, clientX: 40, clientY: 55 });
    fireEvent.pointerUp(el);
    const away = vi.fn();
    act(() => guardedLeave(guard, away));
    expect(away).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.unsavedDiscard' }));
    expect(away).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('the guard is let go when the reader goes', async () => {
    const guard: PdfLeaveGuard = { current: null };
    const { unmount } = render(<ExplorerPdf path={PATH} name="book.pdf" t={t} onClose={vi.fn()} onOpenWith={vi.fn()} leaveGuard={guard} />);
    await screen.findByAltText('explorer.pdf.page:{"page":1}');
    expect(guard.current).not.toBeNull();
    unmount();
    expect(guard.current).toBeNull();
  });
});

describe('ExplorerPdf, after the logic verifier (doc 248, 2026-11-18)', () => {
  const rect = { left: 0, top: 0, width: 400, height: 550, right: 400, bottom: 550, x: 0, y: 0, toJSON: () => ({}) };
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
    vi.mocked(window.mnemo.explorer.pdfSaveAnnotated).mockResolvedValue({ success: true, data: { path: 'C:/Docs/book annoté.pdf', count: 1 } });
  });
  const page = async () => { await screen.findByAltText('explorer.pdf.page:{"page":1}'); return screen.getByTestId('pdf-layer-1'); };
  const line = (el: HTMLElement, y: number) => {
    fireEvent.pointerDown(el, { button: 0, buttons: 1, clientX: 40, clientY: y });
    fireEvent.pointerMove(el, { buttons: 1, clientX: 360, clientY: y });
    fireEvent.pointerUp(el);
  };

  it('the reader going away without a close (roll-up, another tab, the far view) finds its strokes again', async () => {
    const first = mount();
    const el = await page();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    line(el, 55);
    first.unmount();
    mount();
    expect((await page()).querySelectorAll('path')).toHaveLength(1);
    // Still not saved: closing asks.
    fireEvent.click(screen.getByRole('button', { name: 'explorer.note.close' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('left through a door that asks, nothing is found again', async () => {
    const first = mount();
    const el = await page();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    line(el, 55);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.note.close' }));
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.unsavedDiscard' }));
    first.unmount();
    mount();
    expect((await page()).querySelectorAll('path')).toHaveLength(0);
  });

  it('one eraser sweep across two strokes erases both, and one « Undo » brings both back', async () => {
    mount();
    const el = await page();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    line(el, 100);
    line(el, 140);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.eraser' }));
    fireEvent.pointerDown(el, { button: 0, buttons: 1, clientX: 200, clientY: 80 });
    fireEvent.pointerMove(el, { buttons: 1, clientX: 200, clientY: 160 });
    fireEvent.pointerUp(el);
    expect(el.querySelectorAll('path')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.undo' }));
    expect(el.querySelectorAll('path')).toHaveLength(2);
  });

  it('« Save » in the question clicked twice writes one copy', async () => {
    let done: (v: { success: boolean; data: { path: string; count: number } }) => void = () => {};
    vi.mocked(window.mnemo.explorer.pdfSaveAnnotated).mockImplementation(() => new Promise((r) => { done = r; }));
    mount();
    const el = await page();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    line(el, 55);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.note.close' }));
    const save = screen.getByRole('button', { name: 'explorer.pdf.annotate.unsavedSave' });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(window.mnemo.explorer.pdfSaveAnnotated).toHaveBeenCalledTimes(1);
    await act(async () => { done({ success: true, data: { path: 'C:/Docs/book annoté.pdf', count: 1 } }); });
  });

  it('after a save, a note placed and left empty changes nothing: no « not saved », no undo step', async () => {
    mount();
    const el = await page();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    line(el, 55);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.save' }));
    await screen.findByText(/explorer\.pdf\.annotate\.saved/);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.text' }));
    fireEvent.pointerDown(el, { button: 0, buttons: 1, clientX: 100, clientY: 300 });
    fireEvent.blur(screen.getByRole('textbox', { name: 'explorer.pdf.annotate.text' }));
    expect(screen.getByRole('button', { name: 'explorer.pdf.annotate.save' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.undo' }));
    // The undo step left is the stroke's, not the empty note's.
    expect(el.querySelectorAll('path')).toHaveLength(0);
  });

  it('strokes not saved: the file is neither dragged out nor copied, so what leaves is what is seen', async () => {
    mount();
    const el = await page();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.pdf.annotate.pen' }));
    line(el, 55);
    fireEvent.dragStart(screen.getByTestId('pdf-drag-out'));
    expect(screen.getByRole('button', { name: 'explorer.pdf.share.copy' })).toBeDisabled();
    expect(window.mnemo.explorer.dragOut).not.toHaveBeenCalled();
  });
});
