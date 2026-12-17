// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * engineSetupProbe.test.ts — the "is a motor missing?" gate behind the panel.
 *
 * What must hold: a caller that did not ask about a kind gets no verdict on it
 * (`false`, never probed), and a BROKEN probe reports nothing missing — a gate
 * that nags on its own failure would block every capture whenever theia/ocr
 * IPC hiccups, which is precisely the case the panel's own error state exists
 * to handle once opened.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { missingEnginesFor } from './engineSetupProbe';

const theiaStatus = vi.mocked(window.mnemo.theia.status);
const ocrEngines = vi.mocked(window.mnemo.ocr.engines);
const ocrStatus = vi.mocked(window.mnemo.ocr.status);

afterEach(() => {
  vi.clearAllMocks();
});

describe('missingEnginesFor', () => {
  it('asks about neither kind when the caller needs neither', async () => {
    const out = await missingEnginesFor({ images: false, pdf: false });
    expect(out).toEqual({ images: false, pdf: false });
    expect(theiaStatus).not.toHaveBeenCalled();
    expect(ocrEngines).not.toHaveBeenCalled();
  });

  it('images: ready engine + ready weights + enabled reads as nothing missing', async () => {
    theiaStatus.mockResolvedValue({
      success: true,
      data: {
        config: { enabled: true, ocrImages: false, rmbgModel: 'lite', extractDocImages: false },
        engineReady: true, modelReady: true, warm: true,
        device: 'cpu', modelId: 'siglip2', indexRunning: false, activeJob: null,
        gpu: { gpuDetected: false, gpuName: null, vramMb: null, venvOnGpu: false, wheelsPresent: false },
        rmbgReady: { lite: false, hq: false },
      },
    } as Awaited<ReturnType<typeof window.mnemo.theia.status>>);
    const out = await missingEnginesFor({ images: true, pdf: false });
    expect(out.images).toBe(false);
  });

  it('images: installed but not enabled still reads as missing', async () => {
    theiaStatus.mockResolvedValue({
      success: true,
      data: {
        config: { enabled: false, ocrImages: false, rmbgModel: 'lite', extractDocImages: false },
        engineReady: true, modelReady: true, warm: false,
        device: 'cpu', modelId: 'siglip2', indexRunning: false, activeJob: null,
        gpu: { gpuDetected: false, gpuName: null, vramMb: null, venvOnGpu: false, wheelsPresent: false },
        rmbgReady: { lite: false, hq: false },
      },
    } as Awaited<ReturnType<typeof window.mnemo.theia.status>>);
    const out = await missingEnginesFor({ images: true, pdf: false });
    expect(out.images).toBe(true);
  });

  it('images: a broken probe reports nothing missing — it must never nag on its own failure', async () => {
    theiaStatus.mockRejectedValue(new Error('ipc down'));
    const out = await missingEnginesFor({ images: true, pdf: false });
    expect(out.images).toBe(false);
  });

  it('images: an unsuccessful response (no throw) also reports nothing missing', async () => {
    theiaStatus.mockResolvedValue({ success: false, error: 'boom' } as Awaited<ReturnType<typeof window.mnemo.theia.status>>);
    const out = await missingEnginesFor({ images: true, pdf: false });
    expect(out.images).toBe(false);
  });

  it('pdf: the active engine ready reads as nothing missing', async () => {
    ocrEngines.mockResolvedValue({
      success: true,
      data: { engines: [{ id: 'rapidocr', label: 'RapidOCR', gpu: false }], active: 'rapidocr', pendingPdfs: 0 },
    });
    ocrStatus.mockResolvedValue({ success: true, data: { ready: true } });
    const out = await missingEnginesFor({ images: false, pdf: true });
    expect(out.pdf).toBe(false);
    expect(ocrStatus).toHaveBeenCalledWith('rapidocr');
  });

  it('pdf: an unready active engine reads as missing', async () => {
    ocrEngines.mockResolvedValue({
      success: true,
      data: { engines: [{ id: 'rapidocr', label: 'RapidOCR', gpu: false }], active: 'rapidocr', pendingPdfs: 0 },
    });
    ocrStatus.mockResolvedValue({ success: true, data: { ready: false } });
    const out = await missingEnginesFor({ images: false, pdf: true });
    expect(out.pdf).toBe(true);
  });

  it('pdf: no engines registered at all reads as nothing missing (nothing to offer yet)', async () => {
    ocrEngines.mockResolvedValue({ success: true, data: { engines: [], active: 'rapidocr', pendingPdfs: 0 } });
    const out = await missingEnginesFor({ images: false, pdf: true });
    expect(out.pdf).toBe(false);
    expect(ocrStatus).not.toHaveBeenCalled();
  });

  it('pdf: a broken probe reports nothing missing', async () => {
    ocrEngines.mockRejectedValue(new Error('ipc down'));
    const out = await missingEnginesFor({ images: false, pdf: true });
    expect(out.pdf).toBe(false);
  });

  it('probes both kinds independently in one call', async () => {
    theiaStatus.mockResolvedValue({
      success: true,
      data: {
        config: { enabled: false, ocrImages: false, rmbgModel: 'lite', extractDocImages: false },
        engineReady: false, modelReady: false, warm: false,
        device: '', modelId: 'siglip2', indexRunning: false, activeJob: null,
        gpu: { gpuDetected: false, gpuName: null, vramMb: null, venvOnGpu: false, wheelsPresent: false },
        rmbgReady: { lite: false, hq: false },
      },
    } as Awaited<ReturnType<typeof window.mnemo.theia.status>>);
    ocrEngines.mockResolvedValue({
      success: true,
      data: { engines: [{ id: 'rapidocr', label: 'RapidOCR', gpu: false }], active: 'rapidocr', pendingPdfs: 0 },
    });
    ocrStatus.mockResolvedValue({ success: true, data: { ready: true } });
    const out = await missingEnginesFor({ images: true, pdf: true });
    expect(out).toEqual({ images: true, pdf: false });
  });
});
