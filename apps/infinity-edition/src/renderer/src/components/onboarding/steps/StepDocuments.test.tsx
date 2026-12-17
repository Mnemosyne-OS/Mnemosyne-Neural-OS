// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepDocuments.test.tsx — « Les documents » (Tony, 30/10): nothing picked for the
 * person, a pick goes through the shared queue, and the GPU reader is open to
 * everyone (free since 2026-12-03).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepDocuments from './StepDocuments';
import DocumentsStage from '../DocumentsStage';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
  currentLang: () => 'en',
}));
beforeEach(() => {
  resetModelQueue();
  vi.clearAllMocks();
  window.mnemo.ocr.engines = vi.fn().mockResolvedValue({ success: true, data: { engines: [
    { id: 'rapidocr', label: 'RapidOCR', gpu: false },
    { id: 'mineru', label: 'MinerU', gpu: true },
  ], active: 'rapidocr' } });
  window.mnemo.ocr.status = vi.fn().mockResolvedValue({ success: true, data: { ready: false } });
  window.mnemo.ocr.download = vi.fn(() => new Promise<never>(() => {}));
});
afterEach(() => cleanup());

describe('StepDocuments', () => {
  it('picks nothing for the person and offers no download until a pick', async () => {
    render(<StepDocuments onNext={vi.fn()} />);
    await screen.findByTestId('documents-ocr-rapidocr');
    expect(screen.getByTestId('documents-ocr-rapidocr').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('documents-ocr-download')).toBeNull();
  });

  it('offers the GPU reader without a licence', async () => {
    render(<StepDocuments onNext={vi.fn()} />);
    const mineru = await screen.findByTestId('documents-ocr-mineru');
    expect((mineru as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(mineru);
    fireEvent.click(screen.getByTestId('documents-ocr-download'));
    await waitFor(() => expect(window.mnemo.ocr.download).toHaveBeenCalledWith('mineru'));
  });

  it('sends a picked reader through the shared queue', async () => {
    render(<StepDocuments onNext={vi.fn()} />);
    fireEvent.click(await screen.findByTestId('documents-ocr-rapidocr'));
    fireEvent.click(screen.getByTestId('documents-ocr-download'));
    await waitFor(() => expect(window.mnemo.ocr.download).toHaveBeenCalledWith('rapidocr'));
    // The row is the queue's: its button follows the queue's state.
    await waitFor(() => expect((screen.getByTestId('documents-ocr-download') as HTMLButtonElement).disabled).toBe(true));
  });

});

describe('DocumentsStage', () => {
  it('compares the three readers and lights the one picked', () => {
    const { rerender } = render(<DocumentsStage picked={null} />);
    for (const c of ['builtin', 'rapidocr', 'mineru']) expect(screen.getByTestId(`documents-compare-${c}`)).toBeTruthy();
    const lit = (c: string) => screen.getByTestId(`documents-compare-${c}`).getAttribute('style') ?? '';
    // Nothing picked: the built-in reading is what runs.
    expect(lit('builtin')).toContain('var(--accent)');
    rerender(<DocumentsStage picked="rapidocr" />);
    expect(lit('rapidocr')).toContain('1px solid var(--accent)');
    expect(lit('builtin')).not.toContain('1px solid var(--accent)');
  });
});
