// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CaptureReview.guards.test.tsx — the review's guards that the first suite
 * left to the reader's word (verifier pass 2026-09-26): an unmounted grid
 * stops fetching, a cell put back is no longer « set aside by the analysis »,
 * the PDF's « Continuer » waits for the inspection (a click before it sent
 * the PDF without its highlights), an unknown page count reads '—', and an
 * undecodable text is SAID.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import CaptureReview from './CaptureReview';

const preview = vi.mocked(window.mnemo.capture.preview);
const inspectPdf = vi.mocked(window.mnemo.capture.inspectPdf);
const tick = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => {
  preview.mockResolvedValue({ success: true, data: { previews: [] } });
  inspectPdf.mockResolvedValue({ success: true, data: { pages: 2, text: '', truncated: false, notes: [], notesScannedPages: 2 } });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const urlItems = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `https://ex.com/${i}.png`, suggestedName: `${i}.png` }));

describe('images — what stops and what is put back', () => {
  it('🚨 an unmounted review does not ask for the next tranche', async () => {
    let release: (v: { success: boolean; data: { previews: [] } }) => void = () => {};
    preview.mockImplementation(() => new Promise(r => { release = r; }));
    const { unmount } = render(<CaptureReview items={urlItems(10)} onValidate={() => {}} onCancel={() => {}} />);
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
    unmount();
    release({ success: true, data: { previews: [] } });
    await tick();
    await tick();
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it('putting a cell back clears « set aside by the analysis » — header and label follow the human', async () => {
    preview.mockResolvedValue({
      success: true,
      data: { previews: [{ index: 0, thumbBase64: null, rawBase64: null, mime: '', bytes: 0, width: null, height: null, isImage: false, error: 'HTTP 404' }, { index: 1, thumbBase64: 'QUJD', rawBase64: null, mime: 'image/png', bytes: 10, width: 200, height: 200, isImage: true }] },
    });
    render(<CaptureReview items={urlItems(2)} onValidate={() => {}} onCancel={() => {}} />);
    await screen.findByText(/1 set aside by the analysis/);
    expect(screen.getByText('1 kept of 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /put back/i }));
    await waitFor(() => expect(screen.queryByText(/set aside by the analysis/)).toBeNull());
    expect(screen.getByText('2 kept of 2')).toBeTruthy();
  });
});

describe('pdf — « Continuer » waits for the inspection', () => {
  const item = { bytesBase64: 'JVBERi0=', suggestedName: 'report.pdf', mime: 'application/pdf' };

  it('🚨 disabled while main reads the PDF, enabled once it has answered — with the notes it found', async () => {
    type Inspected = Awaited<ReturnType<typeof window.mnemo.capture.inspectPdf>>;
    let release: (v: Inspected) => void = () => {};
    inspectPdf.mockImplementation(() => new Promise<Inspected>(r => { release = r; }));
    const onValidate = vi.fn();
    render(<CaptureReview items={[item]} onValidate={onValidate} onCancel={() => {}} />);
    await waitFor(() => expect(inspectPdf).toHaveBeenCalled());
    const cont = screen.getByRole('button', { name: /continue/i }) as HTMLButtonElement;
    expect(cont.disabled).toBe(true);
    fireEvent.click(cont);
    expect(onValidate).not.toHaveBeenCalled();
    release({ success: true, data: { pages: 2, text: '', truncated: false, notes: [{ page: 1, kind: 'highlight', text: 'kept line', note: '' }], notesScannedPages: 2 } });
    await waitFor(() => expect(cont.disabled).toBe(false));
    fireEvent.click(cont);
    expect(onValidate).toHaveBeenCalledTimes(1);
    const out = onValidate.mock.calls[0]![0] as Array<{ suggestedName?: string }>;
    expect(out.map(o => o.suggestedName)).toEqual(['report.pdf', 'report.notes.md']);
  });

  it('an inspection that FAILED unlocks it: the PDF alone is still a capture', async () => {
    inspectPdf.mockResolvedValue({ success: false, error: 'boom' });
    const onValidate = vi.fn();
    render(<CaptureReview items={[item]} onValidate={onValidate} onCancel={() => {}} />);
    await screen.findByText(/boom/);
    const cont = screen.getByRole('button', { name: /continue/i }) as HTMLButtonElement;
    expect(cont.disabled).toBe(false);
    fireEvent.click(cont);
    expect(onValidate).toHaveBeenCalledWith([item]);
  });

  it('🎭 an unknown page count reads « — », never « 0 page(s) »', async () => {
    inspectPdf.mockResolvedValue({ success: true, data: { pages: null, text: 'some text', truncated: false, notes: [], notesScannedPages: 0, pageImages: [{ page: 1, dataUrl: 'data:image/png;base64,AAAA' }] } });
    render(<CaptureReview items={[item]} onValidate={() => {}} onCancel={() => {}} />);
    await screen.findByText(/— page\(s\)/);
    expect(screen.getByText('1 / —')).toBeTruthy();
    expect(screen.queryByText(/0 page\(s\)/)).toBeNull();
  });
});

describe('markdown — an undecodable payload is SAID', () => {
  it('bytes that are not base64 leave the editor empty and say why', () => {
    render(<CaptureReview items={[{ bytesBase64: '!!!not-base64!!!', suggestedName: 'page.md', mime: 'text/markdown' }]} onValidate={() => {}} onCancel={() => {}} />);
    expect(screen.getByText(/could not be decoded/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /continue/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});
