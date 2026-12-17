// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CaptureReview.test.tsx — the review step (doc 87 §7). What it owes: the
 * images grid asks main for the URL items' thumbnails once and hands back
 * ONLY the kept ones; the Markdown editor hands back edited bytes (and the
 * untouched item when nothing changed); the PDF screen shows the recovered
 * marks and adds a companion notes file only when there is something to
 * say; Escape cancels without validating.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import CaptureReview from './CaptureReview';
import { decodeUtf8Base64, encodeUtf8Base64 } from './captureReviewModel';

const preview = vi.mocked(window.mnemo.capture.preview);
const inspectPdf = vi.mocked(window.mnemo.capture.inspectPdf);

beforeEach(() => {
  preview.mockResolvedValue({ success: true, data: { previews: [] } });
  inspectPdf.mockResolvedValue({ success: true, data: { pages: 0, text: '', truncated: false, notes: [], notesScannedPages: 0 } });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('CaptureReview — images', () => {
  const items = [
    { url: 'https://ex.com/a.png', suggestedName: 'a.png' },
    { url: 'https://ex.com/b.png', suggestedName: 'b.png' },
    { bytesBase64: 'AAAA', suggestedName: 'c.png', mime: 'image/png' },
  ];

  it('asks main for the URL items only, shows the cells, hands back the kept ones', async () => {
    preview.mockResolvedValue({
      success: true,
      data: {
        previews: [
          { index: 0, thumbBase64: 'QUJD', rawBase64: null, mime: 'image/png', bytes: 1234, width: 320, height: 200, isImage: true },
          { index: 1, thumbBase64: null, rawBase64: null, mime: '', bytes: 0, width: null, height: null, isImage: false, error: 'HTTP 404' },
        ],
      },
    });
    const onValidate = vi.fn();
    render(<CaptureReview items={items} onValidate={onValidate} onCancel={() => {}} />);
    await waitFor(() => expect(preview).toHaveBeenCalledWith({ items: [items[0], items[1]] }));
    expect(onValidate).not.toHaveBeenCalled();
    // The broken link is a broken cell, said — and SET ASIDE by the analysis,
    // never selected by default (field 2026-09-02) — one ↺ away.
    await screen.findByText('HTTP 404');
    expect(screen.getAllByTestId('review-image')).toHaveLength(3);
    expect(screen.getByText('2 kept of 3')).toBeTruthy();
    expect(screen.getByText(/1 set aside by the analysis/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(onValidate).toHaveBeenCalledWith([items[0], items[2]]);
  });

  it('WebP / AVIF / GIF main could not decode travel raw and Chromium shows them; an icon and a non-image are set aside; a TIFF without preview is kept', async () => {
    const six = [
      { url: 'https://ex.com/a.webp', suggestedName: 'a', hint: 'image' as const },
      { url: 'https://ex.com/icon', suggestedName: 'icon', hint: 'image' as const },
      { url: 'https://ex.com/page', suggestedName: 'page', hint: 'image' as const },
      { url: 'https://ex.com/scan', suggestedName: 'scan', hint: 'image' as const },
    ];
    preview.mockResolvedValue({
      success: true,
      data: {
        previews: [
          { index: 0, thumbBase64: null, rawBase64: 'UklGR', mime: 'image/webp', bytes: 4000, width: null, height: null, isImage: true },
          { index: 1, thumbBase64: 'QUJD', rawBase64: null, mime: 'image/png', bytes: 200, width: 16, height: 16, isImage: true },
          { index: 2, thumbBase64: null, rawBase64: null, mime: 'text/html', bytes: 9000, width: null, height: null, isImage: false },
          { index: 3, thumbBase64: null, rawBase64: null, mime: 'image/tiff', bytes: 9_000_000, width: null, height: null, isImage: true },
        ],
      },
    });
    const onValidate = vi.fn();
    render(<CaptureReview items={six} onValidate={onValidate} onCancel={() => {}} />);
    await waitFor(() => expect(document.querySelector('[data-testid="review-image"] img')).not.toBeNull());
    expect((document.querySelector('[data-testid="review-image"] img') as HTMLImageElement).src).toBe('data:image/webp;base64,UklGR');
    expect(screen.getByText(/icon 16×16, set aside/i)).toBeTruthy();
    expect(screen.getByText(/not an image, set aside/i)).toBeTruthy();
    expect(screen.getByText(/no preview here \(image\/tiff\), kept/i)).toBeTruthy();
    expect(screen.getByText('2 kept of 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(onValidate).toHaveBeenCalledWith([six[0], six[3]]);
  });

  it('a data: URL Chromium refuses to decode is the last word: set aside as unreadable', async () => {
    const two = [{ url: 'https://ex.com/a', suggestedName: 'a', hint: 'image' as const }, { url: 'https://ex.com/b', suggestedName: 'b', hint: 'image' as const }];
    preview.mockResolvedValue({
      success: true,
      data: { previews: two.map((_, index) => ({ index, thumbBase64: null, rawBase64: 'AAAA', mime: 'image/webp', bytes: 10, width: null, height: null, isImage: true })) },
    });
    const onValidate = vi.fn();
    render(<CaptureReview items={two} onValidate={onValidate} onCancel={() => {}} />);
    await waitFor(() => expect(document.querySelectorAll('[data-testid="review-image"] img')).toHaveLength(2));
    fireEvent.error(document.querySelectorAll('[data-testid="review-image"] img')[0]!);
    expect(screen.getByText(/unreadable, set aside/i)).toBeTruthy();
    expect(screen.getByText('1 kept of 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(onValidate).toHaveBeenCalledWith([two[1]]);
  });

  it('the size on a cell is in the app-wide units, not French literals', async () => {
    // theiaFormat.fmtBytes was already fixed for exactly this (zone R10); this
    // screen carried a private copy that still rendered « Ko » in every locale.
    const two = [
      { url: 'https://ex.com/a.png', suggestedName: 'a.png' },
      { url: 'https://ex.com/b.png', suggestedName: 'b.png' },
    ];
    preview.mockResolvedValue({
      success: true,
      data: {
        previews: [
          { index: 0, thumbBase64: 'QUJD', rawBase64: null, mime: 'image/png', bytes: 2048, width: 320, height: 200, isImage: true },
          { index: 1, thumbBase64: 'QUJD', rawBase64: null, mime: 'image/png', bytes: 0, width: 320, height: 200, isImage: true },
        ],
      },
    });
    render(<CaptureReview items={two} onValidate={() => {}} onCancel={() => {}} />);
    await screen.findByText('2.0 KB');
    expect(screen.queryByText(/\bKo\b/)).toBeNull();
    expect(screen.queryByText(/\bMo\b/)).toBeNull();
    // A size nobody measured stays a dash — never a confident « 0 B ».
    expect(screen.getAllByText('\u2014').length).toBeGreaterThan(0);
  });

  it('« keep all » puts back the undecodable cells too, label included', async () => {
    // The restore-one path clears all three sets; « keep all » cleared two, so a
    // cell went back into the batch still wearing « unreadable — set aside ».
    const two = [
      { url: 'https://ex.com/a', suggestedName: 'a', hint: 'image' as const },
      { url: 'https://ex.com/b', suggestedName: 'b', hint: 'image' as const },
    ];
    preview.mockResolvedValue({
      success: true,
      data: { previews: two.map((_, index) => ({ index, thumbBase64: null, rawBase64: 'AAAA', mime: 'image/webp', bytes: 10, width: null, height: null, isImage: true })) },
    });
    const onValidate = vi.fn();
    render(<CaptureReview items={two} onValidate={onValidate} onCancel={() => {}} />);
    await waitFor(() => expect(document.querySelectorAll('[data-testid="review-image"] img')).toHaveLength(2));
    fireEvent.error(document.querySelectorAll('[data-testid="review-image"] img')[0]!);
    expect(screen.getByText(/unreadable, set aside/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /keep all/i }));
    expect(screen.getByText('2 kept of 2')).toBeTruthy();
    // The screen must not say « set aside » about something it is about to send.
    expect(screen.queryByText(/unreadable, set aside/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(onValidate).toHaveBeenCalledWith(two);
  });

  it('thumbnails are fetched by tranches of 8 and the grid fills as they land', async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ url: `https://ex.com/${i}.png`, suggestedName: `${i}.png` }));
    preview.mockImplementation(async (req: { items: Array<{ url?: string }> }) => ({
      success: true,
      data: { previews: req.items.map((_, index) => ({ index, thumbBase64: 'QUJD', rawBase64: null, mime: 'image/png', bytes: 10, width: 100, height: 100, isImage: true })) },
    }));
    render(<CaptureReview items={many} onValidate={() => {}} onCancel={() => {}} />);
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
    expect(preview.mock.calls[0]![0].items).toHaveLength(8);
    expect(preview.mock.calls[1]![0].items).toHaveLength(2);
    await waitFor(() => expect(document.querySelectorAll('[data-testid="review-image"] img')).toHaveLength(10));
  });

  it('nothing kept → Continue is disabled; « Keep all » restores', async () => {
    const onValidate = vi.fn();
    render(<CaptureReview items={items.slice(0, 2)} onValidate={onValidate} onCancel={() => {}} />);
    await waitFor(() => expect(preview).toHaveBeenCalled());
    for (const b of screen.getAllByRole('button', { name: /^remove$/i })) fireEvent.click(b);
    expect((screen.getByRole('button', { name: /continue/i }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /keep all/i }));
    expect(screen.getByText('2 kept of 2')).toBeTruthy();
  });

  it('Escape cancels, validating nothing', async () => {
    const onValidate = vi.fn();
    const onCancel = vi.fn();
    render(<CaptureReview items={items} onValidate={onValidate} onCancel={onCancel} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
    expect(onValidate).not.toHaveBeenCalled();
  });
});

describe('CaptureReview — markdown', () => {
  const item = { bytesBase64: encodeUtf8Base64('# Été\n\nTexte.'), suggestedName: 'page.md', mime: 'text/markdown' };

  it('reads the page first (rendered, no raw markup); the Source tab edits the bytes', () => {
    const onValidate = vi.fn();
    render(<CaptureReview items={[item]} onValidate={onValidate} onCancel={() => {}} />);
    // Rendered by default (the review is portaled to the body): a heading,
    // not a `# ` line, and no textarea yet.
    expect(document.querySelector('[data-testid="captured-markdown"] h1')!.textContent).toBe('Été');
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^source$/i }));
    const ta = screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(ta.value).toBe('# Été\n\nTexte.');
    fireEvent.change(ta, { target: { value: '# Été\n\nTexte relu.\n\nRemarque : à creuser.' } });
    // Back to the reading: the edit is what renders now.
    fireEvent.click(screen.getByRole('button', { name: /^preview$/i }));
    expect(document.querySelector('[data-testid="captured-markdown"]')!.textContent).toContain('Remarque : à creuser.');
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    const out = onValidate.mock.calls[0]![0] as Array<{ bytesBase64: string; suggestedName: string }>;
    expect(out).toHaveLength(1);
    expect(out[0]!.suggestedName).toBe('page.md');
    expect(decodeUtf8Base64(out[0]!.bytesBase64)).toBe('# Été\n\nTexte relu.\n\nRemarque : à creuser.');
  });

  it('untouched text hands back the SAME item (bytes not re-encoded)', () => {
    const onValidate = vi.fn();
    render(<CaptureReview items={[item]} onValidate={onValidate} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(onValidate.mock.calls[0]![0][0]).toBe(item);
  });
});

describe('CaptureReview — pdf', () => {
  const item = { bytesBase64: 'JVBERi0=', suggestedName: 'paper.pdf', mime: 'application/pdf' };

  it('shows the recovered marks, writes the PDF plus a companion notes file with the remarks', async () => {
    inspectPdf.mockResolvedValue({
      success: true,
      data: {
        pages: 12, text: 'body', truncated: false,
        pageImages: [{ page: 1, dataUrl: 'data:image/png;base64,AAAA' }],
        notes: [
          { page: 2, kind: 'highlight', text: 'the key claim', note: '' },
          { page: 3, kind: 'note', text: '', note: 'ask Léa' },
        ],
        notesScannedPages: 12,
      },
    });
    const onValidate = vi.fn();
    render(<CaptureReview items={[item]} onValidate={onValidate} onCancel={() => {}} />);
    await waitFor(() => expect(inspectPdf).toHaveBeenCalledWith({ bytesBase64: 'JVBERi0=' }));
    await screen.findByText('the key claim');
    expect(screen.getAllByTestId('review-note')).toHaveLength(2);
    expect(screen.getByText(/\+ 11 more page/)).toBeTruthy();
    // Drop the sticky note, add a remark.
    fireEvent.click(screen.getAllByRole('button', { name: /^remove$/i })[1]!);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Worth a second read.' } });
    expect(screen.getByText(/paper\.notes\.md will be sent/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    const out = onValidate.mock.calls[0]![0] as Array<{ bytesBase64: string; suggestedName: string; mime?: string }>;
    expect(out[0]).toBe(item); // the PDF leaves untouched
    expect(out[1]!.suggestedName).toBe('paper.notes.md');
    const md = decodeUtf8Base64(out[1]!.bytesBase64);
    expect(md).toContain('> the key claim');
    expect(md).not.toContain('ask Léa');
    expect(md).toContain('Worth a second read.');
  });

  it('no marks and no remark → the PDF alone, no empty notes file', async () => {
    const onValidate = vi.fn();
    render(<CaptureReview items={[item]} onValidate={onValidate} onCancel={() => {}} />);
    await screen.findByText(/no highlight or note/i);
    expect(screen.getByText(/the pdf alone will be sent/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(onValidate).toHaveBeenCalledWith([item]);
  });

  it('page rendering failed → the text is shown and the failure is said', async () => {
    inspectPdf.mockResolvedValue({
      success: true,
      data: { pages: 1, text: 'the extracted text', truncated: false, previewError: 'no canvas', notes: [], notesScannedPages: 1 },
    });
    render(<CaptureReview items={[item]} onValidate={() => {}} onCancel={() => {}} />);
    await screen.findByText('the extracted text');
    expect(screen.getByText(/page rendering unavailable \(no canvas\)/i)).toBeTruthy();
  });

  it('inspection failed → said, and the human can still continue with the PDF', async () => {
    inspectPdf.mockResolvedValue({ success: false, error: 'boom' });
    const onValidate = vi.fn();
    render(<CaptureReview items={[item]} onValidate={onValidate} onCancel={() => {}} />);
    await screen.findByText(/could not read the pdf: boom/i);
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(onValidate).toHaveBeenCalledWith([item]);
  });
});

describe('one image through a code door (a Hermes production, 2026-09-23)', () => {
  it('is reviewed big instead of validated on the spot; a gesture door still validates it', async () => {
    const one = [{ bytesBase64: 'QUJD', mime: 'image/png', suggestedName: 'gen.png', hint: 'image' as const }];
    preview.mockResolvedValue({ success: true, data: { previews: [
      { index: 0, thumbBase64: 'QUJD', rawBase64: null, mime: 'image/png', bytes: 3, width: 8, height: 8, isImage: true },
    ] } });
    const gesture = vi.fn();
    const { unmount } = render(<CaptureReview items={one} onValidate={gesture} onCancel={() => {}} />);
    await waitFor(() => expect(gesture).toHaveBeenCalledWith(one));
    unmount();
    const door = vi.fn();
    render(<CaptureReview items={one} singleImage onValidate={door} onCancel={() => {}} />);
    await screen.findAllByTestId('review-image');
    expect(door).not.toHaveBeenCalled();
  });
});
