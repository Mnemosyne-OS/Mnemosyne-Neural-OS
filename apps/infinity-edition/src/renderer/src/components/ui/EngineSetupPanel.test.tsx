// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EngineSetupPanel.test.tsx — the type-aware missing-engine panel (doc 87).
 * What it owes: images = ONE install chain ending on an EXPLICIT enable (the
 * opt-in), never a fake selector; PDFs = a real OCR engine choice; ready
 * states reported honestly, onAllReady only once everything asked is green.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import EngineSetupPanel from './EngineSetupPanel';

const theiaStatus = vi.mocked(window.mnemo.theia.status);
const ocrEngines = vi.mocked(window.mnemo.ocr.engines);
const ocrStatus = vi.mocked(window.mnemo.ocr.status);

type TheiaStatusRes = Awaited<ReturnType<typeof window.mnemo.theia.status>>;
const theiaRes = (engineReady: boolean, modelReady: boolean, enabled: boolean): TheiaStatusRes => ({
  success: true,
  data: {
    config: { enabled }, engineReady, modelReady, warm: false,
    device: 'cuda', modelId: 'siglip2', indexRunning: false, activeJob: null,
  },
} as TheiaStatusRes);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('EngineSetupPanel', () => {
  it('images: the chain runs install → weights → the EXPLICIT enable, then reports ready', async () => {
    let ready = false;
    theiaStatus.mockImplementation(async () => ready ? theiaRes(true, true, true) : theiaRes(false, false, false));
    vi.mocked(window.mnemo.theia.setEnabled).mockImplementation(async () => {
      ready = true;
      return { success: true } as Awaited<ReturnType<typeof window.mnemo.theia.setEnabled>>;
    });
    const onAllReady = vi.fn();
    render(<EngineSetupPanel needImages onAllReady={onAllReady} />);
    await waitFor(() => expect(screen.getByText(/vision engine/i)).toBeTruthy());
    fireEvent.click(screen.getByText('Install', { exact: true }));
    await waitFor(() => expect(window.mnemo.theia.setEnabled).toHaveBeenCalledWith(true));
    expect(window.mnemo.theia.install).toHaveBeenCalled();
    expect(window.mnemo.theia.downloadModel).toHaveBeenCalled();
    await waitFor(() => expect(onAllReady).toHaveBeenCalled());
  });

  it('images installed but OFF: the button IS the enable — nothing re-downloads', async () => {
    let ready = false;
    theiaStatus.mockImplementation(async () => ready ? theiaRes(true, true, true) : theiaRes(true, true, false));
    vi.mocked(window.mnemo.theia.setEnabled).mockImplementation(async () => {
      ready = true;
      return { success: true } as Awaited<ReturnType<typeof window.mnemo.theia.setEnabled>>;
    });
    render(<EngineSetupPanel needImages />);
    await waitFor(() => expect(screen.getByText(/enable image memory/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/enable image memory/i));
    await waitFor(() => expect(window.mnemo.theia.setEnabled).toHaveBeenCalledWith(true));
    expect(window.mnemo.theia.install).not.toHaveBeenCalled();
    expect(window.mnemo.theia.downloadModel).not.toHaveBeenCalled();
  });

  it('PDFs: a REAL engine choice — download the picked one and make it active', async () => {
    ocrEngines.mockResolvedValue({
      success: true,
      data: {
        engines: [
          { id: 'rapidocr', label: 'RapidOCR', gpu: false },
          { id: 'mineru', label: 'MinerU', gpu: true },
        ],
        active: 'rapidocr',
      },
    });
    ocrStatus.mockResolvedValue({ success: true, data: { ready: false } });
    render(<EngineSetupPanel needPdf />);
    await waitFor(() => expect(screen.getByText('MinerU')).toBeTruthy());
    const dlBtns = screen.getAllByText('Download', { exact: true });
    expect(dlBtns).toHaveLength(2); // the choice is real
    const mineruBtn = dlBtns[1];
    if (mineruBtn) fireEvent.click(mineruBtn);
    await waitFor(() => expect(window.mnemo.ocr.download).toHaveBeenCalledWith('mineru'));
    await waitFor(() => expect(window.mnemo.ocr.setActive).toHaveBeenCalledWith('mineru'));
  });

  it('a broken probe SAYS so and offers a retry — never a silent empty panel', async () => {
    ocrEngines.mockResolvedValue({ success: false, error: 'boom' });
    render(<EngineSetupPanel needPdf />);
    await waitFor(() => expect(screen.getByText(/could not read the engine status/i)).toBeTruthy());
    ocrEngines.mockResolvedValue({
      success: true,
      data: { engines: [{ id: 'rapidocr', label: 'RapidOCR', gpu: false }], active: 'rapidocr' },
    });
    ocrStatus.mockResolvedValue({ success: true, data: { ready: false } });
    fireEvent.click(screen.getByText('Retry', { exact: true }));
    await waitFor(() => expect(screen.getByText('RapidOCR')).toBeTruthy());
  });

  /**
   * The seam, not the pieces. `downloadLine` has its own unit tests and the
   * main-side meter has its own; neither would have caught a panel that never
   * subscribes, never keeps the telemetry, or drops it on the next push. The
   * field report was about a screen, so the test is about the screen.
   */
  it('shows the bytes a download push carries, and keeps them across the next push', async () => {
    let emit: ((p: Record<string, unknown>) => void) | null = null;
    vi.mocked(window.mnemo.theia.onProgress).mockImplementation((cb) => {
      emit = cb as unknown as (p: Record<string, unknown>) => void;
      return () => {};
    });
    theiaStatus.mockResolvedValue(theiaRes(true, false, false));
    // A download that never resolves: the panel must stay on screen with a
    // job in flight, which is exactly the state the tester was looking at.
    vi.mocked(window.mnemo.theia.downloadModel).mockReturnValue(new Promise(() => {}) as never);

    render(<EngineSetupPanel needImages />);
    await waitFor(() => expect(screen.getByText(/siglip/i)).toBeTruthy());
    // One button drives the whole image chain (install then weights); with the
    // engine already there it goes straight to the download.
    fireEvent.click(screen.getByText('Install', { exact: true }));
    await waitFor(() => expect(emit).not.toBeNull());

    act(() => {
      emit?.({ kind: 'theia', pct: 11, stage: 'model', bytes: 80_000_000, total: 1_540_000_000, bps: 2_000_000 });
    });
    await waitFor(() => expect(screen.getByText(/76.3 MB of 1.4 GB/)).toBeTruthy());
    expect(screen.getByText(/1.9 MB\/s/)).toBeTruthy();

    // A later push with the SAME percentage — the case that reads as frozen —
    // must still move the byte count.
    act(() => {
      emit?.({ kind: 'theia', pct: 11, stage: 'model', bytes: 130_000_000, total: 1_540_000_000, bps: 2_000_000 });
    });
    await waitFor(() => expect(screen.getByText(/124.0 MB of 1.4 GB/)).toBeTruthy());
  });

  /** The repo directory name is DERIVED here and also computed by
   *  huggingface_hub — the same identity in two places. Pinned so a rename
   *  breaks a test rather than a progress bar nobody is watching. */
  it('a push with no telemetry renders no byte pair — never a zero', async () => {
    let emit: ((p: Record<string, unknown>) => void) | null = null;
    vi.mocked(window.mnemo.theia.onProgress).mockImplementation((cb) => {
      emit = cb as unknown as (p: Record<string, unknown>) => void;
      return () => {};
    });
    theiaStatus.mockResolvedValue(theiaRes(false, false, false));
    vi.mocked(window.mnemo.theia.install).mockReturnValue(new Promise(() => {}) as never);

    render(<EngineSetupPanel needImages />);
    await waitFor(() => expect(screen.getByText(/vision engine/i)).toBeTruthy());
    fireEvent.click(screen.getByText('Install', { exact: true }));
    await waitFor(() => expect(emit).not.toBeNull());

    act(() => { emit?.({ kind: 'theia', pct: 30, stage: 'torch' }); });
    await waitFor(() => expect(screen.getByText(/30%/)).toBeTruthy());
    expect(screen.queryByText(/MB of /)).toBeNull();
    expect(screen.queryByText(/0 B/)).toBeNull();
  });
});
